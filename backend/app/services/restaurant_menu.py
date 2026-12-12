"""Tenant-scoped restaurant carta: categories, items, and reusable modifiers."""

from uuid import UUID

from fastapi import HTTPException, status
from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.models import (
    DeliveryZone,
    MenuCategory,
    MenuItem,
    MenuItemModifierLink,
    MenuModifierGroup,
    MenuModifierOption,
    Recipe,
    Tenant,
)
from app.models.enums import ProviderType
from app.schemas.restaurant import (
    ItemModifierGroupsIn,
    MenuCategoryIn,
    MenuCategoryRead,
    MenuCategoryUpdate,
    MenuItemIn,
    MenuItemRead,
    MenuItemUpdate,
    ModifierGroupIn,
    ModifierGroupRead,
    ModifierGroupUpdate,
    ModifierOptionIn,
    ModifierOptionRead,
    PublicDeliveryZone,
    PublicMenuCategory,
    PublicRestaurantMenu,
)
from app.services.catalog_common import clean_money, clean_name, clean_text, owned
from app.services.provider_types import get_provider_config, has_restaurant


def require_restaurant(tenant: Tenant) -> None:
    if not has_restaurant(tenant.provider_types):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Este negocio no tiene el giro de restaurante activo",
        )


async def list_categories(session: AsyncSession, tenant_id: UUID) -> list[MenuCategoryRead]:
    rows = await _categories(session, tenant_id)
    return [_category_read(row) for row in rows]


async def create_category(
    session: AsyncSession, tenant_id: UUID, data: MenuCategoryIn
) -> MenuCategoryRead:
    row = MenuCategory(
        tenant_id=tenant_id,
        name=clean_name(data.name),
        description=clean_text(data.description),
        display_order=max(0, data.display_order),
        is_active=data.is_active,
    )
    session.add(row)
    await session.flush()
    return _category_read(row)


async def update_category(
    session: AsyncSession,
    tenant_id: UUID,
    category_id: UUID,
    data: MenuCategoryUpdate,
) -> MenuCategoryRead:
    row = await owned(
        session, MenuCategory, category_id, tenant_id, "No se encontró la categoría"
    )
    if data.name is not None:
        row.name = clean_name(data.name)
    if data.description is not None:
        row.description = clean_text(data.description)
    if data.display_order is not None:
        row.display_order = max(0, data.display_order)
    if data.is_active is not None:
        row.is_active = data.is_active
    session.add(row)
    await session.flush()
    return _category_read(row)


async def delete_category(
    session: AsyncSession, tenant_id: UUID, category_id: UUID
) -> None:
    row = await owned(
        session, MenuCategory, category_id, tenant_id, "No se encontró la categoría"
    )
    await session.delete(row)
    await session.flush()


async def list_modifier_groups(
    session: AsyncSession, tenant_id: UUID
) -> list[ModifierGroupRead]:
    groups = await _all_groups(session, tenant_id)
    options = await _options_by_group(session, tenant_id)
    link_counts = await _link_counts(session, tenant_id)
    return [
        _group_read(group, options.get(group.id, []), link_counts.get(group.id, 0))
        for group in groups
    ]


async def create_modifier_group(
    session: AsyncSession, tenant_id: UUID, data: ModifierGroupIn
) -> ModifierGroupRead:
    group = await _build_group(session, tenant_id, data)
    for index, option_data in enumerate(data.options):
        await _upsert_option(
            session, tenant_id, group.id, option_data, fallback_order=index
        )
    await session.flush()
    return await get_modifier_group(session, tenant_id, group.id)


async def get_modifier_group(
    session: AsyncSession, tenant_id: UUID, group_id: UUID
) -> ModifierGroupRead:
    group = await owned(
        session,
        MenuModifierGroup,
        group_id,
        tenant_id,
        "No se encontró el grupo de variantes",
    )
    options = await _options_by_group(session, tenant_id)
    link_counts = await _link_counts(session, tenant_id)
    return _group_read(group, options.get(group.id, []), link_counts.get(group.id, 0))


