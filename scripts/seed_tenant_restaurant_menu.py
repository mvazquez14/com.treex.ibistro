"""Idempotent restaurant carta seed for a specific tenant (Test menu load).

Usage (inside backend container, cwd /app/backend):

  python /tmp/seed_tenant_restaurant_menu.py
"""

from __future__ import annotations

import asyncio
from collections import defaultdict
from dataclasses import dataclass, field
from decimal import Decimal
from uuid import UUID

from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.core.db import async_session_maker
from app.models import (
    MenuCategory,
    MenuItem,
    MenuItemModifierLink,
    MenuModifierGroup,
    MenuModifierOption,
    Tenant,
)
from app.schemas.restaurant import ItemModifierGroupsIn
from app.services.catalog_common import clean_money, clean_name, clean_text
from app.services.restaurant_menu import set_item_modifier_groups

TENANT_ID = UUID("23d622f1-b9e0-4808-b11a-4d8ca2bbbe2b")

D = Decimal


@dataclass
class Opt:
    name: str
    price_delta: Decimal = D("0.00")


@dataclass
class GroupDef:
    name: str
    description: str = ""
    min_selections: int = 0
    max_selections: int = 1
    allow_option_quantity: bool = False
    max_quantity_per_option: int = 1
    free_selections_limit: int = 0
    display_order: int = 0
    options: list[Opt] = field(default_factory=list)


@dataclass
class ItemDef:
    name: str
    description: str = ""
    base_price: Decimal = D("0.00")
    display_order: int = 0
    groups: list[str] = field(default_factory=list)  # group names


@dataclass
class CategoryDef:
    name: str
    description: str = ""
    display_order: int = 0
    items: list[ItemDef] = field(default_factory=list)


@dataclass
class Counters:
    created: int = 0
    updated: int = 0

    def bump(self, created: bool) -> None:
        if created:
            self.created += 1
        else:
            self.updated += 1


@dataclass
class CategoryStats:
    items: Counters = field(default_factory=Counters)
    groups: Counters = field(default_factory=Counters)
    options: Counters = field(default_factory=Counters)
    links: Counters = field(default_factory=Counters)


def _opt(name: str, delta: str | int | Decimal = 0) -> Opt:
    return Opt(name=name, price_delta=D(str(delta)))


def _abs_group(
    name: str,
    options: list[tuple[str, str | int]],
    *,
    description: str = "",
    required: bool = True,
    display_order: int = 0,
) -> GroupDef:
    return GroupDef(
        name=name,
        description=description,
        min_selections=1 if required else 0,
        max_selections=1,
        display_order=display_order,
        options=[_opt(n, p) for n, p in options],
    )


def _choice_group(
    name: str,
    option_names: list[str],
    *,
    description: str = "",
    required: bool = True,
    display_order: int = 0,
) -> GroupDef:
    return GroupDef(
        name=name,
        description=description,
        min_selections=1 if required else 0,
        max_selections=1,
        display_order=display_order,
        options=[_opt(n, 0) for n in option_names],
    )


def _extra_group(
    name: str,
    options: list[tuple[str, str | int]],
    *,
    description: str = "",
    max_selections: int = 10,
    allow_qty: bool = False,
    max_qty: int = 1,
    display_order: int = 0,
) -> GroupDef:
    return GroupDef(
        name=name,
        description=description,
        min_selections=0,
        max_selections=max_selections,
        allow_option_quantity=allow_qty,
        max_quantity_per_option=max_qty if allow_qty else 1,
        display_order=display_order,
        options=[_opt(n, p) for n, p in options],
    )


# ---------------------------------------------------------------------------
# Shared modifier groups (tenant-level, linked to many items)
# ---------------------------------------------------------------------------

