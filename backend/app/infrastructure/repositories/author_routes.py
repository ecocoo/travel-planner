from collections.abc import Sequence
from typing import Any
from uuid import UUID

from sqlalchemy import RowMapping, delete, func, insert, select, update
from sqlalchemy.ext.asyncio import AsyncConnection

from backend.app.infrastructure.db.models.tables import (
    author_route_categories,
    author_route_stops,
    author_routes,
    places,
)


async def find_owned(
    connection: AsyncConnection, route_id: UUID, owner_id: UUID
) -> RowMapping | None:
    result = await connection.execute(
        select(author_routes)
        .where(
            author_routes.c.id == route_id,
            author_routes.c.owner_id == owner_id,
        )
        .with_for_update()
    )
    return result.mappings().one_or_none()


async def list_owned(
    connection: AsyncConnection, owner_id: UUID, limit: int, offset: int
) -> dict[str, Any]:
    condition = author_routes.c.owner_id == owner_id
    total = await connection.scalar(
        select(func.count()).select_from(author_routes).where(condition)
    )
    result = await connection.execute(
        select(author_routes)
        .where(condition)
        .order_by(author_routes.c.updated_at.desc(), author_routes.c.id)
        .limit(limit)
        .offset(offset)
    )
    return {
        "items": result.mappings().all(),
        "total": total,
        "limit": limit,
        "offset": offset,
    }


async def create(
    connection: AsyncConnection, route_id: UUID, owner_id: UUID, values: dict[str, Any]
) -> RowMapping:
    result = await connection.execute(
        insert(author_routes)
        .values(id=route_id, owner_id=owner_id, **values)
        .returning(author_routes)
    )
    return result.mappings().one()


async def update_route(
    connection: AsyncConnection, route_id: UUID, values: dict[str, Any]
) -> RowMapping:
    result = await connection.execute(
        update(author_routes)
        .where(author_routes.c.id == route_id)
        .values(**values, revision=author_routes.c.revision + 1, updated_at=func.now())
        .returning(author_routes)
    )
    return result.mappings().one()


async def list_stops(
    connection: AsyncConnection, route_id: UUID
) -> Sequence[RowMapping]:
    result = await connection.execute(
        select(author_route_stops, places.c.payload.label("place"))
        .outerjoin(places, places.c.id == author_route_stops.c.place_id)
        .where(author_route_stops.c.route_id == route_id)
        .order_by(author_route_stops.c.day_number, author_route_stops.c.position)
    )
    return result.mappings().all()


async def category_ids(connection: AsyncConnection, route_id: UUID) -> list[str]:
    return list(
        await connection.scalars(
            select(author_route_categories.c.category_id)
            .where(author_route_categories.c.route_id == route_id)
            .order_by(author_route_categories.c.category_id)
        )
    )


async def replace_categories(
    connection: AsyncConnection, route_id: UUID, ids: list[str]
) -> None:
    await connection.execute(
        delete(author_route_categories).where(
            author_route_categories.c.route_id == route_id
        )
    )
    if ids:
        await connection.execute(
            insert(author_route_categories),
            [{"route_id": route_id, "category_id": value} for value in ids],
        )


async def has_foreign_stop(
    connection: AsyncConnection, route_id: UUID, ids: list[UUID]
) -> bool:
    return (
        await connection.scalar(
            select(author_route_stops.c.id)
            .where(
                author_route_stops.c.id.in_(ids),
                author_route_stops.c.route_id != route_id,
            )
            .limit(1)
        )
        is not None
    )


async def replace_stops(
    connection: AsyncConnection, route_id: UUID, rows: list[dict[str, Any]]
) -> None:
    await connection.execute(
        delete(author_route_stops).where(author_route_stops.c.route_id == route_id)
    )
    if rows:
        await connection.execute(insert(author_route_stops), rows)


async def delete_route(connection: AsyncConnection, route_id: UUID) -> None:
    await connection.execute(
        delete(author_routes).where(author_routes.c.id == route_id)
    )
