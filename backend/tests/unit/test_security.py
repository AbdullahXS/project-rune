import uuid
from datetime import UTC, datetime, timedelta

import jwt
import pytest
from argon2 import PasswordHasher

from app.core import security
from tests.conftest import TEST_SECRET


def test_password_hash_and_verify():
    h = security.hash_password("correct horse battery")
    assert h.startswith("$argon2id$")
    ok, new = security.verify_password(h, "correct horse battery")
    assert ok and new is None
    assert security.verify_password(h, "wrong")[0] is False


def test_verify_unknown_user_is_false_but_does_work():
    assert security.verify_password(None, "anything") == (False, None)


def test_rehash_if_parameters_weaker():
    weak = PasswordHasher(time_cost=1, memory_cost=8, parallelism=1).hash("pw-long-enough")
    ok, new = security.verify_password(weak, "pw-long-enough")
    assert ok and new is not None and new != weak


def test_access_token_roundtrip():
    uid = uuid.uuid4()
    tok = security.create_access_token(uid, TEST_SECRET, 900)
    payload = security.decode_access_token(tok, TEST_SECRET)
    assert payload["sub"] == str(uid) and payload["typ"] == "access"
    assert payload["exp"] - payload["iat"] == 900 and payload["jti"]


def test_access_token_expired():
    past = datetime.now(UTC) - timedelta(hours=1)
    tok = security.create_access_token(uuid.uuid4(), TEST_SECRET, 60, now=past)
    with pytest.raises(security.TokenError):
        security.decode_access_token(tok, TEST_SECRET)


def test_access_token_wrong_secret_and_typ_and_alg():
    uid = uuid.uuid4()
    tok = security.create_access_token(uid, TEST_SECRET, 60)
    with pytest.raises(security.TokenError):
        security.decode_access_token(tok, "other-secret-" + "y" * 40)
    now = int(datetime.now(UTC).timestamp())
    base = {"sub": str(uid), "iat": now, "exp": now + 60, "jti": "j"}
    refresh_typed = jwt.encode({**base, "typ": "refresh"}, TEST_SECRET, algorithm="HS256")
    with pytest.raises(security.TokenError):
        security.decode_access_token(refresh_typed, TEST_SECRET)
    none_alg = jwt.encode({**base, "typ": "access"}, None, algorithm="none")
    with pytest.raises(security.TokenError):
        security.decode_access_token(none_alg, TEST_SECRET)
    missing = jwt.encode({"sub": str(uid), "typ": "access"}, TEST_SECRET, algorithm="HS256")
    with pytest.raises(security.TokenError):
        security.decode_access_token(missing, TEST_SECRET)


def test_refresh_token_hashing():
    a, b = security.new_refresh_token(), security.new_refresh_token()
    assert a != b and len(a) >= 64
    assert security.hash_refresh_token(a) == security.hash_refresh_token(a)
    assert security.hash_refresh_token(a) != security.hash_refresh_token(b)
    assert len(security.hash_refresh_token(a)) == 64 and a not in security.hash_refresh_token(a)


@pytest.mark.parametrize(
    ("method", "cookie", "header", "expected"),
    [
        ("GET", True, None, True),
        ("POST", True, None, False),
        ("POST", True, "0", False),
        ("POST", True, "1", True),
        ("DELETE", True, None, False),
        ("POST", False, None, True),  # bearer auth is not ambient, no CSRF risk
    ],
)
def test_csrf_rule(method, cookie, header, expected):
    assert security.csrf_ok(method, cookie, header) is expected