SHARED_GROUPS: dict[str, GroupDef] = {
    "salsa_chilaquiles": _choice_group(
        "Salsa de chilaquiles",
        ["Rojos", "Verdes", "Divorciados", "Especiales"],
        description="Elige la salsa de tus chilaquiles",
        required=True,
    ),
    "extra_huevo": _extra_group(
        "Extra huevo",
        [("Huevo", 10)],
        description="Huevo extra (+$10 c/u)",
        max_selections=5,
        allow_qty=True,
        max_qty=5,
    ),
    "extra_aguacate": _extra_group(
        "Extra aguacate",
        [("Aguacate", 5)],
        description="Aguacate extra para lonches",
    ),
    "combo_hamburguesa": _extra_group(
        "Combo hamburguesa",
        [
            ("Combo papas + agua 500 ml", 30),
            ("Solo papas", 20),
            ("Solo agua 500 ml", 20),
        ],
        description="Complementos opcionales para hamburguesas",
        max_selections=1,
    ),
    "extra_espinacas": _extra_group(
        "Extra espinacas",
        [("Espinacas", 5)],
        description="Extra para ensaladas",
    ),
    "relleno_bagel": _choice_group(
        "Relleno bagel/sándwich/panini",
        [
            "Clásico",
            "Ranchero",
            "Hawaiiano",
            "Chipotle",
            "Brocheta de pollo",
            "Tres carnes",
            "Elemental",
        ],
        description="Elige el relleno",
        required=True,
    ),
    "salsa_bites": _extra_group(
        "Salsa bites",
        [("BBQ", 20), ("Búfalo", 20), ("Teriyaki", 20)],
        description="Salsa extra BBQ, búfalo o teriyaki",
        max_selections=1,
    ),
    "complementos_wrap": GroupDef(
        name="Complementos wrap",
        description="Complementos para combos de wrap (hasta 2)",
        min_selections=0,
        max_selections=2,
        options=[
            _opt(n, 0)
            for n in [
                "Papas a la francesa",
                "Espaguetti",
                "Arroz",
                "Proteína para la ensalada",
                "Verduras al vapor",
            ]
        ],
    ),
    "presentacion_taco_volcan": _abs_group(
        "Presentación taco/volcán",
        [("Taco", 0), ("Volcán", 8)],
        description="Taco o volcán (+$8)",
        required=True,
    ),
    "tamano_pasta": _abs_group(
        "Tamaño pasta (CH/GR)",
        [("CH", 0), ("GR", 15)],
        description="CH o GR (+$15)",
        required=True,
    ),
    "tamano_ensalada": _abs_group(
        "Tamaño ensalada (CH/GR)",
        [("CH", 0), ("GR", 15)],
        description="CH o GR (+$15)",
        required=True,
    ),
    "topping_dulce": _choice_group(
        "Topping dulce",
        ["Cajeta", "Lechera", "Mermelada de fresa", "Maple", "Miel", "Hershey's"],
        description="Elige tu topping",
        required=True,
    ),
    "crema_bionicos": _choice_group(
        "Base biónicos",
        ["Crema dulce", "Yogurt natural"],
        required=True,
    ),
    "tipo_huevos": _choice_group(
        "Estilo de huevos",
        ["Estrellados", "Revueltos", "Omelet", "Rancheros"],
        required=True,
    ),
    "proteina_chilaquiles": _choice_group(
        "Proteína chilaquiles",
        ["Bistec", "Pastor", "Chorizo", "Pollo"],
        required=True,
    ),
    "carne_hamburguesa_clasica": _choice_group(
        "Carne hamburguesa clásica",
        ["Res", "Pollo"],
        required=True,
    ),
    "proteina_ensalada_especial": _choice_group(
        "Proteína ensalada especial",
        [
            "Pollo a la plancha",
            "Pollo empanizado",
            "Camarones",
            "Arrachera",
            "Atún",
        ],
        required=True,
    ),
    "sabor_boneless": _choice_group(
        "Sabor boneless",
        ["BBQ", "Búfalo", "Teriyaki"],
        required=True,
    ),
    "sabor_pita": _choice_group(
        "Sabor pita grill",
        [
            "Hawaiiana",
            "Italiana",
            "Vegetariana",
            "Chipotle",
            "Brocheta de pollo",
            "Carnívora",
            "Pollo Crunch",
            "Mex pastor",
            "Mex bistec",
            "Mex arrachera",
        ],
        required=True,
    ),
    "sabor_pizza_clasica": _choice_group(
        "Sabor pizza clásica",
        [
            "Hawaiiana",
            "Mexicana",
            "Italiana",
            "Carnívora",
            "Vegetariana",
            "Hippie 4 ingredientes",
        ],
        required=True,
    ),
    "proteina_oriental": _choice_group(
        "Proteína oriental",
        ["Bistec", "Pollo", "Mixto", "Camarón"],
        required=True,
    ),
    "cobertura_sushi_clasico": _choice_group(
        "Cobertura sushi clásico",
        ["Empanizado", "Philadelphia", "California"],
        required=True,
    ),
    "proteina_sushi_especial": _choice_group(
        "Proteína sushi especial",
        ["Surimi", "Camarón", "Pollo", "Res"],
        required=True,
    ),
    "cubierta_sushi_especial": _choice_group(
        "Cubierta sushi especial",
        ["Plátano macho", "Aguacate", "Fresa", "Coco rallado"],
        required=True,
    ),
    "extra_sushi": _extra_group(
        "Extra sushi",
        [("1 dumpling y agua", 30)],
        max_selections=1,
    ),
    "estilo_aguas": _choice_group(
        "Estilo aguas frescas",
        ["Normales", "Frapeadas"],
        required=True,
    ),
    "tamano_bebida_ch_gr": _abs_group(
        "Tamaño bebida (CH/GR)",
        [("CH", 0), ("GR", 13)],
        description="CH o GR (delta según producto vía base_price)",
        required=True,
    ),
    "sabor_smoothie": _choice_group(
        "Sabor smoothie",
        ["H2O", "Alcalino", "Covalente", "Átomo", "Magnesio"],
        description="Base jugo de naranja",
        required=True,
    ),
    "base_frapeada": _choice_group(
        "Base frapeada",
        ["Naranja", "Piña", "Limón"],
        required=True,
    ),
    "sabor_granizado": _choice_group(
        "Sabor granizado",
        [
            "Café",
            "Choco mentas",
            "Galleta oreo",
            "Chocolate",
            "Vainilla",
            "Fresa",
            "Yogurt natural",
            "Moras",
            "Mazapán",
        ],
        description="Base crema de helado",
        required=True,
    ),
    "sabor_licuado": _choice_group(
        "Sabor licuado",
        [
            "Plátano y nesquik",
            "Manzana/fresa/avena",
            "Fresa/plátano/ferrero",
            "Fresa/frambuesa/vainilla",
            "Plátano y oreo",
            "Fresa/oreo/hershey's",
            "Fresa/mora/hershey's",
            "Berries",
            "Papaya y cereales",
        ],
        required=True,
    ),
    "tipo_wrap": _choice_group(
        "Tipo wrap",
        ["Chicken Wrap", "Meat Wrap", "Steak Wrap"],
        required=True,
    ),
}


