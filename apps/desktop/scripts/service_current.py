"""Is the service that goes into the installer made from today's backend?

    service/python/python.exe scripts/service_current.py <service folder> <backend folder>

`build:service` copies the backend, and nothing makes it anew by itself. Without this, an installer
could bring yesterday's server, whose database lacks what the app asks for. Run by build-setup.mjs with
the Python of the service, which wrote the hash of each source into its compiled file. The packages are
those of `uv.lock`, whose checksum build-service.mjs leaves beside them.
"""

import hashlib
import importlib.util
import sys
from pathlib import Path


def differences(service: Path, backend: Path) -> list[str]:
    copy, found = service / "backend", []

    def names(folder: Path, end: str) -> set[str]:
        return {
            path.relative_to(folder).with_suffix("").as_posix()
            for path in folder.rglob(f"*{end}")
            if "__pycache__" not in path.parts
        }

    for part, end in (("app", ".pyc"), ("migrations", ".py")):
        ours, theirs = names(backend / part, ".py"), names(copy / part, end)
        found += [f"{part}/{name} is missing" for name in sorted(ours - theirs)]
        found += [f"{part}/{name} is gone from the backend" for name in sorted(theirs - ours)]
        for name in sorted(ours & theirs):
            source = (backend / part / f"{name}.py").read_bytes()
            made = (copy / part / f"{name}{end}").read_bytes()
            same = (
                made[8:16] == importlib.util.source_hash(source)
                if end == ".pyc"
                else made == source
            )
            if not same:
                found.append(f"{part}/{name} has changed")
    if (copy / "alembic.ini").read_bytes() != (backend / "alembic.ini").read_bytes():
        found.append("alembic.ini has changed")
    lock = copy / "uv.lock.sha256"
    if not lock.is_file():
        found.append("nothing says which packages are in it")
    elif lock.read_text().strip() != hashlib.sha256((backend / "uv.lock").read_bytes()).hexdigest():
        found.append("uv.lock has changed")
    return found


if __name__ == "__main__":
    lag = differences(Path(sys.argv[1]), Path(sys.argv[2]))
    if lag:
        more = f"\n  and {len(lag) - 10} more" if len(lag) > 10 else ""
        raise SystemExit(
            "The packed service is not made from today's backend. Run build:service.\n  "
            + "\n  ".join(lag[:10])
            + more
        )
