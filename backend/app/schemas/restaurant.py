from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field

from app.models.enums import (
    FulfillmentType,
    PaymentMethod,
    PaymentStatus,
    RestaurantOrderStatus,
)


class MenuCategoryIn(BaseModel):
    name: str
    description: str = ""
    display_order: int = 0
    is_active: bool = True


class MenuCategoryUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    display_order: int | None = None
    is_active: bool | None = None


class MenuCategoryRead(BaseModel):
    id: UUID
    name: str
    description: str
    display_order: int
    is_active: bool


class ModifierOptionIn(BaseModel):
    id: UUID | None = None
    name: str
    price_delta: Decimal = Decimal("0.00")
    recipe_id: UUID | None = None
    is_available: bool = True
    display_order: int = 0


class ModifierOptionUpdate(BaseModel):
    name: str | None = None
    price_delta: Decimal | None = None
    recipe_id: UUID | None = None
    is_available: bool | None = None
    display_order: int | None = None


class ModifierOptionRead(BaseModel):
    id: UUID
    name: str
    price_delta: Decimal
    recipe_id: UUID | None = None
    is_available: bool
    display_order: int


class ModifierGroupIn(BaseModel):
    name: str
    description: str = ""
    min_selections: int = 0
    max_selections: int = 1
    allow_option_quantity: bool = False
    max_quantity_per_option: int = 1
    free_selections_limit: int = 0
    is_active: bool = True
    display_order: int = 0
    options: list[ModifierOptionIn] = Field(default_factory=list)


class ModifierGroupUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    min_selections: int | None = None
    max_selections: int | None = None
    allow_option_quantity: bool | None = None
    max_quantity_per_option: int | None = None
    free_selections_limit: int | None = None
    is_active: bool | None = None
    display_order: int | None = None
    options: list[ModifierOptionIn] | None = None


class ModifierGroupRead(BaseModel):
    id: UUID
    name: str
    description: str
    min_selections: int
    max_selections: int
    allow_option_quantity: bool
    max_quantity_per_option: int
    free_selections_limit: int
    is_active: bool
    display_order: int
    linked_item_count: int = 0
    options: list[ModifierOptionRead] = Field(default_factory=list)


class ModifierGroupToggleIn(BaseModel):
    is_active: bool


class ItemModifierGroupsIn(BaseModel):
    modifier_group_ids: list[UUID] = Field(default_factory=list)


class MenuItemIn(BaseModel):
    menu_category_id: UUID
    name: str
    description: str = ""
    photo_url: str | None = None
    base_price: Decimal
    prep_time_minutes: int = 15
    recipe_id: UUID | None = None
    is_available: bool = True
    is_featured: bool = False
    display_order: int = 0
    modifier_group_ids: list[UUID] = Field(default_factory=list)


class MenuItemUpdate(BaseModel):
    menu_category_id: UUID | None = None
    name: str | None = None
    description: str | None = None
    photo_url: str | None = None
    base_price: Decimal | None = None
    prep_time_minutes: int | None = None
    recipe_id: UUID | None = None
    is_available: bool | None = None
    is_featured: bool | None = None
    display_order: int | None = None


class MenuItemRead(BaseModel):
    id: UUID
    menu_category_id: UUID
    category_name: str = ""
    name: str
    description: str
    photo_url: str | None = None
    base_price: Decimal
    prep_time_minutes: int
    recipe_id: UUID | None = None
    is_available: bool
    is_featured: bool
    display_order: int
    modifier_groups: list[ModifierGroupRead] = Field(default_factory=list)


class PublicDeliveryZone(BaseModel):
    id: UUID
    zone_name: str
    freight_cost: Decimal


class PublicMenuCategory(BaseModel):
    id: UUID
    name: str
    description: str
    display_order: int
    items: list[MenuItemRead] = Field(default_factory=list)


