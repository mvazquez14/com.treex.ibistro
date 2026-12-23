import { Magnifier, Minus, Plus, TrashBin } from "@gravity-ui/icons"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useMemo, useState } from "react"
import { toast } from "@heroui/react"

import { api, jsonBody, money } from "@/api"
import {
  AddressMapPicker,
  emptyStructuredAddress,
  type StructuredAddress,
} from "@/components/maps/AddressMapPicker"
import { Button, Input } from "@/ui/controls"

type Category = { id: string; name: string; is_active: boolean }
type ModifierOption = {
  id: string
  name: string
  price_delta: string
  is_available: boolean
  display_order?: number
}
type ModifierGroup = {
  id: string
  name: string
  description?: string
  min_selections: number
  max_selections: number
  allow_option_quantity: boolean
  max_quantity_per_option: number
  free_selections_limit: number
  options: ModifierOption[]
}
type MenuItem = {
  id: string
  name: string
  description: string
  photo_url?: string | null
  base_price: string
  is_available: boolean
  menu_category_id: string
  modifier_groups: ModifierGroup[]
}
type Zone = { id: string; zone_name: string; freight_cost: string }

type CartLine = {
  key: string
  menu_item_id: string
  name: string
  quantity: number
  unit_price: number
  notes: string
  variants: Array<{
    group_id: string
    group_name: string
    option_id: string
    option_name: string
    quantity: number
    price_delta: number
    label: string
  }>
}

type QtyMap = Record<string, number>

function groupQtyTotal(qtyMap: QtyMap): number {
  return Object.values(qtyMap || {}).reduce((sum, value) => sum + Number(value || 0), 0)
}

function groupCharge(group: ModifierGroup, qtyMap: QtyMap): number {
  const units: ModifierOption[] = []
  for (const option of group.options || []) {
    const qty = Number(qtyMap[option.id] || 0)
    for (let index = 0; index < qty; index += 1) units.push(option)
  }
  let free = Math.max(0, group.free_selections_limit || 0)
  let charge = 0
  for (const option of units) {
    if (free > 0) free -= 1
    else charge += Number(option.price_delta || 0)
  }
  return charge
}

function groupHint(group: ModifierGroup): string {
  const parts: string[] = []
  if (group.min_selections === group.max_selections && group.min_selections > 0) {
    parts.push(`Elige ${group.min_selections}`)
  } else if (group.min_selections > 0) {
    parts.push(`Elige ${group.min_selections}–${group.max_selections}`)
  } else {
    parts.push(`Elige hasta ${group.max_selections}`)
  }
  if (group.free_selections_limit > 0) {
    parts.push(
      group.free_selections_limit === 1
        ? "Primera incluida sin costo"
        : `${group.free_selections_limit} incluidas sin costo`,
    )
  }
  return parts.join(" · ")
}

type Fulfillment = "delivery" | "pickup" | "dine_in"