# Product-specific groups (unique names)
PRODUCT_GROUPS: dict[str, GroupDef] = {
    "presentacion_hotcakes": _choice_group(
        "Presentación hot cakes/waffles",
        ["Hot Cakes", "Waffles"],
        required=True,
    ),
    "piezas_hotcakes": _choice_group(
        "Piezas hot cakes/waffles",
        ["2 piezas", "3 piezas"],
        required=True,
    ),
    "crema_fresas": _choice_group(
        "Tipo de crema (fresas)",
        ["Crema chantilly", "Crema dulce"],
        required=True,
    ),
    "extra_fresas": _extra_group(
        "Extras fresas con crema",
        [("Chocolate líquido", 10), ("Granillo", 10)],
        max_selections=2,
    ),
    "extra_helado_frito": _extra_group(
        "Extras helado frito",
        [("Bola de helado", 15), ("Crema chantilly", 15)],
        max_selections=2,
    ),
    "tamano_molletes_dulces": _abs_group(
        "Tamaño molletes dulces",
        [("1/2 bolillo", 30), ("Dos mitades", 58)],
        required=True,
    ),
    "tamano_molletes_salados": _abs_group(
        "Tamaño molletes salados",
        [("1/2 bolillo", 35), ("Dos mitades", 65), ("Combinados", 62)],
        required=True,
    ),
    "tipo_molletes_salados": _choice_group(
        "Tipo molletes salados",
        [
            "Sencillo (frijoles)",
            "Adobada",
            "Bistec",
            "Chorizo",
            "Brocheta de pollo",
            "Chilaquiles",
        ],
        required=True,
    ),
    "tamano_huevos": _abs_group(
        "Tamaño huevos al gusto",
        [("CH (2 huevos)", 60), ("GR (3 huevos)", 70)],
        required=True,
    ),
    "variante_chilaquiles_especiales": _abs_group(
        "Variante chilaquiles especiales",
        [
            ("Barbacoa", 85),
            ("De mole con pollo", 85),
            ("Con pollo crunch", 85),
        ],
        required=True,
    ),
    "proteina_lonche_carne": _choice_group(
        "Proteína lonche de carne",
        ["Bistec", "Alambre", "Pastor"],
        required=True,
    ),
    "salsa_lonche_chilaquiles": _choice_group(
        "Salsa lonche chilaquiles",
        ["Rojos", "Verdes"],
        required=True,
    ),
    "precio_bagel_par": _abs_group(
        "Precio bagel/panini/sándwich (par)",
        [
            ("Sencillo", 65),
            ("Combo con papas o 1/2 ensalada y agua 500 ml", 95),
        ],
        required=True,
    ),
    "precio_sandwich_uno": _abs_group(
        "Precio un solo sándwich",
        [("Sencillo", 45), ("Combo", 80)],
        required=True,
    ),
    "extras_bagel": _extra_group(
        "Extras bagel/sándwich",
        [
            ("Sándwiches combinados", 10),
            ("BBQ, búfalo o teriyaki", 20),
        ],
        max_selections=2,
    ),
    "precio_bites": _abs_group(
        "Precio bites de pollo",
        [
            ("Sencillos", 60),
            ("C/ papas", 75),
            ("Combo sin agua", 85),
            ("Combo c/ papas o 1/2 ensalada y agua 500 ml", 95),
        ],
        required=True,
    ),
    "precio_boneless": _abs_group(
        "Precio boneless",
        [("Sencillos", 79), ("C/ papas", 99)],
        required=True,
    ),
    "precio_pita": _abs_group(
        "Precio pita grill",
        [
            ("Sencilla", 70),
            ("Combo papas o ensalada + agua 500 ml", 100),
        ],
        required=True,
    ),
    "precio_baguette_65": _abs_group(
        "Precio baguette (línea $65)",
        [("Sencillo", 65), ("Combo", 95)],
        required=True,
    ),
    "precio_baguette_70": _abs_group(
        "Precio baguette (línea $70)",
        [("Sencillo", 70), ("Combo", 100)],
        required=True,
    ),
    "sabor_baguette_65": _choice_group(
        "Sabor baguette ($65)",
        ["Pizza (dos mitades)", "Jamón de pavo"],
        required=True,
    ),
    "sabor_baguette_70": _choice_group(
        "Sabor baguette ($70)",
        [
            "Milanesa empanizada",
            "Boneless",
            "Atún o arrachera",
            "Pollo a la plancha",
        ],
        required=True,
    ),
    "precio_wrap": _abs_group(
        "Precio wrap",
        [
            ("Sencillo", 55),
            ("Combo 1 (1 complemento y agua)", 85),
            ("Combo 2 (2 complementos y agua)", 99),
        ],
        required=True,
    ),
    "precio_pizza_clasica": _abs_group(
        "Precio pizza clásica",
        [
            ("Sencilla", 79),
            ("Combo papas o 1/2 ensalada + agua 500 ml", 109),
        ],
        required=True,
    ),
    "precio_pizza_crunch": _abs_group(
        "Precio pizza crunch",
        [("Sencilla", 99), ("Combo", 139)],
        required=True,
    ),
    "tamano_sombrero_std": _abs_group(
        "Tamaño sombrero charro (estándar)",
        [("CH", 65), ("GR", 80)],
        required=True,
    ),
    "tamano_sombrero_premium": _abs_group(
        "Tamaño sombrero charro (premium)",
        [("CH", 70), ("GR", 90)],
        required=True,
    ),
    "proteina_sombrero_std": _choice_group(
        "Proteína sombrero charro (estándar)",
        ["Bistec", "Pastor", "Chorizo", "Pierna", "Pollo"],
        required=True,
    ),
    "proteina_sombrero_premium": _choice_group(
        "Proteína sombrero charro (premium)",
        ["Arrachera", "Mixto"],
        required=True,
    ),
    "proteina_papa_std": _choice_group(
        "Proteína papa al horno (estándar)",
        ["Bistec", "Pastor", "Chorizo", "Pierna", "Pollo"],
        required=True,
    ),
    "proteina_papa_premium": _choice_group(
        "Proteína papa al horno (premium)",
        ["Arrachera", "Mixta"],
        required=True,
    ),
    "tipo_mega_dogo": _abs_group(
        "Tipo mega dogo",
        [("Clásico", 45), ("Power", 50), ("Cuatro y Cacho", 55)],
        required=True,
    ),
    "tipo_enchiladas": _abs_group(
        "Tipo enchiladas/enmoladas",
        [
            ("Enmoladas de pollo", 90),
            ("Suizas o Rojas", 90),
        ],
        description="4 pzs; incluye guarnición y agua 500 ml gratis",
        required=True,
    ),
    "proteina_enchiladas": _choice_group(
        "Relleno enchiladas",
        ["Pollo", "Pierna", "Queso"],
        required=True,
    ),
    "tipo_filete": _abs_group(
        "Tipo filete",
        [("De res", 90), ("Arrachera", 110)],
        required=True,
    ),
    "estilo_milanesa": _choice_group(
        "Estilo milanesa de pollo",
        ["Empanizada", "A la plancha"],
        required=True,
    ),
    "combo_milanesa": _extra_group(
        "Combo milanesa",
        [
            ("Con papas y agua", 30),
            ("Con papas y Coca PET", 35),
            ("Con papas y Coca vidrio 500 ml", 40),
        ],
        max_selections=1,
    ),
    "precio_papas_francesa": _abs_group(
        "Precio papas a la francesa",
        [
            ("Sencillas", 50),
            ("C/ queso y carne", 69),
            ("C/ arrachera y queso", 75),
        ],
        required=True,
    ),
    "precio_papas_gajo": _abs_group(
        "Precio papas gajo",
        [
            ("Sencillas", 55),
            ("C/ queso y carne", 75),
            ("C/ arrachera y queso", 79),
        ],
        required=True,
    ),
    "precio_yakimeshi": _abs_group(
        "Precio yakimeshi",
        [
            ("CH", 70),
            ("GR", 85),
            ("Combo 2 rollitos + agua", 100),
            ("Camarón CH", 80),
            ("Camarón GR", 100),
            ("Camarón Combo", 115),
        ],
        required=True,
    ),
    "precio_arroz_culichi": _abs_group(
        "Precio arroz culichi / chop suey",
        [
            ("CH", 75),
            ("GR", 90),
            ("Combo", 110),
            ("Camarón CH", 85),
            ("Camarón GR", 110),
            ("Camarón Combo", 120),
        ],
        required=True,
    ),
    "precio_pollo_japones": _abs_group(
        "Precio pollo japonés / teriyaki / pasta chan / fideos",
        [
            ("CH", 80),
            ("GR", 95),
            ("Combo", 110),
            ("Camarón CH", 95),
            ("Camarón GR", 110),
            ("Camarón Combo", 125),
        ],
        required=True,
    ),
    "tipo_oriental_culichi": _choice_group(
        "Platillo arroz culichi / chop suey",
        ["Arroz Culichi", "Chop Suey"],
        required=True,
    ),
    "tipo_oriental_japones": _choice_group(
        "Platillo línea pollo japonés",
        ["Pollo Japonés", "Teriyaki", "Pasta Chan", "Fideos Chinos"],
        required=True,
    ),
    "precio_yaki_onigiri": _abs_group(
        "Precio yaki onigiri",
        [
            ("1 bola", 25),
            ("Combo 2 bolas c/ espaguetti o verduras al vapor y agua", 80),
        ],
        required=True,
    ),
    "precio_dumplings": _abs_group(
        "Precio dumplings",
        [
            ("1 dumpling", 20),
            ("Combo 3 dumplings, arroz y agua", 80),
        ],
        required=True,
    ),
    "variante_choco_milk": _abs_group(
        "Variante choco milk",
        [
            ("Natural CH", 28),
            ("Natural GR", 40),
            ("Con rompope CH", 30),
            ("Con rompope GR", 43),
            ("Con plátano CH", 30),
            ("Con plátano GR", 43),
        ],
        required=True,
    ),
    "extra_choco_milk": _extra_group(
        "Extra leche deslactosada (choco milk)",
        [("Leche deslactosada CH", 3), ("Leche deslactosada GR", 5)],
        max_selections=1,
    ),
    "precio_licuado_entera": _abs_group(
        "Tamaño licuado leche entera",
        [("CH", 33), ("GR", 45)],
        required=True,
    ),
    "precio_licuado_deslactosada": _abs_group(
        "Tamaño licuado leche deslactosada",
        [("CH", 35), ("GR", 48)],
        required=True,
    ),
    "precio_smoothie": _abs_group(
        "Tamaño smoothie",
        [("CH", 25), ("GR", 40)],
        required=True,
    ),
    "precio_frapeada": _abs_group(
        "Tamaño frapeada",
        [("CH", 25), ("GR", 40)],
        required=True,
    ),
    "precio_granizado": _abs_group(
        "Precio granizado",
        [("Sencillo", 42), ("Combinados", 45)],
        required=True,
    ),
    "tamano_aguas": _abs_group(
        "Tamaño aguas frescas",
        [("CH", 22), ("GR", 35)],
        required=True,
    ),
}


