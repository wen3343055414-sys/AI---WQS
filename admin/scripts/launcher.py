"""Follow the verified release, retaining local configuration and DPAPI data."""
import contextlib
import datetime as dt
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
import traceback
import urllib.request

LOCAL_HTTP = urllib.request.build_opener(urllib.request.ProxyHandler({}))
STARTUP_TIMEOUT = 60


class AdminStartupTimeout(RuntimeError):
    pass


def read_json(file, default=None):
    return json.loads(file.read_text(encoding='utf-8-sig')) if file.exists() else default


def write_json(file, value):
    file.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=file.parent, delete=False) as stream:
        json.dump(value, stream, ensure_ascii=False, indent=2)
        temporary = stream.name
    try:
        for attempt in range(5):
            try:
                os.replace(temporary, file)
                return
            except PermissionError:
                if attempt == 4:
                    raise
                time.sleep(.1 * (attempt + 1))
    finally:
        Path(temporary).unlink(missing_ok=True)


def record_state(file, value, output):
    # A transient Windows reader lock must not kill a healthy admin process.
    try:
        write_json(file, value)
    except OSError:
        print('Could not record admin runtime status; retaining the running process.', file=output, flush=True)
        traceback.print_exc(file=output)


def target(home, config):
    deployment = (home / config.get('deploymentRoot', '../AI-WQS-local')).resolve()
    sha = read_json(deployment / 'current.json', {}).get('sha')
    if not re.fullmatch('[0-9a-f]{40}', sha or ''):
        raise ValueError('Invalid deployed revision; admin code was not switched')
    release = deployment / 'releases' / sha
    marker = read_json(release / 'ops/windows/release.json')
    if marker is None:
        return home, sha
    if marker.get('schemaVersion') != 1 or marker.get('nativeAdmin') is not True:
        raise ValueError('Unsupported native admin release manifest')
    code = (release / 'admin').resolve()
    if not code.is_relative_to(release.resolve()) or not all((code / name).is_file() for name in ('src/server.js', 'public/index.html', 'scripts/control.py', 'scripts/secret_store.py')):
        raise ValueError('Incomplete native admin release')
    return code, sha


def health(config, revision):
    try:
        with LOCAL_HTTP.open(f"http://127.0.0.1:{config['port']}/api/health", timeout=2) as response:
            data = json.load(response)
        return data.get('status') == 'ok' and data.get('revision') == revision and not data.get('draining')
    except Exception:
        return False


def internal(home, config, drain=False):
    token = (home / 'data/model-bridge-token').read_text(encoding='utf-8').strip()
    request = urllib.request.Request(
        f"http://127.0.0.1:{config['port']}/internal/model/" + ('drain' if drain else 'runtime'),
        method='POST' if drain else 'GET', headers={'X-Model-Bridge': token}, data=b'' if drain else None)
    with LOCAL_HTTP.open(request, timeout=3) as response:
        return json.load(response)


def stop(child):
    if child and child.poll() is None:
        # Windows terminate() skips Node shutdown handlers. Stop this owned tree
        # so its optional cloudflared visitor process cannot survive an update.
        if os.name == 'nt':
            subprocess.run(['taskkill.exe', '/PID', str(child.pid), '/T', '/F'],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                           creationflags=subprocess.CREATE_NO_WINDOW)
        else:
            child.terminate()
        try:
            child.wait(timeout=8)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait(timeout=5)


def start(home, config, selected, output):
    code, revision = selected
    child = subprocess.Popen([config['node'], str(code / 'src/server.js')], cwd=code,
                             env={**os.environ, 'AI_WQS_ADMIN_HOME': str(home), 'APP_VERSION': revision},
                             stdout=output, stderr=output,
                             creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0)
    deadline = time.monotonic() + STARTUP_TIMEOUT
    while child.poll() is None and time.monotonic() < deadline:
        if health(config, revision):
            return child
        time.sleep(.3)
    code = child.poll()
    stop(child)
    reason = 'startup health check timed out' if code is None else 'process exited with code ' + str(code)
    error = AdminStartupTimeout if code is None else RuntimeError
    raise error('Native admin ' + reason)


def supervise(home, config, output):
    state = home / 'data/runtime.json'
    selected, child, failed = target(home, config), None, None
    try:
        child = start(home, config, selected, output)
        record_state(state, {'revision': selected[1], 'status': 'ready', 'pid': child.pid}, output)
        while True:
            time.sleep(2)
            if child.poll() is not None:
                raise RuntimeError('Native admin exited with code ' + str(child.returncode))
            try:
                wanted = target(home, config)
            except (OSError, ValueError):
                record_state(state, {'revision': selected[1], 'status': 'failed', 'message': 'Invalid release; retained running admin.', 'pid': child.pid}, output)
                continue
            if wanted == selected or wanted == failed:
                continue
            # Finish the update job before draining writes and model calls.
            try:
                active = internal(home, config)
                if active.get('activeJobs') or active.get('activeCalls'):
                    continue
                active = internal(home, config, drain=True)
            except (OSError, ValueError):
                continue
            if not active.get('draining') or active.get('activeJobs') or active.get('activeCalls'):
                continue
            previous = selected
            stop(child)
            try:
                child = start(home, config, wanted, output)
                selected = wanted
                failed = None
                record_state(state, {'revision': selected[1], 'status': 'ready', 'pid': child.pid}, output)
            except Exception as error:
                traceback.print_exc(file=output)
                child = start(home, config, previous, output)
                failed = wanted
                record_state(state, {'revision': previous[1], 'desiredRevision': wanted[1], 'status': 'failed',
                                   'message': 'New admin failed health checks; restored previous code.', 'pid': child.pid,
                                   'retryable': isinstance(error, AdminStartupTimeout)}, output)
    finally:
        stop(child)


def main():
    home = Path(os.environ.get('AI_WQS_ADMIN_HOME', Path(__file__).resolve().parents[1])).resolve()
    log = home / 'server.log'
    failures = 0
    while True:
        if log.exists() and log.stat().st_size > 5_000_000:
            try:
                os.replace(log, home / 'server.log.1')
            except OSError:
                pass
        began = time.monotonic()
        with log.open('a', encoding='utf-8', buffering=1) as output, \
                contextlib.redirect_stdout(output), contextlib.redirect_stderr(output):
            try:
                config = read_json(home / 'config.json')
                supervise(home, config, output)
                raise RuntimeError('Admin supervisor returned unexpectedly')
            except Exception:
                traceback.print_exc(file=output)
                failures = 1 if time.monotonic() - began >= 60 else min(failures + 1, 5)
                delay = min(30, 2 ** failures)
                print(dt.datetime.now(dt.timezone.utc).isoformat(), 'Admin supervisor will restart in', delay, 'seconds.', flush=True)
                record_state(home / 'data/runtime.json', {'status': 'retrying', 'message': 'Admin process stopped; automatic recovery is scheduled.',
                             'retryAt': time.time() + delay}, output)
        # Task Scheduler is a fallback, not the only recovery mechanism.
        # KeyboardInterrupt/SystemExit are intentionally not swallowed.
        time.sleep(delay)


if __name__ == '__main__':
    main()
