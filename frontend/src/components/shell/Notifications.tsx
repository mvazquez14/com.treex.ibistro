import { Badge, Popover, toast } from "@heroui/react"
import { useQuery } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { Bell } from "@gravity-ui/icons"
import { useEffect, useMemo, useState } from "react"

import { api, money } from "@/api"
import { Button } from "@/ui/controls"

type QuoteNotice = {
  id: string
  lead_name: string
  package_name: string
  event_date: string
  guest_count: number
  total_amount: string
  created_at?: string
}

type OrderNotice = {
  id: string
  order_number: string
  customer_name: string
  fulfillment_type: string
  total_amount: string
  status: string
  created_at?: string
}

type UnifiedNotice =
  | {
      kind: "quote"
      key: string
      id: string
      title: string
      subtitle: string
      total_amount: string
      created_at?: string
      simulated?: boolean
    }
  | {
      kind: "order"
      key: string
      id: string
      title: string
      subtitle: string
      total_amount: string
      created_at?: string
      simulated?: boolean
    }

const READ_KEY = "ibistro.notifications.read"
const SEEN_KEY = "ibistro.notifications.seen"

function loadSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    return new Set(Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [])
  } catch {
    return new Set()
  }
}

function saveSet(key: string, values: Set<string>) {
  localStorage.setItem(key, JSON.stringify([...values]))
}

/** Bare quote UUIDs from older builds count as quote:<id>. */
function isKnown(keys: Set<string>, notice: UnifiedNotice): boolean {
  if (keys.has(notice.key)) return true
  if (notice.kind === "quote" && keys.has(notice.id)) return true
  return false
}