class PublicRestaurantMenu(BaseModel):
    categories: list[PublicMenuCategory] = Field(default_factory=list)
    delivery_zones: list[PublicDeliveryZone] = Field(default_factory=list)
    accepts_cash: bool = True
    accepts_transfer: bool = True
    transfer_instructions: str = ""
    show_prices: bool = True
    landing_headline: str = "Ordena directo de nuestro menú"


class OrderLineSelectionIn(BaseModel):
    option_id: UUID
    quantity: int = Field(default=1, ge=1, le=99)


class OrderLineModifierIn(BaseModel):
    group_id: UUID
    selections: list[OrderLineSelectionIn] = Field(default_factory=list)


class OrderLineIn(BaseModel):
    menu_item_id: UUID
    quantity: int = Field(ge=1, le=99)
    notes: str = ""
    selected_modifiers: list[OrderLineModifierIn] = Field(default_factory=list)


class PublicOrderIn(BaseModel):
    customer_name: str
    customer_phone: str
    fulfillment_type: FulfillmentType
    delivery_zone_id: UUID | None = None
    delivery_address: str = ""
    address_line1: str | None = None
    address_line2: str | None = None
    neighborhood: str | None = None
    city: str | None = None
    state: str | None = None
    postal_code: str | None = None
    country: str | None = "México"
    address_notes: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    place_id: str | None = None
    delivery_references: str = ""
    payment_method: PaymentMethod
    customer_notes: str | None = None
    scheduled_for: datetime | None = None
    items: list[OrderLineIn]


class DeskOrderIn(BaseModel):
    """Authenticated POS / kitchen desk order create."""

    customer_name: str
    customer_phone: str
    fulfillment_type: FulfillmentType
    delivery_zone_id: UUID | None = None
    delivery_address: str = ""
    address_line1: str | None = None
    address_line2: str | None = None
    neighborhood: str | None = None
    city: str | None = None
    state: str | None = None
    postal_code: str | None = None
    country: str | None = "México"
    address_notes: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    place_id: str | None = None
    delivery_references: str = ""
    payment_method: PaymentMethod
    customer_notes: str | None = None
    scheduled_for: datetime | None = None
    items: list[OrderLineIn]
    send_to_kitchen: bool = True
    mark_paid: bool = False


class PublicOrderOut(BaseModel):
    id: UUID
    order_number: str
    public_token: UUID
    status: RestaurantOrderStatus
    tracking_url: str
    total_amount: Decimal
    payment_method: PaymentMethod
    payment_status: PaymentStatus


class RestaurantOrderRead(BaseModel):
    id: UUID
    order_number: str
    public_token: UUID
    customer_name: str
    customer_phone: str
    fulfillment_type: FulfillmentType
    delivery_zone_id: UUID | None = None
    delivery_address: str = ""
    address_line1: str | None = None
    address_line2: str | None = None
    neighborhood: str | None = None
    city: str | None = None
    state: str | None = None
    postal_code: str | None = None
    country: str = "México"
    address_notes: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    place_id: str | None = None
    delivery_references: str = ""
    items_json: list[dict[str, Any]] = Field(default_factory=list)
    subtotal: Decimal
    delivery_fee: Decimal
    tax_amount: Decimal
    total_amount: Decimal
    payment_method: PaymentMethod
    payment_status: PaymentStatus
    receipt_file_url: str | None = None
    status: RestaurantOrderStatus
    customer_notes: str | None = None
    scheduled_for: datetime | None = None
    created_at: datetime
    tracking_url: str = ""


class RestaurantOrderStatusIn(BaseModel):
    status: RestaurantOrderStatus


class AvailabilityIn(BaseModel):
    is_available: bool


class RestaurantOrderCounts(BaseModel):
    new: int = 0
    accepted: int = 0
    preparing: int = 0
    ready: int = 0
    out_for_delivery: int = 0
    delivered: int = 0
    cancelled: int = 0
    active: int = 0
