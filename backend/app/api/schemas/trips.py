from datetime import date, datetime, timedelta
from typing import Literal, Self
from uuid import UUID

from pydantic import BaseModel, Field, model_validator

from backend.app.api.schemas.author_routes import AuthorStopInput
from backend.app.api.schemas.catalog import Attribution, PlaceSummary
from backend.app.api.schemas.common import SourceAuthorRoute, SourceTemplate, TripInput
from backend.app.api.schemas.generation import RoutePreview
from backend.app.application.preferences import TravelPreferences
from backend.app.domain.itinerary import VisitMode
from backend.app.domain.trips import validate_date_range


class GuestSession(BaseModel):
    access_token: str
    token_type: str = "bearer"


class TripCreate(TripInput):
    title: str = Field(min_length=1, max_length=200)
    city_id: str = Field(min_length=1, max_length=100)
    start_date: date
    end_date: date
    preferences: TravelPreferences | None = None

    @model_validator(mode="after")
    def validate_dates(self) -> Self:
        validate_date_range(self.start_date, self.end_date)
        return self


class TripUpdate(TripInput):
    expected_revision: int = Field(ge=1)
    title: str | None = Field(default=None, min_length=1, max_length=200)
    city_id: str | None = Field(default=None, min_length=1, max_length=100)
    start_date: date | None = None
    end_date: date | None = None
    preferences: TravelPreferences | None = None

    @model_validator(mode="after")
    def reject_null_changes(self) -> Self:
        if any(getattr(self, key) is None for key in self.model_fields_set):
            raise ValueError("Changed fields must have non-null values")
        return self


class StopInput(AuthorStopInput):
    notes: str = Field(default="", max_length=2000)
    pinned: bool | None = None


class StopPlaceUpdate(TripInput):
    expected_revision: int = Field(ge=1)
    place_id: str = Field(min_length=1, max_length=200)


class DayInput(TripInput):
    day_number: int = Field(ge=1, le=366)
    stops: list[StopInput] = Field(default_factory=list, max_length=100)


class ItineraryUpdate(TripInput):
    expected_revision: int = Field(ge=1)
    days: list[DayInput] = Field(max_length=366)

    @model_validator(mode="after")
    def validate_unique_ids(self) -> Self:
        numbers = [day.day_number for day in self.days]
        if len(numbers) != len(set(numbers)):
            raise ValueError("Day numbers must be unique")
        ids = [stop.id for day in self.days for stop in day.stops]
        if len(ids) != len(set(ids)):
            raise ValueError("Stop IDs must be unique across the itinerary")
        return self


class TripPlanSave(TripInput):
    expected_revision: int = Field(ge=1)
    plan: RoutePreview

    def itinerary(self) -> ItineraryUpdate:
        return ItineraryUpdate(
            expected_revision=self.expected_revision,
            days=[
                DayInput(
                    day_number=day.day_number,
                    stops=[
                        StopInput(
                            id=stop.id,
                            place_id=stop.place_id,
                            name=stop.name if stop.place_id is None else None,
                            latitude=stop.latitude if stop.place_id is None else None,
                            longitude=stop.longitude if stop.place_id is None else None,
                            duration_minutes=stop.duration_minutes,
                            notes=stop.notes,
                            pinned=stop.pinned,
                            visit_mode=stop.visit_mode,
                            description=stop.description,
                            recommendations=stop.recommendations,
                        )
                        for stop in day.stops
                    ],
                )
                for day in self.plan.days
            ],
        )

    @model_validator(mode="after")
    def validate_program(self) -> Self:
        self.itinerary()
        days = self.plan.days
        if not 1 <= len(days) <= 14:
            raise ValueError("A saved plan must contain 1 to 14 days")
        if [day.day_number for day in days] != list(range(1, len(days) + 1)):
            raise ValueError("Plan days must be consecutive and ordered")
        if any(
            day.date != days[0].date + timedelta(days=index)
            for index, day in enumerate(days)
        ):
            raise ValueError("Plan dates must be consecutive")
        return self


class SavedTripPlan(BaseModel):
    saved_at: datetime
    status: Literal["current", "stale"]
    result: RoutePreview


class TripSummary(BaseModel):
    id: UUID
    title: str
    city_id: str
    start_date: date
    end_date: date
    revision: int
    created_at: datetime
    updated_at: datetime
    source_template: SourceTemplate | None = None
    source_author_route: SourceAuthorRoute | None = None
    preferences: TravelPreferences | None = None
    plan_status: Literal["none", "current", "stale"] = "none"


class TripStop(BaseModel):
    id: UUID
    place_id: str | None
    name: str | None
    latitude: float | None
    longitude: float | None
    description: str
    recommendations: str
    position: int
    duration_minutes: int | None
    notes: str
    pinned: bool
    visit_mode: VisitMode | None
    place: PlaceSummary | None


class TripDay(BaseModel):
    day_number: int
    date: date
    stops: list[TripStop]


class TripDetail(TripSummary):
    days: list[TripDay]
    saved_plan: SavedTripPlan | None = None
    attribution: Attribution = Field(default_factory=Attribution)
