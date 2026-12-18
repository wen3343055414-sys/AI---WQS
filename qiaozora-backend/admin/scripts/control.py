"""Fixed management operations, sharing the original deployment lock and updater."""
import contextlib
import datetime as dt
import importlib.util
import json
from pathlib import Path
import sys
import time
from task_control import control_task

ACTIONS = {"start", "stop", "restart", "update", "backup", "rollback", "pause", "resume"}
# A manual update check waits for the deployment lock instead of failing:
# the per-minute scheduled updater can hold it for minutes while it
# downloads or warms up the office editor, and each impatient click used
# to be recorded as a failed job. The admin action timeout is 18 minutes,
# so waiting up to 15 still leaves room to run the check afterwards.
LOCK_WAIT_SECONDS = 15 * 60
LOCK_POLL_SECONDS = 2


@contextlib.contextmanager
def acquired_lock(deployer, path, wait_seconds):
    deadline = time.monotonic() + wait_seconds
    while True:
        lock = deployer.deployment_lock(path)
        try:
            lock.__enter__()
        except BlockingIOError:
            if time.monotonic() >= deadline:
                raise
            time.sleep(min(LOCK_POLL_SECONDS, max(0, deadline - time.monotonic())))
            continue
        break
    try:
        yield
    finally:
        lock.__exit__(None, None, None)


def busy_response(action):
    # Lock contention is not a failure: the scheduled updater keeps
    # checking every minute, so report the manual action as deferred.
    if action == "update":
        message = "另一个更新或管理操作正在执行，本次检查已暂缓；自动更新会继续检查，请稍后查看版本。"
    else:
        message = "另一个更新或管理操作正在执行，本次操作未执行，请稍后重试。"
    return {"ok": True, "status": "deferred", "message": message}


