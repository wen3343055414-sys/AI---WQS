"""Deploy one CI-verified GitHub commit to Docker and the native admin."""
import argparse
import contextlib
import datetime as dt
import json
import locale
import math
import importlib.util
import os
from pathlib import Path, PurePosixPath
import re
import secrets
import subprocess
import sqlite3
import sys
import tempfile
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

LOCAL_HTTP = urllib.request.build_opener(urllib.request.ProxyHandler({}))
MAX_ADMIN_ATTEMPTS = 3
# The office editor image is several gigabytes on first download. Its start
# must stay bounded well inside the scheduled task's 20-minute limit and the
# admin job's 18-minute limit, and a failed attempt must back off instead of
# re-entering compose every minute: an unbounded pull inside the deployment
# lock once blocked every version update behind it for over an hour.
OFFICE_START_TIMEOUT_SECONDS = 600
OFFICE_RETRY_SECONDS = 600


class AdminUnavailableError(RuntimeError):
    """A transient activation failure, distinct from rejected application code."""


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat()


def read_json(path, default=None):
    return json.loads(path.read_text(encoding="utf-8-sig")) if path.exists() else default


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as stream:
        json.dump(value, stream, ensure_ascii=False, indent=2)
        stream.write("\n")
        temporary = stream.name
    try:
        for attempt in range(5):
            try:
                os.replace(temporary, path)
                return
            except PermissionError:
                if attempt == 4:
                    raise
                time.sleep(.1 * (attempt + 1))
    finally:
        Path(temporary).unlink(missing_ok=True)


