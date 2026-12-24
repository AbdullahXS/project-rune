"""Makes few files of many: installing thousands of small ones is what takes long on Windows.

Run by build-service.mjs with the Python that will use the result. Everything is compiled ahead, so
the first start is quick and nothing is written beside the program. Packages of Python alone go into
one archive that Python reads as it is; those with libraries of their own stay folders.
"""

import compileall
import py_compile
import shutil
import sys
import zipfile
from pathlib import Path

out = Path(sys.argv[1])
site, backend = out / "site", out / "backend"
# Only needed to build against these packages, or to test them.
for path in [*site.rglob("*.pyi"), *site.rglob("*.h"), *site.rglob("*.c"), *site.rglob("*.pyx")]:
    path.unlink()
for path in [p for end in ("pxd", "hpp", "cpp") for p in site.rglob(f"*.{end}")]:
    path.unlink()
# What app/embedded.py and pgserver start, and what makes and restores a copy by hand.
PROGRAMS = {"initdb", "pg_controldata", "pg_ctl", "pg_dump", "pg_restore", "postgres", "psql"}
programs = {path.stem: path for path in (site / "pgserver").rglob("*.exe")}
if missing := PROGRAMS - programs.keys():
    raise SystemExit(f"PostgreSQL came without {missing}")
for name, path in programs.items():
    if name not in PROGRAMS:
        path.unlink()
for path in [site / "greenlet/tests", site / "greenlet/platform"]:
    shutil.rmtree(path, ignore_errors=True)


def compile_all(folder: Path, *, beside: bool) -> None:
    done = compileall.compile_dir(
        folder,
        quiet=1,
        legacy=beside,
        # Messages name the file within the app, not the folder of whoever built it.
        stripdir=str(out),
        prependdir="service",
        invalidation_mode=py_compile.PycInvalidationMode.UNCHECKED_HASH,
    )
    if not done:
        raise SystemExit(f"{folder} does not compile")


def drop_sources(folder: Path) -> None:
    for source in folder.rglob("*.py"):
        if source.with_suffix(".pyc").is_file():
            source.unlink()


for folder in (site, backend / "app"):
    for cache in [*folder.rglob("__pycache__")]:
        shutil.rmtree(cache)
    compile_all(folder, beside=True)
    drop_sources(folder)
# Alembic looks for the sources of migrations.
compile_all(backend / "migrations", beside=False)

NATIVE = {".pyd", ".dll", ".exe"}
packed = out / "site.zip"


def put(archive: zipfile.ZipFile, path: Path) -> None:
    """The same packages give the same archive on any day, so that an update can leave it out."""
    name = path.relative_to(site).as_posix()
    info = zipfile.ZipInfo(name + "/" if path.is_dir() else name, (2020, 1, 1, 0, 0, 0))
    info.external_attr = 0o40755 << 16 | 0x10 if path.is_dir() else 0o100644 << 16
    archive.writestr(info, b"" if path.is_dir() else path.read_bytes())


with zipfile.ZipFile(packed, "w", zipfile.ZIP_STORED) as archive:
    for top in sorted(site.iterdir()):
        files = [top] if top.is_file() else [p for p in sorted(top.rglob("*")) if p.is_file()]
        if any(p.suffix.lower() in NATIVE for p in files):
            continue
        # Python finds packages without an __init__ only by an entry for their folder.
        for path in [top, *sorted(top.rglob("*"))]:
            if path.is_dir():
                put(archive, path)
        for path in files:
            put(archive, path)
        if top.is_file():
            top.unlink()
        else:
            shutil.rmtree(top)
