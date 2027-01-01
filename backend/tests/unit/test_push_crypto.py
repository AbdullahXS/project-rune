"""The numbers are the example of RFC 8291, section 5."""

import base64
import time

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from pydantic import ValidationError

from app.core import push_crypto as push
from app.core.config import Settings
from tests.push_browser import Browser

P256DH = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"
RECEIVER = "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94"
AUTH = "BTBZMqHH6r4Tts7J_aSIgg"
SENDER = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"
SALT = "DGv6ra1nlYgDCS1FRnbzlw"
TEXT = b"When I grow up, I want to be a watermelon"
BODY = (
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmY"
    "WAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexS"
    "gSxsj_Qulcy4a-fN"
)


def test_it_is_the_encryption_of_the_standard():
    own = push.private_key(SENDER)
    assert push.b64(push.encrypt(TEXT, P256DH, AUTH, own=own, salt=push.unb64(SALT))) == BODY


def test_the_browser_of_the_standard_reads_it():
    """The other half, written here on its own, so that the server tests can read as a browser."""
    browser = Browser(push.private_key(RECEIVER), push.unb64(AUTH))
    assert browser.p256dh == P256DH
    assert browser.read(push.unb64(BODY)) == TEXT
    assert browser.read(push.encrypt("Größe".encode(), P256DH, AUTH)).decode() == "Größe"


def test_two_messages_never_look_alike():
    assert push.encrypt(b"a", P256DH, AUTH) != push.encrypt(b"a", P256DH, AUTH)


def test_the_signature_is_what_rfc_8292_asks_for():
    private = push.new_private_key()
    value = push.authorization(
        private, "mailto:ops@example.com", "https://push.example.net:8443/send/abc?x=1"
    )
    scheme, _, rest = value.partition(" ")
    fields = dict(part.strip().split("=", 1) for part in rest.split(","))
    assert scheme == "vapid" and fields.keys() == {"t", "k"}
    key = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), push.unb64(fields["k"]))
    claims = jwt.decode(
        fields["t"], key, algorithms=["ES256"], audience="https://push.example.net:8443"
    )
    assert claims["sub"] == "mailto:ops@example.com"
    assert 0 < claims["exp"] - time.time() <= 24 * 3600
    assert fields["k"] == push.public_key(private) and len(fields["k"]) == 87


@pytest.mark.parametrize(
    ("key", "auth"),
    [("AAAA", AUTH), (P256DH, "AAAA"), ("%%", AUTH), ("", AUTH), (P256DH, ""), (P256DH[:-2], AUTH)],
)
def test_keys_no_browser_makes_are_refused(key, auth):
    with pytest.raises(ValueError):
        push.check_keys(key, auth)


def _settings(**changes) -> Settings:
    return Settings(jwt_secret="x" * 40, _env_file=None, **changes)


def test_the_setting_is_off_when_empty_and_checked_when_not():
    assert not _settings().vapid_private_key
    assert not _settings(vapid_private_key="").vapid_private_key
    key = push.new_private_key()
    assert _settings(vapid_private_key=key, contact="ops@example.com").push_subject == (
        "mailto:ops@example.com"
    )
    site = {"vapid_private_key": key, "public_app_url": "https://studio.example.com"}
    assert _settings(**site).push_subject == "https://studio.example.com"
    zero = base64.urlsafe_b64encode(bytes(32)).decode()
    for bad in ("secret-word", "AAAA", zero):
        with pytest.raises(ValidationError, match="VAPID_PRIVATE_KEY") as refused:
            _settings(vapid_private_key=bad, contact="ops@example.com")
        assert bad not in str(refused.value)  # it goes to the log
    # Nobody a push service could write to: some of them refuse such a sender.
    with pytest.raises(ValidationError, match="VAPID_SUBJECT"):
        _settings(vapid_private_key=key)
