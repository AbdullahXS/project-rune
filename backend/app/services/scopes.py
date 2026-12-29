"""Capabilities granted to API keys and extensions, per domain."""

READ_WRITE = ("projects", "resources", "clients", "requests", "jobs")
READ_ONLY = ("reviews", "deliveries")
SCOPES: dict[str, str] = {
    "workspaces:read": "See the names of workspaces and which client each belongs to",
    **{f"{d}:read": f"Read {d}" for d in (*READ_WRITE, *READ_ONLY)},
    "projects:read": "Read all texts, tables and pages of projects, hidden ones too",
    **{f"{d}:write": f"Create and change {d}" for d in READ_WRITE if d != "clients"},
}


def unknown(scopes: list[str]) -> list[str]:
    return sorted(set(scopes) - set(SCOPES))
