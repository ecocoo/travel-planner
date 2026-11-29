from typing import Any
from uuid import UUID

from sqlalchemy import func, insert, select
from sqlalchemy.ext.asyncio import AsyncConnection

from backend.app.infrastructure.db.models.tables import (
    author_route_publications,
    author_routes,
)


def current_publications():
    return author_route_publications.join(
        author_routes,
        (author_routes.c.id == author_route_publications.c.route_id)
        & (author_routes.c.published_version == author_route_publications.c.version),
    )


async def find_current(
    connection: AsyncConnection, route_id: UUID
) -> dict[str, Any] | None:
    result = await connection.execute(
        select(author_route_publications)
        .select_from(current_publications())
        .where(author_routes.c.status == "published", author_routes.c.id == route_id)
    )
    row = result.mappings().one_or_none()
    return {**row["payload"], "published_at": row["published_at"]} if row else None


async def create(
    connection: AsyncConnection, route_id: UUID, version: int, payload: dict[str, Any]
) -> dict[str, Any]:
    result = await connection.execute(
        insert(author_route_publications)
        .values(route_id=route_id, version=version, payload=payload)
        .returning(author_route_publications.c.published_at)
    )
    return {**payload, "published_at": result.scalar_one()}


async def list_current(
    connection: AsyncConnection,
    city_id: str | None,
    author_id: UUID | None,
    category_id: str | None,
    limit: int,
    offset: int,
) -> dict[str, Any]:
    table = author_route_publications
    filters = [author_routes.c.status == "published"]
    if city_id is not None:
        filters.append(table.c.payload["city_id"].astext == city_id)
    if author_id is not None:
        filters.append(author_routes.c.owner_id == author_id)
    if category_id is not None:
        filters.append(table.c.payload["category_ids"].contains([category_id]))
    total = await connection.scalar(
        select(func.count()).select_from(current_publications()).where(*filters)
    )
    result = await connection.execute(
        select(table.c.payload.op("-")("days").label("payload"), table.c.published_at)
        .select_from(current_publications())
        .where(*filters)
        .order_by(table.c.published_at.desc(), table.c.route_id)
        .limit(limit)
        .offset(offset)
    )
    items = [
        {**row["payload"], "published_at": row["published_at"]}
        for row in result.mappings()
    ]
    return {"items": items, "total": total, "limit": limit, "offset": offset}
