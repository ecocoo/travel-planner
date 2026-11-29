from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncConnection

from backend.app.application.exceptions import (
    ConflictError,
    InvalidRequestError,
    NotFoundError,
)
from backend.app.infrastructure.repositories import guides


class GuideService:
    def __init__(self, connection: AsyncConnection) -> None:
        self.connection = connection

    async def get_profile(self, user_id: UUID) -> dict[str, Any]:
        profile = await guides.find_profile(self.connection, user_id)
        if profile is None:
            raise NotFoundError("Guide profile not found")
        return profile

    async def save_profile(
        self, user_id: UUID, expected_revision: int, values: dict[str, Any]
    ) -> dict[str, Any]:
        city_ids = values.pop("city_ids")
        category_ids = values.pop("category_ids")
        if not await guides.valid_catalogue_ids(
            self.connection, city_ids, category_ids
        ):
            raise InvalidRequestError("Unknown city_id or category_id")
        if not await guides.save_profile(
            self.connection, user_id, expected_revision, values, city_ids, category_ids
        ):
            raise ConflictError(
                "Guide profile changed. Fetch the latest revision and retry"
            )
        return await self.get_profile(user_id)