def build_menu() -> tuple[dict[str, GroupDef], list[CategoryDef]]:
    g = {**SHARED_GROUPS, **PRODUCT_GROUPS}

    categories: list[CategoryDef] = [
        CategoryDef(
            name="Desayunos y Dulces",
            display_order=1,
            items=[
                ItemDef(
                    name="Fruta Fresca",
                    description="Fruta picada de temporada.",
                    base_price=D("45"),
                    display_order=1,
                ),
                ItemDef(
                    name="Biónicos",
                    description="Fruta picada con cereales y crema dulce o yogurt natural.",
                    base_price=D("60"),
                    display_order=2,
                    groups=["Base biónicos"],
                ),
                ItemDef(
                    name="Hot Cakes o Waffles",
                    description="Acompañados de fruta y topping a elegir.",
                    base_price=D("60"),
                    display_order=3,
                    groups=[
                        "Presentación hot cakes/waffles",
                        "Piezas hot cakes/waffles",
                        "Topping dulce",
                    ],
                ),
                ItemDef(
                    name="Fresas con Crema",
                    description="350 g de fresas naturales con crema chantilly o crema dulce.",
                    base_price=D("60"),
                    display_order=4,
                    groups=["Tipo de crema (fresas)", "Extras fresas con crema"],
                ),
                ItemDef(
                    name="Helado Frito",
                    description="",
                    base_price=D("50"),
                    display_order=5,
                    groups=["Extras helado frito"],
                ),
                ItemDef(
                    name="Molletes Dulces",
                    description="Con topping a elegir.",
                    base_price=D("0"),
                    display_order=6,
                    groups=["Tamaño molletes dulces", "Topping dulce"],
                ),
                ItemDef(
                    name="Molletes Salados",
                    description="Elige tipo y tamaño.",
                    base_price=D("0"),
                    display_order=7,
                    groups=["Tamaño molletes salados", "Tipo molletes salados"],
                ),
                ItemDef(
                    name="Huevos al Gusto",
                    description=(
                        "Estrellados, revueltos, omelet o rancheros. "
                        "Incluye frijoles fritos y bolillo o tortillas."
                    ),
                    base_price=D("0"),
                    display_order=8,
                    groups=["Tamaño huevos al gusto", "Estilo de huevos"],
                ),
            ],
        ),
        CategoryDef(
            name="Chilaquiles",
            description="Salsas a elegir: Rojos, Verdes, Divorciados o Especiales.",
            display_order=2,
            items=[
                ItemDef(
                    name="Chilaquiles Sencillos",
                    base_price=D("60"),
                    display_order=1,
                    groups=["Salsa de chilaquiles", "Extra huevo"],
                ),
                ItemDef(
                    name="Chilaquiles con Bistec, Pastor, Chorizo o Pollo",
                    base_price=D("80"),
                    display_order=2,
                    groups=[
                        "Salsa de chilaquiles",
                        "Proteína chilaquiles",
                        "Extra huevo",
                    ],
                ),
                ItemDef(
                    name="Chilaquiles con Arrachera",
                    base_price=D("85"),
                    display_order=3,
                    groups=["Salsa de chilaquiles", "Extra huevo"],
                ),
                ItemDef(
                    name="Chilaquiles Especiales",
                    base_price=D("0"),
                    display_order=4,
                    groups=[
                        "Variante chilaquiles especiales",
                        "Salsa de chilaquiles",
                        "Extra huevo",
                    ],
                ),
            ],
        ),
        CategoryDef(
            name="Tacos y Volcanes",
            display_order=3,
            items=[
                ItemDef(
                    name="Brocheta de Pollo",
                    base_price=D("22"),
                    display_order=1,
                    groups=["Presentación taco/volcán"],
                ),
                ItemDef(
                    name="Bistec o Alambre",
                    base_price=D("22"),
                    display_order=2,
                    groups=["Presentación taco/volcán"],
                ),
                ItemDef(
                    name="Pastor",
                    base_price=D("22"),
                    display_order=3,
                    groups=["Presentación taco/volcán"],
                ),
                ItemDef(
                    name="Chorizo",
                    base_price=D("22"),
                    display_order=4,
                    groups=["Presentación taco/volcán"],
                ),
                ItemDef(
                    name="Barbacoa",
                    base_price=D("24"),
                    display_order=5,
                    groups=["Presentación taco/volcán"],
                ),
                ItemDef(
                    name="Arrachera",
                    base_price=D("24"),
                    display_order=6,
                    groups=["Presentación taco/volcán"],
                ),
            ],
        ),
        CategoryDef(
            name="Lonches",
            display_order=4,
            items=[
                ItemDef(
                    name="Beaner",
                    description="Frijoles con queso.",
                    base_price=D("35"),
                    display_order=1,
                    groups=["Extra aguacate"],
                ),
                ItemDef(
                    name="Clásico",
                    description="Jamón de pavo.",
                    base_price=D("35"),
                    display_order=2,
                    groups=["Extra aguacate"],
                ),
                ItemDef(
                    name="Hawaiiano",
                    description="Jamón de pavo y piña.",
                    base_price=D("40"),
                    display_order=3,
                    groups=["Extra aguacate"],
                ),
                ItemDef(
                    name="Chilaquiles",
                    description="Rojos o verdes.",
                    base_price=D("40"),
                    display_order=4,
                    groups=["Salsa lonche chilaquiles", "Extra aguacate"],
                ),
                ItemDef(
                    name="Ranchero",
                    description="Chorizo y salchicha.",
                    base_price=D("45"),
                    display_order=5,
                    groups=["Extra aguacate"],
                ),
                ItemDef(
                    name="Cuatro y Cacho",
                    description="Jamón de pavo, pierna, salchicha y tocino.",
                    base_price=D("49"),
                    display_order=6,
                    groups=["Extra aguacate"],
                ),
                ItemDef(
                    name="Sencillito",
                    description="Pierna natural de cerdo.",
                    base_price=D("50"),
                    display_order=7,
                    groups=["Extra aguacate"],
                ),
                ItemDef(
                    name="Milanesa",
                    description="Filete de pollo empanizado.",
                    base_price=D("50"),
                    display_order=8,
                    groups=["Extra aguacate"],
                ),
                ItemDef(
                    name="De Carne",
                    description="Bistec, alambre o pastor.",
                    base_price=D("50"),
                    display_order=9,
                    groups=["Proteína lonche de carne", "Extra aguacate"],
                ),
            ],
        ),
        CategoryDef(
            name="Hamburguesas",
            display_order=5,
            items=[
                ItemDef(
                    name="Clásica",
                    description="Res o pollo con queso amarillo.",
                    base_price=D("50"),
                    display_order=1,
                    groups=["Carne hamburguesa clásica", "Combo hamburguesa"],
                ),
                ItemDef(
                    name="Elemental",
                    description="Champiñones y panela empanizada en lugar de carne.",
                    base_price=D("50"),
                    display_order=2,
                    groups=["Combo hamburguesa"],
                ),
                ItemDef(
                    name="Power",
                    description="Res, jamón, piña y queso amarillo.",
                    base_price=D("55"),
                    display_order=3,
                    groups=["Combo hamburguesa"],
                ),
                ItemDef(
                    name="Crunch",
                    description="Pechuga de pollo empanizada.",
                    base_price=D("60"),
                    display_order=4,
                    groups=["Combo hamburguesa"],
                ),
                ItemDef(
                    name="Doble",
                    description="Doble carne de res con queso amarillo.",
                    base_price=D("65"),
                    display_order=5,
                    groups=["Combo hamburguesa"],
                ),
                ItemDef(
                    name="Arrachera",
                    description="Carne de arrachera y queso amarillo.",
                    base_price=D("65"),
                    display_order=6,
                    groups=["Combo hamburguesa"],
                ),
                ItemDef(
                    name="BBQ",
                    description="Pechuga de pollo empanizada bañada en salsa BBQ.",
                    base_price=D("70"),
                    display_order=7,
                    groups=["Combo hamburguesa"],
                ),
            ],
        ),
        CategoryDef(
            name="Pastas",
            display_order=6,
            items=[
                ItemDef(
                    name="Pasta Funji",
                    description="Fusilli con crema de champiñón.",
                    base_price=D("50"),
                    display_order=1,
                    groups=["Tamaño pasta (CH/GR)"],
                ),
                ItemDef(
                    name="Pasta 4 y Cacho",
                    description="Fusilli con crema base, tocino, morrón y salchicha frita.",
                    base_price=D("55"),
                    display_order=2,
                    groups=["Tamaño pasta (CH/GR)"],
                ),
                ItemDef(
                    name="Espaguetti Bolognesa",
                    description="Salsa tradicional y carne molida.",
                    base_price=D("60"),
                    display_order=3,
                    groups=["Tamaño pasta (CH/GR)"],
                ),
                ItemDef(
                    name="Espaguetti Mex",
                    description="Con bistec.",
                    base_price=D("60"),
                    display_order=4,
                    groups=["Tamaño pasta (CH/GR)"],
                ),
            ],
        ),
        CategoryDef(
            name="Ensaladas",
            description=(
                "Base incluida: lechugas mixtas, brócoli, col morada, zanahoria, "
                "elote amarillo, pasta, pepino, jitomate y frituras."
            ),
            display_order=7,
            items=[
                ItemDef(
                    name="Básica",
                    description="Pollo natural.",
                    base_price=D("60"),
                    display_order=1,
                    groups=["Tamaño ensalada (CH/GR)", "Extra espinacas"],
                ),
                ItemDef(
                    name="Crunch",
                    description="Pollo empanizado.",
                    base_price=D("60"),
                    display_order=2,
                    groups=["Tamaño ensalada (CH/GR)", "Extra espinacas"],
                ),
                ItemDef(
                    name="Cilantro",
                    description="Pollo al cilantro.",
                    base_price=D("60"),
                    display_order=3,
                    groups=["Tamaño ensalada (CH/GR)", "Extra espinacas"],
                ),
                ItemDef(
                    name="Chúntara",
                    description="Pollo natural con panela.",
                    base_price=D("60"),
                    display_order=4,
                    groups=["Tamaño ensalada (CH/GR)", "Extra espinacas"],
                ),
                ItemDef(
                    name="Cuatro y Cacho",
                    description="Pollo crunch con panela.",
                    base_price=D("60"),
                    display_order=5,
                    groups=["Tamaño ensalada (CH/GR)", "Extra espinacas"],
                ),
                ItemDef(
                    name="Tropical",
                    description="Frutas de temporada y nuez.",
                    base_price=D("60"),
                    display_order=6,
                    groups=["Tamaño ensalada (CH/GR)", "Extra espinacas"],
                ),
                ItemDef(
                    name="Ligera",
                    description="Trozos de panela y jamón.",
                    base_price=D("60"),
                    display_order=7,
                    groups=["Tamaño ensalada (CH/GR)", "Extra espinacas"],
                ),
                ItemDef(
                    name="Sustituta",
                    description="Trozos de surimi.",
                    base_price=D("60"),
                    display_order=8,
                    groups=["Tamaño ensalada (CH/GR)", "Extra espinacas"],
                ),
                ItemDef(
                    name="Fresona",
                    description="Fresa natural y arándanos.",
                    base_price=D("60"),
                    display_order=9,
                    groups=["Tamaño ensalada (CH/GR)", "Extra espinacas"],
                ),
                ItemDef(
                    name="Vegetariana",
                    description="Trozos de panela.",
                    base_price=D("60"),
                    display_order=10,
                    groups=["Tamaño ensalada (CH/GR)", "Extra espinacas"],
                ),
                ItemDef(
                    name="Especiales",
                    description="Proteína a elegir.",
                    base_price=D("70"),
                    display_order=11,
                    groups=[
                        "Tamaño ensalada (CH/GR)",
                        "Proteína ensalada especial",
                        "Extra espinacas",
                    ],
                ),
            ],
        ),
        CategoryDef(
            name="Bagel, Sándwich y Panini",
            display_order=8,
            items=[
                ItemDef(
                    name="Bagel / Panini / Sándwich (2 iguales con papa dorada)",
                    description="Dos piezas iguales con papa dorada.",
                    base_price=D("0"),
                    display_order=1,
                    groups=[
                        "Relleno bagel/sándwich/panini",
                        "Precio bagel/panini/sándwich (par)",
                        "Extras bagel/sándwich",
                    ],
                ),
                ItemDef(
                    name="Un solo sándwich",
                    base_price=D("0"),
                    display_order=2,
                    groups=[
                        "Relleno bagel/sándwich/panini",
                        "Precio un solo sándwich",
                        "Extras bagel/sándwich",
                    ],
                ),
            ],
        ),
        CategoryDef(
            name="Bites y Boneless",
            display_order=9,
            items=[
                ItemDef(
                    name="Bites de Pollo",
                    description="Sobre lechugas mixtas y zanahoria rallada.",
                    base_price=D("0"),
                    display_order=1,
                    groups=["Precio bites de pollo", "Salsa bites"],
                ),
                ItemDef(
                    name="Boneless",
                    base_price=D("0"),
                    display_order=2,
                    groups=["Precio boneless", "Sabor boneless"],
                ),
            ],
        ),
        CategoryDef(
            name="Pita Grill, Baguettes y Wraps",
            display_order=10,
            items=[
                ItemDef(
                    name="Pita Grill",
                    base_price=D("0"),
                    display_order=1,
                    groups=["Sabor pita grill", "Precio pita grill"],
                ),
                ItemDef(
                    name="Baguette línea $65",
                    description=(
                        "Lechuga, jitomate, pepino, zanahoria, germinado, "
                        "cebolla y queso manchego."
                    ),
                    base_price=D("0"),
                    display_order=2,
                    groups=["Sabor baguette ($65)", "Precio baguette (línea $65)"],
                ),
                ItemDef(
                    name="Baguette línea $70",
                    description=(
                        "Lechuga, jitomate, pepino, zanahoria, germinado, "
                        "cebolla y queso manchego."
                    ),
                    base_price=D("0"),
                    display_order=3,
                    groups=["Sabor baguette ($70)", "Precio baguette (línea $70)"],
                ),
                ItemDef(
                    name="Wrap",
                    base_price=D("0"),
                    display_order=4,
                    groups=[
                        "Tipo wrap",
                        "Precio wrap",
                        "Complementos wrap",
                    ],
                ),
            ],
        ),
        CategoryDef(
            name="Pizzas",
            display_order=11,
            items=[
                ItemDef(
                    name="Pizzas Clásicas",
                    base_price=D("0"),
                    display_order=1,
                    groups=["Sabor pizza clásica", "Precio pizza clásica"],
                ),
                ItemDef(
                    name="Pizza Crunch",
                    description="Pechuga de pollo empanizada.",
                    base_price=D("0"),
                    display_order=2,
                    groups=["Precio pizza crunch"],
                ),
            ],
        ),
        CategoryDef(
            name="Antojitos, Especialidades y Platillos",
            display_order=12,
            items=[
                ItemDef(
                    name="Sombrero Charro (estándar)",
                    description="Totopos, frijoles, crema, queso de fundir y carne.",
                    base_price=D("0"),
                    display_order=1,
                    groups=[
                        "Proteína sombrero charro (estándar)",
                        "Tamaño sombrero charro (estándar)",
                    ],
                ),
                ItemDef(
                    name="Sombrero Charro (arrachera o mixto)",
                    description="Totopos, frijoles, crema, queso de fundir y carne.",
                    base_price=D("0"),
                    display_order=2,
                    groups=[
                        "Proteína sombrero charro (premium)",
                        "Tamaño sombrero charro (premium)",
                    ],
                ),
                ItemDef(
                    name="Papa al Horno (estándar)",
                    base_price=D("65"),
                    display_order=3,
                    groups=["Proteína papa al horno (estándar)"],
                ),
                ItemDef(
                    name="Papa al Horno (arrachera o mixta)",
                    base_price=D("70"),
                    display_order=4,
                    groups=["Proteína papa al horno (premium)"],
                ),
                ItemDef(
                    name="Mega Dogo (18 cm con costra de queso)",
                    base_price=D("0"),
                    display_order=5,
                    groups=["Tipo mega dogo"],
                ),
                ItemDef(
                    name="Enchiladas / Enmoladas (4 pzs)",
                    description="Incluye guarnición y agua 500 ml gratis.",
                    base_price=D("0"),
                    display_order=6,
                    groups=["Tipo enchiladas/enmoladas", "Relleno enchiladas"],
                ),
                ItemDef(
                    name="Filetes",
                    base_price=D("0"),
                    display_order=7,
                    groups=["Tipo filete"],
                ),
                ItemDef(
                    name="Milanesa de Pollo",
                    description=(
                        "Empanizada o a la plancha; incluye ensalada, "
                        "tortillas/bolillo, 2 guarniciones y agua 500 ml gratis. "
                        "Precio sin agua $95."
                    ),
                    base_price=D("95"),
                    display_order=8,
                    groups=["Estilo milanesa de pollo", "Combo milanesa"],
                ),
                ItemDef(
                    name="Aguachile Verde",
                    description="Con tostadas o galletas.",
                    base_price=D("130"),
                    display_order=9,
                ),
                ItemDef(
                    name="Papas a la Francesa (260 g)",
                    base_price=D("0"),
                    display_order=10,
                    groups=["Precio papas a la francesa"],
                ),
                ItemDef(
                    name="Papas Gajo (260 g)",
                    base_price=D("0"),
                    display_order=11,
                    groups=["Precio papas gajo"],
                ),
            ],
        ),
        CategoryDef(
            name="Comida Oriental y Sushi",
            display_order=13,
            items=[
                ItemDef(
                    name="Yakimeshi",
                    description="Bistec, pollo, mixto o camarón.",
                    base_price=D("0"),
                    display_order=1,
                    groups=["Proteína oriental", "Precio yakimeshi"],
                ),
                ItemDef(
                    name="Arroz Culichi / Chop Suey",
                    description="Combos con 1 rollito y agua 500 ml.",
                    base_price=D("0"),
                    display_order=2,
                    groups=[
                        "Platillo arroz culichi / chop suey",
                        "Proteína oriental",
                        "Precio arroz culichi / chop suey",
                    ],
                ),
                ItemDef(
                    name="Pollo Japonés / Teriyaki / Pasta Chan / Fideos Chinos",
                    description="Combos con 1 rollito y agua 500 ml.",
                    base_price=D("0"),
                    display_order=3,
                    groups=[
                        "Platillo línea pollo japonés",
                        "Proteína oriental",
                        "Precio pollo japonés / teriyaki / pasta chan / fideos",
                    ],
                ),
                ItemDef(
                    name="Sushi Clásico",
                    description=(
                        "Surimi, zanahoria, philadelphia, pepino; "
                        "afuera empanizado, philadelphia o California."
                    ),
                    base_price=D("75"),
                    display_order=4,
                    groups=["Cobertura sushi clásico", "Extra sushi"],
                ),
                ItemDef(
                    name="Sushi Especiales",
                    description=(
                        "Surimi, camarón, pollo o res; cubierta plátano macho, "
                        "aguacate, fresa o coco rallado."
                    ),
                    base_price=D("99"),
                    display_order=5,
                    groups=[
                        "Proteína sushi especial",
                        "Cubierta sushi especial",
                        "Extra sushi",
                    ],
                ),
                ItemDef(
                    name="Yaki Onigiri (bolas de arroz)",
                    base_price=D("0"),
                    display_order=6,
                    groups=["Precio yaki onigiri"],
                ),
                ItemDef(
                    name="Dumplings",
                    base_price=D("0"),
                    display_order=7,
                    groups=["Precio dumplings"],
                ),
            ],
        ),
        CategoryDef(
            name="Bebidas",
            display_order=14,
            items=[
                ItemDef(
                    name="Aguas Frescas",
                    description="Normales o frapeadas.",
                    base_price=D("0"),
                    display_order=1,
                    groups=["Estilo aguas frescas", "Tamaño aguas frescas"],
                ),
                ItemDef(
                    name="Choco Milk",
                    base_price=D("0"),
                    display_order=2,
                    groups=[
                        "Variante choco milk",
                        "Extra leche deslactosada (choco milk)",
                    ],
                ),
                ItemDef(
                    name="Licuados (leche entera)",
                    description="9 sabores con leche entera.",
                    base_price=D("0"),
                    display_order=3,
                    groups=["Sabor licuado", "Tamaño licuado leche entera"],
                ),
                ItemDef(
                    name="Licuados (leche deslactosada)",
                    description="9 sabores con leche deslactosada.",
                    base_price=D("0"),
                    display_order=4,
                    groups=["Sabor licuado", "Tamaño licuado leche deslactosada"],
                ),
                ItemDef(
                    name="Smoothies",
                    description="Base jugo de naranja.",
                    base_price=D("0"),
                    display_order=5,
                    groups=["Sabor smoothie", "Tamaño smoothie"],
                ),
                ItemDef(
                    name="Frapeadas",
                    description="Base naranja, piña o limón; máx. 3 frutas a elegir.",
                    base_price=D("0"),
                    display_order=6,
                    groups=["Base frapeada", "Tamaño frapeada"],
                ),
                ItemDef(
                    name="Granizados",
                    description="Base crema de helado.",
                    base_price=D("0"),
                    display_order=7,
                    groups=["Sabor granizado", "Precio granizado"],
                ),
            ],
        ),
    ]
    return g, categories