def run(arguments, capture=False, env=None, timeout=None):
    try:
        result = subprocess.run([str(item) for item in arguments], env=env, text=True,
                                encoding="utf-8", errors="replace", capture_output=True, timeout=timeout,
                                creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
    except subprocess.TimeoutExpired as error:
        raise RuntimeError(f"命令执行超时（{timeout} 秒）已终止：{Path(str(arguments[0])).name}") from error
    if result.stderr:
        print(result.stderr.rstrip(), flush=True)
    if result.stdout and (not capture or result.returncode):
        print(result.stdout.rstrip(), flush=True)
    if result.returncode:
        # Keep the actionable tail of the output in the error itself: job
        # records show the message, not the full command line or log.
        detail = (result.stderr or result.stdout or "").strip()[-500:]
        raise RuntimeError(f"命令执行失败（退出码 {result.returncode}）" + (f"：{detail}" if detail else ""))
    return result.stdout


def push_ci_status(data, sha, branch):
    runs = [item for item in data.get("workflow_runs", [])
            if item.get("head_sha") == sha and item.get("head_branch") == branch
            and item.get("event") == "push"
            and item.get("path", "").split("@")[0] == ".github/workflows/ci.yml"]
    if any(item.get("status") == "completed" and item.get("conclusion") == "success" for item in runs):
        return "passed"
    if runs and all(item.get("status") == "completed" for item in runs):
        return "ci-failed"
    return "waiting-ci"


@contextlib.contextmanager
def deployment_lock(path):
    # An OS file lock: it is released automatically when the holding process
    # exits, so contention always means a live holder, never a stale file.
    # The holder records pid/start time past the locked first byte so a busy
    # message can say who holds it and since when.
    with path.open("a+b") as stream:
        if stream.tell() == 0:
            stream.write(b"0")
            stream.flush()
        stream.seek(0)
        if os.name == "nt":
            import msvcrt
            try:
                msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
            except OSError as error:
                raise BlockingIOError("Another deployment is running" + _lock_owner(stream)) from error
        else:
            import fcntl
            try:
                fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except OSError as error:
                raise BlockingIOError("Another deployment is running" + _lock_owner(stream)) from error
        try:
            stream.seek(1)
            stream.truncate()
            stream.write(json.dumps({"pid": os.getpid(), "startedAt": now()}).encode())
            stream.flush()
        except OSError:
            pass
        try:
            yield
        finally:
            if os.name == "nt":
                stream.seek(0)
                msvcrt.locking(stream.fileno(), msvcrt.LK_UNLCK, 1)


def _lock_owner(stream):
    try:
        stream.seek(1)
        owner = json.loads(stream.read().decode("utf-8", "replace"))
        return f" (pid {owner['pid']} since {owner['startedAt']})"
    except Exception:
        return ""


class Deployment:
    def __init__(self, root):
        self.root = Path(root).resolve()
        self.config = read_json(self.root / "config.json")
        if not self.config:
            raise RuntimeError("Missing config.json")
        if not re.fullmatch(r"[\w.-]+/[\w.-]+", self.config["repository"]):
            raise ValueError("Invalid GitHub repository")
        self.current_path = self.root / "current.json"
        self.failed_path = self.root / "failed.json"
        self._office_secret = None

    def download(self, url, destination):
        run([self.config["curl"], "--fail", "--silent", "--show-error", "--location",
             "--retry", "2", "--retry-all-errors", "--retry-delay", "2",
             "--connect-timeout", "10", "--max-time", "45",
             "--user-agent", "AI-WQS-Windows-Deployer", "--output", destination, url])

    def github(self, suffix):
        with tempfile.TemporaryDirectory(dir=self.root) as directory:
            target = Path(directory) / "response.json"
            self.download(f"https://api.github.com/repos/{self.config['repository']}/{suffix}", target)
            return read_json(target)

    def office_enabled(self):
        # The online editor is part of the default local deployment. Setting
        # "officeEditor": false in config.json is the explicit opt-out.
        return self.config.get('officeEditor') is not False

    def office_port(self):
        port = self.config.get('officePort', 8880)
        if type(port) is not int or not 1 <= port <= 65535 or port == self.config.get('port'):
            raise ValueError('Invalid officePort in config.json')
        return port

    def office_secret(self):
        # A per-installation signing key, generated once and kept only in the
        # private deployment directory. It is never printed or committed; an
        # operator-provided environment value takes precedence.
        provided = os.environ.get('QIAOZORA_OFFICE_JWT_SECRET', '')
        if provided:
            if len(provided) < 32:
                raise ValueError('QIAOZORA_OFFICE_JWT_SECRET must be at least 32 characters')
            return provided
        if self._office_secret:
            return self._office_secret
        path = self.root / 'office-jwt-secret'
        if path.is_file():
            existing = path.read_text(encoding='utf-8').strip()
            if len(existing) >= 32:
                self._office_secret = existing
                return existing
        value = secrets.token_hex(32)
        with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=self.root, delete=False) as stream:
            stream.write(value + '\n')
            temporary = stream.name
        try:
            os.replace(temporary, path)
        finally:
            Path(temporary).unlink(missing_ok=True)
        try:
            os.chmod(path, 0o600)
        except OSError:
            pass
        self._office_secret = value
        return value

    def office_active(self, sha):
        return self.office_enabled() and (self.release(sha) / 'compose.office.yaml').is_file()

    def office_healthy(self):
        try:
            with LOCAL_HTTP.open(f'http://127.0.0.1:{self.office_port()}/healthcheck', timeout=3) as response:
                return response.read().decode('utf-8', 'replace').strip() == 'true'
        except (OSError, ValueError):
            return False

    def ensure_office(self, sha):
        """Start the editor for a release; failure never takes the workbench down."""
        if not self.office_active(sha):
            return False
        marker_path = self.root / 'office-state.json'
        marker = read_json(marker_path, {})
        if marker.get('sha') == sha and marker.get('port') == self.office_port() and self.office_healthy():
            if marker.get('state') != 'connected':
                write_json(marker_path, {'sha': sha, 'port': self.office_port(),
                                         'state': 'connected', 'updatedAt': now()})
            return True
        if marker.get('state') == 'failed' and marker.get('sha') == sha \
                and marker.get('port') == self.office_port():
            try:
                failed_at = dt.datetime.fromisoformat(marker.get('updatedAt', ''))
            except ValueError:
                failed_at = None
            if failed_at and (dt.datetime.now(dt.timezone.utc) - failed_at).total_seconds() < OFFICE_RETRY_SECONDS:
                # Back off after a failed start instead of holding the
                # deployment lock in compose again every minute.
                return False
        # Record and log the attempt before compose runs: its output is
        # captured until it finishes, so a first-run image download would
        # otherwise leave no visible trace in the update log or admin UI.
        write_json(marker_path, {'sha': sha, 'port': self.office_port(),
                                 'state': 'starting', 'updatedAt': now()})
        print('Office editor starting; the first run downloads its image and can take several minutes.', flush=True)
        try:
            # Including frontend/backend recreates them once when the editor
            # environment first appears; later runs are a no-op check. The
            # hard timeout bounds the image pull as well as the health wait.
            self.compose(sha, ["up", "--no-build", "--detach", "--wait", "--wait-timeout", "300",
                               "frontend", "backend", "office-docs"],
                         timeout=OFFICE_START_TIMEOUT_SECONDS)
            deadline = time.monotonic() + 30
            while True:
                try:
                    self.health(sha)
                    break
                except Exception:
                    if time.monotonic() >= deadline:
                        raise
                    time.sleep(1)
        except Exception as error:
            write_json(marker_path, {'sha': sha, 'port': self.office_port(), 'state': 'failed',
                                     'updatedAt': now(), 'error': str(error)[:300]})
            print('Office editor could not start; the workbench remains available:', error, flush=True)
            return False
        write_json(marker_path, {'sha': sha, 'port': self.office_port(),
                                 'state': 'connected', 'updatedAt': now()})
        print('Office editor connected on loopback port', self.office_port(), flush=True)
        return True

    def docker(self, arguments, capture=False, sha=None, timeout=None):
        environment = {**os.environ, "APP_VERSION": sha or "local",
                       "WORKBENCH_PORT": str(self.config["port"]), "WORKBENCH_BIND": "127.0.0.1",
                       "MODEL_BRIDGE_TOKEN_PATH": str(self.root.parent / 'AI-WQS-admin/data/model-bridge-token')}
        if self.office_enabled():
            environment.update({
                "QIAOZORA_OFFICE_PORT": str(self.office_port()),
                "QIAOZORA_OFFICE_ORIGIN": os.environ.get('QIAOZORA_OFFICE_ORIGIN')
                    or f"http://localhost:{self.office_port()}",
                "QIAOZORA_OFFICE_JWT_SECRET": self.office_secret(),
            })
        return run([self.config["docker"], "--context", self.config["context"], *arguments],
                   capture=capture, env=environment, timeout=timeout)

    def release(self, sha):
        if not re.fullmatch(r"[0-9a-f]{40}", sha):
            raise ValueError("Invalid release SHA")
        return self.root / "releases" / sha

    def compose(self, sha, arguments, capture=False, timeout=None):
        release = self.release(sha)
        extra = []
        if self.config.get('modelIntegration'):
            if self.native_release(sha):
                extra = ['-f', release / 'ops/windows/compose.models.yaml']
            else:
                spec = importlib.util.spec_from_file_location('local_model_integration', self.root / 'integration/prepare.py')
                module = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(module)
                release = module.prepare(self.root, release, sha)
                extra = ['-f', self.root / 'integration/compose.models.yaml']
        if self.office_active(sha):
            extra = [*extra, '-f', self.release(sha) / 'compose.office.yaml']
        return self.docker(["compose", "--project-name", self.config["project"],
                            "--project-directory", release, "-f", release / "compose.yaml", *extra, *arguments],
                           capture=capture, sha=sha, timeout=timeout)

    def native_release(self, sha):
        marker = read_json(self.release(sha) / 'ops/windows/release.json')
        if marker is None:
            return False
        if marker != {"schemaVersion": 1, "nativeAdmin": True, "modelBridge": True}:
            raise RuntimeError('Unsupported Windows release manifest')
        return True

    def verify_admin(self, sha):
        if not self.config.get('adminAutoUpdate'):
            return
        # Allow one slow start and restoration of the previous admin, each with
        # the launcher's 60-second budget, plus process-switching overhead.
        deadline = time.monotonic() + 150
        admin = self.root.parent / 'AI-WQS-admin'
        recovery_requested = False
        while time.monotonic() < deadline:
            try:
                runtime = read_json(admin / 'data/runtime.json', {})
            except (OSError, ValueError):
                runtime = {}
            try:
                with LOCAL_HTTP.open(f"http://127.0.0.1:{self.config.get('adminPort', 3100)}/api/health", timeout=3) as response:
                    value = json.load(response)
                if value.get('status') == 'ok' and value.get('revision') == sha and not value.get('draining'):
                    return
            except (OSError, ValueError):
                if not recovery_requested:
                    recovery_requested = True
                    try:
                        self.start_admin_launcher()
                    except (RuntimeError, OSError, ValueError, ET.ParseError, subprocess.SubprocessError) as error:
                        # A brief loss of HTTP is expected during a switch. Task
                        # recovery helps when the launcher is down, but the live
                        # revision check decides whether the switch succeeded.
                        print('Could not request native admin task recovery:', error, flush=True)
            if runtime.get('status') == 'failed' and runtime.get('desiredRevision') == sha:
                if runtime.get('retryable') is True:
                    raise AdminUnavailableError('Native admin startup timed out; previous code was restored')
                raise RuntimeError('Native admin rejected the new release')
            time.sleep(1)
        raise AdminUnavailableError('Native admin revision health check timed out')

    def start_admin_launcher(self):
        if os.name != 'nt':
            return
        admin = self.root.parent / 'AI-WQS-admin'
        config = read_json(admin / 'config.json', {})
        executable = os.path.join(os.environ.get('SystemRoot', r'C:\Windows'), 'System32', 'schtasks.exe')
        task = 'AI-WQS Server Admin'
        query = subprocess.run([executable, '/Query', '/TN', task, '/XML'], capture_output=True, timeout=10,
                               creationflags=subprocess.CREATE_NO_WINDOW)
        if query.returncode:
            raise RuntimeError('Native admin startup task is missing or inaccessible')
        data = query.stdout
        if data.startswith((b'\xff\xfe', b'\xfe\xff')):
            text = data.decode('utf-16')
        elif data.startswith(b'<\x00'):
            text = data.decode('utf-16-le')
        elif data.startswith(b'\x00<'):
            text = data.decode('utf-16-be')
        else:
            try:
                text = data.decode('utf-8-sig')
            except UnicodeDecodeError:
                # schtasks can emit the Windows ANSI code page through a pipe
                # even when its XML declaration says UTF-16.
                text = data.decode(locale.getencoding())
        ns = {'t': 'http://schemas.microsoft.com/windows/2004/02/mit/task'}
        document = ET.fromstring(text[text.index('<Task'):])
        setting = lambda key: document.findtext('t:Settings/t:' + key, namespaces=ns)
        actions = document.findall('t:Actions/t:Exec', ns)
        expected = str(admin / 'scripts/launcher.py')
        canonical = lambda path: os.path.normcase(os.path.realpath(path))
        command = actions[0].findtext('t:Command', default='', namespaces=ns) if len(actions) == 1 else ''
        arguments = actions[0].findtext('t:Arguments', default='', namespaces=ns).strip().strip('"') if len(actions) == 1 else ''
        if setting('Enabled') == 'false':
            raise RuntimeError('Native admin startup task is disabled; it was not enabled automatically')
        if len(actions) != 1 or setting('MultipleInstancesPolicy') != 'IgnoreNew' \
                or not command or not config.get('pythonw') \
                or canonical(command) != canonical(config['pythonw']) or canonical(arguments) != canonical(expected):
            raise RuntimeError('Native admin task belongs to a different installation or has an unsafe start policy')
        run([executable, '/Run', '/TN', task])
        print('Requested recovery of the existing native admin task.', flush=True)

    def ensure_admin(self, current):
        if self.config.get('adminAutoUpdate') and current.get('sha') and current.get('verification') != 'pending-admin':
            self.verify_admin(current['sha'])

    def backup_admin(self):
        database = self.root.parent / 'AI-WQS-admin/data/admin.sqlite'
        if not database.is_file():
            return
        directory = database.parent / 'backups'
        directory.mkdir(exist_ok=True)
        name = 'admin-' + dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%S%fZ') + '.sqlite'
        with contextlib.closing(sqlite3.connect(database.as_uri() + '?mode=ro', uri=True)) as source:
            with contextlib.closing(sqlite3.connect(directory / name)) as destination:
                source.backup(destination)
        print('Admin database backup:', name, flush=True)

    def complete_activation(self, candidate):
        try:
            self.verify_admin(candidate['sha'])
        except Exception as error:
            old = candidate.get('rollbackState')
            if old and old.get('sha'):
                write_json(self.current_path, old)
                self.start(old['sha'])
            previous_failure = read_json(self.failed_path, {})
            attempts = previous_failure.get('attempts', 1) if previous_failure.get('sha') == candidate['sha'] else 0
            attempts = attempts if type(attempts) is int and 0 <= attempts < MAX_ADMIN_ATTEMPTS else MAX_ADMIN_ATTEMPTS
            write_json(self.failed_path, {'sha': candidate['sha'], 'at': now(), 'phase': 'admin',
                       'retryable': isinstance(error, AdminUnavailableError), 'attempts': attempts + 1,
                       'retryAt': time.time() + min(300, 60 * 2 ** attempts)})
            raise
        candidate.pop('rollbackState', None)
        candidate['verification'] = 'verified'
        write_json(self.current_path, candidate)
        if read_json(self.failed_path, {}).get('sha') == candidate['sha']:
            self.failed_path.unlink(missing_ok=True)

    def activate(self, sha, old):
        timestamp = now()
        candidate = {'sha': sha, 'previous': old.get('sha'), 'updatedAt': timestamp,
                     'lastBackup': timestamp, 'verification': 'pending-admin',
                     'rollbackState': {key: value for key, value in old.items() if key != 'rollbackState'}}
        write_json(self.current_path, candidate)
        if not self.config.get('deferAdminVerification'):
            self.complete_activation(candidate)
        return candidate

    def health(self, sha):
        request = urllib.request.Request(f"http://127.0.0.1:{self.config['port']}/api/status",
                                         headers={"Cache-Control": "no-cache"})
        with LOCAL_HTTP.open(request, timeout=10) as response:
            status = json.load(response)
        expected = sha + ('-models-v1' if self.config.get('modelIntegration') else '')
        if status.get("version") != expected or status.get("mode") != "server":
            raise RuntimeError("Running server version does not match the release")

    def backup(self, sha):
        result = self.compose(sha, ["exec", "-T", "backend", "node", "src/backup.mjs"], capture=True)
        print("Database backup:", result.strip(), flush=True)

    def start(self, sha):
        self.compose(sha, ["up", "--no-build", "--detach", "--wait", "--wait-timeout", "90",
                           "--remove-orphans", "frontend", "backend"])
        self.health(sha)
        # The editor is started separately by update()/control actions, after
        # the release decision: its first image download must never sit
        # between a healthy workbench and activation or the next update.

    def maintain(self, current):
        if not current.get("sha"):
            return
        if current.get('verification') == 'pending-admin':
            self.complete_activation(current)
        self.refresh_bootstrap(current)
        try:
            self.health(current["sha"])
        except Exception:
            self.start(current["sha"])
        previous_backup = dt.datetime.fromisoformat(current.get("lastBackup", current["updatedAt"]))
        if (dt.datetime.now(dt.timezone.utc) - previous_backup).total_seconds() >= 86400:
            self.backup(current["sha"])
            current["lastBackup"] = now()
            write_json(self.current_path, current)

    def refresh_bootstrap(self, current):
        # Upgrade the installed entry only from the verified running release.
        # The next process then uses that release's transport as well as its core.
        if current.get('verification') != 'verified' or not self.native_release(current['sha']):
            return
        release = self.release(current['sha'])
        entries = [(release / 'ops/windows/updater-bootstrap.py', self.root / 'update-windows.py'),
                   (release / 'admin/scripts/launcher.py', self.root.parent / 'AI-WQS-admin/scripts/launcher.py')]
        for source, target in entries:
            if not source.is_file() or not target.is_file() or source.read_bytes() == target.read_bytes():
                continue
            with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as stream:
                stream.write(source.read_bytes())
                temporary = Path(stream.name)
            try:
                os.replace(temporary, target)
            finally:
                temporary.unlink(missing_ok=True)
            print('Installed entry refreshed from verified release:', source.name, current['sha'], flush=True)

    def admin_retry(self, failure, current):
        if not current.get('sha') or failure.get('phase') != 'admin' or failure.get('retryable') is False:
            return False
        attempts = failure.get('attempts', 1)
        if type(attempts) is not int or not 0 <= attempts < MAX_ADMIN_ATTEMPTS:
            return False
        runtime = read_json(self.root.parent / 'AI-WQS-admin/data/runtime.json', {})
        if runtime.get('status') == 'failed' and runtime.get('desiredRevision') == failure['sha'] and runtime.get('retryable') is not True:
            return False
        # A retry is only considered after the current admin actually recovers.
        self.ensure_admin(current)
        retry_at = failure.get('retryAt', 0)
        if type(retry_at) not in (int, float) or not math.isfinite(retry_at) or retry_at > time.time() + 3600:
            return False
        if retry_at > time.time():
            return {'status': 'waiting-admin', 'retryAt': retry_at, 'candidateSha': failure['sha'], 'attempts': attempts}
        print('Retrying transient admin activation after recovery, attempt', attempts + 1, flush=True)
        return True

    def prepare_release(self, sha):
        target = self.release(sha)
        if target.exists():
            self.validate_release(target)
            return
        target.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=target.parent) as temporary:
            directory = Path(temporary)
            archive = directory / "source.zip"
            self.download(f"https://codeload.github.com/{self.config['repository']}/zip/{sha}", archive)
            unpacked = directory / "unpacked"
            with zipfile.ZipFile(archive) as source:
                entries = source.infolist()
                if len(entries) > 5000 or sum(entry.file_size for entry in entries) > 50_000_000:
                    raise ValueError("Unexpectedly large source archive")
                for entry in entries:
                    parts = PurePosixPath(entry.filename).parts
                    if not parts or ".." in parts or "\\" in entry.filename or ":" in entry.filename or entry.filename.startswith("/"):
                        raise ValueError("Unsafe source archive path")
                    if (entry.external_attr >> 16) & 0o170000 == 0o120000:
                        raise ValueError("Source archive contains a symlink")
                source.extractall(unpacked)
            children = list(unpacked.iterdir())
            if len(children) != 1 or not children[0].is_dir():
                raise ValueError("Unexpected source archive structure")
            self.validate_release(children[0])
            os.replace(children[0], target)

    @staticmethod
    def validate_release(directory):
        required = ["compose.yaml", "Dockerfile", "src/server.js", "src/backup.mjs"]
        marker = read_json(directory / 'ops/windows/release.json')
        if marker is not None:
            if marker != {"schemaVersion": 1, "nativeAdmin": True, "modelBridge": True}:
                raise ValueError('Unsupported Windows release manifest')
            required.extend(['admin/src/server.js', 'admin/public/index.html', 'admin/scripts/control.py',
                             'admin/scripts/secret_store.py', 'admin/scripts/launcher.py', 'ops/windows/update-windows.py',
                             'ops/windows/compose.models.yaml', 'compose.office.yaml'])
        for name in required:
            if not (directory / name).is_file():
                raise ValueError(f"Missing release file: {name}")

    def update(self):
        current = read_json(self.current_path, {})
        if current.get('verification') == 'pending-admin' and self.config.get('deferAdminVerification'):
            # This CLI is a job of the old admin. Its launcher waits for that
            # job to finish before restarting, so it cannot verify its parent.
            # Let the independent scheduled updater complete the activation.
            return {'status': 'waiting-admin', 'currentSha': current.get('sha'),
                    'candidateSha': current.get('sha'), 'retryAt': time.time() + 5}
        # The independent admin must recover even while Docker is unavailable.
        self.ensure_admin(current)
        self.docker(["info", "--format", "{{.ID}}"], capture=True)
        self.maintain(current)
        branch = urllib.parse.quote(self.config["branch"], safe="/")
        sha = self.github(f"git/ref/heads/{branch}")["object"]["sha"]
        self.release(sha)
        failure = read_json(self.failed_path, {})
        if failure.get('sha') == sha:
            retry = self.admin_retry(failure, current)
            if isinstance(retry, dict):
                return {**retry, 'currentSha': current.get('sha')}
            if retry is not True:
                print('Release previously failed or was rolled back; waiting for a new commit.')
                reason = 'admin-retries-exhausted' if failure.get('phase') == 'admin' and failure.get('retryable') is True \
                    and type(failure.get('attempts')) is int and failure['attempts'] >= MAX_ADMIN_ATTEMPTS else 'rejected'
                return {'status': 'blocked', 'candidateSha': sha, 'currentSha': current.get('sha'), 'reason': reason}
        if current.get("sha") == sha:
            print("Already current:", sha)
            # No update is pending, so the bounded editor start may use the
            # lock now; it also covers the first run of a newly deployed
            # updater, which the previous release started without the editor.
            self.ensure_office(sha)
            return {'status': 'current', 'currentSha': sha}
        # During CI, a check needs only one API call. Confirm ancestry before
        # building once the configured branch's push CI passes.
        query = urllib.parse.urlencode({"head_sha": sha, "branch": self.config["branch"],
                                       "event": "push", "per_page": 30})
        ci = push_ci_status(self.github(f"actions/runs?{query}"), sha, self.config["branch"])
        if ci != "passed":
            print("Push CI did not pass:" if ci == "ci-failed" else "Waiting for successful push CI:", sha)
            return {'status': ci, 'candidateSha': sha, 'currentSha': current.get('sha')}
        if current.get("sha"):
            comparison = self.github(f"compare/{current['sha']}...{sha}")
            if comparison.get("status") != "ahead":
                raise RuntimeError("Branch was rewound or diverged; keeping the running version")
        self.prepare_release(sha)
        self.compose(sha, ["config", "--quiet"])
        self.compose(sha, ["build"])
        if current.get("sha"):
            self.backup(current["sha"])
            self.backup_admin()
        try:
            self.start(sha)
        except Exception:
            write_json(self.failed_path, {"sha": sha, "at": now()})
            if current.get("sha"):
                print("New release failed; restoring:", current["sha"])
                self.start(current["sha"])
            raise
        candidate = self.activate(sha, current)
        if candidate['verification'] == 'verified':
            self.failed_path.unlink(missing_ok=True)
        print('Deployed:' if candidate['verification'] == 'verified' else 'Containers ready; admin verification queued:', sha, flush=True)
        # Only after activation: a slow editor download can delay the next
        # check by at most its bounded timeout, never this deployment.
        self.ensure_office(sha)
        return {'status': 'updated', 'currentSha': sha}

    def rollback(self):
        current = read_json(self.current_path, {})
        if not current.get("previous"):
            raise RuntimeError("No previous verified release is available")
        self.backup(current["sha"])
        self.backup_admin()
        self.start(current["previous"])
        self.activate(current['previous'], current)
        self.ensure_office(current['previous'])
        write_json(self.failed_path, {"sha": current["sha"], "at": now()})
        print("Rolled back to:", current["previous"])


