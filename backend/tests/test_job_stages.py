"""Each step of the build graph is shown on the build page as one of a few
stages. The map from step to stage lives in api/jobs.py (STAGES) and the
stages the page knows live in frontend/src/components/JobView.jsx. A step
missing from the map gets no timing, no build_stage log event, and its raw
node name as the job's stage, which the page cannot place. A stage the page
does not list is never shown. These tests catch either drift."""

import re
from pathlib import Path

import pytest

from agents.graph import AgentLimits, AgentModels, build_graph
from agents.stub_llm import StubLLM
from api import jobs

AGENTS = ["guard", "analyst", "architect", "test_planner", "builder", "validator"]
JOB_VIEW = Path(__file__).resolve().parents[2] / "frontend" / "src" / "components" / "JobView.jsx"


def graph_nodes(tmp_path, mode: str) -> set[str]:
    models = AgentModels(**{a: StubLLM(agent=a) for a in AGENTS})
    graph = build_graph(models, AgentLimits(2, 2, 2, 3, 2), tmp_path, builder_mode=mode)
    return set(graph.get_graph().nodes) - {"__start__", "__end__"}


def frontend_stages() -> list[str]:
    if not JOB_VIEW.exists():
        pytest.skip(f"{JOB_VIEW} is not in this checkout")
    match = re.search(r"const STAGES = \[(.*?)\]", JOB_VIEW.read_text(), re.S)
    assert match, "STAGES is no longer a plain list in JobView.jsx"
    return re.findall(r"'([^']+)'", match.group(1))


@pytest.mark.parametrize("mode", ["pipeline", "loop"])
def test_every_graph_step_has_a_stage(tmp_path, mode):
    missing = graph_nodes(tmp_path, mode) - set(jobs.STAGES)
    assert not missing, f"add these steps to STAGES in api/jobs.py: {sorted(missing)}"


def test_stages_name_only_real_steps(tmp_path):
    steps = graph_nodes(tmp_path, "pipeline") | graph_nodes(tmp_path, "loop")
    extra = set(jobs.STAGES) - steps
    assert not extra, f"STAGES in api/jobs.py names steps the graph no longer has: {sorted(extra)}"


def test_the_build_page_knows_every_stage():
    unknown = set(jobs.STAGES.values()) - set(frontend_stages())
    assert not unknown, f"JobView.jsx's STAGES does not list: {sorted(unknown)}"


def test_the_build_page_shows_no_stage_the_api_never_sends():
    unused = set(frontend_stages()) - set(jobs.STAGES.values())
    assert not unused, f"no step of the build reports these stages: {sorted(unused)}"
