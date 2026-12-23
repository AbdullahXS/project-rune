"""The extension manifest. Its JSON Schema is shared with the SDK
(packages/extension-sdk/schema/manifest.schema.json)."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.services import scopes
from app.services.semver import parse_range, parse_version

Module = Literal[
    "creative-studio",
    "business-hub",
    "production-desk",
    "resource-library",
    "collaboration",
    "delivery",
    "integrations",
]


class ConfigField(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: str = Field(pattern=r"^[a-z][a-zA-Z0-9_]{0,39}$")
    type: Literal["string", "number", "boolean", "select", "secret"]
    label: str = Field(min_length=1, max_length=100)
    required: bool = False
    options: list[str] = Field(default_factory=list, max_length=50)
    default: str | float | bool | None = None

    @model_validator(mode="after")
    def _consistent(self):
        if (self.type == "select") != bool(self.options):
            raise ValueError("options belong to select fields, and select fields need them")
        if self.type == "secret" and self.default is not None:
            raise ValueError("a secret cannot have a default")
        return self


class Manifest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    identifier: str = Field(pattern=r"^[a-z0-9-]+(\.[a-z0-9-]+)+$", max_length=100)
    name: str = Field(min_length=1, max_length=100)
    description: str = Field(max_length=1000)
    publisher: str = Field(min_length=1, max_length=100)
    version: str
    appVersion: str  # e.g. ">=0.1.0 <1.0.0"
    entryPoint: str = Field(pattern=r"^[A-Za-z0-9_.-]+\.html$")
    permissions: list[str] = Field(max_length=20)
    modules: list[Module] = Field(min_length=1)
    configuration: list[ConfigField] = Field(default_factory=list, max_length=30)

    @field_validator("version")
    @classmethod
    def _version(cls, value: str) -> str:
        parse_version(value)
        return value

    @field_validator("appVersion")
    @classmethod
    def _range(cls, value: str) -> str:
        parse_range(value)
        return value

    @field_validator("permissions")
    @classmethod
    def _known(cls, value: list[str]) -> list[str]:
        if bad := scopes.unknown(value):
            raise ValueError(f"unknown permissions: {', '.join(bad)}")
        return sorted(set(value))

    @model_validator(mode="after")
    def _unique_keys(self):
        keys = [f.key for f in self.configuration]
        if len(keys) != len(set(keys)):
            raise ValueError("configuration keys must be unique")
        return self
