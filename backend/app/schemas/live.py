import uuid
from typing import Annotated

from pydantic import BaseModel, Field

TAB = r"^[A-Za-z0-9_-]{8,40}$"


class HereIn(BaseModel):
    tab_id: str = Field(pattern=TAB)
    page_id: str = Field(default="", max_length=64)
    selected: list[Annotated[str, Field(max_length=64)]] = Field(default=[], max_length=50)


class PageHere(BaseModel):
    page_id: str
    can_edit: bool
    selected: list[str]


class Person(BaseModel):
    user_id: uuid.UUID
    name: str
    pages: list[PageHere]


class PeopleOut(BaseModel):
    people: list[Person]
