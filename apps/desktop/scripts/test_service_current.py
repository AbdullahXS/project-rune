"""python -m unittest discover -s apps/desktop/scripts -p "test_*.py" """

import compileall
import hashlib
import py_compile
import shutil
import tempfile
import unittest
from pathlib import Path

from service_current import differences


class ServiceCurrent(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.dir)
        self.backend, self.service = self.dir / "backend", self.dir / "service"
        for name in ("app/main.py", "app/api/routes.py", "migrations/versions/0001_first.py"):
            path = self.backend / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(f"NAME = {name!r}\n")
        (self.backend / "alembic.ini").write_text("[alembic]\n")
        (self.backend / "uv.lock").write_text("version = 1\n")
        # As build-service.mjs and pack-service.py do it.
        copy = self.service / "backend"
        shutil.copytree(self.backend, copy, ignore=shutil.ignore_patterns("uv.lock"))
        packages = hashlib.sha256((self.backend / "uv.lock").read_bytes()).hexdigest()
        (copy / "uv.lock.sha256").write_text(f"{packages}\n")
        compileall.compile_dir(
            copy / "app",
            quiet=1,
            legacy=True,
            invalidation_mode=py_compile.PycInvalidationMode.UNCHECKED_HASH,
        )
        for source in (copy / "app").rglob("*.py"):
            source.unlink()

    def lag(self):
        return differences(self.service, self.backend)

    def test_a_fresh_one_is_current(self):
        self.assertEqual(self.lag(), [])

    def test_a_new_migration_is_noticed(self):
        (self.backend / "migrations/versions/0002_films.py").write_text("")
        self.assertEqual(self.lag(), ["migrations/versions/0002_films is missing"])

    def test_other_packages_are_noticed(self):
        (self.backend / "uv.lock").write_text("version = 2\n")
        self.assertEqual(self.lag(), ["uv.lock has changed"])
        (self.service / "backend/uv.lock.sha256").unlink()
        self.assertEqual(self.lag(), ["nothing says which packages are in it"])

    def test_changed_and_removed_code_is_noticed(self):
        (self.backend / "app/main.py").write_text("NAME = 'another'\n")
        (self.backend / "app/api/routes.py").unlink()
        self.assertEqual(
            self.lag(), ["app/api/routes is gone from the backend", "app/main has changed"]
        )


if __name__ == "__main__":
    unittest.main()
