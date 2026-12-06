"""The app template names its tab after the app's <h1> only while
index.html still has the template's own title. The two files must agree on
what that title is, or every built app keeps saying "App"."""

import re

from tools.workspace import TEMPLATE_DIR


def test_main_jsx_knows_the_template_title():
    html = (TEMPLATE_DIR / "index.html").read_text()
    main = (TEMPLATE_DIR / "src" / "main.jsx").read_text()
    title = re.search(r"<title>(.*?)</title>", html).group(1)
    known = re.search(r"const TEMPLATE_TITLE = '(.*?)'", main).group(1)
    assert known == title


def test_main_jsx_follows_the_heading():
    main = (TEMPLATE_DIR / "src" / "main.jsx").read_text()
    assert "MutationObserver(nameAfterHeading)" in main
    assert "querySelector('h1')" in main