# ---------------------------------------------------------------------------
# DB helpers
# ---------------------------------------------------------------------------


async def resolve_tenant(session: AsyncSession) -> Tenant:
    tenant = await session.get(Tenant, TENANT_ID)
    if tenant is not None:
        return tenant
    result = await session.exec(
        select(Tenant).where(Tenant.nuna_org_id == str(TENANT_ID))
    )
    tenant = result.first()
    if tenant is None:
        raise SystemExit(
            f"Tenant not found for id/nuna_org_id={TENANT_ID}. Aborting."
        )
    return tenant


async def ensure_category(
    session: AsyncSession,
    tenant_id: UUID,
    data: CategoryDef,
    by_name: dict[str, MenuCategory],
    counters: Counters,
) -> MenuCategory:
    key = data.name.lower()
    row = by_name.get(key)
    created = row is None
    if created:
        row = MenuCategory(
            tenant_id=tenant_id,
            name=clean_name(data.name),
            description=clean_text(data.description),
            display_order=max(0, data.display_order),
            is_active=True,
        )
        session.add(row)
        await session.flush()
        by_name[key] = row
    else:
        row.name = clean_name(data.name)
        row.description = clean_text(data.description)
        row.display_order = max(0, data.display_order)
        row.is_active = True
        session.add(row)
        await session.flush()
    counters.bump(created)
    return row


