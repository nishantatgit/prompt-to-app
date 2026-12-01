import time

from api import jobs

JPEG = b"\xff\xd8\xff\xe0 photo"


def _finish(job_id: str, hours_ago: float, photo=None) -> None:
    state = {"screenshot_path": str(photo)} if photo else {}
    with jobs._lock:
        jobs._jobs[job_id].update(
            status="succeeded", finished_at=time.time() - hours_ago * 3600, state=state
        )


def test_a_forgotten_job_takes_its_photo_with_it(tmp_path, monkeypatch):
    monkeypatch.setattr(jobs, "FINISHED_JOB_HOURS", 24)
    old_photo, recent_photo = tmp_path / "photo-old.jpg", tmp_path / "photo-recent.jpg"
    old_photo.write_bytes(JPEG)
    recent_photo.write_bytes(JPEG)
    jobs.create_job("photo-old", "a timer")
    _finish("photo-old", hours_ago=25, photo=old_photo)
    jobs.create_job("photo-recent", "a timer")
    _finish("photo-recent", hours_ago=2, photo=recent_photo)

    jobs.create_job("photo-next", "a notes app")

    assert jobs.get_job("photo-old") is None
    assert not old_photo.exists()
    # Still remembered, so still served at the end of its build animation.
    assert recent_photo.exists()
    assert jobs.screenshot_file(jobs.get_job("photo-recent")) == recent_photo


def test_a_photo_already_gone_or_never_taken_is_fine(tmp_path, monkeypatch):
    monkeypatch.setattr(jobs, "FINISHED_JOB_HOURS", 24)
    jobs.create_job("photo-gone", "a timer")
    _finish("photo-gone", hours_ago=25, photo=tmp_path / "photo-gone.jpg")
    jobs.create_job("photo-none", "a timer")
    _finish("photo-none", hours_ago=25)

    jobs.create_job("photo-next-2", "a notes app")

    assert jobs.get_job("photo-gone") is None
    assert jobs.get_job("photo-none") is None
