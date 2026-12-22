from app.openapi_export import OPENAPI_PATH, render_openapi


def test_committed_openapi_matches_app():
    committed = OPENAPI_PATH.read_bytes().decode("utf-8")
    assert committed == render_openapi(), (
        "backend/openapi.json is stale: run `uv run python -m app.openapi_export`"
    )


def test_operation_ids_and_conflict_documented():
    import json

    spec = json.loads(render_openapi())
    ids = {o["operationId"] for p in spec["paths"].values() for o in p.values()}
    assert {"auth_login", "projects_list", "projects_put_document", "health_ready"} <= ids
    put = spec["paths"]["/projects/{project_id}/document"]["put"]
    ref = put["responses"]["409"]["content"]["application/json"]["schema"]["$ref"]
    assert ref.endswith("/RevisionConflictEnvelope")
    details = spec["components"]["schemas"]["RevisionConflictDetails"]["properties"]
    assert "current_revision" in details
