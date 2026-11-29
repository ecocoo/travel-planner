from uuid import UUID

from fastapi import APIRouter, Response

from backend.app.api.dependencies import GuideAccount, Guides, PublicGuides
from backend.app.api.schemas.guides import GuideProfile, GuideProfileUpdate

router = APIRouter(prefix="/api/v1/guides", tags=["guides"])


@router.get("/me", response_model=GuideProfile)
async def get_my_profile(
    account: GuideAccount, service: Guides, response: Response
) -> GuideProfile:
    response.headers["Cache-Control"] = "no-store"
    return GuideProfile.model_validate(await service.get_profile(account["id"]))


@router.put("/me", response_model=GuideProfile)
async def save_my_profile(
    data: GuideProfileUpdate, account: GuideAccount, service: Guides, response: Response
) -> GuideProfile:
    response.headers["Cache-Control"] = "no-store"
    values = data.model_dump(mode="json", exclude={"expected_revision"})
    return GuideProfile.model_validate(
        await service.save_profile(account["id"], data.expected_revision, values)
    )


@router.get("/{user_id}", response_model=GuideProfile)
async def get_public_profile(
    user_id: UUID, service: PublicGuides, response: Response
) -> GuideProfile:
    response.headers["Cache-Control"] = "no-store"
    return GuideProfile.model_validate(await service.get_profile(user_id))
