import time
from pathlib import Path

from api import jobs, routes
from tools.workspace import job_started_at, new_job_id, remove_old_workspaces

DAY = 86400
NOW = 1_800_000_000


def job_id_at(seconds: int, suffix: str = "0123456789") -> str:
    return f"27-01-15-{seconds}-{suffix}"


def make_folder(root: Path, name: str) -> Path:
    folder = root / name
    (folder / "src").mkdir(parents=True)
    (folder / "src" / "App.jsx").write_text("export default function App() {}")
    return folder


def test_the_start_time_is_read_from_a_new_job_id():
    before = int(time.time())
    started = job_started_at(new_job_id())
    assert before <= started <= int(time.time())


def test_names_that_are_not_job_ids_have_no_start_time():
    for name in ("screenshots", "trial-usage.json", "older-job", "27-01-15-12-short", ""):
        assert job_started_at(name) is None


def test_folders_older_than_the_limit_go_and_newer_ones_stay(tmp_path):
    old = make_folder(tmp_path, job_id_at(NOW - 8 * DAY))
    recent = make_folder(tmp_path, job_id_at(NOW - 6 * DAY, "abcdef0123"))

    removed = remove_old_workspaces(tmp_path, lambda job_id: False, 7, NOW)

    assert removed == [old.name]
    assert not old.exists()
    assert (recent / "src" / "App.jsx").exists()


def test_running_jobs_links_and_other_folders_are_kept(tmp_path):
    running = make_folder(tmp_path, job_id_at(NOW - 30 * DAY))
    other = make_folder(tmp_path, "not-a-job")
    (tmp_path / "trial-usage.json").write_text("{}")
    outside = make_folder(tmp_path / "outside", "keep")
    link = tmp_path / job_id_at(NOW - 30 * DAY, "1111111111")
    link.symlink_to(outside, target_is_directory=True)
    file_named_like_a_job = tmp_path / job_id_at(NOW - 30 * DAY, "2222222222")
    file_named_like_a_job.write_text("x")

    removed = remove_old_workspaces(tmp_path, lambda job_id: job_id == running.name, 7, NOW)

    assert removed == []
    assert running.exists()
    assert other.exists()
    assert (tmp_path / "trial-usage.json").exists()
    assert (outside / "src" / "App.jsx").exists()
    assert file_named_like_a_job.exists()


def test_zero_days_keeps_every_folder(tmp_path):
    old = make_folder(tmp_path, job_id_at(NOW - 365 * DAY))
    assert remove_old_workspaces(tmp_path, lambda job_id: False, 0, NOW) == []
    assert old.exists()


def test_a_missing_folder_removes_nothing(tmp_path):
    assert remove_old_workspaces(tmp_path / "nope", lambda job_id: False, 7, NOW) == []


class OneStepGraph:
    def __init__(self, workspace: Path):
        self.workspace = workspace

    def stream(self, state, config, stream_mode=None):
        yield (
            "updates",
            {"deploy": {"workspace_dir": str(self.workspace), "deploy_url": "https://x.app"}},
        )


def test_a_finished_build_removes_old_folders_but_keeps_its_own(tmp_path, monkeypatch):
    assert routes._remove_old_workspaces in jobs.JOB_FINISHED_HOOKS
    monkeypatch.setattr(routes, "WORKSPACE_KEEP_DAYS", 7)
    old = make_folder(tmp_path, job_id_at(int(time.time()) - 10 * DAY))
    mine_id = new_job_id()
    mine = make_folder(tmp_path, mine_id)
    jobs.create_job(mine_id, "prompt")

    jobs._run(OneStepGraph(mine), mine_id, "prompt", 50)

    assert jobs.get_job(mine_id)["status"] == "succeeded"
    assert not old.exists()
    assert (mine / "src" / "App.jsx").exists()
