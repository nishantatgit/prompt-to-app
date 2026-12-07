"""A test plan whose e2e tests are all dropped is planned again.

drop_invalid_tests removes e2e tests that use forbidden locators, have no
assertion or name a criterion that does not exist. When every one of them is
removed, the plan used to be accepted with no tests at all, and the app went
online untested without the planner ever hearing why.
"""

import json
from pathlib import Path

from langchain_core.messages import AIMessage
from langchain_core.runnables import RunnableLambda

from agents.test_planner import NO_E2E_TESTS_LEFT, make_test_planner
from schemas.test_planner import TestPlan as Plan

STUBS = Path(__file__).resolve().parent.parent / "agents" / "stubs" / "tip-calculator"


def good_plan() -> dict:
    return json.loads((STUBS / "test_planner.json").read_text())


def css_only_plan() -> dict:
    """The same plan, but every test finds things by CSS class, which the
    planner's rules forbid, so each one is dropped."""
    plan = good_plan()
    for test in plan["e2e_tests"]:
        test["code"] = (
            "import { test, expect } from '@playwright/test'\n"
            "test('total', async ({ page }) => {\n"
            "  await page.goto('/')\n"
            "  await expect(page.locator('.total')).toBeVisible()\n"
            "})\n"
        )
    return plan


class Planner:
    """Answers each test planner call with the next plan, and keeps what it
    was asked."""

    def __init__(self, *plans: dict):
        self.plans = list(plans)
        self.asked = []

    def with_structured_output(self, schema, **kwargs):
        def answer(prompt):
            self.asked.append(prompt.to_string())
            plan = self.plans.pop(0)
            return {
                "raw": AIMessage(content=json.dumps(plan)),
                "parsed": Plan.model_validate(plan),
                "parsing_error": None,
            }

        return RunnableLambda(answer)


def state(**extra) -> dict:
    architecture = json.loads((STUBS / "architect.json").read_text())
    return {"prompt": "A tip calculator", "job_id": "x", "architecture": architecture, **extra}


def test_a_plan_with_every_e2e_test_dropped_is_planned_again():
    out = make_test_planner(Planner(css_only_plan()), max_attempts=3)(state())

    assert out["test_plan"] is None
    assert out["test_planner_attempts"] == 1
    feedback = out["test_planner_feedback"]
    assert NO_E2E_TESTS_LEFT in feedback
    # The model hears why each test went, so it can fix them.
    assert "e2e test E1: uses CSS selectors" in feedback


def test_the_reasons_reach_the_next_attempt():
    llm = Planner(css_only_plan(), good_plan())
    planner = make_test_planner(llm, max_attempts=3)

    first = planner(state())
    second = planner(state(**first))

    assert "uses CSS selectors" in llm.asked[1]
    assert second["test_plan"]["e2e_tests"]
    assert second["test_plan"]["dropped_tests"] == []
    assert second["test_planner_attempts"] == 2


def test_the_last_attempt_keeps_the_plan_so_the_build_goes_on():
    # Failing the whole build here would lose it; the app still goes online,
    # marked untested, as before.
    out = make_test_planner(Planner(css_only_plan()), max_attempts=2)(
        state(test_planner_attempts=1)
    )

    plan = out["test_plan"]
    assert plan["e2e_tests"] == []
    assert len(plan["dropped_tests"]) == len(css_only_plan()["e2e_tests"])
    assert plan["untested_criteria"]


def test_a_plan_that_keeps_some_e2e_tests_is_accepted():
    plan = good_plan()
    plan["e2e_tests"][0]["code"] = css_only_plan()["e2e_tests"][0]["code"]

    out = make_test_planner(Planner(plan), max_attempts=3)(state())

    assert out["test_plan"]["e2e_tests"]
    assert out["test_plan"]["dropped_tests"] == ["e2e test E1: uses CSS selectors"]
