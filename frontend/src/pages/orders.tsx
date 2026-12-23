import { Boxes3, Printer } from "@gravity-ui/icons"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useMemo, useState } from "react"
import { Popover } from "@heroui/react"

import { api, money, patchBody } from "@/api"
import { MiniMapPin } from "@/components/maps/AddressMapPicker"
import { StatusPill } from "@/components/ui-kit"
import { Button } from "@/ui/controls"

type Order = {
  id: string
  order_number: string
  customer_name: string
  customer_phone: string
  fulfillment_type: string
  delivery_address: string
  address_line1?: string | null
  address_line2?: string | null
  neighborhood?: string | null
  city?: string | null
  state?: string | null
  postal_code?: string | null
  country?: string | null
  address_notes?: string | null
  delivery_references?: string | null
  latitude?: number | null
  longitude?: number | null
  place_id?: string | null
  items_json: Array<{
    name: string
    quantity: number
    notes?: string
    unit_price?: string
    variants?: Array<{ group_name: string; option_name: string }>
  }>
  subtotal: string
  delivery_fee: string
  tax_amount: string
  total_amount: string
  payment_method: string
  status: string
  customer_notes?: string | null
  scheduled_for?: string | null
  created_at: string
}

type Counts = {
  new: number
  preparing: number
  ready: number
  out_for_delivery: number
  active: number
}

const FILTERS: Array<{ key: string; label: string }> = [
  { key: "new", label: "Nuevos" },
  { key: "preparing", label: "En Cocina" },
  { key: "ready", label: "Listos / En Camino" },
  { key: "delivered", label: "Entregados" },
  { key: "cancelled", label: "Cancelados" },
]

const LABEL: Record<string, string> = {
  new: "Nuevo",
  accepted: "En cocina",
  preparing: "En cocina",
  ready: "Listo",
  out_for_delivery: "En camino",
  delivered: "Entregado",
  cancelled: "Cancelado",
}

function nextStatus(order: Order): { status: string; label: string } | null {
  if (order.status === "new") {
    return { status: "preparing", label: "Marcar Aceptado" }
  }
  if (order.status === "preparing" || order.status === "accepted") {
    if (order.fulfillment_type === "delivery") {
      return { status: "out_for_delivery", label: "Marcar Listo / En Camino" }
    }
    return { status: "ready", label: "Marcar Listo / En Camino" }
  }
  if (order.status === "ready" || order.status === "out_for_delivery") {
    return { status: "delivered", label: "Marcar Entregado" }
  }
  return null
}

