from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class TripInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class ErrorResponse(BaseModel):
    detail: str


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"


class SourceTemplate(BaseModel):
    id: str
    name: str
    status: str
    route_ready: bool


class SourceAuthorRoute(BaseModel):
    id: UUID
    version: int
    author_id: UUID
    author_name: str
    title: str
    description: str
    cover_url: str | None
