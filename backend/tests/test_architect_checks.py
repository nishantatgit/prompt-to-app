"""The architect's plan checks: what makes a plan valid, and the feedback the
model gets back when it is not. Plans come from the stub architectures, so
no model is called."""

import copy
import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from agents.architect import (
    Architecture,
    validate_coverage_matches_features,
    validate_features_requirements_mapping,
)

STUBS = Path(__file__).parent.parent / "agents" / "stubs"


def plan(name="notes") -> dict:
    """A plan that passes every check: notes has a database and logins."""
    return json.loads((STUBS / name / "architect.json").read_text())


def backend_plan() -> dict:
    """The notes plan with a Python API added."""
    data = plan()
    data["needs_backend"] = True
    data["api_routes"] = [
        {
            "method": "GET",
            "path": "/api/notes/{id}",
            "purpose": "One note",
            "request_body": "",
            "response_body": "the note",
            "auth_required": True,
            "error_responses": [{"status": 401, "meaning": "not logged in"}],
        }
    ]
    data["files"] += [
        {"path": "api/index.py", "owner": "backend", "purpose": "The API"},
        {"path": "requirements.txt", "owner": "backend", "purpose": "Python packages"},
    ]
    return data


def rejected(data: dict) -> str:
    with pytest.raises(ValidationError) as caught:
        Architecture.model_validate(data)
    return str(caught.value)


@pytest.mark.parametrize("name", ["tip-calculator", "notes", "guestbook"])
def test_the_stub_plans_pass(name):
    Architecture.model_validate(plan(name))


def test_a_plan_with_an_api_passes():
    Architecture.model_validate(backend_plan())


# Backend, database and logins agree


def test_api_routes_need_a_backend():
    data = backend_plan()
    data["needs_backend"] = False
    assert "api_routes given but needs_backend is false" in rejected(data)


def test_a_backend_needs_api_routes():
    data = plan()
    data["needs_backend"] = True
    assert "needs_backend is true but no api_routes" in rejected(data)


def test_logins_need_a_database():
    data = plan("tip-calculator")
    data["needs_auth"] = True
    assert "needs_auth requires needs_database" in rejected(data)


def test_supabase_storage_and_needs_database_agree():
    data = plan()
    data["storage"] = "local_storage"
    assert "storage 'supabase' and needs_database must agree" in rejected(data)


# Ids and labels


def test_feature_ids_are_unique():
    data = plan()
    data["features"][1]["id"] = "F1"
    data["features"][1]["acceptance_criteria"] = [
        {**c, "id": f"F1-AC{9 + i}"}
        for i, c in enumerate(data["features"][1]["acceptance_criteria"])
    ]
    assert "feature ids must be unique" in rejected(data)


def test_a_criterion_starts_with_its_feature_id():
    data = plan()
    data["features"][1]["acceptance_criteria"][0]["id"] = "F1-AC7"
    assert "must start with its feature id F2" in rejected(data)


def test_ui_labels_are_unique():
    data = plan()
    data["ui_elements"].append(copy.deepcopy(data["ui_elements"][0]))
    assert "ui_elements labels must be unique" in rejected(data)


# Settings the app reads


def test_a_frontend_setting_starts_with_vite():
    data = plan()
    data["env_vars"].append(
        {"name": "MAP_KEY", "used_by": "frontend", "secret": False, "purpose": "maps"}
    )
    assert "frontend env var MAP_KEY must start with VITE_" in rejected(data)


def test_a_secret_never_starts_with_vite():
    data = plan()
    data["env_vars"].append(
        {"name": "VITE_STRIPE_SECRET", "used_by": "frontend", "secret": True, "purpose": "pay"}
    )
    assert "exposes it in the browser" in rejected(data)


def test_a_database_needs_the_supabase_settings():
    data = plan()
    data["env_vars"] = [v for v in data["env_vars"] if v["name"] != "VITE_SUPABASE_ANON_KEY"]
    assert "requires env vars VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY" in rejected(data)


# Tables and routes


def test_every_table_has_id_and_created_at():
    data = plan()
    data["tables"][0]["columns"] = [
        c for c in data["tables"][0]["columns"] if c["name"] != "created_at"
    ]
    assert "missing the created_at column" in rejected(data)


def test_routes_start_with_api():
    data = backend_plan()
    data["api_routes"][0]["path"] = "/notes/{id}"
    assert "must start with /api/" in rejected(data)


def test_a_route_behind_login_lists_a_401():
    data = backend_plan()
    data["api_routes"][0]["error_responses"] = [{"status": 404, "meaning": "no such note"}]
    assert "requires auth, so it must list a 401" in rejected(data)


