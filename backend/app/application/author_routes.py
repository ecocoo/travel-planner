from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import RowMapping
from sqlalchemy.ext.asyncio import AsyncConnection

from backend.app.application.exceptions import (
    ConflictError,
    InvalidRequestError,
    NotFoundError,
)
from backend.app.infrastructure.repositories import (
    author_routes,
    guides,
    publications,
    trips,
)


class AuthorRouteService:
    def __init__(self, connection: AsyncConnection) -> None:
        self.connection = connection

    async def _owned(
        self, route_id: UUID, owner_id: UUID, revision: int | None = None
    ) -> RowMapping:
        route = await author_routes.find_owned(self.connection, route_id, owner_id)
        if route is None:
            raise NotFoundError("Author route not found")
        if revision is not None and revision != route["revision"]:
            raise ConflictError(
                "Author route changed. Fetch the latest revision and retry"
            )
        return route

    async def _detail(self, route: RowMapping) -> dict[str, Any]:
        days = [
            {"day_number": day, "stops": []}
            for day in range(1, route["days_count"] + 1)
        ]
        for stop in await author_routes.list_stops(self.connection, route["id"]):
            days[stop["day_number"] - 1]["stops"].append(dict(stop))
        return {
            **route,
            "days": days,
            "category_ids": await author_routes.category_ids(
                self.connection, route["id"]
            ),
        }

    async def _validate_catalogue(self, city_id: str, categories: list[str]) -> None:
        if len(categories) != len(set(categories)):
            raise InvalidRequestError("Category IDs must be unique")
        if not await guides.valid_catalogue_ids(self.connection, [city_id], categories):
            raise InvalidRequestError("Unknown city_id or category_id")

    async def _replace_stops(
        self, route: RowMapping, days: list[dict[str, Any]]
    ) -> None:
        rows = [
            {
                "route_id": route["id"],
                "day_number": day["day_number"],
                "position": position,
                **stop,
            }
            for day in days
            for position, stop in enumerate(day["stops"], start=1)
        ]
        ids = {row["place_id"] for row in rows if row["place_id"] is not None}
        if (
            await trips.find_places_in_city(self.connection, ids, route["city_id"])
            != ids
        ):
            raise InvalidRequestError("Catalogue places must belong to the route city")
        if await author_routes.has_foreign_stop(
            self.connection, route["id"], [row["id"] for row in rows]
        ):
            raise ConflictError("Stop ID is already in use")
        await author_routes.replace_stops(self.connection, route["id"], rows)

    async def create_route(
        self, owner_id: UUID, values: dict[str, Any]
    ) -> dict[str, Any]:
        days = values.pop("days")
        categories = values.pop("category_ids")
        await self._validate_catalogue(values["city_id"], categories)
        route = await author_routes.create(self.connection, uuid4(), owner_id, values)
        await author_routes.replace_categories(self.connection, route["id"], categories)
        await self._replace_stops(route, days)
        return await self._detail(route)

    async def get_route(self, route_id: UUID, owner_id: UUID) -> dict[str, Any]:
        return await self._detail(await self._owned(route_id, owner_id))

    async def list_routes(
        self, owner_id: UUID, limit: int, offset: int
    ) -> dict[str, Any]:
        return await author_routes.list_owned(self.connection, owner_id, limit, offset)

    async def update_route(
        self, route_id: UUID, owner_id: UUID, revision: int, values: dict[str, Any]
    ) -> dict[str, Any]:
        route = await self._owned(route_id, owner_id, revision)
        categories = values.pop("category_ids", None)
        city_id = values.get("city_id", route["city_id"])
        await self._validate_catalogue(city_id, categories or [])
        stops = await author_routes.list_stops(self.connection, route_id)
        places = {stop["place_id"] for stop in stops if stop["place_id"] is not None}
        if await trips.find_places_in_city(self.connection, places, city_id) != places:
            raise ConflictError("Existing catalogue stops conflict with the new city")
        if categories is not None:
            await author_routes.replace_categories(
                self.connection, route_id, categories
            )
        updated = await author_routes.update_route(self.connection, route_id, values)
        return await self._detail(updated)

    async def replace_itinerary(
        self,
        route_id: UUID,
        owner_id: UUID,
        revision: int,
        days_count: int,
        days: list[dict[str, Any]],
    ) -> dict[str, Any]:
        route = await self._owned(route_id, owner_id, revision)
        await self._replace_stops(route, days)
        updated = await author_routes.update_route(
            self.connection, route_id, {"days_count": days_count}
        )
        return await self._detail(updated)

    async def delete_route(self, route_id: UUID, owner_id: UUID, revision: int) -> None:
        await self._owned(route_id, owner_id, revision)
        await author_routes.delete_route(self.connection, route_id)

    async def publish(
        self, route_id: UUID, owner_id: UUID, revision: int, author_name: str
    ) -> dict[str, Any]:
        route = await self._owned(route_id, owner_id, revision)
        detail = await self._detail(route)
        if route["status"] == "published" and route["published_revision"] == revision:
            publication = await publications.find_current(self.connection, route_id)
            return {"route": detail, "publication": publication}
        if not route["title"].strip() or not route["description"].strip():
            raise InvalidRequestError("Publication requires a title and description")
        if not any(day["stops"] for day in detail["days"]):
            raise InvalidRequestError("Publication requires at least one stop")
        version = route["published_version"] + 1
        payload = {
            key: detail[key]
            for key in (
                "title",
                "city_id",
                "description",
                "cover_url",
                "category_ids",
                "days_count",
            )
        }
        payload.update(
            id=str(route_id),
            version=version,
            author_id=str(owner_id),
            author_name=author_name,
        )
        payload["days"] = [
            {
                "day_number": day["day_number"],
                "stops": [
                    {
                        **{
                            key: stop[key]
                            for key in (
                                "place_id",
                                "name",
                                "latitude",
                                "longitude",
                                "description",
                                "recommendations",
                                "duration_minutes",
                                "visit_mode",
                                "position",
                                "place",
                            )
                        },
                        "id": str(stop["id"]),
                    }
                    for stop in day["stops"]
                ],
            }
            for day in detail["days"]
        ]
        publication = await publications.create(
            self.connection, route_id, version, payload
        )
        updated = await author_routes.update_route(
            self.connection,
            route_id,
            {
                "status": "published",
                "published_version": version,
                "published_revision": revision + 1,
            },
        )
        return {"route": await self._detail(updated), "publication": publication}

    async def unpublish(
        self, route_id: UUID, owner_id: UUID, revision: int
    ) -> dict[str, Any]:
        route = await self._owned(route_id, owner_id, revision)
        if route["status"] == "published":
            route = await author_routes.update_route(
                self.connection, route_id, {"status": "draft"}
            )
        return await self._detail(route)