async def ensure_group(
    session: AsyncSession,
    tenant_id: UUID,
    data: GroupDef,
    by_name: dict[str, MenuModifierGroup],
    options_by_group: dict[UUID, dict[str, MenuModifierOption]],
    counters_groups: Counters,
    counters_options: Counters,
) -> MenuModifierGroup:
    key = data.name.lower()
    group = by_name.get(key)
    created = group is None
    min_sel = max(0, data.min_selections)
    max_sel = max(1, data.max_selections, min_sel)
    max_qty = (
        max(1, data.max_quantity_per_option) if data.allow_option_quantity else 1
    )
    if created:
        group = MenuModifierGroup(
            tenant_id=tenant_id,
            name=clean_name(data.name),
            description=clean_text(data.description),
            min_selections=min_sel,
            max_selections=max_sel,
            allow_option_quantity=data.allow_option_quantity,
            max_quantity_per_option=max_qty,
            free_selections_limit=max(0, data.free_selections_limit),
            is_active=True,
            display_order=max(0, data.display_order),
        )
        session.add(group)
        await session.flush()
        by_name[key] = group
        options_by_group[group.id] = {}
    else:
        group.name = clean_name(data.name)
        group.description = clean_text(data.description)
        group.min_selections = min_sel
        group.max_selections = max_sel
        group.allow_option_quantity = data.allow_option_quantity
        group.max_quantity_per_option = max_qty
        group.free_selections_limit = max(0, data.free_selections_limit)
        group.is_active = True
        group.display_order = max(0, data.display_order)
        session.add(group)
        await session.flush()
    counters_groups.bump(created)

    existing_opts = options_by_group.setdefault(group.id, {})
    for index, opt in enumerate(data.options):
        opt_key = opt.name.lower()
        row = existing_opts.get(opt_key)
        opt_created = row is None
        price = clean_money(opt.price_delta, "El precio")
        if opt_created:
            row = MenuModifierOption(
                tenant_id=tenant_id,
                modifier_group_id=group.id,
                name=clean_name(opt.name),
                price_delta=price,
                is_available=True,
                display_order=index,
            )
            session.add(row)
            await session.flush()
            existing_opts[opt_key] = row
        else:
            row.name = clean_name(opt.name)
            row.price_delta = price
            row.is_available = True
            row.display_order = index
            session.add(row)
            await session.flush()
        counters_options.bump(opt_created)
    return group


