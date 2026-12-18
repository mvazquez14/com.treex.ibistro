import { Accordion, Avatar, Dropdown, Label } from "@heroui/react"
import {
  Bars,
  Box,
  Boxes3,
  Calendar,
  Car,
  ChartColumn,
  Cookie,
  Cup,
  Factory,
  File,
  FileText,
  Gear,
  House,
  LayoutCells,
  ListUl,
  Magnifier,
  Persons,
  ShoppingBag,
  Tag,
} from "@gravity-ui/icons"
import { Link, useNavigate, useRouterState } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { useState } from "react"

import { api, type Session } from "@/api"
import { NotificationBell } from "@/components/shell/Notifications"
import { PwaInstallButton } from "@/components/shell/PwaInstallButton"
import { Button, Input } from "@/ui/controls"

type Item = { to: string; label: string; icon: ReactNode; tour?: string }

const EVENT_GIROS = new Set([
  "catering",
  "event_venue",
  "decoration",
  "furniture_rental",
  "audio_lighting",
  "floral_design",
  "bar_mixology",
  "photo_video",
])

export function isPureRestaurant(providerTypes: string[]): boolean {
  const types = providerTypes.length ? providerTypes : ["catering"]
  return types.includes("restaurant") && !types.some((type) => EVENT_GIROS.has(type))
}

function withFirstTour(items: Item[], tour: string): Item[] {
  if (!items.length) return items
  return items.map((item, index) => (index === 0 ? { ...item, tour } : item))
}

function navGroups(providerTypes: string[], requiresRecipes: boolean): { title: string; items: Item[] }[] {
  const hasCatering = providerTypes.includes("catering")
  const hasRestaurant = providerTypes.includes("restaurant")
  const venue = providerTypes.includes("event_venue")
  const pureRestaurant = isPureRestaurant(providerTypes)
  const catalogTitle = venue ? "Renta y Paquetes" : "Catálogo y Paquetes"
  const packageLabel = venue ? "Paquetes de renta" : "Paquetes y servicios"
  const extrasLabel = venue ? "Servicios adicionales" : "Adicionales / Extras"
  const resourcesLabel = venue ? "Mobiliario e instalaciones" : "Inventario y equipo"
  const operationItems: Item[] = [
    { to: "/calendario", label: "Calendario", icon: <Calendar width={18} height={18} />, tour: "calendar" },
    ...(!pureRestaurant
      ? [
          { to: "/reservations", label: "Reservaciones", icon: <ListUl width={18} height={18} /> },
          {
            to: "/quotes",
            label: "Cotizaciones",
            icon: <FileText width={18} height={18} />,
            ...(hasRestaurant ? {} : { tour: "operations" }),
          },
        ]
      : []),
    ...(hasRestaurant
      ? [
          {
            to: "/orders",
            label: "Pedidos en Vivo",
            icon: <ShoppingBag width={18} height={18} />,
            tour: "operations",
          },
        ]
      : []),
    {
      to: "/pos",
      label: "Punto de Venta (POS)",
      icon: <ShoppingBag width={18} height={18} />,
      ...(hasRestaurant || !pureRestaurant ? {} : { tour: "operations" }),
    },
  ]
  const restaurantCatalog: Item[] = withFirstTour(
    [
      { to: "/carta-categories", label: "Categorías", icon: <Tag width={18} height={18} /> },
      { to: "/menu-catalog", label: "Platillos", icon: <Cup width={18} height={18} /> },
      {
        to: "/menu-modifiers",
        label: "Variantes y Extras",
        icon: <LayoutCells width={18} height={18} />,
      },
      ...(requiresRecipes
        ? [{ to: "/menu/recipes", label: "Recetas y Costeo", icon: <Cup width={18} height={18} /> }]
        : []),
    ],
    "catalog",
  )
  const cateringCatalog: Item[] = withFirstTour(
    [
      ...(requiresRecipes ? [{ to: "/menu/recipes", label: "Recetas y Costeo", icon: <Cup width={18} height={18} /> }] : []),
      { to: "/menu/packages", label: "Paquetes", icon: <Box width={18} height={18} /> },
      ...(requiresRecipes ? [{ to: "/menu/groups", label: "Grupos de variantes", icon: <LayoutCells width={18} height={18} /> }] : []),
      { to: "/menu/extras", label: "Extras", icon: <Cookie width={18} height={18} /> },
      { to: "/menu/categories", label: "Categorías", icon: <Tag width={18} height={18} /> },
    ],
    "catalog",
  )
  const venueCatalog: Item[] = withFirstTour(
    [
      { to: "/menu/packages", label: packageLabel, icon: <Box width={18} height={18} /> },
      { to: "/menu/extras", label: extrasLabel, icon: <Cookie width={18} height={18} /> },
      { to: "/equipment", label: resourcesLabel, icon: <Factory width={18} height={18} /> },
    ],
    "catalog",
  )
  return [
    {
      title: "Operación",
      items: operationItems,
    },
    ...(hasRestaurant
      ? [
          {
            title: "Menú y Carta",
            items: restaurantCatalog,
          },
        ]
      : []),
    hasCatering
      ? {
          title: "Menú y Costos",
          items: cateringCatalog,
        }
      : hasRestaurant
        ? {
            title: "Recursos del menú",
            items: withFirstTour(
              [{ to: "/ingredients", label: "Insumos", icon: <ListUl width={18} height={18} /> }],
              "catalog",
            ),
          }
      : {
          title: catalogTitle,
          items: venueCatalog,
        },
    {
      title: "Recursos",
      items: [
        { to: "/warehouses", label: "Almacenes e insumos", icon: <Boxes3 width={18} height={18} /> },
        ...(requiresRecipes ? [{ to: "/ingredients", label: "Insumos", icon: <ListUl width={18} height={18} /> }] : []),
        { to: "/equipment", label: "Equipo y mantelería", icon: <Factory width={18} height={18} /> },
        { to: "/suppliers", label: "Proveedores", icon: <Car width={18} height={18} /> },
      ],
    },
    {
      title: "Administración",
      items: [
        { to: "/reports", label: "Reportes", icon: <ChartColumn width={18} height={18} /> },
        { to: "/settings", label: "Configuración", icon: <Gear width={18} height={18} />, tour: "settings" },
      ],
    },
  ]
}

