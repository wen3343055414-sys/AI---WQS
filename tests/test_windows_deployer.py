import datetime as dt
import importlib.util
import json
import os
import sys
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, MagicMock, patch
import zipfile


SCRIPT = Path(__file__).parents[1] / "ops/windows/update-windows.py"
spec = importlib.util.spec_from_file_location("windows_deployer", SCRIPT)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
A, B = "a" * 40, "b" * 40


def successful(sha):
    return {"workflow_runs": [{"head_sha": sha, "head_branch": "development", "event": "push", "path": ".github/workflows/ci.yml",
                               "status": "completed", "conclusion": "success"}]}


class WindowsDeploymentTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.root = (Path(self.temporary.name) / 'AI-WQS-local').resolve()
        module.write_json(self.root / "config.json", {"repository": "example/workbench", "branch": "development"})
        self.deployment = module.Deployment(self.root)
        self.deployment.docker = Mock()
        self.deployment.maintain = Mock()
        self.deployment.prepare_release = Mock()
        self.deployment.compose = Mock()
        self.deployment.backup = Mock()
        self.deployment.start = Mock()
        self.deployment.backup_admin = Mock()

    def tearDown(self):
        self.temporary.cleanup()

    def current(self):
        value = {"sha": A, "previous": None, "updatedAt": module.now(), "lastBackup": module.now()}
        module.write_json(self.deployment.current_path, value)
        return value

    def test_only_exact_successful_push_ci_is_accepted(self):
        self.assertEqual(module.push_ci_status(successful(A), A, "development"), "passed")
        for change in ({"head_sha": B}, {"head_branch": "feature"}, {"event": "pull_request"},
                       {"status": "in_progress"}, {"path": ".github/workflows/deploy-pages.yml"}):
            run = successful(A)["workflow_runs"][0] | change
            self.assertEqual(module.push_ci_status({"workflow_runs": [run]}, A, "development"), "waiting-ci")

    def test_ci_failure_never_builds_or_replaces_current(self):
        original = self.current()
        failed = successful(B)["workflow_runs"][0] | {"conclusion": "failure"}
        self.deployment.github = Mock(side_effect=[{"object": {"sha": B}}, {"workflow_runs": [failed]}])
        self.assertEqual(self.deployment.update(), {'status': 'ci-failed', 'candidateSha': B, 'currentSha': A})
        self.deployment.compose.assert_not_called()
        self.deployment.start.assert_not_called()
        self.assertEqual(module.read_json(self.deployment.current_path), original)

    def test_branch_rewind_never_replaces_running_release(self):
        self.current()
        self.deployment.github = Mock(side_effect=[{"object": {"sha": B}}, successful(B), {"status": "diverged"}])
        with self.assertRaisesRegex(RuntimeError, "rewound or diverged"):
            self.deployment.update()
        self.deployment.compose.assert_not_called()
        self.deployment.start.assert_not_called()

    def test_failed_start_restores_previous_release_and_blocks_retry(self):
        original = self.current()
        self.deployment.github = Mock(side_effect=[{"object": {"sha": B}}, successful(B), {"status": "ahead"}])
        self.deployment.start.side_effect = [RuntimeError("unhealthy"), None]
        with self.assertRaisesRegex(RuntimeError, "unhealthy"):
            self.deployment.update()
        self.assertEqual([call.args[0] for call in self.deployment.start.call_args_list], [B, A])
        self.deployment.backup.assert_called_once_with(A)
        self.assertEqual(module.read_json(self.deployment.current_path), original)
        self.assertEqual(module.read_json(self.deployment.failed_path)["sha"], B)
        self.deployment.start.reset_mock()
        self.deployment.github = Mock(return_value={"object": {"sha": B}})
        self.assertEqual(self.deployment.update()['status'], 'blocked')
        self.deployment.start.assert_not_called()

    def test_success_records_version_only_after_health_checked_start(self):
        self.current()
        self.deployment.github = Mock(side_effect=[{"object": {"sha": B}}, successful(B), {"status": "ahead"}])
        self.deployment.start.side_effect = lambda sha: self.assertEqual(module.read_json(self.deployment.current_path)["sha"], A)
        self.assertEqual(self.deployment.update(), {'status': 'updated', 'currentSha': B})
        state = module.read_json(self.deployment.current_path)
        self.assertEqual((state["sha"], state["previous"]), (B, A))

    def test_daily_backup_runs_even_without_a_new_release(self):
        old = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=2)).isoformat()
        current = {"sha": A, "updatedAt": old, "lastBackup": old}
        self.deployment.health = Mock()
        module.Deployment.maintain(self.deployment, current)
        self.deployment.backup.assert_called_once_with(A)
        self.assertNotEqual(module.read_json(self.deployment.current_path)["lastBackup"], old)

    def test_admin_recovery_is_attempted_even_when_docker_is_unavailable(self):
        current = self.current()
        self.deployment.ensure_admin = Mock()
        self.deployment.docker.side_effect = RuntimeError('engine unavailable')
        with self.assertRaisesRegex(RuntimeError, 'engine unavailable'):
            self.deployment.update()
        self.deployment.ensure_admin.assert_called_once_with(current)

    def test_admin_recheck_finishes_its_job_instead_of_waiting_for_its_own_parent_restart(self):
        pending = self.current() | {'verification': 'pending-admin'}
        module.write_json(self.deployment.current_path, pending)
        self.deployment.config['deferAdminVerification'] = True
        self.deployment.ensure_admin = Mock()
        result = self.deployment.update()
        self.assertEqual(result['status'], 'waiting-admin')
        self.deployment.ensure_admin.assert_not_called()
        self.deployment.maintain.assert_not_called()
        self.deployment.docker.assert_not_called()
        self.assertEqual(module.read_json(self.deployment.current_path), pending)

    def test_transient_admin_failure_waits_then_rechecks_ci_and_deploys_after_recovery(self):
        current = self.current()
        failure = {'sha': B, 'phase': 'admin', 'retryable': True, 'attempts': 1, 'retryAt': 2000}
        module.write_json(self.deployment.failed_path, failure)
        self.deployment.ensure_admin = Mock()
        self.deployment.github = Mock(return_value={'object': {'sha': B}})
        with patch.object(module.time, 'time', return_value=1000):
            result = self.deployment.update()
        self.assertEqual(result['status'], 'waiting-admin')
        self.assertEqual(result['retryAt'], 2000)
        self.deployment.start.assert_not_called()
        self.deployment.backup.assert_not_called()
        self.assertEqual(module.read_json(self.deployment.current_path), current)
        self.deployment.github = Mock(side_effect=[{'object': {'sha': B}}, successful(B), {'status': 'ahead'}])
        with patch.object(module.time, 'time', return_value=2001):
            self.assertEqual(self.deployment.update()['status'], 'updated')
        self.deployment.start.assert_called_once_with(B)
        self.deployment.backup.assert_called_once_with(A)
        self.assertFalse(self.deployment.failed_path.exists())

    def test_transient_retry_cannot_bypass_failed_ci(self):
        self.current()
        module.write_json(self.deployment.failed_path, {'sha': B, 'phase': 'admin', 'retryable': True, 'attempts': 1})
        failure = successful(B)['workflow_runs'][0] | {'conclusion': 'failure'}
        self.deployment.github = Mock(side_effect=[{'object': {'sha': B}}, {'workflow_runs': [failure]}])
        self.assertEqual(self.deployment.update()['status'], 'ci-failed')
        self.deployment.start.assert_not_called()

    def test_deferred_admin_activation_preserves_the_retry_budget_until_health_verified(self):
        self.current()
        self.deployment.config['deferAdminVerification'] = True
        module.write_json(self.deployment.failed_path, {'sha': B, 'phase': 'admin', 'retryable': True, 'attempts': 1})
        self.deployment.github = Mock(side_effect=[{'object': {'sha': B}}, successful(B), {'status': 'ahead'}])
        self.deployment.update()
        self.assertEqual(module.read_json(self.deployment.failed_path)['attempts'], 1)
        pending = module.read_json(self.deployment.current_path)
        self.deployment.verify_admin = Mock(side_effect=module.AdminUnavailableError('timeout'))
        with self.assertRaises(module.AdminUnavailableError):
            self.deployment.complete_activation(pending)
        self.assertEqual(module.read_json(self.deployment.failed_path)['attempts'], 2)

    def test_runtime_metadata_read_failure_does_not_override_a_healthy_revision(self):
        self.deployment.config['adminAutoUpdate'] = True
        response = MagicMock()
        response.__enter__.return_value.read.return_value = json.dumps({'status': 'ok', 'revision': A}).encode()
        with patch.object(module, 'read_json', side_effect=PermissionError('temporary reader lock')), \
                patch.object(module.LOCAL_HTTP, 'open', return_value=response):
            self.deployment.verify_admin(A)

    def test_manual_rollback_rejected_code_and_exhausted_retries_stay_blocked(self):
        self.current()
        for change in ({}, {'phase': 'admin', 'retryable': False}, {'phase': 'admin', 'attempts': 3}):
            with self.subTest(change=change):
                module.write_json(self.deployment.failed_path, {'sha': B, **change})
                self.deployment.github = Mock(return_value={'object': {'sha': B}})
                self.assertEqual(self.deployment.update()['status'], 'blocked')
        self.deployment.start.assert_not_called()

    def test_admin_timeout_records_a_bounded_retry_but_code_rejection_does_not(self):
        original = self.current()
        for error, expected in ((module.AdminUnavailableError('timeout'), True), (RuntimeError('rejected'), False)):
            self.deployment.verify_admin = Mock(side_effect=error)
            with self.assertRaises(RuntimeError):
                self.deployment.activate(B, original)
            failed = module.read_json(self.deployment.failed_path)
            self.assertEqual(failed['retryable'], expected)
            self.assertGreaterEqual(failed['attempts'], 1)
            self.assertGreater(failed['retryAt'], module.time.time())
            self.assertEqual(module.read_json(self.deployment.current_path), original)

    def test_missing_admin_requests_existing_launcher_once_then_verifies_actual_revision(self):
        self.deployment.config['adminAutoUpdate'] = True
        self.deployment.start_admin_launcher = Mock()
        response = MagicMock()
        response.__enter__.return_value.read.return_value = json.dumps({'status': 'ok', 'revision': A}).encode()
        with patch.object(module.LOCAL_HTTP, 'open', side_effect=[OSError('refused'), response]), \
                patch.object(module.time, 'sleep'):
            self.deployment.verify_admin(A)
        self.deployment.start_admin_launcher.assert_called_once_with()

    def test_task_recovery_error_does_not_rollback_an_admin_that_becomes_healthy(self):
        original = self.current()
        self.deployment.config['adminAutoUpdate'] = True
        self.deployment.start_admin_launcher = Mock(side_effect=ValueError('invalid task definition'))
        response = MagicMock()
        response.__enter__.return_value.read.return_value = json.dumps({'status': 'ok', 'revision': B}).encode()
        with patch.object(module.LOCAL_HTTP, 'open', side_effect=[OSError('switching'), OSError('starting'), response]), \
                patch.object(module.time, 'sleep'):
            self.deployment.activate(B, original)
        self.deployment.start_admin_launcher.assert_called_once_with()
        self.deployment.start.assert_not_called()
        self.assertEqual(module.read_json(self.deployment.current_path)['verification'], 'verified')
        self.assertFalse(self.deployment.failed_path.exists())

    def test_only_verified_native_release_refreshes_the_installed_launcher(self):
        module.write_json(self.deployment.release(B) / 'ops/windows/release.json',
                          {'schemaVersion': 1, 'nativeAdmin': True, 'modelBridge': True})
        source = self.deployment.release(B) / 'admin/scripts/launcher.py'
        source.parent.mkdir(parents=True)
        source.write_text('verified launcher')
        installed = self.root.parent / 'AI-WQS-admin/scripts/launcher.py'
        installed.parent.mkdir(parents=True)
        installed.write_text('previous launcher')
        self.deployment.refresh_bootstrap({'sha': B, 'verification': 'pending-admin'})
        self.assertEqual(installed.read_text(), 'previous launcher')
        self.deployment.refresh_bootstrap({'sha': B, 'verification': 'verified'})
        self.assertEqual(installed.read_text(), 'verified launcher')

    def test_task_recovery_only_starts_the_enabled_task_for_this_installation(self):
        admin = self.root.parent / 'AI-WQS-admin'
        module.write_json(admin / 'config.json', {'pythonw': 'fixture-pythonw.exe'})
        template = ('<?xml version="1.0" encoding="UTF-16"?>'
                    '<Task xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">'
                    '<RegistrationInfo><Author>管理员</Author></RegistrationInfo>'
                    '<Settings><Enabled>{enabled}</Enabled><MultipleInstancesPolicy>{policy}</MultipleInstancesPolicy></Settings>'
                    '<Actions><Exec><Command>fixture-pythonw.exe</Command><Arguments>{arguments}</Arguments></Exec></Actions></Task>')
        # Windows runners may use an 8.3 temp path alias for the same install.
        args = '"' + str(Path(self.temporary.name) / 'AI-WQS-admin/scripts/launcher.py') + '"'
        for encoding in ('utf-8-sig', 'utf-16', 'utf-16-le', 'utf-16-be', 'cp936'):
            xml = template.format(enabled='true', policy='IgnoreNew', arguments=args).encode(encoding)
            result = Mock(returncode=0, stdout=xml)
            with patch.object(module.os, 'name', 'nt'), \
                    patch.object(module.subprocess, 'CREATE_NO_WINDOW', 0x08000000, create=True), \
                    patch.object(module.locale, 'getencoding', return_value='cp936'), \
                    patch.object(module.subprocess, 'run', return_value=result), patch.object(module, 'run') as start:
                self.deployment.start_admin_launcher()
            self.assertEqual(start.call_args.args[0][-3:], ['/Run', '/TN', 'AI-WQS Server Admin'])
        for change in ({'enabled': 'false'}, {'policy': 'Parallel'}, {'arguments': 'other-installation.py'}):
            xml = template.format(**({'enabled': 'true', 'policy': 'IgnoreNew', 'arguments': args} | change)).encode()
            with patch.object(module.os, 'name', 'nt'), \
                    patch.object(module.subprocess, 'CREATE_NO_WINDOW', 0, create=True), \
                    patch.object(module.subprocess, 'run', return_value=Mock(returncode=0, stdout=xml)), \
                    patch.object(module, 'run') as start:
                with self.assertRaises(RuntimeError):
                    self.deployment.start_admin_launcher()
                start.assert_not_called()

    def test_installed_entry_updates_only_after_native_release_verification(self):
        release = self.deployment.release(B) / 'ops/windows'
        release.mkdir(parents=True)
        module.write_json(release / 'release.json', {'schemaVersion': 1, 'nativeAdmin': True, 'modelBridge': True})
        source = release / 'updater-bootstrap.py'
        source.write_text('accepted transport', encoding='utf-8')
        entry = self.root / 'update-windows.py'
        entry.write_text('previous installed transport', encoding='utf-8')
        for state in ('pending-admin', None):
            self.deployment.refresh_bootstrap({'sha': B, 'verification': state})
            self.assertEqual(entry.read_text(), 'previous installed transport')
        self.deployment.refresh_bootstrap({'sha': B, 'verification': 'verified'})
        self.assertEqual(entry.read_text(), 'accepted transport')
        self.assertEqual(source.read_text(), 'accepted transport')
        timestamp = entry.stat().st_mtime_ns
        self.deployment.refresh_bootstrap({'sha': B, 'verification': 'verified'})
        self.assertEqual(entry.stat().st_mtime_ns, timestamp)

    def test_legacy_release_leaves_the_installed_entry_unchanged(self):
        entry = self.root / 'update-windows.py'
        entry.write_text('stable installed transport', encoding='utf-8')
        self.deployment.refresh_bootstrap({'sha': A, 'verification': 'verified'})
        self.assertEqual(entry.read_text(), 'stable installed transport')

    def test_archive_traversal_is_rejected_before_extraction(self):
        self.deployment.prepare_release = module.Deployment.prepare_release.__get__(self.deployment)
        def unsafe_archive(url, destination):
            with zipfile.ZipFile(destination, "w") as archive:
                archive.writestr("root/../../escaped.txt", "unsafe")
        self.deployment.download = unsafe_archive
        with self.assertRaisesRegex(ValueError, "Unsafe source archive"):
            self.deployment.prepare_release(A)
        self.assertFalse((self.root / "escaped.txt").exists())
        self.assertFalse(self.deployment.release(A).exists())

    def test_second_process_lock_is_rejected(self):
        with module.deployment_lock(self.root / "test.lock"):
            with self.assertRaises(BlockingIOError):
                with module.deployment_lock(self.root / "test.lock"):
                    self.fail("Concurrent deployment entered the lock")

    def test_native_source_is_used_without_reapplying_the_legacy_patch(self):
        release = self.deployment.release(B)
        (release / 'ops/windows').mkdir(parents=True)
        module.write_json(release / 'ops/windows/release.json', {'schemaVersion': 1, 'nativeAdmin': True, 'modelBridge': True})
        self.deployment.config.update(modelIntegration=True, project='test', port=3000)
        self.deployment.compose = module.Deployment.compose.__get__(self.deployment)
        self.deployment.compose(B, ['config', '--quiet'])
        arguments = self.deployment.docker.call_args.args[0]
        self.assertIn(release / 'ops/windows/compose.models.yaml', arguments)
        self.assertIn(release, arguments)
        self.assertFalse((self.root / 'integrated').exists())

    def office_release(self):
        release = self.deployment.release(B)
        release.mkdir(parents=True, exist_ok=True)
        (release / 'compose.office.yaml').write_text('services: {}\n', encoding='utf-8')
        self.deployment.config.update(project='test', port=3000)
        return release

    def test_office_editor_is_included_by_default_with_generated_secret(self):
        release = self.office_release()
        self.deployment.compose = module.Deployment.compose.__get__(self.deployment)
        with patch.dict('os.environ', {}, clear=True):
            self.deployment.compose(B, ['config', '--quiet'])
            secret = self.deployment.office_secret()
        arguments = self.deployment.docker.call_args.args[0]
        self.assertIn(release / 'compose.office.yaml', arguments)
        self.assertGreaterEqual(len(secret), 32)
        self.assertEqual((self.root / 'office-jwt-secret').read_text(encoding='utf-8').strip(), secret)
        # The generated key is reused across runs and never enters config.json.
        other = module.Deployment(self.root)
        with patch.dict('os.environ', {}, clear=True):
            self.assertEqual(other.office_secret(), secret)
        self.assertNotIn(secret, (self.root / 'config.json').read_text(encoding='utf-8'))

    def test_office_editor_can_be_disabled_in_config(self):
        self.office_release()
        self.deployment.config['officeEditor'] = False
        self.deployment.compose = module.Deployment.compose.__get__(self.deployment)
        self.deployment.compose(B, ['config', '--quiet'])
        arguments = self.deployment.docker.call_args.args[0]
        self.assertNotIn(self.deployment.release(B) / 'compose.office.yaml', arguments)
        self.assertFalse(self.deployment.ensure_office(B))

    def test_docker_environment_carries_office_connection(self):
        self.deployment.config.update(docker='docker', context='default', port=3000)
        with patch.object(module, 'run', return_value='') as run, \
                patch.dict('os.environ', {}, clear=True):
            module.Deployment.docker(self.deployment, ['info'])
        environment = run.call_args.kwargs['env']
        self.assertEqual(environment['QIAOZORA_OFFICE_PORT'], '8880')
        self.assertEqual(environment['QIAOZORA_OFFICE_ORIGIN'], 'http://localhost:8880')
        self.assertGreaterEqual(len(environment['QIAOZORA_OFFICE_JWT_SECRET']), 32)

    def test_office_failure_does_not_roll_back_workbench(self):
        self.office_release()
        self.deployment.health = Mock()
        # start() brings up only the workbench; the editor is ensured
        # separately afterwards so its download cannot block activation.
        module.Deployment.start(self.deployment, B)
        self.assertEqual(self.deployment.compose.call_count, 1)
        self.deployment.office_healthy = Mock(return_value=False)
        self.deployment.compose = Mock(side_effect=RuntimeError('editor image unavailable'))
        self.assertFalse(module.Deployment.ensure_office(self.deployment, B))
        self.assertEqual(module.read_json(self.root / 'office-state.json')['state'], 'failed')

    def test_ensure_office_marks_connected_and_skips_when_healthy(self):
        self.office_release()
        self.deployment.health = Mock()
        self.deployment.office_healthy = Mock(return_value=False)
        self.assertTrue(module.Deployment.ensure_office(self.deployment, B))
        self.deployment.compose.assert_called_once()
        self.assertEqual(module.read_json(self.root / 'office-state.json')['sha'], B)
        self.deployment.office_healthy = Mock(return_value=True)
        self.deployment.compose.reset_mock()
        self.assertTrue(module.Deployment.ensure_office(self.deployment, B))
        self.deployment.compose.assert_not_called()
        self.assertEqual(module.read_json(self.root / 'office-state.json')['state'], 'connected')

    def test_ensure_office_records_starting_then_failed_state(self):
        self.office_release()
        self.deployment.office_healthy = Mock(return_value=False)
        seen = []
        def compose(sha, arguments, timeout=None):
            seen.append(module.read_json(self.root / 'office-state.json')['state'])
            raise RuntimeError('editor image unavailable')
        self.deployment.compose = compose
        self.assertFalse(module.Deployment.ensure_office(self.deployment, B))
        self.assertEqual(seen, ['starting'])
        state = module.read_json(self.root / 'office-state.json')
        self.assertEqual(state['state'], 'failed')
        self.assertIn('editor image unavailable', state['error'])

    def test_admin_failure_restores_containers_and_the_previous_release_pointer(self):
        original = self.current()
        self.deployment.verify_admin = Mock(side_effect=RuntimeError('admin unhealthy'))
        with self.assertRaisesRegex(RuntimeError, 'admin unhealthy'):
            self.deployment.activate(B, original)
        self.assertEqual(module.read_json(self.deployment.current_path), original)
        self.deployment.start.assert_called_once_with(A)
        self.assertEqual(module.read_json(self.deployment.failed_path)['sha'], B)

    def test_admin_started_update_defers_restart_until_the_job_can_finish(self):
        original = self.current()
        self.deployment.config['deferAdminVerification'] = True
        self.deployment.verify_admin = Mock()
        self.deployment.activate(B, original)
        self.deployment.verify_admin.assert_not_called()
        pending = module.read_json(self.deployment.current_path)
        self.assertEqual(pending['verification'], 'pending-admin')
        self.deployment.complete_activation(pending)
        self.deployment.verify_admin.assert_called_once_with(B)
        complete = module.read_json(self.deployment.current_path)
        self.assertEqual(complete['verification'], 'verified')
        self.assertNotIn('rollbackState', complete)

    def test_unsupported_release_manifest_is_rejected(self):
        manifest = self.deployment.release(B) / 'ops/windows/release.json'
        module.write_json(manifest, {'schemaVersion': 99, 'nativeAdmin': True, 'modelBridge': True})
        with self.assertRaisesRegex(RuntimeError, 'Unsupported'):
            self.deployment.native_release(B)

    def test_rollback_records_the_rejected_revision_and_retains_newer_data(self):
        current = self.current()
        current['previous'] = B
        module.write_json(self.deployment.current_path, current)
        self.deployment.rollback()
        self.deployment.backup.assert_called_once_with(A)
        self.deployment.backup_admin.assert_called_once_with()
        self.deployment.start.assert_called_once_with(B)
        self.assertEqual(module.read_json(self.deployment.current_path)['sha'], B)
        self.assertEqual(module.read_json(self.deployment.failed_path)['sha'], A)

    def test_partial_native_archive_is_rejected_before_any_container_switch(self):
        release = self.deployment.release(B)
        for name in ('compose.yaml', 'Dockerfile', 'src/server.js', 'src/backup.mjs'):
            file = release / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text('fixture', encoding='utf-8')
        module.write_json(release / 'ops/windows/release.json', {'schemaVersion': 1, 'nativeAdmin': True, 'modelBridge': True})
        with self.assertRaisesRegex(ValueError, 'Missing release file: admin/src/server.js'):
            self.deployment.validate_release(release)
        self.deployment.start.assert_not_called()



    def test_ensure_office_is_time_bounded_and_backs_off_after_failure(self):
        self.office_release()
        self.deployment.health = Mock()
        self.deployment.office_healthy = Mock(return_value=False)
        self.deployment.compose = Mock(side_effect=RuntimeError('pull timed out'))
        self.assertFalse(module.Deployment.ensure_office(self.deployment, B))
        self.assertEqual(self.deployment.compose.call_args.kwargs['timeout'],
                         module.OFFICE_START_TIMEOUT_SECONDS)
        # A fresh failure backs off: no compose (and no lock time) is spent
        # retrying the editor on the next per-minute check.
        self.deployment.compose.reset_mock()
        self.assertFalse(module.Deployment.ensure_office(self.deployment, B))
        self.deployment.compose.assert_not_called()
        state = module.read_json(self.root / 'office-state.json')
        state['updatedAt'] = (dt.datetime.now(dt.timezone.utc)
                              - dt.timedelta(seconds=module.OFFICE_RETRY_SECONDS + 1)).isoformat()
        module.write_json(self.root / 'office-state.json', state)
        self.assertFalse(module.Deployment.ensure_office(self.deployment, B))
        self.deployment.compose.assert_called_once()

    def test_update_checks_for_a_new_release_before_starting_the_editor(self):
        self.current()
        self.deployment.ensure_office = Mock()
        failed = successful(B)["workflow_runs"][0] | {"conclusion": "failure"}
        self.deployment.github = Mock(side_effect=[{"object": {"sha": B}}, {"workflow_runs": [failed]}])
        self.assertEqual(self.deployment.update()['status'], 'ci-failed')
        self.deployment.ensure_office.assert_not_called()
        self.deployment.github = Mock(return_value={"object": {"sha": A}})
        self.assertEqual(self.deployment.update()['status'], 'current')
        self.deployment.ensure_office.assert_called_once_with(A)

    def test_run_timeout_and_failure_carry_the_actionable_reason(self):
        with self.assertRaisesRegex(RuntimeError, '命令执行超时（1 秒）'):
            module.run([sys.executable, '-c', 'import time; time.sleep(5)'], timeout=1)
        with self.assertRaisesRegex(RuntimeError, '退出码 3.*editor image unavailable'):
            module.run([sys.executable, '-c',
                        'import sys; print("editor image unavailable", file=sys.stderr); sys.exit(3)'])


if __name__ == "__main__":
    unittest.main(verbosity=2)
