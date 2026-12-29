"""What of a project a delivered file shows: some of its pages, one film, or all of it."""

from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class Scope:
    pages: tuple[str, ...] = ()
    film: str | None = None

    @classmethod
    def of(cls, recipe: dict[str, Any] | None) -> "Scope":
        recipe = recipe or {}
        one = recipe.get("pageId")
        pages = recipe.get("pageIds") or ([one] if one else [])
        return cls(tuple(pages), recipe.get("compositionId"))

    @classmethod
    def read(cls, value: "Scope | str | None") -> "Scope":
        """A page alone may be given by its id."""
        if isinstance(value, Scope):
            return value
        return cls((value,)) if value else cls()

    def gone(self, document: dict[str, Any]) -> bool:
        """Nothing of what the file showed is in the project any more."""
        if self.film is not None:
            return self.film not in (document.get("compositions") or {})
        return bool(self.pages) and not any(p in document["pages"] for p in self.pages)