async def ensure_item(
    session: AsyncSession,
    tenant_id: UUID,
    category: MenuCategory,
    data: ItemDef,
    by_key: dict[tuple[UUID, str], MenuItem],
    group_ids_by_name: dict[str, UUID],
    counters_items: Counters,
    counters_links: Counters,
) -> MenuItem:
    key = (category.id, data.name.lower())
    item = by_key.get(key)
    created = item is None
    price = clean_money(data.base_price, "El precio")
    if created:
        item = MenuItem(
            tenant_id=tenant_id,
            menu_category_id=category.id,
            name=clean_name(data.name),
            description=clean_text(data.description),
            base_price=price,
            prep_time_minutes=15,
            is_available=True,
            is_featured=False,
            display_order=max(0, data.display_order),
        )
        session.add(item)
        await session.flush()
        by_key[key] = item
    else:
        item.menu_category_id = category.id
        item.name = clean_name(data.name)
        item.description = clean_text(data.description)
        item.base_price = price
        item.is_available = True
        item.display_order = max(0, data.display_order)
        session.add(item)
        await session.flush()
    counters_items.bump(created)

    group_ids: list[UUID] = []
    for gname in data.groups:
        gid = group_ids_by_name.get(gname.lower())
        if gid is None:
            raise SystemExit(f"Missing modifier group '{gname}' for item '{data.name}'")
        group_ids.append(gid)

    # Count link creates/updates before set (which may delete extras)
    existing_links = (
        await session.exec(
            select(MenuItemModifierLink).where(
                MenuItemModifierLink.tenant_id == tenant_id,
                MenuItemModifierLink.menu_item_id == item.id,
            )
        )
    ).all()
    existing_map = {link.modifier_group_id: link for link in existing_links}
    for gid in group_ids:
        if gid in existing_map:
            counters_links.updated += 1
        else:
            counters_links.created += 1

    await set_item_modifier_groups(
        session,
        tenant_id,
        item.id,
        ItemModifierGroupsIn(modifier_group_ids=group_ids),
    )
    return item


