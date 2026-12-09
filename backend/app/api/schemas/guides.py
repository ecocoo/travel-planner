import re
from datetime import datetime
from typing import Annotated, Self
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    HttpUrl,
    field_validator,
    model_validator,
)

CatalogueId = Annotated[str, Field(min_length=1, max_length=100)]


class GuideProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    expected_revision: int = Field(ge=0)
    description: str = Field(default="", max_length=2000)
    photo_url: HttpUrl | None = None
    telegram_username: str | None = None
    phone: str | None = None
    city_ids: list[CatalogueId] = Field(default_factory=list, max_length=100)
    category_ids: list[CatalogueId] = Field(default_factory=list, max_length=100)

    @field_validator("telegram_username")
    @classmethod
    def normalize_telegram(cls, value: str | None) -> str | None:
        if not value:
            return None
        username = value.removeprefix("@")
        if re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{4,31}", username) is None:
            raise ValueError(
                "Use a Telegram username with 5 to 32 letters, digits or underscores"
            )
        return username

    @field_validator("phone")
    @classmethod
    def normalize_phone(cls, value: str | None) -> str | None:
        if not value:
            return None
        number = re.sub(r"[\s()\-]", "", value)
        if re.fullmatch(r"\+[1-9][0-9]{7,14}", number) is None:
            raise ValueError("Use an international phone number beginning with +")
        return number

    @model_validator(mode="after")
    def unique_catalogue_ids(self) -> Self:
        if len(self.city_ids) != len(set(self.city_ids)):
            raise ValueError("City IDs must be unique")
        if len(self.category_ids) != len(set(self.category_ids)):
            raise ValueError("Category IDs must be unique")
        return self


class GuideProfile(BaseModel):
    user_id: UUID
    name: str
    description: str
    photo_url: HttpUrl | None
    telegram_username: str | None
    phone: str | None
    city_ids: list[str]
    category_ids: list[str]
    revision: int
    created_at: datetime
    updated_at: datetime