async def update_modifier_group(
    session: AsyncSession,
    tenant_id: UUID,
    group_id: UUID,
    data: ModifierGroupUpdate,
) -> ModifierGroupRead:
    group = await owned(
        session,
        MenuModifierGroup,
        group_id,
        tenant_id,
        "No se encontró el grupo de variantes",
    )
    _apply_group_fields(group, data)
    session.add(group)
    if data.options is not None:
        existing = {
            row.id: row
            for row in (await _options_by_group(session, tenant_id)).get(group.id, [])
        }
        keep_ids: set[UUID] = set()
        for index, option_data in enumerate(data.options):
            option = await _upsert_option(
                session,
                tenant_id,
                group.id,
                option_data,
                fallback_order=index,
                existing=existing,
            )
            keep_ids.add(option.id)
        for option_id, option in existing.items():
            if option_id not in keep_ids:
                await session.delete(option)
    await session.flush()
    return await get_modifier_group(session, tenant_id, group.id)


async def delete_modifier_group(
    session: AsyncSession, tenant_id: UUID, group_id: UUID
) -> None:
    group = await owned(
        session,
        MenuModifierGroup,
        group_id,
        tenant_id,
        "No se encontró el grupo de variantes",
    )
    await session.delete(group)
    await session.flush()


async def toggle_modifier_group(
    session: AsyncSession, tenant_id: UUID, group_id: UUID, is_active: bool
) -> ModifierGroupRead:
    group = await owned(
        session,
        MenuModifierGroup,
        group_id,
        tenant_id,
        "No se encontró el grupo de variantes",
    )
    group.is_active = is_active
    session.add(group)
    await session.flush()
    return await get_modifier_group(session, tenant_id, group.id)


async def set_option_availability(
    session: AsyncSession, tenant_id: UUID, option_id: UUID, is_available: bool
) -> ModifierOptionRead:
    option = await owned(
        session,
        MenuModifierOption,
        option_id,
        tenant_id,
        "No se encontró la opción",
    )
    option.is_available = is_available
    session.add(option)
    await session.flush()
    return _option_read(option)


async def list_items(
    session: AsyncSession,
    tenant_id: UUID,
    *,
    category_id: UUID | None = None,
) -> list[MenuItemRead]:
    categories = {row.id: row for row in await _categories(session, tenant_id)}
    items = await _items(session, tenant_id, category_id=category_id)
    links = await _links_by_item(session, tenant_id)
    groups = {row.id: row for row in await _all_groups(session, tenant_id)}
    options = await _options_by_group(session, tenant_id)
    link_counts = await _link_counts(session, tenant_id)
    return [
        _item_read(
            item,
            categories.get(item.menu_category_id),
            links.get(item.id, []),
            groups,
            options,
            link_counts,
        )
        for item in items
    ]


async def create_item(
    session: AsyncSession, tenant_id: UUID, data: MenuItemIn
) -> MenuItemRead:
    category = await owned(
        session,
        MenuCategory,
        data.menu_category_id,
        tenant_id,
        "No se encontró la categoría",
    )
    await _optional_recipe(session, tenant_id, data.recipe_id)
    item = MenuItem(
        tenant_id=tenant_id,
        menu_category_id=category.id,
        recipe_id=data.recipe_id,
        name=clean_name(data.name),
        description=clean_text(data.description),
        photo_url=data.photo_url,
        base_price=clean_money(data.base_price, "El precio"),
        prep_time_minutes=max(1, data.prep_time_minutes),
        is_available=data.is_available,
        is_featured=data.is_featured,
        display_order=max(0, data.display_order),
    )
    session.add(item)
    await session.flush()
    await set_item_modifier_groups(
        session,
        tenant_id,
        item.id,
        ItemModifierGroupsIn(modifier_group_ids=data.modifier_group_ids),
    )
    return await get_item(session, tenant_id, item.id)


async def get_item(
    session: AsyncSession, tenant_id: UUID, item_id: UUID
) -> MenuItemRead:
    item = await owned(session, MenuItem, item_id, tenant_id, "No se encontró el platillo")
    category = await session.get(MenuCategory, item.menu_category_id)
    links = (await _links_by_item(session, tenant_id)).get(item.id, [])
    groups = {row.id: row for row in await _all_groups(session, tenant_id)}
    options = await _options_by_group(session, tenant_id)
    link_counts = await _link_counts(session, tenant_id)
    return _item_read(item, category, links, groups, options, link_counts)