def main():
    action, deployment_directory, admin_directory, schtasks = sys.argv[1:]
    if action not in ACTIONS:
        raise ValueError("不支持此操作。")
    deployment_root = Path(deployment_directory).resolve()
    admin_root = Path(admin_directory).resolve()
    spec = importlib.util.spec_from_file_location("existing_deployer", deployment_root / "update-windows.py")
    deployer = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(deployer)
    service = deployer.Deployment(deployment_root)
    # The launcher waits for this job to finish before restarting its parent.
    # The next scheduled check verifies the admin and rolls back on failure.
    service.config['deferAdminVerification'] = True
    maintenance_path = admin_root / "data/maintenance.json"

    def task(operation):
        return control_task(operation, schtasks)

    result_status = 'success'
    with acquired_lock(deployer, deployment_root / "update.lock",
                       LOCK_WAIT_SECONDS if action == "update" else 0):
        current = deployer.read_json(service.current_path, {})
        maintenance = deployer.read_json(maintenance_path, {})
        sha = current.get("sha")
        if not sha:
            raise RuntimeError("尚无可管理的已部署版本。")
        service.validate_release(service.release(sha))
        if action == "stop":
            previous_enabled = maintenance.get("previousUpdateEnabled") if maintenance.get("stoppedByAdmin") else task("status").get("enabled", False)
            task("disable")
            deployer.write_json(maintenance_path, {"stoppedByAdmin": True, "previousUpdateEnabled": previous_enabled, "since": deployer.now()})
            service.compose(sha, ["stop", "--timeout", "30"])
            message = "工作台已停止，自动更新已暂停；数据库和备份已保留。"
        elif action == "start":
            service.start(sha)
            service.ensure_office(sha)
            if maintenance.get("stoppedByAdmin") and maintenance.get("previousUpdateEnabled"):
                task("enable")
            deployer.write_json(maintenance_path, {"stoppedByAdmin": False})
            message = "工作台已启动并通过健康检查。"
        elif action == "restart":
            service.compose(sha, ["restart", "--timeout", "30"])
            service.start(sha)
            service.ensure_office(sha)
            if maintenance.get("stoppedByAdmin") and maintenance.get("previousUpdateEnabled"):
                task("enable")
            deployer.write_json(maintenance_path, {"stoppedByAdmin": False})
            message = "工作台已重启并通过健康检查。"
        elif action in {"update", "rollback"}:
            if maintenance.get("stoppedByAdmin"):
                raise RuntimeError("工作台已主动停止，请先启动服务再更新版本。")
            if action == "rollback" and not current.get("previous"):
                raise RuntimeError("还没有可回退的上一运行版本。")
            outcome = getattr(service, action)()
            outcome = outcome if isinstance(outcome, dict) else {}
            # Older installed entries swallowed the deferred result. Keep the
            # first check truthful while the verified core refreshes that entry.
            if action == 'update' and not outcome:
                network = deployer.read_json(deployment_root / 'github-network.json', {})
                retry = network.get('retryAt')
                if service.config.get('repository') and all(network.get(key) == service.config.get(key) for key in ('repository', 'branch')) \
                        and isinstance(retry, (int, float)) and retry > dt.datetime.now().timestamp():
                    outcome = {'status': 'deferred', 'retryAt': retry}
            live = deployer.read_json(service.current_path, {})
            current_sha = live.get("sha", sha)
            status = outcome.get('status')
            if action == "rollback":
                message = f"已回退至 {current_sha[:12]}。"
            elif status in {'deferred', 'branch-poll-deferred'}:
                result_status = 'deferred'
                retry = outcome.get('retryAt')
                try:
                    deadline = dt.datetime.fromtimestamp(retry).astimezone().strftime('%m/%d %H:%M:%S')
                except (TypeError, ValueError, OverflowError, OSError):
                    deadline = ''
                reason = '匿名分支检查暂缓' if status == 'branch-poll-deferred' else 'GitHub 接口限流'
                timing = f'，预计 {deadline} 后重试' if deadline else '，请稍后重试'
                message = f'{reason}{timing}。本次尚未完成远端检查，当前运行 {current_sha[:12]}。'
            elif status in {'waiting-ci', 'ci-failed'}:
                result_status = 'deferred'
                candidate = outcome.get('candidateSha', '')
                ci = 'GitHub CI 未通过' if status == 'ci-failed' else '正在等待 GitHub CI 验收'
                message = f"新版本 {candidate[:12]} {ci}，当前运行 {current_sha[:12]}。"
            elif status == 'waiting-admin':
                result_status = 'deferred'
                retry = outcome.get('retryAt')
                deadline = dt.datetime.fromtimestamp(retry).astimezone().strftime('%m/%d %H:%M:%S')
                message = f"服务端暂时未完成版本切换，预计 {deadline} 后自动重试；当前运行 {current_sha[:12]}。"
            elif status == 'blocked':
                result_status = 'deferred'
                message = (f"服务端切换连续失败，已保留当前版本并停止重试，请查看服务端日志；当前运行 {current_sha[:12]}。"
                           if outcome.get('reason') == 'admin-retries-exhausted' else
                           f"目标版本曾启动失败或已被回退，需等待修复提交；当前运行 {current_sha[:12]}。")
            elif current_sha == sha:
                message = f"检查完成，当前运行 {sha[:12]}。"
            else:
                message = f"工作台已更新至 {current_sha[:12]}。"
                if live.get("verification") == "pending-admin":
                    message += "管理服务正在切换。"
        elif action == "backup":
            service.backup(sha)
            current["lastBackup"] = deployer.now()
            deployer.write_json(service.current_path, current)
            message = "数据库备份已创建。"
        elif action == "pause":
            task("disable")
            if maintenance.get("stoppedByAdmin"):
                maintenance["previousUpdateEnabled"] = False
                deployer.write_json(maintenance_path, maintenance)
            message = "自动更新已暂停。"
        else:
            if maintenance.get("stoppedByAdmin"):
                raise RuntimeError("请先启动工作台，再恢复自动更新。")
            task("enable")
            message = "每分钟自动更新已恢复。"
    return {"ok": True, "status": result_status, "message": message}


if __name__ == "__main__":
    if sys.stdout:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    try:
        with contextlib.redirect_stdout(sys.stderr):
            response = main()
        print(json.dumps(response, ensure_ascii=False))
    except BlockingIOError:
        print(json.dumps(busy_response(sys.argv[1] if len(sys.argv) > 1 else ""), ensure_ascii=False))
    except Exception as error:
        print(json.dumps({"ok": False, "message": str(error)}, ensure_ascii=False))
        sys.exit(1)
