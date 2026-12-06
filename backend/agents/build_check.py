import ast
from pathlib import Path

from tools.commands import run_command

# Vercel runs an app's api/ functions on Python 3.12 unless the project pins
# another version, and Vyskar's apps pin none. Vyskar itself runs on 3.14,
# so a plain compile() here would pass 3.14-only syntax (except A, B: without
# brackets, t-strings) that then fails on Vercel. Code that parses as 3.12
# also runs on 3.13 and 3.14, so this stays right if Vercel's default moves.
VERCEL_PYTHON = (3, 12)


def python_errors(job_dir: Path) -> str:
    """Syntax errors in the app's Python functions under api/, which the
    frontend build never looks at, as Vercel's Python would see them. Empty
    when there are none."""
    errors = []
    for path in sorted((job_dir / "api").rglob("*.py")):
        name = path.relative_to(job_dir).as_posix()
        try:
            # Bytes, so the file is read as UTF-8 (or its coding line) like
            # Python reads it, whatever the server's locale.
            source = path.read_bytes()
            ast.parse(source, name, feature_version=VERCEL_PYTHON)
            # The compiler finds a few more, such as return outside a function.
            compile(source, name, "exec")
        except SyntaxError as error:
            errors.append(f"{error.filename}:{error.lineno}: {error.msg}\n{error.text or ''}")
        except ValueError as error:
            errors.append(f"{name}: {error}")
    return "\n".join(errors)


def build_check(state: dict) -> dict:
    job_dir = Path(state["workspace_dir"])

    if not (job_dir / "node_modules").exists():
        install = run_command(job_dir, ["yarn", "install"])
        if not install.ok:
            return {"build_ok": False, "build_log": "yarn install failed:\n" + install.log}

    build = run_command(job_dir, ["yarn", "build"])
    if not build.ok:
        return {"build_ok": False, "build_log": build.log}

    errors = python_errors(job_dir)
    if errors:
        return {"build_ok": False, "build_log": build.log + "\nPython syntax errors:\n" + errors}
    return {"build_ok": True, "build_log": build.log}
