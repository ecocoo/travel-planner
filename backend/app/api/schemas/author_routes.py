from datetime import datetime
from typing import Self
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, model_validator

from backend.app.api.schemas.catalog import Attribution, PlaceSummary
from backend.app.domain.itinerary import VisitMode


class AuthorInput(BaseModel):
    model_config = ConfigDict(
        extra="forbid", str_strip_whitespace=True, allow_inf_nan=False
    )


class AuthorStopInput(AuthorInput):
    id: UUID = Field(default_factory=uuid4)
    place_id: str | None = Field(default=None, min_length=1, max_length=200)
    name: str | None = Field(default=None, min_length=1, max_length=200)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    description: str = Field(default="", max_length=4000)
    recommendations: str = Field(default="", max_length=2000)
    duration_minutes: int | None = Field(default=None, ge=1, le=1440)
    visit_mode: VisitMode | None = None

    @model_validator(mode="after")
    def validate_source(self) -> Self:
        custom = (self.name, self.latitude, self.longitude)
        if self.place_id is None and any(value is None for value in custom):
            raise ValueError("A custom point requires name, latitude and longitude")
        if self.place_id is not None and any(value is not None for value in custom):
            raise ValueError(
                "Catalogue stops use the name and coordinates from their place"
            )
        return self


class AuthorDayInput(AuthorInput):
    day_number: int = Field(ge=1, le=366)
    stops: list[AuthorStopInput] = Field(default_factory=list, max_length=100)


class AuthorItineraryInput(AuthorInput):
    days_count: int = Field(default=1, ge=1, le=366)
    days: list[AuthorDayInput] = Field(default_factory=list, max_length=366)

    @model_validator(mode="after")
    def validate_days(self) -> Self:
        numbers = [day.day_number for day in self.days]
        if len(numbers) != len(set(numbers)) or any(
            n > self.days_count for n in numbers
        ):
            raise ValueError("Day numbers must be unique and fit days_count")
        ids = [stop.id for day in self.days for stop in day.stops]
        if len(ids) != len(set(ids)):
            raise ValueError("Stop IDs must be unique across the route")
        return self


class AuthorRouteCreate(AuthorItineraryInput):
    title: str = Field(min_length=1, max_length=200)
    city_id: str = Field(min_length=1, max_length=100)
    description: str = Field(default="", max_length=10000)
    cover_url: HttpUrl | None = None
    category_ids: list[str] = Field(default_factory=list, max_length=100)


class AuthorRouteUpdate(AuthorInput):
    expected_revision: int = Field(ge=1)
    title: str | None = Field(default=None, min_length=1, max_length=200)
    city_id: str | None = Field(default=None, min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=10000)
    cover_url: HttpUrl | None = None
    category_ids: list[str] | None = Field(default=None, max_length=100)

    @model_validator(mode="after")
    def reject_null_fields(self) -> Self:
        if any(
            getattr(self, key) is None for key in self.model_fields_set - {"cover_url"}
        ):
            raise ValueError("Only cover_url can be cleared with null")
        return self


class AuthorItineraryUpdate(AuthorItineraryInput):
    expected_revision: int = Field(ge=1)


class AuthorRouteSummary(BaseModel):
    id: UUID
    owner_id: UUID
    title: str
    city_id: str
    description: str
    cover_url: HttpUrl | None
    status: str
    published_version: int
    published_revision: int | None
    days_count: int
    revision: int
    created_at: datetime
    updated_at: datetime


class AuthorStop(AuthorStopInput):
    model_config = ConfigDict(extra="ignore")

    position: int
    place: PlaceSummary | None


class AuthorDay(BaseModel):
    day_number: int
    stops: list[AuthorStop]


class AuthorRouteDetail(AuthorRouteSummary):
    attribution: Attribution = Field(default_factory=Attribution)
    category_ids: list[str]
    days: list[AuthorDay]


class AuthorRouteAction(AuthorInput):
    expected_revision: int = Field(ge=1)