function ItemsBreakdown({
  items,
  compact = false,
}: {
  items: Order["items_json"]
  compact?: boolean
}) {
  return (
    <div className={compact ? "mt-2 space-y-1" : "space-y-3"}>
      {items.map((item, index) => (
        <div
          key={`${item.name}-${index}`}
          className={compact ? "text-sm text-zinc-300" : "rounded-xl border border-zinc-800 p-3"}
        >
          <p className={compact ? "" : "font-semibold text-white"}>
            {item.quantity}× {item.name}
          </p>
          {(item.variants ?? []).map((variant) => (
            <p
              key={`${variant.group_name}-${variant.option_name}`}
              className="text-xs text-zinc-400"
            >
              {variant.group_name}: {variant.option_name}
            </p>
          ))}
          {item.notes ? <p className="text-xs text-zinc-500">Nota: {item.notes}</p> : null}
        </div>
      ))}
    </div>
  )
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

export function OrdersPage() {
  const client = useQueryClient()
  const [filter, setFilter] = useState("new")
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const counts = useQuery({
    queryKey: ["restaurant-order-counts"],
    queryFn: () => api<Counts>("/restaurant-orders/counts"),
    refetchInterval: 10_000,
  })

  const orders = useQuery({
    queryKey: ["restaurant-orders", filter],
    queryFn: () => {
      if (filter === "ready" || filter === "preparing") {
        return api<Order[]>("/restaurant-orders")
      }
      return api<Order[]>(`/restaurant-orders?status=${filter}`)
    },
    refetchInterval: 8_000,
  })

  const rows = useMemo(() => {
    const all = orders.data ?? []
    if (filter === "ready") {
      return all.filter((row) => row.status === "ready" || row.status === "out_for_delivery")
    }
    if (filter === "preparing") {
      return all.filter((row) => row.status === "accepted" || row.status === "preparing")
    }
    return all.filter((row) => row.status === filter)
  }, [orders.data, filter])

  const selected = rows.find((row) => row.id === selectedId) ?? rows[0] ?? null
  const action = selected ? nextStatus(selected) : null

  const advance = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      api(`/restaurant-orders/${id}/status`, patchBody({ status })),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["restaurant-orders"] })
      await client.invalidateQueries({ queryKey: ["restaurant-order-counts"] })
      await client.invalidateQueries({ queryKey: ["notification-restaurant-orders"] })
    },
  })

  function printTicket(order: Order) {
    const win = window.open("", "_blank", "width=420,height=720")
    if (!win) return
    win.opener = null
    const lines = order.items_json
      .map((item) => {
        const variants = (item.variants ?? [])
          .map(
            (variant) =>
              `  - ${escapeHtml(variant.group_name)}: ${escapeHtml(variant.option_name)}`,
          )
          .join("<br/>")
        const notes = item.notes ? `<br/><em>${escapeHtml(item.notes)}</em>` : ""
        return `<div><strong>${item.quantity}× ${escapeHtml(item.name)}</strong>${
          variants ? `<br/>${variants}` : ""
        }${notes}</div>`
      })
      .join("<hr/>")
    const fulfillment =
      order.fulfillment_type === "delivery"
        ? `Domicilio: ${escapeHtml(order.delivery_address)}`
        : order.fulfillment_type === "dine_in"
          ? "En sucursal"
          : "Recoger en sucursal"
    win.document.write(`<!doctype html><html><head><title>${escapeHtml(order.order_number)}</title>
      <style>
        body{font-family:ui-monospace,Menlo,monospace;padding:16px;color:#111}
        h1{font-size:18px;margin:0 0 8px}
        .muted{color:#555;font-size:12px}
        hr{border:none;border-top:1px dashed #999;margin:8px 0}
      </style></head><body>
      <h1>${escapeHtml(order.order_number)}</h1>
      <div class="muted">${escapeHtml(order.customer_name)} · ${escapeHtml(order.customer_phone)}</div>
      <div class="muted">${fulfillment}</div>
      <hr/>${lines}<hr/>
      <div>Total: ${escapeHtml(money(order.total_amount))}</div>
      <div class="muted">${escapeHtml(order.customer_notes || "")}</div>
      </body></html>`)
    win.document.close()
    win.focus()
    win.print()
  }

  function modalityLabel(type: string) {
    if (type === "delivery") return "Domicilio"
    if (type === "dine_in") return "En sucursal"
    return "Recoger"
  }

  return (
    <div className="mx-auto w-[70%] space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-5xl font-bold leading-none text-white">Pedidos en vivo</h1>
          <p className="mt-1 text-base text-zinc-400">
            Comanda de cocina · {counts.data?.active ?? 0} activos
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`rounded-full border px-4 py-2 text-sm font-semibold ${
                filter === item.key
                  ? "border-accent bg-accent text-accent-foreground"
                  : "border-zinc-700 text-zinc-300"
              }`}
              onClick={() => setFilter(item.key)}
            >
              {item.label}
              {item.key === "new" && counts.data?.new ? ` (${counts.data.new})` : ""}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="space-y-3">
          {rows.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => setSelectedId(row.id)}
              className={`w-full rounded-2xl border p-4 text-left ${
                selected?.id === row.id
                  ? "border-accent bg-background-secondary"
                  : "border-zinc-800 bg-background-secondary"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-base font-semibold text-white">{row.order_number}</p>
                  <p className="text-sm text-zinc-400">
                    {row.customer_name} · {modalityLabel(row.fulfillment_type)}
                    {row.scheduled_for
                      ? ` · Programado ${new Date(row.scheduled_for).toLocaleString("es-MX", {
                          dateStyle: "short",
                          timeStyle: "short",
                        })}`
                      : ""}
                  </p>
                </div>
                <StatusPill color={row.status === "new" ? "warning" : "success"}>
                  {LABEL[row.status] ?? row.status}
                </StatusPill>
              </div>
              <ItemsBreakdown items={row.items_json} compact />
              <p className="mt-2 text-sm font-semibold tabular-nums text-accent">
                {money(row.total_amount)}
              </p>
            </button>
          ))}
          {!rows.length ? (
            <div className="rounded-2xl border border-zinc-800 bg-background-secondary p-8 text-center text-zinc-400">
              <Boxes3 className="mx-auto mb-3" width={28} height={28} />
              No hay pedidos en este filtro.
            </div>
          ) : null}
        </div>

        <aside className="rounded-2xl border border-zinc-800 bg-background-secondary p-6 lg:sticky lg:top-6">
          {selected ? (
            <div className="space-y-4">
              <div>
                <h2 className="text-2xl font-semibold text-white">{selected.order_number}</h2>
                <p className="text-sm text-zinc-400">
                  {selected.customer_name} · {selected.customer_phone}
                </p>
              </div>
              <ItemsBreakdown items={selected.items_json} />
              {selected.fulfillment_type === "delivery" && selected.delivery_address ? (
                <div className="space-y-2 rounded-xl border border-zinc-800 bg-background-tertiary p-3">
                  <p className="text-sm font-medium text-zinc-200">Entrega</p>
                  <p className="text-sm font-semibold text-white">
                    {selected.address_line1 || selected.delivery_address}
                    {selected.address_line2 ? `, ${selected.address_line2}` : ""}
                  </p>
                  {(selected.neighborhood || selected.postal_code) ? (
                    <p className="text-sm text-zinc-400">
                      {[selected.neighborhood, selected.city, selected.postal_code]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  ) : (
                    <p className="text-sm text-zinc-300">{selected.delivery_address}</p>
                  )}
                  {(selected.address_notes || selected.delivery_references) ? (
                    <p className="rounded-lg border border-accent/30 bg-accent/10 px-3 py-2 text-sm text-accent">
                      {selected.address_notes || selected.delivery_references}
                    </p>
                  ) : null}
                  {selected.latitude != null && selected.longitude != null ? (
                    <Popover>
                      <Popover.Trigger className="inline-flex cursor-pointer items-center rounded-full border border-zinc-700 px-3 py-1.5 text-sm font-medium text-zinc-200 hover:bg-zinc-800">
                        Ver en mapa
                      </Popover.Trigger>
                      <Popover.Content
                        placement="bottom start"
                        className="w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-zinc-800/80 bg-background-secondary p-3 shadow-2xl"
                      >
                        <Popover.Dialog className="outline-none">
                          <MiniMapPin
                            latitude={selected.latitude}
                            longitude={selected.longitude}
                          />
                        </Popover.Dialog>
                      </Popover.Content>
                    </Popover>
                  ) : null}
                </div>
              ) : null}
              {selected.customer_notes ? (
                <p className="rounded-xl border border-zinc-800 bg-background-tertiary p-3 text-sm text-zinc-300">
                  Cocina: {selected.customer_notes}
                </p>
              ) : null}
              <div className="flex justify-between text-sm">
                <span className="text-zinc-400">Total</span>
                <span className="font-semibold tabular-nums text-accent">
                  {money(selected.total_amount)}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="bordered"
                  className="rounded-full"
                  onPress={() => printTicket(selected)}
                >
                  <Printer width={16} height={16} /> Imprimir ticket
                </Button>
                {action ? (
                  <Button
                    className="rounded-full bg-accent text-accent-foreground font-semibold"
                    onPress={() =>
                      advance.mutate({ id: selected.id, status: action.status })
                    }
                  >
                    {action.label}
                  </Button>
                ) : null}
                {selected.status !== "cancelled" && selected.status !== "delivered" ? (
                  <Button
                    variant="bordered"
                    className="rounded-full"
                    onPress={() => advance.mutate({ id: selected.id, status: "cancelled" })}
                  >
                    Cancelar
                  </Button>
                ) : null}
              </div>
            </div>
          ) : (
            <p className="text-sm text-zinc-400">Selecciona un pedido para ver el detalle.</p>
          )}
        </aside>
      </div>
    </div>
  )
}
