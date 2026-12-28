import uuid

from pydantic import BaseModel, Field

TAB = r"^[A-Za-z0-9_-]{8,40}$"


class HereIn(BaseModel):
    tab_id: str = Field(pattern=TAB)
    page_id: str = Field(default="", max_length=64)


class PageHere(BaseModel):
    page_id: str
    can_edit: bool


class Person(BaseModel):
    user_id: uuid.UUID
    name: str
    pages: list[PageHere]


class PeopleOut(BaseModel):
    people: list[Person]
