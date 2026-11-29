from typing import Any
from uuid import UUID

from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncConnection

from backend.app.infrastructure.db.models.tables import (
    categories,
    cities,
    guide_profile_categories,
    guide_profile_cities,
    guide_profiles,
    users,
)


async def find_profile(
    connection: AsyncConnection, user_id: UUID
) -> dict[str, Any] | None:
    result = await connection.execute(
        select(guide_profiles, users.c.name)
        .join(users, users.c.id == guide_profiles.c.user_id)
        .where(guide_profiles.c.user_id == user_id, users.c.role == "guide")
    )
    profile = result.mappings().one_or_none()
    if profile is None:
        return None
    city_ids = await connection.scalars(
        select(guide_profile_cities.c.city_id)
        .where(guide_profile_cities.c.user_id == user_id)
        .order_by(guide_profile_cities.c.city_id)
    )
    category_ids = await connection.scalars(
        select(guide_profile_categories.c.category_id)
        .where(guide_profile_categories.c.user_id == user_id)
        .order_by(guide_profile_categories.c.category_id)
    )
    return {**profile, "city_ids": list(city_ids), "category_ids": list(category_ids)}


async def valid_catalogue_ids(
    connection: AsyncConnection, city_ids: list[str], category_ids: list[str]
) -> bool:
    found_cities = set(
        await connection.scalars(select(cities.c.id).where(cities.c.id.in_(city_ids)))
    )
    found_categories = set(
        await connection.scalars(
            select(categories.c.id).where(categories.c.id.in_(category_ids))
        )
    )
    return found_cities == set(city_ids) and found_categories == set(category_ids)


async def save_profile(
    connection: AsyncConnection,
    user_id: UUID,
    expected_revision: int,
    values: dict[str, Any],
    city_ids: list[str],
    category_ids: list[str],
) -> bool:
    if expected_revision == 0:
        statement = (
            pg_insert(guide_profiles)
            .values(user_id=user_id, **values)
            .on_conflict_do_nothing()
        )
    else:
        statement = (
            update(guide_profiles)
            .where(
                guide_profiles.c.user_id == user_id,
                guide_profiles.c.revision == expected_revision,
            )
            .values(**values, revision=expected_revision + 1, updated_at=func.now())
        )
    saved = await connection.scalar(statement.returning(guide_profiles.c.user_id))
    if saved is None:
        return False
    # The profile write serializes updates to these owned links as well.
    await connection.execute(
        delete(guide_profile_cities).where(guide_profile_cities.c.user_id == user_id)
    )
    await connection.execute(
        delete(guide_profile_categories).where(
            guide_profile_categories.c.user_id == user_id
        )
    )
    if city_ids:
        await connection.execute(
            insert(guide_profile_cities),
            [{"user_id": user_id, "city_id": city_id} for city_id in city_ids],
        )
    if category_ids:
        await connection.execute(
            insert(guide_profile_categories),
            [
                {"user_id": user_id, "category_id": category_id}
                for category_id in category_ids
            ],
        )
    return True
