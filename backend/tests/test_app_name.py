import re

from agents.deploy import MAX_NAME_CHARS, app_name

JOB_ID = "26-11-29-1764400000-b6527c1d2e"
# The same pattern the API checks a name against before changing an app.
NAME = re.compile(r"^[a-z0-9][a-z0-9-]{0,49}$")


def name_for(summary: str, job_id: str = JOB_ID) -> str:
    return app_name({"job_id": job_id, "requirements": {"app_summary": summary}})


def test_a_short_summary_gives_three_words_and_the_suffix():
    assert name_for("A unit converter for distances") == "unit-converter-distances-b6527c"


def test_no_words_gives_app_and_the_suffix():
    assert name_for("") == "app-b6527c"
    assert name_for("नोट्स ऐप") == "app-b6527c"


def test_long_words_are_shortened_and_the_suffix_is_kept():
    summary = "SuperDuperMegaTaskOrganizer CollaborativeKanbanBoardForRemoteTeams"
    name = name_for(summary)
    assert len(name) <= MAX_NAME_CHARS
    assert name.endswith("-b6527c")
    assert name.startswith("superdupermegataskorganizer-collaborative")
    assert NAME.match(name)


def test_two_apps_with_the_same_long_summary_get_different_names():
    summary = "x" * 80
    first = name_for(summary, "26-11-29-1764400000-aaaaaa1111")
    second = name_for(summary, "26-11-29-1764400001-bbbbbb2222")
    assert first != second
    assert first.endswith("-aaaaaa") and second.endswith("-bbbbbb")


def test_a_cut_after_a_hyphen_leaves_no_double_hyphen():
    # 42 letters, a hyphen, then more: the cut at 43 would end on the hyphen.
    summary = "a" * 42 + " " + "bbbbbbbbbb"
    name = name_for(summary)
    assert "--" not in name
    assert name == "a" * 42 + "-b6527c"
    assert NAME.match(name)


def test_a_change_keeps_the_apps_own_name():
    state = {"app_name": "notes-abc123", "job_id": JOB_ID, "requirements": {"app_summary": "x"}}
    assert app_name(state) == "notes-abc123"