export function RestaurantPosPage() {
  const client = useQueryClient()
  const [search, setSearch] = useState("")
  const [categoryId, setCategoryId] = useState("all")
  const [cart, setCart] = useState<CartLine[]>([])
  const [fulfillment, setFulfillment] = useState<Fulfillment>("pickup")
  const [customerName, setCustomerName] = useState("")
  const [customerPhone, setCustomerPhone] = useState("")
  const [zoneId, setZoneId] = useState("")
  const [deliveryLocation, setDeliveryLocation] = useState<StructuredAddress>(
    emptyStructuredAddress(),
  )
  const [scheduleMode, setScheduleMode] = useState<"now" | "later">("now")
  const [scheduleDate, setScheduleDate] = useState("")
  const [scheduleTime, setScheduleTime] = useState("")
  const [paymentMethod, setPaymentMethod] = useState("CASH")
  const [modalItem, setModalItem] = useState<MenuItem | null>(null)
  const [modalQty, setModalQty] = useState(1)
  const [modalNotes, setModalNotes] = useState("")
  const [modalSelections, setModalSelections] = useState<Record<string, QtyMap>>({})

  const categories = useQuery({
    queryKey: ["restaurant-menu-categories"],
    queryFn: () => api<Category[]>("/restaurant-menu/categories"),
  })
  const items = useQuery({
    queryKey: ["restaurant-menu-items"],
    queryFn: () => api<MenuItem[]>("/restaurant-menu/items"),
  })
  const zones = useQuery({
    queryKey: ["delivery-zones"],
    queryFn: () => api<Zone[]>("/schedule/zones"),
  })

  const visibleItems = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return (items.data ?? []).filter((item) => {
      if (!item.is_available) return false
      if (categoryId !== "all" && item.menu_category_id !== categoryId) return false
      if (!needle) return true
      return (
        item.name.toLowerCase().includes(needle) ||
        (item.description || "").toLowerCase().includes(needle)
      )
    })
  }, [items.data, categoryId, search])

  const subtotal = cart.reduce((sum, line) => sum + line.unit_price * line.quantity, 0)
  const deliveryFee =
    fulfillment === "delivery"
      ? Number((zones.data ?? []).find((zone) => zone.id === zoneId)?.freight_cost || 0)
      : 0
  const tax = 0
  const total = subtotal + deliveryFee + tax

  function openItem(item: MenuItem) {
    if ((item.modifier_groups || []).length) {
      setModalItem(item)
      setModalQty(1)
      setModalNotes("")
      const selections: Record<string, QtyMap> = {}
      for (const group of item.modifier_groups) selections[group.id] = {}
      setModalSelections(selections)
      return
    }
    addLine({
      key: `${item.id}-${Date.now()}`,
      menu_item_id: item.id,
      name: item.name,
      quantity: 1,
      unit_price: Number(item.base_price),
      notes: "",
      variants: [],
    })
  }

  function addLine(line: CartLine) {
    setCart((current) => [...current, line])
  }

  function modalUnitPrice() {
    if (!modalItem) return 0
    let price = Number(modalItem.base_price)
    for (const group of modalItem.modifier_groups) {
      price += groupCharge(group, modalSelections[group.id] || {})
    }
    return price
  }

  function modalReady() {
    if (!modalItem) return false
    return modalItem.modifier_groups.every((group) => {
      const count = groupQtyTotal(modalSelections[group.id] || {})
      return count >= group.min_selections && count <= group.max_selections
    })
  }

  function confirmModal() {
    if (!modalItem || !modalReady()) return
    const variants: CartLine["variants"] = []
    for (const group of modalItem.modifier_groups) {
      const qtyMap = modalSelections[group.id] || {}
      for (const option of group.options) {
        const quantity = Number(qtyMap[option.id] || 0)
        if (quantity < 1) continue
        const label = quantity > 1 ? `${quantity}x ${option.name}` : option.name
        variants.push({
          group_id: group.id,
          group_name: group.name,
          option_id: option.id,
          option_name: option.name,
          quantity,
          price_delta: Number(option.price_delta),
          label,
        })
      }
    }
    addLine({
      key: `${modalItem.id}-${Date.now()}`,
      menu_item_id: modalItem.id,
      name: modalItem.name,
      quantity: modalQty,
      unit_price: modalUnitPrice(),
      notes: modalNotes,
      variants,
    })
    setModalItem(null)
  }

  function setOptionQty(group: ModifierGroup, optionId: string, nextQty: number) {
    setModalSelections((current) => {
      const qtyMap = { ...(current[group.id] || {}) }
      const clamped = Math.max(0, nextQty)
      if (!group.allow_option_quantity) {
        if (group.max_selections <= 1) {
          return { ...current, [group.id]: clamped > 0 ? { [optionId]: 1 } : {} }
        }
        const selected = Object.entries(qtyMap)
          .filter(([, qty]) => qty > 0)
          .map(([id]) => id)
        if (clamped < 1) {
          delete qtyMap[optionId]
        } else if (!selected.includes(optionId) && selected.length >= group.max_selections) {
          return current
        } else {
          qtyMap[optionId] = 1
        }
        return { ...current, [group.id]: qtyMap }
      }
      const others = groupQtyTotal(qtyMap) - Number(qtyMap[optionId] || 0)
      const maxForOption = Math.min(
        group.max_quantity_per_option || 1,
        Math.max(0, group.max_selections - others),
      )
      const value = Math.min(clamped, maxForOption)
      if (value < 1) delete qtyMap[optionId]
      else qtyMap[optionId] = value
      return { ...current, [group.id]: qtyMap }
    })
  }

  function updateQty(key: string, delta: number) {
    setCart((current) =>
      current
        .map((line) =>
          line.key === key
            ? { ...line, quantity: Math.max(1, line.quantity + delta) }
            : line,
        )
        .filter((line) => line.quantity > 0),
    )
  }

  const submit = useMutation({
    mutationFn: async ({ markPaid }: { markPaid: boolean }) => {
      if (!cart.length) throw new Error("Agrega al menos un platillo")
      if (!customerName.trim() || !customerPhone.trim()) {
        throw new Error("Indica cliente y WhatsApp")
      }
      if (
        fulfillment === "delivery" &&
        (!zoneId || !deliveryLocation.formatted_address.trim())
      ) {
        throw new Error("Completa zona y dirección de entrega")
      }
      let scheduledFor: string | null = null
      if (scheduleMode === "later") {
        if (!scheduleDate || !scheduleTime) {
          throw new Error("Indica fecha y hora programada")
        }
        scheduledFor = new Date(`${scheduleDate}T${scheduleTime}:00`).toISOString()
      }
      return api("/restaurant-orders", {
        ...jsonBody({
          customer_name: customerName.trim(),
          customer_phone: customerPhone.trim(),
          fulfillment_type: fulfillment,
          delivery_zone_id: fulfillment === "delivery" ? zoneId : null,
          delivery_address:
            fulfillment === "delivery" ? deliveryLocation.formatted_address.trim() : "",
          address_line1: fulfillment === "delivery" ? deliveryLocation.address_line1 : null,
          address_line2: fulfillment === "delivery" ? deliveryLocation.address_line2 : null,
          neighborhood: fulfillment === "delivery" ? deliveryLocation.neighborhood : null,
          city: fulfillment === "delivery" ? deliveryLocation.city : null,
          state: fulfillment === "delivery" ? deliveryLocation.state : null,
          postal_code: fulfillment === "delivery" ? deliveryLocation.postal_code : null,
          country: fulfillment === "delivery" ? deliveryLocation.country || "México" : null,
          address_notes: fulfillment === "delivery" ? deliveryLocation.address_notes : null,
          latitude: fulfillment === "delivery" ? deliveryLocation.latitude : null,
          longitude: fulfillment === "delivery" ? deliveryLocation.longitude : null,
          place_id: fulfillment === "delivery" ? deliveryLocation.place_id : null,
          delivery_references:
            fulfillment === "delivery" ? deliveryLocation.address_notes : "",
          payment_method: paymentMethod,
          customer_notes: null,
          scheduled_for: scheduledFor,
          send_to_kitchen: true,
          mark_paid: markPaid,
          items: cart.map((line) => ({
            menu_item_id: line.menu_item_id,
            quantity: line.quantity,
            notes: line.notes || "",
            selected_modifiers: Object.values(
              line.variants.reduce<
                Record<
                  string,
                  {
                    group_id: string
                    selections: Array<{ option_id: string; quantity: number }>
                  }
                >
              >((acc, variant) => {
                if (!acc[variant.group_id]) {
                  acc[variant.group_id] = { group_id: variant.group_id, selections: [] }
                }
                acc[variant.group_id].selections.push({
                  option_id: variant.option_id,
                  quantity: variant.quantity || 1,
                })
                return acc
              }, {}),
            ),
          })),
        }),
      })
    },
    onSuccess: async (_data, vars) => {
      toast.success(vars.markPaid ? "Pedido cobrado y registrado" : "Pedido enviado a cocina")
      setCart([])
      setCustomerName("")
      setCustomerPhone("")
      setDeliveryLocation(emptyStructuredAddress())
      setScheduleMode("now")
      await client.invalidateQueries({ queryKey: ["restaurant-orders"] })
      await client.invalidateQueries({ queryKey: ["restaurant-order-counts"] })
    },
    onError: (error: Error) => {
      toast.danger("No se pudo registrar", { description: error.message })
    },
  })

  const activeCategories = (categories.data ?? []).filter((row) => row.is_active)

  return (
    <div className="mx-auto flex w-[92%] max-w-[1600px] flex-col gap-6 px-4 py-8 lg:flex-row">
      <section className="w-full space-y-4 lg:w-[70%]">
        <div>
          <h1 className="text-5xl font-bold leading-none text-white">POS Restaurante</h1>
          <p className="mt-1 text-base text-zinc-400">
            Comanda rápida para mostrador y cocina
          </p>
        </div>
        <Input
          placeholder="Buscar platillo…"
          value={search}
          onValueChange={(value) => setSearch(value)}
          startContent={<Magnifier width={18} height={18} className="text-zinc-400" />}
        />
        <div className="flex gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold ${
              categoryId === "all"
                ? "bg-accent text-accent-foreground"
                : "border border-zinc-700 text-zinc-300"
            }`}
            onClick={() => setCategoryId("all")}
          >
            Todos
          </button>
          {activeCategories.map((category) => (
            <button
              key={category.id}
              type="button"
              className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold ${
                categoryId === category.id
                  ? "bg-accent text-accent-foreground"
                  : "border border-zinc-700 text-zinc-300"
              }`}
              onClick={() => setCategoryId(category.id)}
            >
              {category.name}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          {visibleItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => openItem(item)}
              className="rounded-2xl border border-zinc-800/80 bg-background-secondary p-3 text-left hover:border-accent/60"
            >
              {item.photo_url ? (
                <img
                  src={item.photo_url}
                  alt={item.name}
                  className="mb-3 h-28 w-full rounded-xl object-cover"
                />
              ) : (
                <div className="mb-3 grid h-28 place-items-center rounded-xl bg-background-tertiary text-sm text-zinc-500">
                  Sin foto
                </div>
              )}
              <p className="text-base font-semibold text-white">{item.name}</p>
              <p className="mt-1 text-sm tabular-nums text-accent">{money(item.base_price)}</p>
              {(item.modifier_groups || []).length ? (
                <span className="mt-2 inline-flex rounded-full bg-accent/15 px-2 py-0.5 text-xs font-semibold text-accent">
                  + opciones
                </span>
              ) : null}
            </button>
          ))}
        </div>
      </section>

      <aside className="w-full shrink-0 space-y-4 rounded-2xl border border-zinc-800/80 bg-background-secondary p-6 lg:sticky lg:top-6 lg:w-[30%] lg:self-start">
        <h2 className="text-2xl font-semibold text-white">Orden Actual</h2>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ["delivery", "Delivery"],
              ["dine_in", "En sucursal"],
              ["pickup", "Para recoger"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`rounded-full px-2 py-2 text-xs font-semibold sm:text-sm ${
                fulfillment === id
                  ? "bg-accent text-accent-foreground"
                  : "border border-zinc-700 text-zinc-300"
              }`}
              onClick={() => setFulfillment(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <Input
          variant="secondary"
          label="Cliente"
          value={customerName}
          onValueChange={(value) => setCustomerName(value)}
        />
        <Input
          variant="secondary"
          label="WhatsApp"
          value={customerPhone}
          onValueChange={(value) => setCustomerPhone(value)}
          placeholder="+5233…"
        />
        {fulfillment === "delivery" ? (
          <>
            <label className="block text-sm font-medium text-zinc-200">
              Zona de envío
              <select
                className="mt-1 w-full rounded-xl border border-zinc-700 bg-background-tertiary px-3 py-3 text-base"
                value={zoneId}
                onChange={(event) => setZoneId(event.target.value)}
              >
                <option value="">Selecciona zona</option>
                {(zones.data ?? []).map((zone) => (
                  <option key={zone.id} value={zone.id}>
                    {zone.zone_name} · {money(zone.freight_cost)}
                  </option>
                ))}
              </select>
            </label>
            <AddressMapPicker
              label="Dirección de entrega"
              value={deliveryLocation}
              onChange={setDeliveryLocation}
            />
          </>
        ) : null}
        <div className="flex gap-2">
          <button
            type="button"
            className={`flex-1 rounded-full px-3 py-2 text-sm font-semibold ${
              scheduleMode === "now"
                ? "bg-accent text-accent-foreground"
                : "border border-zinc-700 text-zinc-300"
            }`}
            onClick={() => setScheduleMode("now")}
          >
            Ahora
          </button>
          <button
            type="button"
            className={`flex-1 rounded-full px-3 py-2 text-sm font-semibold ${
              scheduleMode === "later"
                ? "bg-accent text-accent-foreground"
                : "border border-zinc-700 text-zinc-300"
            }`}
            onClick={() => setScheduleMode("later")}
          >
            Programar
          </button>
        </div>
        {scheduleMode === "later" ? (
          <div className="grid grid-cols-2 gap-2">
            <Input
              variant="secondary"
              type="date"
              label="Fecha"
              value={scheduleDate}
              onValueChange={(value) => setScheduleDate(value)}
            />
            <Input
              variant="secondary"
              type="time"
              label="Hora"
              value={scheduleTime}
              onValueChange={(value) => setScheduleTime(value)}
            />
          </div>
        ) : null}

        <div className="max-h-64 space-y-3 overflow-y-auto">
          {cart.map((line) => (
            <div key={line.key} className="rounded-xl border border-zinc-800 p-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-white">{line.name}</p>
                  {line.variants.map((variant) => (
                    <p
                      key={`${variant.group_id}-${variant.option_id}`}
                      className="text-xs text-zinc-400"
                    >
                      {variant.group_name}: {variant.label || variant.option_name}
                    </p>
                  ))}
                  {line.notes ? (
                    <p className="text-xs text-zinc-500">Nota: {line.notes}</p>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="text-zinc-400 hover:text-white"
                  onClick={() => setCart((current) => current.filter((row) => row.key !== line.key))}
                >
                  <TrashBin width={16} height={16} />
                </button>
              </div>
              <div className="mt-2 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="rounded-full border border-zinc-700 p-1"
                    onClick={() => updateQty(line.key, -1)}
                  >
                    <Minus width={14} height={14} />
                  </button>
                  <span className="tabular-nums text-white">{line.quantity}</span>
                  <button
                    type="button"
                    className="rounded-full border border-zinc-700 p-1"
                    onClick={() => updateQty(line.key, 1)}
                  >
                    <Plus width={14} height={14} />
                  </button>
                </div>
                <span className="tabular-nums text-accent">
                  {money(line.unit_price * line.quantity)}
                </span>
              </div>
              <Input
                variant="secondary"
                className="mt-2"
                placeholder="Nota del platillo"
                value={line.notes}
                onValueChange={(value) =>
                  setCart((current) =>
                    current.map((row) =>
                      row.key === line.key ? { ...row, notes: value } : row,
                    ),
                  )
                }
              />
            </div>
          ))}
          {!cart.length ? (
            <p className="text-sm text-zinc-400">Agrega platillos desde la carta.</p>
          ) : null}
        </div>

        <label className="block text-sm font-medium text-zinc-200">
          Método de pago
          <select
            className="mt-1 w-full rounded-xl border border-zinc-700 bg-background-tertiary px-3 py-3 text-base"
            value={paymentMethod}
            onChange={(event) => setPaymentMethod(event.target.value)}
          >
            <option value="CASH">Efectivo</option>
            <option value="CARD">Tarjeta</option>
            <option value="TRANSFER">Transferencia</option>
          </select>
        </label>

        <div className="space-y-1 border-t border-zinc-800 pt-3 text-sm">
          <div className="flex justify-between text-zinc-300">
            <span>Subtotal</span>
            <span className="tabular-nums">{money(subtotal)}</span>
          </div>
          <div className="flex justify-between text-zinc-300">
            <span>Envío</span>
            <span className="tabular-nums">{money(deliveryFee)}</span>
          </div>
          <div className="flex justify-between text-zinc-300">
            <span>IVA</span>
            <span className="tabular-nums">{money(tax)}</span>
          </div>
          <div className="flex justify-between text-white">
            <span className="font-semibold">Total</span>
            <span className="text-2xl font-bold tabular-nums text-accent">{money(total)}</span>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <Button
            className="rounded-full bg-accent text-accent-foreground font-semibold"
            isLoading={submit.isPending}
            onPress={() => submit.mutate({ markPaid: false })}
          >
            Enviar a Cocina (KOT)
          </Button>
          <Button
            variant="bordered"
            className="rounded-full font-semibold"
            isLoading={submit.isPending}
            onPress={() => submit.mutate({ markPaid: true })}
          >
            Cobrar y Registrar
          </Button>
        </div>
      </aside>

      {modalItem ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center overflow-x-hidden bg-black/70 p-3 sm:items-center sm:p-4">
          <div className="flex max-h-[85vh] w-full max-w-[min(28rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-background-secondary">
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-zinc-800/80 px-5 py-4">
              <div className="min-w-0">
                <h3 className="break-words text-2xl font-semibold leading-tight text-white">
                  {modalItem.name}
                </h3>
                <p className="mt-1 text-sm tabular-nums text-accent">{money(modalUnitPrice())}</p>
              </div>
              <button
                type="button"
                className="shrink-0 rounded-full px-2 py-1 text-sm text-zinc-400 hover:text-white"
                onClick={() => setModalItem(null)}
              >
                Cerrar
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden px-5 py-4">
              {modalItem.modifier_groups.map((group) => {
                const qtyMap = modalSelections[group.id] || {}
                const total = groupQtyTotal(qtyMap)
                return (
                  <div key={group.id}>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="break-words text-sm font-medium text-zinc-200">{group.name}</p>
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                          group.min_selections > 0
                            ? "bg-accent text-accent-foreground"
                            : "bg-[#FFAB63]/20 text-[#FFAB63]"
                        }`}
                      >
                        {group.min_selections > 0 ? "Obligatorio" : "Opcional"}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-zinc-400">{groupHint(group)}</p>
                    {group.description ? (
                      <p className="mt-1 text-xs text-zinc-500">{group.description}</p>
                    ) : null}
                    <div className="mt-2 space-y-2">
                      {group.options
                        .filter((option) => option.is_available)
                        .map((option) => {
                          const qty = Number(qtyMap[option.id] || 0)
                          const selected = qty > 0
                          if (group.allow_option_quantity) {
                            return (
                              <div
                                key={option.id}
                                className={`flex w-full min-w-0 items-center justify-between gap-3 rounded-xl border px-3 py-2 text-sm ${
                                  selected
                                    ? "border-accent bg-accent/10 text-white"
                                    : "border-zinc-800 text-zinc-300"
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="break-words">{option.name}</p>
                                  {Number(option.price_delta) > 0 ? (
                                    <p className="text-xs tabular-nums text-zinc-400">
                                      +{money(option.price_delta)} c/u
                                    </p>
                                  ) : null}
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                  <button
                                    type="button"
                                    className="rounded-full border border-zinc-700 p-1"
                                    onClick={() => setOptionQty(group, option.id, qty - 1)}
                                  >
                                    <Minus width={14} height={14} />
                                  </button>
                                  <span className="w-5 text-center tabular-nums">{qty}</span>
                                  <button
                                    type="button"
                                    className="rounded-full border border-zinc-700 p-1"
                                    onClick={() => setOptionQty(group, option.id, qty + 1)}
                                  >
                                    <Plus width={14} height={14} />
                                  </button>
                                </div>
                              </div>
                            )
                          }
                          return (
                            <button
                              key={option.id}
                              type="button"
                              className={`flex w-full min-w-0 items-start justify-between gap-3 rounded-xl border px-3 py-2 text-left text-sm ${
                                selected
                                  ? "border-accent bg-accent/10 text-white"
                                  : "border-zinc-800 text-zinc-300"
                              } ${
                                !selected && total >= group.max_selections
                                  ? "pointer-events-none opacity-40"
                                  : ""
                              }`}
                              onClick={() => setOptionQty(group, option.id, selected ? 0 : 1)}
                            >
                              <span className="min-w-0 flex-1 break-words">{option.name}</span>
                              <span className="shrink-0 tabular-nums">
                                {Number(option.price_delta) > 0
                                  ? `+${money(option.price_delta)}`
                                  : ""}
                              </span>
                            </button>
                          )
                        })}
                    </div>
                  </div>
                )
              })}
              <Input
                label="Nota"
                value={modalNotes}
                onValueChange={(value) => setModalNotes(value)}
              />
            </div>
            <div className="shrink-0 space-y-3 border-t border-zinc-800/80 px-5 py-4">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  className="rounded-full border border-zinc-700 p-2"
                  onClick={() => setModalQty((value) => Math.max(1, value - 1))}
                >
                  <Minus width={16} height={16} />
                </button>
                <span className="tabular-nums text-white">{modalQty}</span>
                <button
                  type="button"
                  className="rounded-full border border-zinc-700 p-2"
                  onClick={() => setModalQty((value) => value + 1)}
                >
                  <Plus width={16} height={16} />
                </button>
              </div>
              <Button
                className={`w-full rounded-full bg-accent text-accent-foreground font-semibold ${
                  !modalReady() ? "pointer-events-none opacity-50" : ""
                }`}
                onPress={confirmModal}
              >
                Agregar al carrito • {money(modalUnitPrice() * modalQty)}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

