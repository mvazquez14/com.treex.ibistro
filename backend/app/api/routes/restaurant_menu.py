from uuid import UUID

from fastapi import APIRouter, File, UploadFile, status

from app.api.deps import CurrentActiveTenant, SessionDep
from app.schemas.catalog import MenuPhotoRead
from app.schemas.restaurant import (
    AvailabilityIn,
    ItemModifierGroupsIn,
    MenuCategoryIn,
    MenuCategoryRead,
    MenuCategoryUpdate,
    MenuItemIn,
    MenuItemRead,
    MenuItemUpdate,
    ModifierGroupIn,
    ModifierGroupRead,
    ModifierGroupToggleIn,
    ModifierGroupUpdate,
    ModifierOptionRead,
)
from app.services import restaurant_menu
from app.services.menu_photos import save_menu_photo

router = APIRouter(prefix="/restaurant-menu", tags=["restaurant-menu"])


@router.get("/categories", response_model=list[MenuCategoryRead])
async def list_categories(
    session: SessionDep, tenant: CurrentActiveTenant
) -> list[MenuCategoryRead]:
    restaurant_menu.require_restaurant(tenant)
    return await restaurant_menu.list_categories(session, tenant.id)


@router.post(
    "/categories",
    response_model=MenuCategoryRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_category(
    session: SessionDep, tenant: CurrentActiveTenant, data: MenuCategoryIn
) -> MenuCategoryRead:
    restaurant_menu.require_restaurant(tenant)
    row = await restaurant_menu.create_category(session, tenant.id, data)
    await session.commit()
    return row


@router.patch("/categories/{category_id}", response_model=MenuCategoryRead)
async def update_category(
    session: SessionDep,
    tenant: CurrentActiveTenant,
    category_id: UUID,
    data: MenuCategoryUpdate,
) -> MenuCategoryRead:
    restaurant_menu.require_restaurant(tenant)
    row = await restaurant_menu.update_category(session, tenant.id, category_id, data)
    await session.commit()
    return row


@router.delete("/categories/{category_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_category(
    session: SessionDep, tenant: CurrentActiveTenant, category_id: UUID
) -> None:
    restaurant_menu.require_restaurant(tenant)
    await restaurant_menu.delete_category(session, tenant.id, category_id)
    await session.commit()


@router.get("/modifier-groups", response_model=list[ModifierGroupRead])
async def list_modifier_groups(
    session: SessionDep, tenant: CurrentActiveTenant
) -> list[ModifierGroupRead]:
    restaurant_menu.require_restaurant(tenant)
    return await restaurant_menu.list_modifier_groups(session, tenant.id)


@router.post(
    "/modifier-groups",
    response_model=ModifierGroupRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_modifier_group(
    session: SessionDep, tenant: CurrentActiveTenant, data: ModifierGroupIn
) -> ModifierGroupRead:
    restaurant_menu.require_restaurant(tenant)
    row = await restaurant_menu.create_modifier_group(session, tenant.id, data)
    await session.commit()
    return row


@router.patch("/modifier-groups/{group_id}", response_model=ModifierGroupRead)
async def update_modifier_group(
    session: SessionDep,
    tenant: CurrentActiveTenant,
    group_id: UUID,
    data: ModifierGroupUpdate,
) -> ModifierGroupRead:
    restaurant_menu.require_restaurant(tenant)
    row = await restaurant_menu.update_modifier_group(
        session, tenant.id, group_id, data
    )
    await session.commit()
    return row


@router.delete("/modifier-groups/{group_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_modifier_group(
    session: SessionDep, tenant: CurrentActiveTenant, group_id: UUID
) -> None:
    restaurant_menu.require_restaurant(tenant)
    await restaurant_menu.delete_modifier_group(session, tenant.id, group_id)
    await session.commit()


@router.patch("/modifier-groups/{group_id}/toggle", response_model=ModifierGroupRead)
async def toggle_modifier_group(
    session: SessionDep,
    tenant: CurrentActiveTenant,
    group_id: UUID,
    data: ModifierGroupToggleIn,
) -> ModifierGroupRead:
    restaurant_menu.require_restaurant(tenant)
    row = await restaurant_menu.toggle_modifier_group(
        session, tenant.id, group_id, data.is_active
    )
    await session.commit()
    return row


@router.patch(
    "/modifier-options/{option_id}/availability",
    response_model=ModifierOptionRead,
)
async def set_option_availability(
    session: SessionDep,
    tenant: CurrentActiveTenant,
    option_id: UUID,
    data: AvailabilityIn,
) -> ModifierOptionRead:
    restaurant_menu.require_restaurant(tenant)
    row = await restaurant_menu.set_option_availability(
        session, tenant.id, option_id, data.is_available
    )
    await session.commit()
    return row


@router.get("/items", response_model=list[MenuItemRead])
async def list_items(
    session: SessionDep,
    tenant: CurrentActiveTenant,
    category_id: UUID | None = None,
) -> list[MenuItemRead]:
    restaurant_menu.require_restaurant(tenant)
    return await restaurant_menu.list_items(
        session, tenant.id, category_id=category_id
    )


@router.post("/items", response_model=MenuItemRead, status_code=status.HTTP_201_CREATED)
async def create_item(
    session: SessionDep, tenant: CurrentActiveTenant, data: MenuItemIn
) -> MenuItemRead:
    restaurant_menu.require_restaurant(tenant)
    row = await restaurant_menu.create_item(session, tenant.id, data)
    await session.commit()
    return row


@router.get("/items/{item_id}", response_model=MenuItemRead)
async def get_item(
    session: SessionDep, tenant: CurrentActiveTenant, item_id: UUID
) -> MenuItemRead:
    restaurant_menu.require_restaurant(tenant)
    return await restaurant_menu.get_item(session, tenant.id, item_id)


@router.patch("/items/{item_id}", response_model=MenuItemRead)
async def update_item(
    session: SessionDep,
    tenant: CurrentActiveTenant,
    item_id: UUID,
    data: MenuItemUpdate,
) -> MenuItemRead:
    restaurant_menu.require_restaurant(tenant)
    row = await restaurant_menu.update_item(session, tenant.id, item_id, data)
    await session.commit()
    return row


@router.delete("/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_item(
    session: SessionDep, tenant: CurrentActiveTenant, item_id: UUID
) -> None:
    restaurant_menu.require_restaurant(tenant)
    await restaurant_menu.delete_item(session, tenant.id, item_id)
    await session.commit()


@router.patch("/items/{item_id}/availability", response_model=MenuItemRead)
async def set_availability(
    session: SessionDep,
    tenant: CurrentActiveTenant,
    item_id: UUID,
    data: AvailabilityIn,
) -> MenuItemRead:
    restaurant_menu.require_restaurant(tenant)
    row = await restaurant_menu.set_item_availability(
        session, tenant.id, item_id, data.is_available
    )
    await session.commit()
    return row


@router.put("/items/{item_id}/modifier-groups", response_model=MenuItemRead)
async def set_item_modifier_groups(
    session: SessionDep,
    tenant: CurrentActiveTenant,
    item_id: UUID,
    data: ItemModifierGroupsIn,
) -> MenuItemRead:
    restaurant_menu.require_restaurant(tenant)
    row = await restaurant_menu.set_item_modifier_groups(
        session, tenant.id, item_id, data
    )
    await session.commit()
    return row


@router.post(
    "/photos", response_model=MenuPhotoRead, status_code=status.HTTP_201_CREATED
)
async def upload_photo(
    tenant: CurrentActiveTenant, photo: UploadFile = File()
) -> MenuPhotoRead:
    restaurant_menu.require_restaurant(tenant)
    url = await save_menu_photo(tenant.id, photo)
    return MenuPhotoRead(url=url)
