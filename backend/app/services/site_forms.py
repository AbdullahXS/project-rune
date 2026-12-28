"""Contact forms of published pages: the checked definition, the only HTML a form is ever written
as, and what a sent one must look like (ADR-0035).

The upload only says which fields a form has. Everything here is written by the server.
"""

import hashlib
import hmac
import json
import re
import time
from html import escape
from typing import Literal
from urllib.parse import parse_qs

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from app.core.config import Settings
from app.core.crypto import derive_key
from app.core.errors import AppError

MAX_FORMS = 20
STAMP_SECONDS = 7 * 24 * 3600
LENGTHS = {"text": 200, "email": 254, "long": 5000, "check": 3}
HONEYPOT = "_url"

_EMAIL = re.compile(r"[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+")
# A form that asks for one of these is refused. A word list: it cannot read intent.
_SECRET = re.compile(
    r"pass\s*-?\s*(word|wd|code|phrase)|\bpin\b|\bcvv2?\b|\bcvc\b|\biban\b|security\s*code"
    r"|(credit|debit|bank)\s*-?\s*card|card\s*-?\s*(number|no\b)|account\s*number",
    re.IGNORECASE,
)
_CONTROLS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_STAMP = re.compile(rb"<rune-stamp (n_[A-Za-z0-9]{6,32})>")


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class FormField(_Strict):
    id: str = Field(pattern=r"^f[a-z0-9]{1,11}\z")
    label: str = Field(min_length=1, max_length=100)
    kind: Literal["text", "email", "long", "check"]
    required: bool = False


class Form(_Strict):
    id: str = Field(pattern=r"^n_[A-Za-z0-9]{6,32}\z")
    fields: list[FormField] = Field(min_length=1, max_length=12)
    button: str = Field(min_length=1, max_length=40)
    thanks: str = Field(min_length=1, max_length=300)

    @model_validator(mode="after")
    def _names_differ(self) -> "Form":
        if len({f.id for f in self.fields}) != len(self.fields):
            raise ValueError("two fields have the same id")
        return self


def read_definition(path: str, raw: str) -> Form:
    refused = AppError(422, "unsafe_site", f"{path}: a form cannot be read", {"file": path})
    try:
        form = Form.model_validate(json.loads(raw))
    except (ValueError, ValidationError, RecursionError) as exc:
        raise refused from exc
    if any(_SECRET.search(f.label) for f in form.fields):
        raise AppError(422, "secret_field", "A form must not ask for passwords or payment details")
    return form


def stamp_slot(key: str) -> str:
    """Stands where the time goes. No text of a user can contain it: `<` is always escaped."""
    return f"<rune-stamp {key}>"


def _control(field: FormField, value: str) -> str:
    name = f'name="{field.id}"' + (" required" if field.required else "")
    limit = LENGTHS[field.kind]
    if field.kind == "long":
        return f'<textarea {name} maxlength="{limit}">{escape(value, quote=False)}</textarea>'
    if field.kind == "check":
        return f'<input type="checkbox" {name} value="yes"{" checked" if value else ""}>'
    return f'<input type="{field.kind}" {name} maxlength="{limit}" value="{escape(value)}">'


def write_form(
    form: Form, attributes: str, stamp: str, values: dict[str, str] | None = None
) -> str:
    """The form as a visitor gets it. `attributes` is already escaped; it posts to its own site."""
    values = values or {}
    parts = [
        f'<form{attributes} method="post" action="_send" accept-charset="utf-8">',
        f'<input type="hidden" name="_form" value="{form.id}">',
        f'<input type="hidden" name="_time" value="{stamp}">',
        # People do not see it; a program that fills in everything does.
        '<div style="position:absolute;left:-10000px" aria-hidden="true">'
        f'<input type="text" name="{HONEYPOT}" aria-label="Leave empty" tabindex="-1" '
        'autocomplete="off"></div>',
    ]
    for field in form.fields:
        control = _control(field, values.get(field.id, ""))
        name = f"<span>{escape(field.label, quote=False)}</span>"
        if field.kind == "check":
            parts.append(f'<label class="rfc">{control}{name}</label>')
        else:
            parts.append(f"<label>{name}{control}</label>")
    parts.append(f'<button type="submit">{escape(form.button, quote=False)}</button></form>')
    return "".join(parts)


def _signature(settings: Settings, site_id: object, key: str, issued: int) -> str:
    message = f"{site_id}|{key}|{issued}".encode()
    return hmac.new(derive_key(settings, "publish-form"), message, hashlib.sha256).hexdigest()


def stamp(settings: Settings, site_id: object, key: str, issued: int | None = None) -> str:
    issued = int(time.time()) if issued is None else issued
    return f"{issued}.{_signature(settings, site_id, key, issued)}"


def stamp_page(settings: Settings, site_id: object, page: bytes) -> bytes:
    return _STAMP.sub(lambda m: stamp(settings, site_id, m[1].decode()).encode(), page)


def stamp_age(settings: Settings, site_id: object, key: str, value: str) -> float | None:
    """Seconds since this server gave the stamp out; None when it did not."""
    issued, _, signature = value.partition(".")
    if not (issued.isascii() and issued.isdigit() and len(issued) < 16):
        return None
    expected = _signature(settings, site_id, key, int(issued))
    if not hmac.compare_digest(expected.encode(), signature.encode()):
        return None
    return time.time() - int(issued)


def parse_body(body: bytes) -> dict[str, str]:
    """A urlencoded body; anything with too many fields is nothing."""
    try:
        fields = parse_qs(
            body.decode("utf-8", "replace"), max_num_fields=20, keep_blank_values=True
        )
    except ValueError:
        return {}
    return {k: v[0] for k, v in fields.items()}


def clean_values(form: Form, sent: dict[str, str]) -> tuple[dict[str, str], str | None]:
    """Each field's value made plain text, and what is wrong with them, if anything."""
    values: dict[str, str] = {}
    wrong: str | None = None
    for field in form.fields:
        value = sent.get(field.id, "").replace("\r\n", "\n").replace("\r", "\n")
        value = _CONTROLS.sub("", value).strip()
        if field.kind in ("text", "email"):
            value = " ".join(value.split("\n"))
        if field.kind == "check":
            value = "yes" if value else ""
        label = field.label
        if len(value) > LENGTHS[field.kind]:
            wrong = wrong or f"{label}: too long"
            value = value[: LENGTHS[field.kind]]
        elif field.required and not value:
            wrong = wrong or f"{label}: needed"
        elif field.kind == "email" and value and not _EMAIL.fullmatch(value):
            wrong = wrong or f"{label}: not an email address"
        values[field.id] = value
    if wrong is None and not any(values.values()):
        wrong = "Nothing was filled in"
    return values, wrong


def answers(form: Form, values: dict[str, str]) -> list[list[str]]:
    return [[f.label, values[f.id]] for f in form.fields]