async def seed() -> None:
    all_groups, categories = build_menu()

    async with async_session_maker() as session:
        tenant = await resolve_tenant(session)
        tenant_id = tenant.id
        print(f"Tenant: {tenant.business_name} ({tenant_id})")

        cat_rows = list(
            (
                await session.exec(
                    select(MenuCategory).where(MenuCategory.tenant_id == tenant_id)
                )
            ).all()
        )
        cats_by_name = {row.name.lower(): row for row in cat_rows}

        group_rows = list(
            (
                await session.exec(
                    select(MenuModifierGroup).where(
                        MenuModifierGroup.tenant_id == tenant_id
                    )
                )
            ).all()
        )
        groups_by_name = {row.name.lower(): row for row in group_rows}

        option_rows = list(
            (
                await session.exec(
                    select(MenuModifierOption).where(
                        MenuModifierOption.tenant_id == tenant_id
                    )
                )
            ).all()
        )
        options_by_group: dict[UUID, dict[str, MenuModifierOption]] = defaultdict(dict)
        for opt in option_rows:
            options_by_group[opt.modifier_group_id][opt.name.lower()] = opt

        item_rows = list(
            (
                await session.exec(
                    select(MenuItem).where(MenuItem.tenant_id == tenant_id)
                )
            ).all()
        )
        items_by_key: dict[tuple[UUID, str], MenuItem] = {
            (row.menu_category_id, row.name.lower()): row for row in item_rows
        }

        cat_counters = Counters()
        # Ensure all groups first (shared + product-specific)
        global_group_counters = Counters()
        global_option_counters = Counters()
        for gdef in all_groups.values():
            await ensure_group(
                session,
                tenant_id,
                gdef,
                groups_by_name,
                options_by_group,
                global_group_counters,
                global_option_counters,
            )
        group_ids_by_name = {name: row.id for name, row in groups_by_name.items()}

        per_cat: dict[str, CategoryStats] = {}
        for cdef in categories:
            stats = CategoryStats()
            per_cat[cdef.name] = stats
            category = await ensure_category(
                session, tenant_id, cdef, cats_by_name, cat_counters
            )
            # Attribute group/option counters only once globally; per-cat track items/links
            for idef in cdef.items:
                # Track which groups this item references for per-cat option attribution
                before_items_c = stats.items.created
                before_items_u = stats.items.updated
                await ensure_item(
                    session,
                    tenant_id,
                    category,
                    idef,
                    items_by_key,
                    group_ids_by_name,
                    stats.items,
                    stats.links,
                )
                # silence unused if somehow unchanged
                _ = (before_items_c, before_items_u)

        await session.commit()

        print(
            f"Categories: created {cat_counters.created} / updated {cat_counters.updated}"
        )
        print(
            f"Modifier groups (all): created {global_group_counters.created} / "
            f"updated {global_group_counters.updated}"
        )
        print(
            f"Modifier options (all): created {global_option_counters.created} / "
            f"updated {global_option_counters.updated}"
        )
        print("Per category:")
        total_items = Counters()
        total_links = Counters()
        for cdef in categories:
            stats = per_cat[cdef.name]
            total_items.created += stats.items.created
            total_items.updated += stats.items.updated
            total_links.created += stats.links.created
            total_links.updated += stats.links.updated
            print(
                f"  {cdef.name}: items +{stats.items.created}/~{stats.items.updated} | "
                f"links +{stats.links.created}/~{stats.links.updated}"
            )
        print(
            f"Totals: items +{total_items.created}/~{total_items.updated} | "
            f"links +{total_links.created}/~{total_links.updated}"
        )


def main() -> int:
    asyncio.run(seed())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