async def update_item(
    session: AsyncSession,
    tenant_id: UUID,
    item_id: UUID,
    data: MenuItemUpdate,
) -> MenuItemRead:
    item = await owned(session, MenuItem, item_id, tenant_id, "No se encontró el platillo")
    if data.menu_category_id is not None:
        await owned(
            session,
            MenuCategory,
            data.menu_category_id,
            tenant_id,
            "No se encontró la categoría",
        )
        item.menu_category_id = data.menu_category_id
    updates = data.model_dump(exclude_unset=True)
    if data.name is not None:
        item.name = clean_name(data.name)
    if data.description is not None:
        item.description = clean_text(data.description)
    if "photo_url" in updates:
        item.photo_url = updates["photo_url"] or None
    if data.base_price is not None:
        item.base_price = clean_money(data.base_price, "El precio")
    if data.prep_time_minutes is not None:
        item.prep_time_minutes = max(1, data.prep_time_minutes)
    if data.recipe_id is not None:
        await _optional_recipe(session, tenant_id, data.recipe_id)
        item.recipe_id = data.recipe_id
    if data.is_available is not None:
        item.is_available = data.is_available
    if data.is_featured is not None:
        item.is_featured = data.is_featured
    if data.display_order is not None:
        item.display_order = max(0, data.display_order)
    session.add(item)
    await session.flush()
    return await get_item(session, tenant_id, item.id)


async def delete_item(session: AsyncSession, tenant_id: UUID, item_id: UUID) -> None:
    item = await owned(session, MenuItem, item_id, tenant_id, "No se encontró el platillo")
    await session.delete(item)
    await session.flush()


async def set_item_availability(
    session: AsyncSession, tenant_id: UUID, item_id: UUID, is_available: bool
) -> MenuItemRead:
    item = await owned(session, MenuItem, item_id, tenant_id, "No se encontró el platillo")
    item.is_available = is_available
    session.add(item)
    await session.flush()
    return await get_item(session, tenant_id, item.id)


async def set_item_modifier_groups(
    session: AsyncSession,
    tenant_id: UUID,
    item_id: UUID,
    data: ItemModifierGroupsIn,
) -> MenuItemRead:
    item = await owned(session, MenuItem, item_id, tenant_id, "No se encontró el platillo")
    existing = {
        link.modifier_group_id: link
        for link in (await _links_by_item(session, tenant_id)).get(item.id, [])
    }
    seen: set[UUID] = set()
    for order, group_id in enumerate(data.modifier_group_ids):
        if group_id in seen:
            continue
        seen.add(group_id)
        await owned(
            session,
            MenuModifierGroup,
            group_id,
            tenant_id,
            "No se encontró el grupo de variantes",
        )
        link = existing.get(group_id)
        if link is None:
            session.add(
                MenuItemModifierLink(
                    tenant_id=tenant_id,
                    menu_item_id=item.id,
                    modifier_group_id=group_id,
                    display_order=order,
                )
            )
        else:
            link.display_order = order
            session.add(link)
    for group_id, link in existing.items():
        if group_id not in seen:
            await session.delete(link)
    await session.flush()
    return await get_item(session, tenant_id, item.id)


async def public_menu(session: AsyncSession, tenant: Tenant) -> PublicRestaurantMenu:
    require_restaurant(tenant)
    categories = [row for row in await _categories(session, tenant.id) if row.is_active]
    items = [row for row in await _items(session, tenant.id) if row.is_available]
    links = await _links_by_item(session, tenant.id)
    all_groups = await _all_groups(session, tenant.id)
    groups = {row.id: row for row in all_groups if row.is_active}
    options = await _options_by_group(session, tenant.id)
    available_options = {
        group_id: [option for option in rows if option.is_available]
        for group_id, rows in options.items()
    }
    link_counts = await _link_counts(session, tenant.id)
    by_category: dict[UUID, list[MenuItem]] = {}
    for item in items:
        by_category.setdefault(item.menu_category_id, []).append(item)
    public_categories: list[PublicMenuCategory] = []
    for category in categories:
        category_items = by_category.get(category.id, [])
        if not category_items:
            continue
        public_categories.append(
            PublicMenuCategory(
                id=category.id,
                name=category.name,
                description=category.description,
                display_order=category.display_order,
                items=[
                    _item_read(
                        item,
                        category,
                        [
                            link
                            for link in links.get(item.id, [])
                            if link.modifier_group_id in groups
                        ],
                        groups,
                        available_options,
                        link_counts,
                    )
                    for item in category_items
                ],
            )
        )
    zones = await session.exec(
        select(DeliveryZone).where(DeliveryZone.tenant_id == tenant.id)
    )
    zone_rows = list(zones.all())
    zone_rows.sort(key=lambda row: row.zone_name.lower())
    config = get_provider_config(ProviderType.RESTAURANT.value)
    return PublicRestaurantMenu(
        categories=public_categories,
        delivery_zones=[
            PublicDeliveryZone(
                id=row.id,
                zone_name=row.zone_name,
                freight_cost=row.freight_cost,
            )
            for row in zone_rows
        ],
        accepts_cash=tenant.accepts_cash,
        accepts_transfer=tenant.accepts_transfer,
        transfer_instructions=tenant.transfer_instructions or "",
        show_prices=tenant.show_prices_public,
        landing_headline=(
            config.landing_headline if config else "Ordena directo de nuestro menú"
        ),
    )


