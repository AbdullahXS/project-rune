import uuid

import pytest

from app.core import crypto, totp
from app.core.config import Settings
from app.storage import LocalStorage, blob_key, create_storage
from app.storage.s3 import S3Storage
from tests.conftest import TEST_SECRET

# RFC 6238 test secret "12345678901234567890"
RFC_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"


def test_totp_matches_rfc_vectors_and_refuses_replay():
    assert totp.code_at(RFC_SECRET, 59 // 30) == "287082"
    assert totp.code_at(RFC_SECRET, 1111111109 // 30) == "081804"
    step = totp.verify(RFC_SECRET, "287082", 59, 0)
    assert step == 1
    assert totp.verify(RFC_SECRET, "287082", 59, step) is None
    assert totp.verify(RFC_SECRET, "287082", 200, 0) is None
    assert totp.verify(RFC_SECRET, "28708x", 59, 0) is None
    assert totp.verify(RFC_SECRET, "\u0662\u0668\u0667\u0660\u0668\u0662", 59, 0) is None


def test_encryption_is_bound_to_key_and_purpose():
    a = Settings(app_env="test", jwt_secret=TEST_SECRET, _env_file=None)
    b = a.model_copy(update={"encryption_key": "other"})
    sealed = crypto.encrypt(a, "totp", "hello")
    assert "hello" not in sealed and crypto.decrypt(a, "totp", sealed) == "hello"
    for settings, purpose in ((a, "mail"), (b, "totp")):
        with pytest.raises(ValueError, match="cannot decrypt"):
            crypto.decrypt(settings, purpose, sealed)


async def test_local_storage_refuses_traversal(tmp_path):
    storage = LocalStorage(Settings(jwt_secret=TEST_SECRET, storage_dir=tmp_path, _env_file=None))
    for key in ("../x", "orgs/../../x", "users/a/b", "/etc/passwd"):
        with pytest.raises(ValueError, match="invalid storage key"):
            await storage.put(key, b"x", "image/png")


async def test_s3_storage_calls(tmp_path):
    calls = []

    class Body:
        def read(self):
            return b"data"

    class Fake:
        def __getattr__(self, name):
            def call(*args, **kwargs):
                calls.append((name, args, kwargs))
                if name == "get_object":
                    return {"Body": Body()}
                return "https://signed.example/x"

            return call

    settings = Settings(jwt_secret=TEST_SECRET, storage_backend="s3", s3_bucket="b", _env_file=None)
    storage = S3Storage(settings, client=Fake())
    key = blob_key(org_id=uuid.uuid4(), user_id=None, sha256="a" * 64)
    await storage.put(key, b"data", "image/png")
    assert await storage.get(key) == b"data"
    await storage.delete(key)
    url = await storage.signed_url(
        key, mime="image/svg+xml", filename="a b.svg", attachment=True, ttl=60
    )
    assert url.startswith("https://")
    assert [c[0] for c in calls] == [
        "put_object", "get_object", "delete_object", "generate_presigned_url"
    ]  # fmt: skip
    params = calls[-1][2]["Params"]
    assert params["ResponseContentDisposition"] == "attachment; filename*=UTF-8''a%20b.svg"
    assert create_storage(settings.model_copy(update={"storage_backend": "local"})).kind == "local"


def test_s3_needs_a_bucket():
    with pytest.raises(ValueError, match="S3_BUCKET"):
        Settings(jwt_secret=TEST_SECRET, storage_backend="s3", _env_file=None)
