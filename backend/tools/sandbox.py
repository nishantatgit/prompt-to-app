"""File tools for the build loop, confined to one job's workspace.

The model in the build loop can only change the app through these four
operations. Every path is checked to stay inside the workspace, and every
failure raises ToolError with a message written for the model, since the loop
passes it back as the tool result.
"""

from pathlib import Path

# Folders that tools never list: installed packages and build or test output.
HIDDEN = {"node_modules", "dist", "test-results", "playwright-report"}

# Folders the model may read but not change. spec/ is Vyskar's record of the
# app (tools/spec.py): it is rewritten from the plan after the tests, and a
# later change to the app is planned from it, so a broken file there used to
# fail the build right before deploy, or make the app impossible to change.
READ_ONLY = {"spec"}


class ToolError(Exception):
    """A tool call the model can fix. The message goes back to the model."""


class Sandbox:
    def __init__(self, root: Path):
        self.root = Path(root).resolve()
        if not self.root.is_dir():
            raise ValueError(f"Workspace does not exist: {self.root}")

    def _resolve(self, path: str) -> Path:
        full = (self.root / path).resolve()
        if not full.is_relative_to(self.root):
            raise ToolError(f"Path '{path}' is outside the project.")
        return full

    def _resolve_writable(self, path: str) -> Path:
        full = self._resolve(path)
        parts = full.relative_to(self.root).parts
        if parts and parts[0] in READ_ONLY:
            raise ToolError(
                f"'{path}' is in {parts[0]}/, Vyskar's record of the app. Vyskar "
                "updates it after the build, so read it if it helps, but do not change it."
            )
        return full

    def write_file(self, path: str, content: str) -> str:
        full = self._resolve_writable(path)
        full.parent.mkdir(parents=True, exist_ok=True)
        full.write_text(content)
        return f"Wrote {path} ({len(content)} characters)."

    def read_file(self, path: str) -> str:
        full = self._resolve(path)
        if not full.is_file():
            raise ToolError(f"File '{path}' does not exist.")
        return full.read_text()

    def edit_file(self, path: str, old: str, new: str) -> str:
        self._resolve_writable(path)
        text = self.read_file(path)
        count = text.count(old)
        if count == 0:
            raise ToolError(f"The text to replace was not found in {path}.")
        if count > 1:
            raise ToolError(
                f"The text to replace appears {count} times in {path}. "
                "Include more surrounding lines so it is unique."
            )
        self._resolve(path).write_text(text.replace(old, new, 1))
        return f"Edited {path}."

    def list_files(self) -> str:
        files = sorted(
            str(p.relative_to(self.root))
            for p in self.root.rglob("*")
            if p.is_file() and not HIDDEN.intersection(p.relative_to(self.root).parts)
        )
        return "\n".join(files) or "(empty project)"