function formatDate(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T12:00:00`)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString("es-MX", { day: "numeric", month: "short" })
}

function relativeTime(value: string | undefined): string {
  if (!value) return "reciente"
  const then = new Date(value).getTime()
  if (Number.isNaN(then)) return "reciente"
  const minutes = Math.max(0, Math.round((Date.now() - then) / 60000))
  if (minutes < 1) return "ahora"
  if (minutes < 60) return `hace ${minutes} min`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `hace ${hours} h`
  return `hace ${Math.round(hours / 24)} d`
}

function modalityLabel(type: string): string {
  if (type === "delivery") return "Domicilio"
  if (type === "dine_in") return "En sucursal"
  return "Recoger"
}

function quoteToNotice(row: QuoteNotice, simulated = false): UnifiedNotice {
  return {
    kind: "quote",
    key: `quote:${row.id}`,
    id: row.id,
    title: row.lead_name,
    subtitle: `${row.package_name} · ${formatDate(row.event_date)} · ${row.guest_count} invitados`,
    total_amount: row.total_amount,
    created_at: row.created_at,
    simulated,
  }
}

function orderToNotice(row: OrderNotice, simulated = false): UnifiedNotice {
  return {
    kind: "order",
    key: `order:${row.id}`,
    id: row.id,
    title: row.customer_name,
    subtitle: `${row.order_number} · ${modalityLabel(row.fulfillment_type)}`,
    total_amount: row.total_amount,
    created_at: row.created_at,
    simulated,
  }
}

function announce(row: UnifiedNotice, open: (notice: UnifiedNotice) => void) {
  if (row.kind === "order") {
    toast.success("Nuevo pedido recibido", {
      description: `${row.title} · ${row.subtitle}`,
      timeout: 6000,
      actionProps: {
        children: "Ver pedido",
        variant: "tertiary",
        onPress: () => open(row),
      },
    })
    return
  }
  toast.success("Nueva solicitud recibida", {
    description: row.subtitle,
    timeout: 6000,
    actionProps: {
      children: "Ver solicitud",
      variant: "tertiary",
      onPress: () => open(row),
    },
  })
}

export function NotificationBell({
  includeRestaurant = false,
  includeQuotes = true,
}: {
  includeRestaurant?: boolean
  includeQuotes?: boolean
}) {
  const navigate = useNavigate()
  const quotes = useQuery({
    queryKey: ["quotes"],
    queryFn: () => api<QuoteNotice[]>("/quotes"),
    refetchInterval: 20_000,
    enabled: includeQuotes,
  })
  const orders = useQuery({
    queryKey: ["notification-restaurant-orders"],
    queryFn: () => api<OrderNotice[]>("/restaurant-orders?status=new"),
    refetchInterval: 20_000,
    enabled: includeRestaurant,
  })
  const [simulated, setSimulated] = useState<UnifiedNotice[]>([])
  const [read, setRead] = useState<Set<string>>(() => loadSet(READ_KEY))
  const [open, setOpen] = useState(false)
  const demo =
    import.meta.env.DEV ||
    window.location.hostname === "localhost" ||
    window.location.hostname.includes("test")

  function markRead(key: string) {
    setRead((current) => {
      const next = new Set(current)
      next.add(key)
      saveSet(READ_KEY, next)
      return next
    })
  }

  function openNotice(notice: UnifiedNotice) {
    markRead(notice.key)
    setOpen(false)
    if (notice.kind === "order") {
      void navigate({ to: "/orders" })
      return
    }
    if (notice.id.startsWith("sim-")) {
      void navigate({ to: "/quotes" })
      return
    }
    void navigate({ to: "/quotes/$quoteId", params: { quoteId: notice.id } })
  }

  const quoteNotices = useMemo(
    () => (quotes.data ?? []).map((row) => quoteToNotice(row)),
    [quotes.data],
  )
  const orderNotices = useMemo(
    () => (orders.data ?? []).map((row) => orderToNotice(row)),
    [orders.data],
  )

  useEffect(() => {
    const rows = [...quoteNotices, ...orderNotices]
    if (rows.length === 0 && !quotes.data && !orders.data) return

    if (localStorage.getItem(SEEN_KEY) === null) {
      const ids = new Set(rows.map((row) => row.key))
      saveSet(SEEN_KEY, ids)
      const already = loadSet(READ_KEY)
      for (const key of ids) already.add(key)
      saveSet(READ_KEY, already)
      setRead(already)
      return
    }

    const known = loadSet(SEEN_KEY)
    const fresh = rows.filter((row) => !isKnown(known, row))
    if (fresh.length === 0) return
    for (const row of fresh) announce(row, openNotice)
    saveSet(SEEN_KEY, new Set([...known, ...fresh.map((row) => row.key)]))
  }, [quoteNotices, orderNotices, quotes.data, orders.data])

  const items = useMemo(() => {
    const merged = [...simulated, ...orderNotices, ...quoteNotices]
    return merged.sort((a, b) => {
      const ta = a.created_at ? new Date(a.created_at).getTime() : 0
      const tb = b.created_at ? new Date(b.created_at).getTime() : 0
      return tb - ta
    })
  }, [simulated, orderNotices, quoteNotices])

  const unread = items.filter((item) => !isKnown(read, item)).length

  function markAll() {
    const next = new Set(read)
    for (const item of items) next.add(item.key)
    saveSet(READ_KEY, next)
    setRead(next)
  }

  function simulate() {
    if (includeRestaurant && !includeQuotes) {
      const row = orderToNotice(
        {
          id: `sim-${Date.now()}`,
          order_number: "ORD-DEMO",
          customer_name: "Ana López",
          fulfillment_type: "pickup",
          total_amount: "185.00",
          status: "new",
          created_at: new Date().toISOString(),
        },
        true,
      )
      setSimulated((current) => [row, ...current])
      announce(row, openNotice)
      return
    }
    const row = quoteToNotice(
      {
        id: `sim-${Date.now()}`,
        lead_name: "Ana López",
        package_name: "Taquiza",
        event_date: new Date().toISOString().slice(0, 10),
        guest_count: 80,
        total_amount: "24000.00",
        created_at: new Date().toISOString(),
      },
      true,
    )
    setSimulated((current) => [row, ...current])
    announce(row, openNotice)
  }

  const emptyLabel =
    includeRestaurant && !includeQuotes
      ? "No hay pedidos recientes."
      : includeRestaurant
        ? "No hay solicitudes ni pedidos recientes."
        : "No hay solicitudes recientes."

  const footerLabel =
    includeRestaurant && !includeQuotes ? "Ver todos los pedidos" : "Ver todas las solicitudes"
  const footerTo = includeRestaurant && !includeQuotes ? "/orders" : "/quotes"

  return (
    <Popover isOpen={open} onOpenChange={setOpen}>
      <Popover.Trigger
        aria-label="Notificaciones"
        className="relative inline-flex h-10 w-10 min-w-10 cursor-pointer items-center justify-center rounded-full border border-zinc-800 bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
      >
        <Badge.Anchor className="inline-flex h-full w-full items-center justify-center">
          <Bell width={20} height={20} className="h-5 w-5 text-zinc-200" />
          {unread > 0 ? (
            <Badge
              color="warning"
              size="sm"
              placement="top-right"
              className="h-5 min-h-5 min-w-5 px-1 text-xs font-bold text-zinc-950"
            >
              {unread}
            </Badge>
          ) : null}
        </Badge.Anchor>
      </Popover.Trigger>
      <Popover.Content
        placement="bottom end"
        className="w-96 max-w-[calc(100vw-2rem)] rounded-2xl border border-zinc-800/80 bg-background-secondary p-0 shadow-2xl"
      >
        <Popover.Dialog className="p-0 outline-none">
          <div className="flex items-center justify-between gap-3 border-b border-zinc-800 px-4 py-3">
            <div>
              <p className="text-base font-semibold text-white">Notificaciones</p>
              <p className="text-sm text-zinc-400">{unread} nuevas</p>
            </div>
            <button type="button" className="text-sm font-medium text-accent" onClick={markAll}>
              Marcar leídas
            </button>
          </div>
          <div className="max-h-96 overflow-y-auto">
            {items.length === 0 ? (
              <p className="px-4 py-8 text-sm text-zinc-400">{emptyLabel}</p>
            ) : (
              items.map((item) => {
                const unreadItem = !isKnown(read, item)
                return (
                  <button
                    key={item.key}
                    type="button"
                    className={`flex w-full gap-3 border-b border-zinc-800/60 px-4 py-4 text-left ${
                      unreadItem ? "bg-zinc-800/40" : ""
                    }`}
                    onClick={() => openNotice(item)}
                  >
                    <span
                      className={`mt-2 size-2 shrink-0 rounded-full ${
                        unreadItem ? "bg-accent" : "bg-transparent"
                      }`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-3">
                        <span className="truncate text-base font-semibold text-white">{item.title}</span>
                        <span className="shrink-0 text-sm text-zinc-400">
                          {relativeTime(item.created_at)}
                        </span>
                      </span>
                      <span className="mt-1 block text-sm text-zinc-400">{item.subtitle}</span>
                      <span className="mt-1 block text-sm tabular-nums text-zinc-200">
                        {money(item.total_amount)}
                      </span>
                    </span>
                  </button>
                )
              })
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800 px-4 py-3">
            <Button
              variant="light"
              onPress={() => {
                setOpen(false)
                void navigate({ to: footerTo as "/orders" | "/quotes" })
              }}
            >
              {footerLabel}
            </Button>
            {demo ? (
              <button type="button" className="text-sm text-zinc-400" onClick={simulate}>
                {includeRestaurant && !includeQuotes
                  ? "Simular nuevo pedido"
                  : "Simular nueva solicitud"}
              </button>
            ) : null}
          </div>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  )
}
