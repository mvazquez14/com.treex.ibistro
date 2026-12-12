"""Platform-wide settings (Google Maps key and map defaults)."""

from __future__ import annotations

from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.core.config import settings
from app.models.columns import utcnow
from app.models.platform import PlatformSetting
from app.schemas.platform import MapsConfigOut, PlatformSettingOut, PlatformSettingUpdate


def mask_api_key(key: str) -> str:
    cleaned = (key or "").strip()
    if len(cleaned) <= 8:
        return "••••" if cleaned else ""
    return f"{cleaned[:4]}…{cleaned[-4:]}"


async def get_or_create_setting(session: AsyncSession) -> PlatformSetting:
    result = await session.exec(select(PlatformSetting).limit(1))
    row = result.first()
    if row is not None:
        return row
    row = PlatformSetting(
        google_maps_api_key="",
        default_map_lat=20.6767,
        default_map_lng=-103.3475,
        updated_at=utcnow(),
    )
    session.add(row)
    await session.flush()
    return row


async def read_settings(session: AsyncSession) -> PlatformSettingOut:
    row = await get_or_create_setting(session)
    return PlatformSettingOut(
        id=row.id,
        google_maps_api_key=row.google_maps_api_key,
        google_maps_api_key_masked=mask_api_key(row.google_maps_api_key),
        default_map_lat=row.default_map_lat,
        default_map_lng=row.default_map_lng,
        updated_at=row.updated_at,
        has_api_key=bool((row.google_maps_api_key or "").strip()),
    )


async def update_settings(
    session: AsyncSession, data: PlatformSettingUpdate
) -> PlatformSettingOut:
    row = await get_or_create_setting(session)
    if data.google_maps_api_key is not None:
        row.google_maps_api_key = data.google_maps_api_key.strip()
    if data.default_map_lat is not None:
        row.default_map_lat = float(data.default_map_lat)
    if data.default_map_lng is not None:
        row.default_map_lng = float(data.default_map_lng)
    row.updated_at = utcnow()
    session.add(row)
    await session.flush()
    return await read_settings(session)


async def maps_config(session: AsyncSession) -> MapsConfigOut:
    row = await get_or_create_setting(session)
    key = (row.google_maps_api_key or "").strip() or (
        settings.GOOGLE_MAPS_API_KEY or ""
    ).strip()
    return MapsConfigOut(
        google_maps_api_key=key,
        default_lat=row.default_map_lat,
        default_lng=row.default_map_lng,
        enabled=bool(key),
    )
