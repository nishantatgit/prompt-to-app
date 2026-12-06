import json
import re
from pathlib import Path

from langchain_core.messages import HumanMessage, SystemMessage

PROMPTS = Path(__file__).parent / "prompts"
PROMPT = "\n".join(
    (PROMPTS / name).read_text()
    for name in ("builder.md", "frontend_design.md", "design_building.md")
)


# A line that opens a fenced code block, such as ```jsx
OPENING_FENCE = re.compile(r"^```[\w.+-]*[ \t]*$", re.MULTILINE)

# How the first line of an App.jsx can begin. A reply that starts any other
# way, such as "The build failed because...", is prose around the code.
CODE_STARTS = ("import ", "import{", "export ", "//", "/*", "'use ", '"use ', "const ", "function ")


def strip_fences(text: str) -> str:
    """The file in the model's reply. The prompt asks for the bare file, but
    a model sometimes wraps it in a fence, or explains the fix first ("The
    build failed because... Here is the corrected file:") and fences the
    code after that. Writing that prose into App.jsx fails the build and
    spends a retry, so the fenced code is taken out of it."""
    text = text.strip()
    if not text.startswith("```") and not text.startswith(CODE_STARTS):
        opening = OPENING_FENCE.search(text)
        if opening:
            text = text[opening.start() :]
    if text.startswith("```"):
        # Drop the opening fence line, even when nothing follows it.
        text = text.split("\n", 1)[1] if "\n" in text else ""
        text = text.rsplit("```", 1)[0]
    return text.strip() + "\n"


def message_text(content) -> str:
    if isinstance(content, str):
        return content
    parts = []
    for block in content:
        if isinstance(block, str):
            parts.append(block)
        elif isinstance(block, dict) and block.get("type") == "text":
            parts.append(block.get("text", ""))
    return "".join(parts)


def make_builder(llm):
    def builder(state: dict) -> dict:
        attempts = state.get("builder_attempts", 0) + 1
        app_file = Path(state["workspace_dir"]) / "src" / "App.jsx"

        architecture = json.dumps(state["architecture"], indent=2)
        content = f"<architecture>\n{architecture}\n</architecture>"

        if attempts > 1:
            content += (
                f"\n\n<current_file>\n{app_file.read_text()}\n</current_file>"
                f"\n\n<build_log>\n{state['build_log']}\n</build_log>"
                "\n\nThe build failed. Find the cause in the build log, fix it with the "
                "smallest change, and return the complete corrected src/App.jsx."
            )

        messages = [
            SystemMessage(PROMPT),
            HumanMessage(content),
        ]
        response = llm.invoke(messages)

        app_file = Path(state["workspace_dir"]) / "src" / "App.jsx"
        app_file.write_text(strip_fences(message_text(response.content)))
        return {"files_written": ["src/App.jsx"], "builder_attempts": attempts}

    return builder
