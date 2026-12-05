import importlib.util
import io
from contextlib import closing
import json
import os
from pathlib import Path
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock
import urllib.request

spec = importlib.util.spec_from_file_location('admin_launcher', Path(__file__).parents[1] / 'admin/scripts/launcher.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
A = 'a' * 40
B, C = 'b' * 40, 'c' * 40
SOURCE = Path(__file__).parents[1]


class LauncherTests(unittest.TestCase):
    def test_windows_stop_targets_only_the_owned_process_tree(self):
        child = mock.Mock(pid=456)
        child.poll.return_value = None
        with mock.patch.object(module.os, 'name', 'nt'), mock.patch.object(module.subprocess, 'run') as run, \
                mock.patch.object(module.subprocess, 'CREATE_NO_WINDOW', 0x08000000, create=True):
            module.stop(child)
        self.assertEqual(run.call_args.args[0], ['taskkill.exe', '/PID', '456', '/T', '/F'])
        self.assertEqual(run.call_args.kwargs['creationflags'], 0x08000000)
        child.terminate.assert_not_called()
        child.wait.assert_called_once_with(timeout=8)

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name).resolve()
        self.home = self.root / 'AI-WQS-admin'
        self.home.mkdir()
        self.deployment = self.root / 'AI-WQS-local'
        self.deployment.mkdir()
        module.write_json(self.deployment / 'current.json', {'sha': A})

    def tearDown(self):
        self.temp.cleanup()

    def test_legacy_release_preserves_installed_admin_and_data(self):
        self.assertEqual(module.target(self.home, {}), (self.home, A))

    def test_selects_only_the_immutable_accepted_release(self):
        release = self.deployment / 'releases' / A
        module.write_json(release / 'ops/windows/release.json', {'schemaVersion': 1, 'nativeAdmin': True, 'modelBridge': True})
        for name in ('src/server.js', 'public/index.html', 'scripts/control.py', 'scripts/secret_store.py'):
            file = release / 'admin' / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text('fixture', encoding='utf-8')
        self.assertEqual(module.target(self.home, {}), (release / 'admin', A))
        self.assertFalse((release / 'admin/data').exists())

    def test_incomplete_new_release_does_not_select_partial_code(self):
        module.write_json(self.deployment / 'releases' / A / 'ops/windows/release.json', {'schemaVersion': 1, 'nativeAdmin': True})
        with self.assertRaisesRegex(ValueError, 'Incomplete'):
            module.target(self.home, {})

    def test_untrusted_path_is_not_a_revision(self):
        module.write_json(self.deployment / 'current.json', {'sha': '../../outside'})
        with self.assertRaisesRegex(ValueError, 'Invalid deployed revision'):
            module.target(self.home, {})

    def test_supervisor_keeps_recovering_after_scheduler_restart_budget_is_exhausted(self):
        module.write_json(self.home / 'config.json', {'node': 'fixture-node', 'port': 3100})
        failures = [RuntimeError('fixture startup failure') for _ in range(6)] + [KeyboardInterrupt()]
        with mock.patch.dict(os.environ, {'AI_WQS_ADMIN_HOME': str(self.home)}), \
                mock.patch.object(module, 'supervise', side_effect=failures) as supervise, \
                mock.patch.object(module.time, 'sleep') as sleep:
            with self.assertRaises(KeyboardInterrupt):
                module.main()
        self.assertEqual(supervise.call_count, 7)
        self.assertEqual([call.args[0] for call in sleep.call_args_list], [2, 4, 8, 16, 30, 30])
        self.assertEqual(module.read_json(self.home / 'data/runtime.json')['status'], 'retrying')
        self.assertIn('fixture startup failure', (self.home / 'server.log').read_text(encoding='utf-8'))

    def test_windows_metadata_reader_lock_does_not_kill_the_running_child(self):
        file = self.home / 'data/runtime.json'
        module.write_json(file, {'status': 'ready', 'pid': 123})
        replace = module.os.replace
        with mock.patch.object(module.os, 'replace', side_effect=[PermissionError('reader lock'), None]) as attempt, \
                mock.patch.object(module.time, 'sleep'):
            # Keep the final replace real so the state is actually persisted.
            def do_replace(source, target):
                if do_replace.first:
                    do_replace.first = False
                    raise PermissionError('reader lock')
                return replace(source, target)
            do_replace.first = True
            attempt.side_effect = do_replace
            module.write_json(file, {'status': 'ready', 'pid': 456})
        self.assertEqual(module.read_json(file)['pid'], 456)
        output = io.StringIO()
        with mock.patch.object(module, 'write_json', side_effect=PermissionError('persistent reader lock')):
            module.record_state(file, {'status': 'ready', 'pid': 789}, output)
        self.assertIn('retaining the running process', output.getvalue())
        self.assertEqual(module.read_json(file)['pid'], 456)

    def test_loopback_health_and_internal_auth_never_use_the_global_proxy_opener(self):
        response = mock.MagicMock()
        response.__enter__.return_value.read.return_value = json.dumps({'status': 'ok', 'revision': A}).encode()
        token = self.home / 'data/model-bridge-token'
        token.parent.mkdir(parents=True)
        token.write_text('fixture-only-bridge-token')
        with mock.patch.object(module.urllib.request, 'urlopen', side_effect=AssertionError('proxy opener used')), \
                mock.patch.object(module.LOCAL_HTTP, 'open', return_value=response) as local:
            self.assertTrue(module.health({'port': 3100}, A))
            module.internal(self.home, {'port': 3100})
        request = local.call_args.args[0]
        self.assertEqual(request.full_url, 'http://127.0.0.1:3100/internal/model/runtime')
        self.assertEqual(request.get_header('X-model-bridge'), 'fixture-only-bridge-token')

    def test_running_admin_switches_source_preserves_login_and_recovers_failed_code(self):
        node = os.environ.get('AI_WQS_TEST_NODE') or shutil.which('node')
        self.assertTrue(node, 'Node.js 24 is required for the native launcher integration test')
        with socket.socket() as probe:
            probe.bind(('127.0.0.1', 0))
            port = probe.getsockname()[1]
        config = {'port': port, 'node': node, 'deploymentRoot': '../AI-WQS-local'}
        module.write_json(self.home / 'config.json', config)

        (self.home / 'scripts').mkdir()
        shutil.copy2(SOURCE / 'admin/scripts/launcher.py', self.home / 'scripts/launcher.py')
        for revision in (A, B, C):
            release = self.deployment / 'releases' / revision
            for name in ('admin', 'qiaozora-frontend', 'qiaozora-backend'):
                shutil.copytree(SOURCE / name, release / name, ignore=shutil.ignore_patterns(
                    '__pycache__', 'data', 'dist', 'dist-admin', 'tests', '.env', 'config.json', 'node_modules'))
            shutil.copy2(SOURCE / 'package.json', release / 'package.json')
            (release / 'scripts').mkdir()
            shutil.copy2(SOURCE / 'scripts/processes.mjs', release / 'scripts/processes.mjs')
            module.write_json(release / 'ops/windows/release.json', {'schemaVersion': 1, 'nativeAdmin': True, 'modelBridge': True})
        good = self.deployment / 'releases' / B / 'admin'
        with (good.parent / 'qiaozora-frontend/admin/index.html').open('a', encoding='utf-8') as stream:
            stream.write('<!-- native-release-fixture -->')
        (self.deployment / 'releases' / C / 'admin/src/server.js').write_text('process.exit(12);', encoding='utf-8')
        child = subprocess.Popen([sys.executable, str(self.home / 'scripts/launcher.py')],
                                 env={**os.environ, 'AI_WQS_ADMIN_HOME': str(self.home)},
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        base = f'http://127.0.0.1:{port}'

        def wait_for(predicate, message):
            deadline = time.monotonic() + 20
            while time.monotonic() < deadline:
                if predicate():
                    return
                time.sleep(.15)
            self.fail(message)

        def session(cookie):
            request = urllib.request.Request(base + '/api/session', headers={'Cookie': cookie})
            with urllib.request.urlopen(request, timeout=2) as response:
                return json.load(response)

        try:
            wait_for(lambda: module.health(config, A), 'Initial installed admin did not start')
            request = urllib.request.Request(base + '/api/setup', method='POST',
                       headers={'Content-Type': 'application/json', 'Origin': base},
                       data=json.dumps({'password': 'fixture-launcher-password'}).encode())
            with urllib.request.urlopen(request, timeout=5) as response:
                self.assertEqual(response.status, 200)
                cookie = response.headers['Set-Cookie'].split(';')[0]
            # Kill the owned Node process while its Python supervisor stays up.
            # Recovery must preserve the existing login and data directory.
            wait_for(lambda: module.read_json(self.home / 'data/runtime.json', {}).get('pid'), 'Runtime PID was not recorded')
            crashed_pid = module.read_json(self.home / 'data/runtime.json')['pid']
            if os.name == 'nt':
                subprocess.run(['taskkill.exe', '/PID', str(crashed_pid), '/F'], check=True,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            else:
                os.kill(crashed_pid, 9)
            wait_for(lambda: module.read_json(self.home / 'data/runtime.json', {}).get('pid', crashed_pid) != crashed_pid
                     and module.health(config, A), 'Supervisor did not recover the crashed admin')
            self.assertIsNone(child.poll(), 'Launcher exited instead of recovering its Node process')
            self.assertTrue(session(cookie)['authenticated'])
            database = self.home / 'data/admin.sqlite'
            with closing(sqlite3.connect(database)) as connection:
                connection.execute("INSERT INTO jobs VALUES ('fixture-update','update','running','2026-01-01T00:00:00Z',NULL,'fixture','')")
                connection.commit()
            token = (self.home / 'data/model-bridge-token').read_bytes()
            module.write_json(self.deployment / 'current.json', {'sha': B})
            time.sleep(2.5)
            self.assertTrue(module.health(config, A), 'Launcher interrupted an active admin update job')
            with closing(sqlite3.connect(database)) as connection:
                connection.execute("UPDATE jobs SET status='success' WHERE id='fixture-update'")
                connection.commit()
            wait_for(lambda: module.health(config, B), 'Accepted native source was not activated')
            self.assertTrue(session(cookie)['authenticated'])
            self.assertEqual((self.home / 'data/model-bridge-token').read_bytes(), token)
            self.assertEqual(module.read_json(self.home / 'config.json'), config)
            self.assertFalse((good / 'data').exists())
            with urllib.request.urlopen(base, timeout=2) as response:
                self.assertIn(b'native-release-fixture', response.read())

            module.write_json(self.deployment / 'current.json', {'sha': C})
            wait_for(lambda: module.read_json(self.home / 'data/runtime.json', {}).get('desiredRevision') == C,
                     'Bad native source was not rejected')
            self.assertTrue(module.health(config, B), 'Previous admin did not recover')
            self.assertTrue(session(cookie)['authenticated'])
        finally:
            state = module.read_json(self.home / 'data/runtime.json', {})
            child.terminate()
            child.wait(timeout=10)
            # Windows terminating a Python launcher does not signal its Node child.
            if state.get('pid'):
                if os.name == 'nt':
                    subprocess.run(['taskkill.exe', '/PID', str(state['pid']), '/F'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                else:
                    try:
                        os.kill(state['pid'], 15)
                    except ProcessLookupError:
                        pass


if __name__ == '__main__':
    unittest.main()
