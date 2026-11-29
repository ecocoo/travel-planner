from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, Response

from backend.app.api.dependencies import AuthorRoutes, GuideAccount
from backend.app.api.schemas.author_routes import (
    AuthorItineraryUpdate,
    AuthorRouteAction,
    AuthorRouteCreate,
    AuthorRouteDetail,
    AuthorRouteSummary,
    AuthorRouteUpdate,
)
from backend.app.api.schemas.catalog import Page
from backend.app.api.schemas.published_routes import PublicationResult

router = APIRouter(prefix="/api/v1/author-routes", tags=["author routes"])


@router.post("", response_model=AuthorRouteDetail, status_code=201)
async def create_route(
    data: AuthorRouteCreate, account: GuideAccount, service: AuthorRoutes
) -> AuthorRouteDetail:
    values = data.model_dump()
    values["cover_url"] = str(data.cover_url) if data.cover_url else None
    return AuthorRouteDetail.model_validate(
        await service.create_route(account["id"], values)
    )


@router.get("", response_model=Page[AuthorRouteSummary])
async def list_routes(
    account: GuideAccount,
    service: AuthorRoutes,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Page[AuthorRouteSummary]:
    return Page[AuthorRouteSummary].model_validate(
        await service.list_routes(account["id"], limit, offset)
    )


@router.get("/{route_id}", response_model=AuthorRouteDetail)
async def get_route(
    route_id: UUID, account: GuideAccount, service: AuthorRoutes
) -> AuthorRouteDetail:
    return AuthorRouteDetail.model_validate(
        await service.get_route(route_id, account["id"])
    )


@router.patch("/{route_id}", response_model=AuthorRouteDetail)
async def update_route(
    route_id: UUID,
    data: AuthorRouteUpdate,
    account: GuideAccount,
    service: AuthorRoutes,
) -> AuthorRouteDetail:
    values = data.model_dump(exclude_unset=True, exclude={"expected_revision"})
    if data.cover_url is not None:
        values["cover_url"] = str(data.cover_url)
    return AuthorRouteDetail.model_validate(
        await service.update_route(
            route_id, account["id"], data.expected_revision, values
        )
    )


@router.put("/{route_id}/itinerary", response_model=AuthorRouteDetail)
async def replace_itinerary(
    route_id: UUID,
    data: AuthorItineraryUpdate,
    account: GuideAccount,
    service: AuthorRoutes,
) -> AuthorRouteDetail:
    return AuthorRouteDetail.model_validate(
        await service.replace_itinerary(
            route_id,
            account["id"],
            data.expected_revision,
            data.days_count,
            data.model_dump()["days"],
        )
    )


@router.delete("/{route_id}", status_code=204)
async def delete_route(
    route_id: UUID,
    account: GuideAccount,
    service: AuthorRoutes,
    expected_revision: Annotated[int, Query(ge=1)],
) -> Response:
    await service.delete_route(route_id, account["id"], expected_revision)
    return Response(status_code=204)


@router.post("/{route_id}/publish", response_model=PublicationResult)
async def publish_route(
    route_id: UUID,
    data: AuthorRouteAction,
    account: GuideAccount,
    service: AuthorRoutes,
) -> PublicationResult:
    return PublicationResult.model_validate(
        await service.publish(
            route_id, account["id"], data.expected_revision, account["name"]
        )
    )


@router.post("/{route_id}/unpublish", response_model=AuthorRouteDetail)
async def unpublish_route(
    route_id: UUID,
    data: AuthorRouteAction,
    account: GuideAccount,
    service: AuthorRoutes,
) -> AuthorRouteDetail:
    return AuthorRouteDetail.model_validate(
        await service.unpublish(route_id, account["id"], data.expected_revision)
    )