const dashboardItem: Item = {
  to: "/",
  label: "Dashboard",
  icon: <House width={18} height={18} />,
  tour: "dashboard",
}

function adminNavGroups(): { title: string; items: Item[] }[] {
  return [
    {
      title: "Platform Admin",
      items: [
        { to: "/admin/tenants", label: "Proveedores", icon: <Persons width={18} height={18} /> },
        { to: "/admin/categories", label: "Categorías de Servicio", icon: <Tag width={18} height={18} /> },
        { to: "/admin/provider-types", label: "Giros y Reglas", icon: <LayoutCells width={18} height={18} /> },
        { to: "/admin/settings", label: "Integraciones y Mapa", icon: <Gear width={18} height={18} /> },
      ],
    },
  ]
}

function NavItem({ item, collapsed }: { item: Item; collapsed: boolean }) {
  const path = useRouterState({ select: (state) => state.location.pathname })
  const active = item.to === "/" ? path === "/" : path === item.to || path.startsWith(`${item.to}/`)
  return (
    <Link
      to={item.to as never}
      data-tour={item.tour}
      className={`flex items-center gap-3 rounded-lg px-3 py-2 text-base ${
        active ? "bg-accent font-bold text-accent-foreground" : "text-zinc-300 hover:bg-background-tertiary"
      }`}
      title={item.label}
    >
      {item.icon}
      {collapsed ? null : <span className="truncate">{item.label}</span>}
    </Link>
  )
}

