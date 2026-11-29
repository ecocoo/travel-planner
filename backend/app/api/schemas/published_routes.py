from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field, HttpUrl

from backend.app.api.schemas.author_routes import AuthorDay, AuthorRouteDetail
from backend.app.api.schemas.catalog import Attribution
from backend.app.api.schemas.route_templates import RouteTemplateCopy


class PublishedRouteSummary(BaseModel):
    id: UUID
    version: int
    author_id: UUID
    author_name: str
    title: str
    city_id: str
    description: str
    cover_url: HttpUrl | None
    category_ids: list[str]
    days_count: int
    published_at: datetime


class PublishedRouteDetail(PublishedRouteSummary):
    days: list[AuthorDay]
    attribution: Attribution = Field(default_factory=Attribution)


class PublicationResult(BaseModel):
    route: AuthorRouteDetail
    publication: PublishedRouteDetail


class PublishedRouteCopy(RouteTemplateCopy):
    version: int = Field(ge=1)
