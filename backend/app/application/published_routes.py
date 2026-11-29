from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncConnection

from backend.app.application.exceptions import NotFoundError
from backend.app.infrastructure.repositories import publications


class PublishedRouteService:
    def __init__(self, connection: AsyncConnection) -> None:
        self.connection = connection

    async def get_route(self, route_id: UUID) -> dict[str, Any]:
        route = await publications.find_current(self.connection, route_id)
        if route is None:
            raise NotFoundError("Published route not found")
        return route

    async def list_routes(
        self,
        city_id: str | None,
        author_id: UUID | None,
        category_id: str | None,
        limit: int,
        offset: int,
    ) -> dict[str, Any]:
        return await publications.list_current(
            self.connection, city_id, author_id, category_id, limit, offset
        )
