"""Web push: a message only the receiving browser can read (RFC 8291), signed by us (RFC 8292).

`python -m app.core.push_crypto` prints a new key for VAPID_PRIVATE_KEY.
"""

import base64
import os
import re
import time
from urllib.parse import urlsplit

import jwt
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

_CURVE = ec.SECP256R1()
_RECORD = 4096
_BASE64URL = re.compile(r"[A-Za-z0-9_-]+")


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def unb64(text: str) -> bytes:
    """ValueError for anything but base64url. Python itself skips what does not belong there."""
    text = text.rstrip("=")
    if not _BASE64URL.fullmatch(text):
        raise ValueError("not base64url")
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _point(key: ec.EllipticCurvePublicKey) -> bytes:
    return key.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)


def new_private_key() -> str:
    number = ec.generate_private_key(_CURVE).private_numbers().private_value
    return b64(number.to_bytes(32, "big"))


def private_key(text: str) -> ec.EllipticCurvePrivateKey:
    """ValueError unless it is a P-256 key: 32 bytes as base64url."""
    data = unb64(text)
    if len(data) != 32:
        raise ValueError("a key has 32 bytes")
    return ec.derive_private_key(int.from_bytes(data, "big"), _CURVE)


def public_key(private: str) -> str:
    """What the browser needs to accept notices signed with this key."""
    return b64(_point(private_key(private).public_key()))


def check_keys(p256dh: str, auth: str) -> None:
    """ValueError unless a browser could have made these."""
    ec.EllipticCurvePublicKey.from_encoded_point(_CURVE, unb64(p256dh))
    if len(unb64(auth)) != 16:
        raise ValueError("the secret must have 16 bytes")


def _derive(secret: bytes, salt: bytes, info: bytes, length: int) -> bytes:
    return HKDF(hashes.SHA256(), length, salt, info).derive(secret)


def encrypt(
    text: bytes,
    p256dh: str,
    auth: str,
    *,
    own: ec.EllipticCurvePrivateKey | None = None,
    salt: bytes | None = None,
) -> bytes:
    """`own` and `salt` are only given by the test with the numbers of the standard."""
    own = own or ec.generate_private_key(_CURVE)
    salt = salt or os.urandom(16)
    theirs = unb64(p256dh)
    mine = _point(own.public_key())
    shared = own.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(_CURVE, theirs))
    secret = _derive(shared, unb64(auth), b"WebPush: info\0" + theirs + mine, 32)
    key = _derive(secret, salt, b"Content-Encoding: aes128gcm\0", 16)
    nonce = _derive(secret, salt, b"Content-Encoding: nonce\0", 12)
    head = salt + _RECORD.to_bytes(4, "big") + bytes([len(mine)]) + mine
    return head + AESGCM(key).encrypt(nonce, text + b"\x02", None)


def authorization(private: str, subject: str, endpoint: str) -> str:
    parts = urlsplit(endpoint)
    claims = {
        "aud": f"{parts.scheme}://{parts.netloc}",
        "exp": int(time.time()) + 12 * 3600,
        "sub": subject,
    }
    token = jwt.encode(claims, private_key(private), algorithm="ES256")
    return f"vapid t={token}, k={public_key(private)}"


if __name__ == "__main__":
    print(new_private_key())