async def _build_group(
    session: AsyncSession, tenant_id: UUID, data: ModifierGroupIn
) -> MenuModifierGroup:
    min_selections, max_selections, max_qty, free_limit = _normalize_rules(
        data.min_selections,
        data.max_selections,
        data.max_quantity_per_option,
        data.free_selections_limit,
        data.allow_option_quantity,
    )
    group = MenuModifierGroup(
        tenant_id=tenant_id,
        name=clean_name(data.name),
        description=clean_text(data.description),
        min_selections=min_selections,
        max_selections=max_selections,
        allow_option_quantity=data.allow_option_quantity,
        max_quantity_per_option=max_qty,
        free_selections_limit=free_limit,
        is_active=data.is_active,
        display_order=max(0, data.display_order),
    )
    session.add(group)
    await session.flush()
    return group


def _apply_group_fields(group: MenuModifierGroup, data: ModifierGroupUpdate) -> None:
    if data.name is not None:
        group.name = clean_name(data.name)
    if data.description is not None:
        group.description = clean_text(data.description)
    if data.allow_option_quantity is not None:
        group.allow_option_quantity = data.allow_option_quantity
    if data.is_active is not None:
        group.is_active = data.is_active
    if data.display_order is not None:
        group.display_order = max(0, data.display_order)
    min_selections = (
        data.min_selections if data.min_selections is not None else group.min_selections
    )
    max_selections = (
        data.max_selections if data.max_selections is not None else group.max_selections
    )
    max_qty = (
        data.max_quantity_per_option
        if data.max_quantity_per_option is not None
        else group.max_quantity_per_option
    )
    free_limit = (
        data.free_selections_limit
        if data.free_selections_limit is not None
        else group.free_selections_limit
    )
    (
        group.min_selections,
        group.max_selections,
        group.max_quantity_per_option,
        group.free_selections_limit,
    ) = _normalize_rules(
        min_selections,
        max_selections,
        max_qty,
        free_limit,
        group.allow_option_quantity,
    )


def _normalize_rules(
    min_selections: int,
    max_selections: int,
    max_quantity_per_option: int,
    free_selections_limit: int,
    allow_option_quantity: bool,
) -> tuple[int, int, int, int]:
    min_sel = max(0, min_selections)
    max_sel = max(1, max_selections)
    if max_sel < min_sel:
        max_sel = max(min_sel, 1)
    max_qty = max(1, max_quantity_per_option)
    if not allow_option_quantity:
        max_qty = 1
    free_limit = max(0, free_selections_limit)
    return min_sel, max_sel, max_qty, free_limit


async def _upsert_option(
    session: AsyncSession,
    tenant_id: UUID,
    group_id: UUID,
    data: ModifierOptionIn,
    *,
    fallback_order: int,
    existing: dict[UUID, MenuModifierOption] | None = None,
) -> MenuModifierOption:
    await _optional_recipe(session, tenant_id, data.recipe_id)
    option: MenuModifierOption | None = None
    if data.id is not None and existing is not None:
        option = existing.get(data.id)
    if option is None:
        option = MenuModifierOption(
            tenant_id=tenant_id,
            modifier_group_id=group_id,
        )
    option.name = clean_name(data.name)
    option.price_delta = clean_money(data.price_delta, "El ajuste de precio")
    option.recipe_id = data.recipe_id
    option.is_available = data.is_available
    option.display_order = max(0, data.display_order if data.display_order else fallback_order)
    session.add(option)
    await session.flush()
    return option


async def _optional_recipe(
    session: AsyncSession, tenant_id: UUID, recipe_id: UUID | None
) -> None:
    if recipe_id is None:
        return
    await owned(session, Recipe, recipe_id, tenant_id, "No se encontró la receta")


async def _categories(session: AsyncSession, tenant_id: UUID) -> list[MenuCategory]:
    result = await session.exec(
        select(MenuCategory).where(MenuCategory.tenant_id == tenant_id)
    )
    rows = list(result.all())
    rows.sort(key=lambda row: (row.display_order, row.name.lower()))
    return rows


