from agents.builder import make_builder, strip_fences

CODE = "import { useState } from 'react'\n\nexport default function App() {\n  return <main />\n}\n"


def test_bare_file_is_kept_as_is():
    assert strip_fences(CODE) == CODE


def test_fenced_file_loses_its_fences():
    assert strip_fences(f"```jsx\n{CODE}```") == CODE
    assert strip_fences(f"```\n{CODE}```\n") == CODE


def test_explanation_before_the_fence_is_dropped():
    reply = (
        "The build failed because `useState` was never imported. "
        f"Here is the corrected src/App.jsx:\n\n```jsx\n{CODE}```\n\n"
        "This adds the missing import."
    )
    assert strip_fences(reply) == CODE


def test_explanation_with_inline_backticks_only_is_left_alone():
    # No fenced block to take: write the reply as it is, and the build
    # check reports the problem as before.
    reply = "Use `useState` here."
    assert strip_fences(reply) == "Use `useState` here.\n"


def test_backticks_inside_the_code_are_not_mistaken_for_a_fence():
    code = (
        "import Markdown from './Markdown.jsx'\n\n"
        "const SAMPLE = `\n```js\nconsole.log(1)\n```\n`\n\n"
        "export default function App() {\n  return <Markdown text={SAMPLE} />\n}\n"
    )
    assert strip_fences(code) == code


def test_opening_fence_alone_does_not_crash():
    assert strip_fences("```jsx") == "\n"


def test_builder_writes_only_the_code(tmp_path):
    (tmp_path / "src").mkdir()

    class Reply:
        content = [{"type": "text", "text": f"Here is the app:\n```jsx\n{CODE}```"}]

    class Model:
        def invoke(self, messages):
            return Reply()

    out = make_builder(Model())({"workspace_dir": str(tmp_path), "architecture": {}})
    assert (tmp_path / "src" / "App.jsx").read_text() == CODE
    assert out == {"files_written": ["src/App.jsx"], "builder_attempts": 1}
