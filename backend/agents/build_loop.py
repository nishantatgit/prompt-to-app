"""The build loop: one model works on the app's files with tools until it says
it is done, and the build decides whether it may stop.

The model chooses its own steps. The harness enforces two rules it cannot talk
its way past: the loop only ends on a passing build, or when a limit is hit
(build attempts or model turns).
"""

import json
from collections.abc import Callable
from pathlib import Path

from langchain_core.messages import HumanMessage, SystemMessage, ToolMessage
from langgraph.config import get_config, get_stream_writer

from agents.build_check import build_check
from tools.file_tools import make_file_tools
from tools.sandbox import Sandbox

PROMPTS = Path(__file__).parent / "prompts"
PROMPT = "\n".join(
    (PROMPTS / name).read_text()
    for name in ("build_loop.md", "builder.md", "frontend_design.md", "design_building.md")
)

# Only the end of a build log goes back to the model; errors are printed last.
LOG_CHARS = 4000
WRITE_TOOLS = {"write_file", "edit_file"}

# What each tool call looks like in the job view's activity list.
ACTIVITY = {
    "write_file": "Writing {path}",
    "edit_file": "Editing {path}",
    "read_file": "Reading {path}",
    "list_files": "Looking at the project files",
}


def _reporter() -> Callable[[str], None]:
    """Sends a line to the job's activity list while the graph streams. Outside
    a graph run, such as in unit tests, the lines go nowhere."""
    try:
        writer = get_stream_writer()
    except RuntimeError:
        return lambda text: None
    return lambda text: writer({"activity": text})


def _cancel_check() -> Callable[[], bool]:
    """Whether the user cancelled the job. The job runner puts this check in
    the graph config; outside a graph run there is nothing to cancel."""
    try:
        check = get_config().get("configurable", {}).get("cancelled")
    except RuntimeError:
        check = None
    return check or (lambda: False)


def describe(call: dict) -> str:
    template = ACTIVITY.get(call["name"], "Using {name}")
    return template.format(name=call["name"], path=call["args"].get("path", "a file"))


CHANGE_TASK = (
    "This app already exists and its code is in the workspace. Change it to "
    "match the architecture: read the files first, edit what must change and "
    "keep what works. Never edit or delete a file in supabase/migrations; "
    "add a new, later-numbered migration for any database change."
)


def task(state: dict) -> str:
    return CHANGE_TASK if state.get("app_name") else "Build this app."


def make_build_loop(
    llm,
    max_builds: int = 3,
    max_turns: int = 40,
    build: Callable[[dict], dict] = build_check,
):
    def build_loop(state: dict) -> dict:
        report = _reporter()
        cancelled = _cancel_check()
        sandbox = Sandbox(Path(state["workspace_dir"]))
        tools = {tool.name: tool for tool in make_file_tools(sandbox)}
        model = llm.bind_tools(list(tools.values()))

        architecture = json.dumps(state["architecture"], indent=2)
        messages = [
            SystemMessage(PROMPT),
            HumanMessage(f"<architecture>\n{architecture}\n</architecture>\n\n{task(state)}"),
        ]
        written: list[str] = []
        builds = 0
        result = {"build_ok": False, "build_log": ""}

        for turn in range(1, max_turns + 1):
            if cancelled():
                return _finish(
                    {"build_ok": False, "build_log": "Cancelled by the user."}, written, builds, turn
                )
            response = model.invoke(messages)
            messages.append(response)

            if response.tool_calls:
                for call in response.tool_calls:
                    report(describe(call))
                    tool = tools.get(call["name"])
                    if tool is None:
                        messages.append(
                            ToolMessage(
                                f"Error: there is no tool named {call['name']}.",
                                tool_call_id=call["id"],
                            )
                        )
                        continue
                    answer = tool.invoke(call)
                    messages.append(answer)
                    # Malformed or failed calls come back as "Error: ...": nothing was written.
                    failed = str(answer.content).startswith("Error:")
                    path = call["args"].get("path")
                    if call["name"] in WRITE_TOOLS and not failed and path and path not in written:
                        written.append(path)
                continue

            # No tool call: the model says it is done. The build decides.
            builds += 1
            report(f"Running build {builds} of {max_builds}")
            result = build({"workspace_dir": state["workspace_dir"]})
            if result["build_ok"]:
                report("Build passed")
            elif builds < max_builds:
                report(f"Build {builds} failed, fixing it")
            else:
                report(f"Build {builds} failed, no attempts left")
            if result["build_ok"] or builds >= max_builds:
                return _finish(result, written, builds, turn)
            messages.append(
                HumanMessage(
                    "The build failed. Find the cause in the log, fix it with the smallest "
                    f"edit, then reply without a tool call.\n\n<build_log>\n"
                    f"{result['build_log'][-LOG_CHARS:]}\n</build_log>"
                )
            )

        report(f"Stopped after {max_turns} turns without a passing build")
        log = f"Stopped after {max_turns} model turns without a passing build."
        if result["build_log"]:
            log += "\n\nLast build log:\n" + result["build_log"]
        return _finish({"build_ok": False, "build_log": log}, written, builds, max_turns)

    return build_loop


def _finish(result: dict, written: list[str], builds: int, turns: int) -> dict:
    return {
        "build_ok": result["build_ok"],
        "build_log": result["build_log"],
        "files_written": written,
        "builder_attempts": builds,
        "loop_turns": turns,
    }