def main():
    parser = argparse.ArgumentParser(description="QIAOZORA Windows local deployment")
    parser.add_argument("command", choices=("update", "backup", "rollback", "status"))
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parent)
    arguments = parser.parse_args()
    deployment = Deployment(arguments.root)
    if arguments.command == "status":
        print(json.dumps({"configuration": deployment.config,
                          "deployment": read_json(deployment.current_path)}, ensure_ascii=False, indent=2))
        return 0
    log_path = deployment.root / "update.log"
    if log_path.exists() and log_path.stat().st_size > 2_000_000:
        os.replace(log_path, deployment.root / "update.previous.log")
    with log_path.open("a", encoding="utf-8", buffering=1) as log:
        with contextlib.redirect_stdout(log), contextlib.redirect_stderr(log):
            print("\n" + now(), arguments.command, flush=True)
            try:
                with deployment_lock(deployment.root / "update.lock"):
                    if arguments.command == "update":
                        deployment.update()
                    elif arguments.command == "rollback":
                        deployment.rollback()
                    else:
                        current = read_json(deployment.current_path, {})
                        if not current.get("sha"):
                            raise RuntimeError("No deployed release")
                        deployment.backup(current["sha"])
                        current["lastBackup"] = now()
                        write_json(deployment.current_path, current)
                return 0
            except BlockingIOError:
                print("Another deployment is running; skipped.")
                return 0
            except Exception as error:
                print("Operation failed:", error, flush=True)
                return 1


if __name__ == "__main__":
    sys.exit(main())
