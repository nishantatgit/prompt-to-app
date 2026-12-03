"""The API image's browsers must match the Playwright that builds run.

Every build runs its tests with the @playwright/test version locked in the
app template (templates/react-vite/yarn.lock), and the photo of a live app
uses the same package. Both look for the browsers that came with the
Playwright Docker image in backend/Dockerfile. If the two versions drift
apart, such as after a dependency bump in the template, every build on Fly
fails its tests with "Executable doesn't exist", while everything still
passes locally. These checks catch that in CI instead.
"""

import re
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent
DOCKERFILE = BACKEND / "Dockerfile"
TEMPLATE_LOCK = BACKEND / "templates" / "react-vite" / "yarn.lock"


def image_version() -> str:
    match = re.search(
        r"^FROM\s+mcr\.microsoft\.com/playwright:v(\d+\.\d+\.\d+)",
        DOCKERFILE.read_text(),
        re.MULTILINE,
    )
    assert match, "backend/Dockerfile should start from a mcr.microsoft.com/playwright:vX.Y.Z image"
    return match.group(1)


def locked_versions(package: str, lock: Path = TEMPLATE_LOCK) -> set[str]:
    """Every version of `package` in a yarn.lock (yarn 1 format)."""
    versions = set()
    for block in lock.read_text().split("\n\n"):
        lines = block.strip().splitlines()
        if not lines:
            continue
        # A block starts with its specifiers, such as
        # "@playwright/test@^1.64.1": or playwright@1.64.1, "playwright@^1.0":
        specifiers = [s.strip().strip('"') for s in lines[0].rstrip(":").split(",")]
        if not any(s.rpartition("@")[0] == package for s in specifiers):
            continue
        for line in lines[1:]:
            match = re.match(r'\s+version "([^"]+)"', line)
            if match:
                versions.add(match.group(1))
    return versions


def test_reads_the_image_version():
    assert re.fullmatch(r"\d+\.\d+\.\d+", image_version())


def test_template_locks_one_playwright_test_version_matching_the_image():
    versions = locked_versions("@playwright/test")
    assert versions == {image_version()}, (
        f"templates/react-vite/yarn.lock has @playwright/test {sorted(versions)}, "
        f"but backend/Dockerfile uses the Playwright {image_version()} image. "
        "Change both together."
    )


def test_template_locks_one_playwright_version_matching_the_image():
    # @playwright/test runs the browsers through this package.
    versions = locked_versions("playwright")
    assert versions == {image_version()}, (
        f"templates/react-vite/yarn.lock has playwright {sorted(versions)}, "
        f"but backend/Dockerfile uses the Playwright {image_version()} image. "
        "Change both together."
    )


def test_locked_versions_reads_yarn_blocks(tmp_path):
    lock = tmp_path / "yarn.lock"
    lock.write_text(
        "# yarn lockfile v1\n\n\n"
        '"@playwright/test@^1.2.0":\n  version "1.2.3"\n  resolved "x"\n\n'
        'playwright-core@1.2.3:\n  version "1.2.3"\n\n'
        'playwright@1.2.3, "playwright@^1.0.0":\n  version "1.2.3"\n  resolved "y"\n'
    )
    assert locked_versions("@playwright/test", lock) == {"1.2.3"}
    assert locked_versions("playwright", lock) == {"1.2.3"}
    assert locked_versions("playwright-core", lock) == {"1.2.3"}
    assert locked_versions("react", lock) == set()
