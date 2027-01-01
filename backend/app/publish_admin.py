"""For whoever runs the server: read abuse reports, take a published page down, put it back.

python -m app.publish_admin reports
python -m app.publish_admin takedown <name>
python -m app.publish_admin restore <name>
"""

import asyncio
import sys
from datetime import UTC, datetime

from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.session import create_engine, create_session_factory, session_scope
from app.repositories import publications as publication_repo
from app.services.security_events import security_event

USAGE = "usage: python -m app.publish_admin reports | takedown <name> | restore <name>"


async def reports(session: AsyncSession) -> list[str]:
    return [
        f"{r.created_at:%Y-%m-%d %H:%M}  {name}  {' '.join(r.reason.split())}"
        for r, name in await publication_repo.all_open_reports(session)
    ]


async def set_blocked(session: AsyncSession, name: str, blocked: bool) -> bool:
    """A blocked address shows nothing and cannot be published to. False: no such address."""
    site = await publication_repo.by_name(session, name)
    if site is None:
        return False
    now = datetime.now(UTC)
    site.blocked_at = now if blocked else None
    if blocked:
        await publication_repo.resolve_reports(session, site.id, now)
    security_event(
        "publication_blocked" if blocked else "publication_allowed", publication_id=site.id
    )
    return True


async def run(argv: list[str]) -> int:
    engine = create_engine(get_settings().database_url)
    try:
        async for session in session_scope(create_session_factory(engine)):
            match argv:
                case ["reports"]:
                    print("\n".join(await reports(session)) or "No open reports")
                case ["takedown" | "restore" as action, name]:
                    if not await set_blocked(session, name, action == "takedown"):
                        print("No such address")
                        return 1
                    print(f"{name}: {'taken down' if action == 'takedown' else 'allowed again'}")
                case _:
                    print(USAGE)
                    return 2
        return 0
    except DBAPIError as exc:
        if getattr(exc.orig, "sqlstate", None) != "42501":
            raise
        print("The publishing server may not do this. Run it in the service `api`.")
        return 1
    finally:
        await engine.dispose()


if __name__ == "__main__":
    sys.exit(asyncio.run(run(sys.argv[1:])))
