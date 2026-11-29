from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query

from backend.app.api.dependencies import Guest, PublishedRoutes, Trips
from backend.app.api.schemas.catalog import Page
from backend.app.api.schemas.published_routes import (
    PublishedRouteCopy,
    PublishedRouteDetail,
    PublishedRouteSummary,
)
from backend.app.api.schemas.trips import TripDetail

router = APIRouter(prefix="/api/v1/published-routes", tags=["published routes"])


@router.get("", response_model=Page[PublishedRouteSummary])
async def list_routes(
    service: PublishedRoutes,
    city_id: Annotated[str | None, Query(min_length=1, max_length=100)] = None,
    author_id: UUID | None = None,
    category_id: Annotated[str | None, Query(min_length=1, max_length=100)] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Page[PublishedRouteSummary]:
    return Page[PublishedRouteSummary].model_validate(
        await service.list_routes(city_id, author_id, category_id, limit, offset)
    )


@router.get("/{route_id}", response_model=PublishedRouteDetail)
async def get_route(route_id: UUID, service: PublishedRoutes) -> PublishedRouteDetail:
    return PublishedRouteDetail.model_validate(await service.get_route(route_id))


@router.post("/{route_id}/copy", response_model=TripDetail, status_code=201)
async def copy_route(
    route_id: UUID, data: PublishedRouteCopy, owner_id: Guest, service: Trips
) -> TripDetail:
    return TripDetail.model_validate(
        await service.create_from_publication(
            route_id, owner_id, data.version, data.start_date, data.end_date, data.title
        )
    )
