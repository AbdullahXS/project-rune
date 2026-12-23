"""Plans and what they include. None means no limit. Self-hosted installs use `unlimited`."""

from dataclasses import dataclass

GB = 1024**3


@dataclass(frozen=True)
class Plan:
    name: str
    members: int | None  # active people other than guests
    clients: int | None
    storage_bytes: int | None
    extensions: int | None
    api: bool  # API keys and webhooks
    share_branding: bool  # share pages without the platform badge


PLANS = {
    p.name: p
    for p in (
        Plan("unlimited", None, None, None, None, True, True),
        Plan("free", 3, 3, GB // 2, 1, False, False),
        Plan("team", 15, 30, 50 * GB, 10, True, True),
        Plan("business", 100, None, 500 * GB, None, True, True),
    )
}