async def _items(
    session: AsyncSession,
    tenant_id: UUID,
    *,
    category_id: UUID | None = None,
) -> list[MenuItem]:
    statement = select(MenuItem).where(MenuItem.tenant_id == tenant_id)
    if category_id is not None:
        statement = statement.where(MenuItem.menu_category_id == category_id)
    result = await session.exec(statement)
    rows = list(result.all())
    rows.sort(key=lambda row: (row.display_order, row.name.lower()))
    return rows


async def _all_groups(
    session: AsyncSession, tenant_id: UUID
) -> list[MenuModifierGroup]:
    result = await session.exec(
        select(MenuModifierGroup).where(MenuModifierGroup.tenant_id == tenant_id)
    )
    rows = list(result.all())
    rows.sort(key=lambda row: (row.display_order, row.name.lower()))
    return rows


async def _options_by_group(
    session: AsyncSession, tenant_id: UUID
) -> dict[UUID, list[MenuModifierOption]]:
    result = await session.exec(
        select(MenuModifierOption).where(MenuModifierOption.tenant_id == tenant_id)
    )
    grouped: dict[UUID, list[MenuModifierOption]] = {}
    for row in result.all():
        grouped.setdefault(row.modifier_group_id, []).append(row)
    for rows in grouped.values():
        rows.sort(key=lambda row: (row.display_order, row.name.lower()))
    return grouped


async def _links_by_item(
    session: AsyncSession, tenant_id: UUID
) -> dict[UUID, list[MenuItemModifierLink]]:
    result = await session.exec(
        select(MenuItemModifierLink).where(MenuItemModifierLink.tenant_id == tenant_id)
    )
    grouped: dict[UUID, list[MenuItemModifierLink]] = {}
    for row in result.all():
        grouped.setdefault(row.menu_item_id, []).append(row)
    for rows in grouped.values():
        rows.sort(key=lambda row: row.display_order)
    return grouped


async def _link_counts(session: AsyncSession, tenant_id: UUID) -> dict[UUID, int]:
    result = await session.exec(
        select(MenuItemModifierLink).where(MenuItemModifierLink.tenant_id == tenant_id)
    )
    counts: dict[UUID, int] = {}
    for row in result.all():
        counts[row.modifier_group_id] = counts.get(row.modifier_group_id, 0) + 1
    return counts


def _category_read(row: MenuCategory) -> MenuCategoryRead:
    return MenuCategoryRead(
        id=row.id,
        name=row.name,
        description=row.description,
        display_order=row.display_order,
        is_active=row.is_active,
    )


def _option_read(row: MenuModifierOption) -> ModifierOptionRead:
    return ModifierOptionRead(
        id=row.id,
        name=row.name,
        price_delta=row.price_delta,
        recipe_id=row.recipe_id,
        is_available=row.is_available,
        display_order=row.display_order,
    )


def _group_read(
    row: MenuModifierGroup,
    options: list[MenuModifierOption],
    linked_item_count: int = 0,
) -> ModifierGroupRead:
    return ModifierGroupRead(
        id=row.id,
        name=row.name,
        description=row.description,
        min_selections=row.min_selections,
        max_selections=row.max_selections,
        allow_option_quantity=row.allow_option_quantity,
        max_quantity_per_option=row.max_quantity_per_option,
        free_selections_limit=row.free_selections_limit,
        is_active=row.is_active,
        display_order=row.display_order,
        linked_item_count=linked_item_count,
        options=[_option_read(option) for option in options],
    )


def _item_read(
    item: MenuItem,
    category: MenuCategory | None,
    links: list[MenuItemModifierLink],
    groups: dict[UUID, MenuModifierGroup],
    options: dict[UUID, list[MenuModifierOption]],
    link_counts: dict[UUID, int],
) -> MenuItemRead:
    modifier_groups: list[ModifierGroupRead] = []
    for link in links:
        group = groups.get(link.modifier_group_id)
        if group is None:
            continue
        modifier_groups.append(
            _group_read(
                group,
                options.get(group.id, []),
                link_counts.get(group.id, 0),
            )
        )
    return MenuItemRead(
        id=item.id,
        menu_category_id=item.menu_category_id,
        category_name=category.name if category else "",
        name=item.name,
        description=item.description,
        photo_url=item.photo_url,
        base_price=item.base_price,
        prep_time_minutes=item.prep_time_minutes,
        recipe_id=item.recipe_id,
        is_available=item.is_available,
        is_featured=item.is_featured,
        display_order=item.display_order,
        modifier_groups=modifier_groups,
    )