def test_route_patterns_match_ids_in_the_path():
    architecture = Architecture.model_validate(backend_plan())
    [(route, pattern)] = architecture.route_patterns()
    assert route.path == "/api/notes/{id}"
    assert pattern.match("/api/notes/123")
    assert not pattern.match("/api/notes/123/edit")
    assert not pattern.match("/api/notes/")


# Files


@pytest.mark.parametrize("path", ["/etc/passwd", "src/../../secrets.js"])
def test_unsafe_paths_are_refused(path):
    data = plan()
    data["files"].append({"path": path, "owner": "frontend", "purpose": "x"})
    assert "unsafe file path" in rejected(data)


def test_a_folder_decides_who_owns_a_file():
    data = plan()
    data["files"][2]["owner"] = "frontend"
    assert "under supabase/migrations/ so its owner must be database" in rejected(data)


def test_each_owner_writes_only_its_own_kinds_of_file():
    data = plan()
    data["files"].append({"path": "src/App.tsx", "owner": "frontend", "purpose": "x"})
    assert "extension '.tsx', which is not allowed for frontend files" in rejected(data)


def test_only_known_files_go_in_the_project_root():
    data = plan()
    data["files"].append({"path": "server.js", "owner": "frontend", "purpose": "x"})
    assert "unexpected file in project root: server.js" in rejected(data)


def test_a_backend_needs_its_entry_file_and_requirements():
    data = backend_plan()
    data["files"] = [f for f in data["files"] if f["path"] != "requirements.txt"]
    assert "needs_backend requires requirements.txt in files" in rejected(data)


def test_a_database_needs_a_migration():
    data = plan()
    data["files"] = [f for f in data["files"] if f["owner"] != "database"]
    assert "needs_database requires at least one migration file" in rejected(data)


# Functions


def test_a_function_lives_in_a_planned_file():
    data = plan()
    data["functions"] = [
        {
            "name": "noteTitle",
            "file": "src/lib/notes.js",
            "language": "javascript",
            "signature": "noteTitle(text)",
            "description": "First line of a note",
            "error_conditions": [],
        }
    ]
    assert "noteTitle is in src/lib/notes.js, which is not in files" in rejected(data)


def test_a_function_language_matches_its_file():
    data = plan()
    data["files"].append({"path": "src/lib/notes.js", "owner": "frontend", "purpose": "x"})
    data["functions"] = [
        {
            "name": "note_title",
            "file": "src/lib/notes.js",
            "language": "python",
            "signature": "note_title(text)",
            "description": "First line of a note",
            "error_conditions": [],
        }
    ]
    assert "is python but src/lib/notes.js has extension '.js'" in rejected(data)


# Requirements, features and coverage


def test_every_requirement_is_fulfilled_by_a_feature():
    data = plan()
    errors = validate_features_requirements_mapping(data, {"R1", "R2", "R3", "R4"})
    assert errors == ["requirement R4 is not fulfilled by any feature"]


def test_a_feature_names_only_known_requirements():
    data = plan()
    errors = validate_features_requirements_mapping(data, {"R1", "R2"})
    assert errors == ["feature F3 refers to unknown requirement R3"]


def test_coverage_that_matches_the_features_passes():
    assert validate_coverage_matches_features(plan(), {"R1", "R2", "R3"}) == []


def test_coverage_that_disagrees_with_a_feature_is_named():
    data = plan()
    data["coverage"][0]["feature_ids"] = ["F2"]
    assert validate_coverage_matches_features(data, {"R1", "R2", "R3"}) == [
        "coverage says F2 fulfils R1, but F2's requirement_ids does not include it"
    ]


def test_coverage_naming_a_feature_that_does_not_exist_says_so():
    data = plan()
    data["coverage"][0]["feature_ids"] = ["F1", "F9"]
    assert validate_coverage_matches_features(data, {"R1", "R2", "R3"}) == [
        "coverage says F9 fulfils R1, but there is no feature F9"
    ]


def test_coverage_naming_a_requirement_that_does_not_exist_says_so():
    data = plan()
    data["coverage"].append({"requirement_id": "R7", "feature_ids": ["F1"]})
    assert validate_coverage_matches_features(data, {"R1", "R2", "R3"}) == [
        "coverage lists requirement R7, which is not in the requirements; "
        "list only the given requirement ids"
    ]


def test_coverage_without_the_requirements_checks_features_only():
    data = plan()
    data["coverage"].append({"requirement_id": "R7", "feature_ids": ["F1"]})
    assert validate_coverage_matches_features(data) == [
        "coverage says F1 fulfils R7, but F1's requirement_ids does not include it"
    ]