export function AppShell({
  session,
  children,
  forceSidebarExpanded = false,
  onRequestTutorial,
}: {
  session: Session
  children: ReactNode
  forceSidebarExpanded?: boolean
  onRequestTutorial?: () => void
}) {
  const navigate = useNavigate()
  const [collapsed, setCollapsed] = useState(false)
  const [search, setSearch] = useState("")
  const landing = session.slug ? `${session.public_base_url || ""}/c/${session.slug}` : ""
  const initial = (session.business_name || "I").slice(0, 1).toUpperCase()
  const platformAdmin = Boolean(session.is_superuser && !session.impersonating)
  const providerTypes = session.provider_types || [session.provider_type || "catering"]
  const hasRestaurant = providerTypes.includes("restaurant")
  const hasCatering = providerTypes.includes("catering")
  const dynamicGroups = platformAdmin
    ? adminNavGroups()
    : navGroups(providerTypes, session.requires_recipes ?? true)
  const catalog = platformAdmin
    ? dynamicGroups.flatMap((group) => group.items)
    : [dashboardItem, ...dynamicGroups.flatMap((group) => group.items)]
  const sidebarCollapsed = forceSidebarExpanded ? false : collapsed

  function goSearch() {
    const needle = search.trim().toLowerCase()
    if (!needle) return
    const hit = catalog.find((item) => item.label.toLowerCase().includes(needle))
    if (hit) void navigate({ to: hit.to as never })
  }

  async function stopImpersonation() {
    try {
      await api<{ redirect_url: string }>("/platform/impersonate/stop", { method: "POST" })
    } catch {
      /* still leave */
    }
    window.location.href = "/dashboard/admin/tenants"
  }

  return (
    <div className="flex min-h-screen bg-background text-zinc-100">
      <aside className={`flex shrink-0 flex-col border-r border-zinc-800 bg-background-secondary ${sidebarCollapsed ? "w-[72px]" : "w-[250px]"}`}>
        <div className="flex h-16 items-center gap-2 px-4">
          {sidebarCollapsed ? (
            <img
              src={`${import.meta.env.BASE_URL}assets/images/ibistro-logo.png`}
              alt="iBistro"
              className="h-9 w-9 object-contain"
            />
          ) : (
            <img
              src={`${import.meta.env.BASE_URL}assets/images/ibistro-logo.png`}
              alt="iBistro"
              className="h-9 w-auto max-w-[160px] object-contain object-left"
            />
          )}
        </div>
        <nav className="flex-1 overflow-y-auto px-2">
          {platformAdmin ? null : (
            <div className="mb-2">
              <NavItem item={dashboardItem} collapsed={sidebarCollapsed} />
            </div>
          )}
          {sidebarCollapsed ? (
            <div className="flex flex-col gap-1">
              {dynamicGroups.flatMap((group) =>
                group.items.map((item) => <NavItem key={item.to} item={item} collapsed />),
              )}
            </div>
          ) : (
            <Accordion defaultExpandedKeys={dynamicGroups.map((group) => group.title)}>
              {dynamicGroups.map((group) => (
                <Accordion.Item key={group.title} id={group.title}>
                  <Accordion.Heading>
                    <Accordion.Trigger>
                      <span className="text-sm font-medium text-zinc-400">{group.title}</span>
                      <Accordion.Indicator />
                    </Accordion.Trigger>
                  </Accordion.Heading>
                  <Accordion.Panel>
                    <div className="flex flex-col gap-1 pb-2">
                      {group.items.map((item) => (
                        <NavItem key={item.to} item={item} collapsed={false} />
                      ))}
                    </div>
                  </Accordion.Panel>
                </Accordion.Item>
              ))}
            </Accordion>
          )}
        </nav>
        {platformAdmin ? null : (
          <div className="border-t border-zinc-800 p-2">
            <a
              href={session.billing_url || "#"}
              data-tour="billing"
              className="flex items-center gap-3 rounded-lg px-3 py-2 text-base text-zinc-300 hover:bg-background-tertiary"
            >
              <File width={18} height={18} />
              {sidebarCollapsed ? null : "Facturación Nuna"}
            </a>
          </div>
        )}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        {session.impersonating ? (
          <div className="bg-accent px-4 py-2 text-center text-sm font-medium text-accent-foreground">
            Viendo la cuenta de {session.impersonating}.
            <button className="ml-2 underline" type="button" onClick={() => void stopImpersonation()}>
              Volver al admin
            </button>
          </div>
        ) : null}
        <header className="flex h-16 shrink-0 items-center gap-3 overflow-x-auto border-b border-zinc-800 px-4">
          <Button
            isIconOnly
            variant="light"
            aria-label="Colapsar menú"
            onPress={() => {
              if (!forceSidebarExpanded) setCollapsed((value) => !value)
            }}
          >
            <Bars width={18} height={18} />
          </Button>
          <Input
            label="Buscar"
            hideLabel
            placeholder="Buscar"
            startContent={<Magnifier width={16} height={16} />}
            value={search}
            onValueChange={setSearch}
            onKeyDown={(event) => {
              if (event.key === "Enter") goSearch()
            }}
            className="hidden w-72 md:block"
          />
          <div className="ml-auto flex min-w-0 items-center gap-3">
            <Button to="/" variant="flat" startContent={<House width={16} height={16} />}>
              Dashboard
            </Button>
            <Button to="/calendario" variant="light" isIconOnly aria-label="Calendario" className="h-10 w-10 min-w-10 rounded-full border border-zinc-800 bg-background-tertiary px-0">
              <Calendar width={18} height={18} />
            </Button>
            {landing ? (
              <a
                href={landing}
                target="_blank"
                rel="noreferrer"
                aria-label="Ver micro-landing"
                data-tour="micro-landing"
                className="inline-flex h-10 w-10 min-w-10 items-center justify-center rounded-full border border-zinc-800 bg-background-tertiary text-zinc-200 hover:bg-default"
              >
                ↗
              </a>
            ) : null}
            <PwaInstallButton />
            <NotificationBell
              includeRestaurant={hasRestaurant}
              includeQuotes={hasCatering || !hasRestaurant}
            />
            <span className="inline-flex h-10 max-w-[180px] items-center truncate whitespace-nowrap rounded-full border border-zinc-800 bg-background-tertiary px-3 text-sm text-zinc-100">
              {session.business_name}
            </span>
            <Dropdown>
              <Button aria-label="Cuenta" variant="light" isIconOnly className="h-10 w-10 min-w-10 rounded-full border border-zinc-800 bg-background-tertiary">
                <Avatar>
                  <Avatar.Fallback>{initial}</Avatar.Fallback>
                </Avatar>
              </Button>
              <Dropdown.Popover>
                <Dropdown.Menu>
                  <Dropdown.Item id="profile" href="/dashboard/settings" textValue="Perfil">
                    <Label>Perfil</Label>
                  </Dropdown.Item>
                  {platformAdmin || !onRequestTutorial ? null : (
                    <Dropdown.Item
                      id="tour"
                      textValue="Ver tutorial"
                      onAction={() => onRequestTutorial()}
                    >
                      <Label>Ver tutorial</Label>
                    </Dropdown.Item>
                  )}
                  <Dropdown.Item id="nuna" href={session.billing_url} textValue="Sincronizar Nuna">
                    <Label>Sincronizar Nuna</Label>
                  </Dropdown.Item>
                  <Dropdown.Item id="logout" href="/api/auth/logout" textValue="Cerrar sesión">
                    <Label>Cerrar sesión</Label>
                  </Dropdown.Item>
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
          </div>
        </header>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  )
}
