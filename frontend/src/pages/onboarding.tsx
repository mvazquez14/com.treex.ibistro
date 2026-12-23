import { Time } from "@internationalized/date"
import {
  Button,
  Checkbox,
  CheckboxGroup,
  Description,
  Label,
  NumberField,
  TimeField,
} from "@heroui/react"
import { Check, Link as Link2 } from "@gravity-ui/icons"
import { useEffect, useMemo, useState } from "react"

import type { ProviderType } from "@/api"
import { PhoneField } from "@/components/PhoneField"
import {
  AddressMapPicker,
  emptyStructuredAddress,
  fromLegacyAddress,
  type StructuredAddress,
} from "@/components/maps/AddressMapPicker"
import { LogoDropZone } from "@/pages/onboarding-dropzone"
import { Input, Select, SelectItem, Switch, Textarea } from "@/ui/controls"

type DayState = {
  id: number
  label: string
  active: boolean
  start: string
  end: string
}

type WizardState = {
  business_name: string
  rfc: string
  address: string
  address_line1?: string
  address_line2?: string
  neighborhood?: string
  city?: string
  state?: string
  postal_code?: string
  country?: string
  address_notes?: string
  latitude?: number | null
  longitude?: number | null
  place_id?: string | null
  min_guests: number
  max_guests: number
  whatsapp_phone: string
  contact_phone: string
  show_prices_public: boolean
  max_concurrent_events_per_slot: number
  accepts_cash: boolean
  accepts_transfer: boolean
  transfer_instructions: string
  provider_types: ProviderType[]
  provider_type?: ProviderType
  requires_recipes: boolean
  security_deposit_amount: number
  categories: string[]
  category_options?: { name: string; provider_types: string[] }[]
  selected_categories: string[]
  days: Array<{ id: number; label: string }>
  public_base_url: string
  slug: string
  slug_error: string
}

const STEPS = [
  { id: 1, title: "Tu marca" },
  { id: 2, title: "Cómo atiendes" },
  { id: 3, title: "Horario y cobro" },
]

const field = { variant: "secondary" as const, fullWidth: true }
const PROVIDER_TYPES: ProviderType[] = [
  "catering",
  "restaurant",
  "event_venue",
  "decoration",
  "furniture_rental",
  "audio_lighting",
  "floral_design",
  "bar_mixology",
  "photo_video",
]
const CAPACITY_PROVIDER_TYPES = new Set<ProviderType>([
  "catering",
  "event_venue",
  "furniture_rental",
  "bar_mixology",
])
const RECIPE_PROVIDER_TYPES = new Set<ProviderType>(["catering", "restaurant"])
const PROVIDER_LABEL: Record<ProviderType, string> = {
  catering: "Catering y Banquetes",
  restaurant: "Restaurantes y Dark Kitchens",
  event_venue: "Terrazas y Salones de Eventos",
  decoration: "Decoración y Ambientación",
  furniture_rental: "Mobiliario y Carpas",
  audio_lighting: "Audio e Iluminación",
  floral_design: "Floristería",
  bar_mixology: "Barras y Coctelería",
  photo_video: "Fotografía y Video",
}

const NAME_PLACEHOLDER = "Ej. Tacos El Güero o Terraza Los Olivos"
const secondaryBtn =
  "rounded-full bg-zinc-900 border border-zinc-700/80 text-zinc-100 font-semibold"
const primaryBtn = "rounded-full bg-accent text-accent-foreground font-semibold"
const stepCard =
  "rounded-2xl border border-zinc-800/80 bg-background-secondary p-6 sm:p-8 space-y-5"

function looksLikeEmail(value: string): boolean {
  return value.includes("@")
}

function sanitizeBusinessName(value: string | null | undefined): string {
  const trimmed = (value ?? "").trim()
  if (!trimmed || looksLikeEmail(trimmed)) return ""
  return trimmed
}

function clock(value: string): Time {
  const [hour, minute] = value.split(":").map((part) => Number(part))
  return new Time(hour || 0, minute || 0)
}

function formatClock(value: { hour: number; minute: number } | null, fallback: string): string {
  if (!value) return fallback
  return `${String(value.hour).padStart(2, "0")}:${String(value.minute).padStart(2, "0")}`
}

function toggleCategory(current: string[], category: string): string[] {
  return current.includes(category)
    ? current.filter((item) => item !== category)
    : [...current, category]
}

export function OnboardingWizard() {
  const [step, setStep] = useState(1)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState("")
  const [rfc, setRfc] = useState("")
  const [location, setLocation] = useState<StructuredAddress>(emptyStructuredAddress())
  const [logo, setLogo] = useState<File | null>(null)
  const [slug, setSlug] = useState("")
  const [slugError, setSlugError] = useState("")
  const [baseUrl, setBaseUrl] = useState("")
  const [categories, setCategories] = useState<string[]>([])
  const [categoryOptions, setCategoryOptions] = useState<
    { name: string; provider_types: string[] }[]
  >([])
  const [selected, setSelected] = useState<string[]>([])
  const [minGuests, setMinGuests] = useState(20)
  const [maxGuests, setMaxGuests] = useState(300)
  const [whatsapp, setWhatsapp] = useState("")
  const [contact, setContact] = useState("")
  const [samePhone, setSamePhone] = useState(false)
  const [prices, setPrices] = useState(true)
  const [days, setDays] = useState<DayState[]>([])
  const [concurrent, setConcurrent] = useState(1)
  const [payments, setPayments] = useState<string[]>(["cash", "transfer"])
  const [instructions, setInstructions] = useState("")
  const [providerTypes, setProviderTypes] = useState<ProviderType[]>(["catering"])
  const [requiresRecipes, setRequiresRecipes] = useState(true)
  const [depositAmount, setDepositAmount] = useState(0)
  const hasRecipes = providerTypes.some((value) => RECIPE_PROVIDER_TYPES.has(value))
  const hasCapacity = providerTypes.some((value) => CAPACITY_PROVIDER_TYPES.has(value))
  const availableCategories = useMemo(() => {
    const giros = new Set(providerTypes)
    if (categoryOptions.length > 0) {
      return categoryOptions
        .filter((item) => (item.provider_types ?? []).some((code) => giros.has(code as ProviderType)))
        .map((item) => item.name)
    }
    return categories
  }, [providerTypes, categoryOptions, categories])

  useEffect(() => {
    void fetch("/onboarding/state", { credentials: "include" })
      .then(async (response) => {
        if (response.redirected || response.status === 401) {
          window.location.assign("/login")
          return null
        }
        if (!response.ok) return null
        return (await response.json()) as WizardState
      })
      .then((payload) => {
        if (!payload) return
        setName(sanitizeBusinessName(payload.business_name))
        setRfc(payload.rfc)
        setLocation(fromLegacyAddress(payload))
        setSlug(payload.slug)
        setSlugError(payload.slug_error)
        setBaseUrl(payload.public_base_url)
        setCategories(payload.categories)
        setCategoryOptions(payload.category_options ?? [])
        setSelected(payload.selected_categories)
        setMinGuests(payload.min_guests)
        setMaxGuests(payload.max_guests)
        setWhatsapp(payload.whatsapp_phone)
        setContact(payload.contact_phone)
        setPrices(payload.show_prices_public)
        setConcurrent(payload.max_concurrent_events_per_slot)
        setInstructions(payload.transfer_instructions)
        const loadedProviderTypes = payload.provider_types?.length
          ? payload.provider_types
          : [payload.provider_type ?? "catering"]
        setProviderTypes(loadedProviderTypes)
        setRequiresRecipes(payload.requires_recipes)
        setDepositAmount(payload.security_deposit_amount || 0)
        setPayments([
          ...(payload.accepts_cash ? ["cash"] : []),
          ...(payload.accepts_transfer ? ["transfer"] : []),
        ])
        const fallbackDays = [
          { id: 0, label: "Lunes" },
          { id: 1, label: "Martes" },
          { id: 2, label: "Miércoles" },
          { id: 3, label: "Jueves" },
          { id: 4, label: "Viernes" },
          { id: 5, label: "Sábado" },
          { id: 6, label: "Domingo" },
        ]
        const sourceDays = Array.isArray(payload.days) && payload.days.length > 0 ? payload.days : fallbackDays
        setDays(
          sourceDays.map((day) => ({
            ...day,
            active: false,
            start: "10:00",
            end: "18:00",
          })),
        )
      })
  }, [])

  useEffect(() => {
    setSelected((current) => current.filter((item) => availableCategories.includes(item)))
  }, [availableCategories])

  useEffect(() => {
    if (!hasRecipes) {
      setRequiresRecipes(false)
      return
    }
    if (!requiresRecipes) setRequiresRecipes(true)
  }, [hasRecipes])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({
        business_name: name,
        response_format: "json",
      })
      void fetch(`/onboarding/slug?${params.toString()}`, { credentials: "include" })
        .then(async (response) => {
          if (!response.ok) return null
          return (await response.json()) as { slug: string; error: string }
        })
        .then((payload) => {
          if (!payload) return
          setSlug(payload.slug)
          setSlugError(payload.error)
        })
    }, 300)
    return () => window.clearTimeout(timer)
  }, [name])

  function applyMonday() {
    const monday = days.find((day) => day.id === 0)
    if (!monday) return
    setDays((current) =>
      current.map((day) => ({
        ...day,
        active: true,
        start: monday.start,
        end: monday.end,
      })),
    )
  }

  async function finish() {
    setBusy(true)
    setError("")
    const body = new FormData()
    body.set("business_name", name)
    body.set("rfc", rfc)
    body.set("address", location.formatted_address)
    body.set("address_line1", location.address_line1)
    body.set("address_line2", location.address_line2)
    body.set("neighborhood", location.neighborhood)
    body.set("city", location.city)
    body.set("state", location.state)
    body.set("postal_code", location.postal_code)
    body.set("country", location.country || "México")
    body.set("address_notes", location.address_notes)
    if (location.latitude != null) body.set("latitude", String(location.latitude))
    if (location.longitude != null) body.set("longitude", String(location.longitude))
    if (location.place_id) body.set("place_id", location.place_id)
    body.set("min_guests", String(hasCapacity ? minGuests : 1))
    body.set("max_guests", String(hasCapacity ? maxGuests : 1000))
    body.set("whatsapp_phone", whatsapp)
    body.set("contact_phone", samePhone ? whatsapp : contact)
    body.set("max_concurrent_events_per_slot", String(concurrent))
    body.set("transfer_instructions", instructions)
    for (const providerType of providerTypes) body.append("provider_type", providerType)
    if (hasRecipes && requiresRecipes) body.set("requires_recipes", "on")
    body.set("security_deposit_amount", String(depositAmount || 0))
    if (prices) body.set("show_prices_public", "on")
    if (payments.includes("cash")) body.set("accepts_cash", "on")
    if (payments.includes("transfer")) body.set("accepts_transfer", "on")
    for (const category of selected.filter((item) => availableCategories.includes(item))) {
      body.append("category", category)
    }
    for (const day of days) {
      if (!day.active) continue
      body.set(`day_${day.id}`, "on")
      body.set(`start_${day.id}`, day.start)
      body.set(`end_${day.id}`, day.end)
    }
    if (logo) body.set("logo", logo)
    const response = await fetch("/onboarding/complete", {
      method: "POST",
      body,
      credentials: "include",
      headers: { Accept: "application/json" },
    })
    const payload = (await response.json()) as { detail?: string; redirect?: string }
    setBusy(false)
    if (!response.ok) {
      setError(payload.detail || "Revisa el formulario")
      return
    }
    window.location.assign(payload.redirect || "/dashboard")
  }

  const preview = slugError || `Tu micro-landing: ${baseUrl}/c/${slug}`
  const categoryList = availableCategories.length > 0 ? availableCategories : categories

  return (
    <main className="min-h-screen bg-background text-zinc-100">
      <div className="mx-auto flex w-[70%] flex-col gap-6 px-4 py-10 sm:px-6">
        <header className="flex flex-col gap-5">
          <img
            src={`${import.meta.env.BASE_URL}assets/images/ibistro-logo.png`}
            alt="iBistro"
            className="h-10 w-auto max-w-[180px] object-contain object-left"
          />
          <div>
            <h1 className="text-5xl font-bold leading-none text-white">Configura tu negocio</h1>
            <p className="mt-2 text-base text-zinc-400">
              Completa estos pasos para activar tu micro-landing y empezar a recibir solicitudes.
            </p>
          </div>
          <ol className="flex flex-col gap-3 sm:flex-row sm:items-stretch sm:gap-3">
            {STEPS.map((item) => {
              const isActive = step === item.id
              const isDone = step > item.id
              return (
                <li
                  key={item.id}
                  className={`flex min-w-0 flex-1 items-center gap-3 rounded-full border px-4 py-3 transition-colors ${
                    isActive
                      ? "border-accent bg-accent/10 text-accent"
                      : isDone
                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                        : "border-zinc-800 bg-zinc-950/40 text-zinc-400"
                  }`}
                >
                  <span
                    className={`grid size-8 shrink-0 place-items-center rounded-full border text-sm font-semibold ${
                      isActive
                        ? "border-accent bg-accent text-accent-foreground"
                        : isDone
                          ? "border-emerald-500/50 bg-emerald-500/20 text-emerald-200"
                          : "border-zinc-700 bg-zinc-900 text-zinc-400"
                    }`}
                  >
                    {isDone ? <Check className="size-4" /> : item.id}
                  </span>
                  <span className="truncate text-sm font-semibold">{item.title}</span>
                </li>
              )
            })}
          </ol>
          {error ? (
            <p className="rounded-2xl border border-red-500/60 bg-red-500/10 px-4 py-3 text-sm text-red-300">
              {error}
            </p>
          ) : null}
        </header>

        {step === 1 ? (
          <section className={stepCard}>
            <div>
              <h2 className="text-2xl font-semibold text-white">Tu marca</h2>
              <p className="mt-1 text-sm text-zinc-400">
                Nombre, dirección y logo tal como los verán tus clientes.
              </p>
            </div>
            <Input
              label="Nombre del negocio"
              value={name}
              placeholder={NAME_PLACEHOLDER}
              onValueChange={setName}
            />
            <p className={`-mt-2 inline-flex items-center gap-2 text-sm ${slugError ? "text-red-400" : "text-zinc-400"}`}>
              <Link2 className="size-4 shrink-0" />
              <span className="break-all">{preview}</span>
            </p>
            <Input
              label="RFC"
              value={rfc}
              placeholder="XAXX010101000"
              onValueChange={(value) => setRfc(value.toUpperCase())}
            />
            <div className="space-y-2">
              <AddressMapPicker
                label="Dirección del negocio"
                value={location}
                onChange={setLocation}
              />
            </div>
            <LogoDropZone file={logo} onFile={setLogo} />
          </section>
        ) : null}

        {step === 2 ? (
          <div className="flex flex-col gap-6">
            <section className={stepCard}>
              <div>
                <h2 className="text-2xl font-semibold text-white">Cómo atiendes</h2>
                <p className="mt-1 text-sm text-zinc-400">
                  Selecciona primero tu(s) giro(s); después elige solo categorías aplicables.
                </p>
              </div>
              <Select
                label="Giro del proveedor"
                selectionMode="multiple"
                selectedKeys={providerTypes}
                getKeyLabel={(key) => PROVIDER_LABEL[key as ProviderType] ?? key}
                onSelectionChange={(keys) => {
                  const next = keys.filter((item): item is ProviderType =>
                    PROVIDER_TYPES.includes(item as ProviderType),
                  )
                  setProviderTypes(next.length > 0 ? next : ["catering"])
                }}
              >
                {PROVIDER_TYPES.map((item) => (
                  <SelectItem key={item} id={item}>
                    {PROVIDER_LABEL[item]}
                  </SelectItem>
                ))}
              </Select>

              <div className="space-y-3">
                <p className="text-sm font-medium text-zinc-200">Categorías</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {categoryList.map((category) => {
                    const isSelected = selected.includes(category)
                    return (
                      <button
                        key={category}
                        type="button"
                        onClick={() => setSelected((current) => toggleCategory(current, category))}
                        className={`rounded-2xl border px-4 py-3 text-left text-sm font-medium transition-colors ${
                          isSelected
                            ? "border-accent bg-accent/10 text-accent"
                            : "border-zinc-800 bg-background-tertiary text-zinc-200 hover:border-zinc-600"
                        }`}
                      >
                        {category}
                      </button>
                    )
                  })}
                </div>
              </div>

              {hasRecipes ? (
                <Switch isSelected={requiresRecipes} onChange={setRequiresRecipes}>
                  <span className="text-sm font-medium text-zinc-200">
                    Mostrar recetas e insumos gastronómicos
                  </span>
                </Switch>
              ) : null}
              {(providerTypes.includes("event_venue") || providerTypes.includes("furniture_rental")) ? (
                <NumberField {...field} minValue={0} value={depositAmount} onChange={setDepositAmount}>
                  <Label className="text-sm font-medium text-zinc-200">
                    Depósito en garantía reembolsable (opcional)
                  </Label>
                  <NumberField.Group>
                    <NumberField.Input />
                  </NumberField.Group>
                </NumberField>
              ) : null}
              {providerTypes.includes("event_venue") ? (
                <p className="text-sm text-zinc-400">
                  Este giro mostrará enfoque de aforo, turnos y renta de espacio en la micro-landing.
                </p>
              ) : null}
            </section>

            <section className={stepCard}>
              <div>
                <h2 className="text-2xl font-semibold text-white">Contacto y visibilidad pública</h2>
                <p className="mt-1 text-sm text-zinc-400">
                  Cómo te contactan y qué ven en tu micro-landing.
                </p>
              </div>
              {hasCapacity ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <NumberField
                    {...field}
                    minValue={1}
                    value={minGuests}
                    onChange={(value) => setMinGuests(value)}
                  >
                    <Label className="text-sm font-medium text-zinc-200">Mínimo de invitados</Label>
                    <NumberField.Group>
                      <NumberField.Input />
                    </NumberField.Group>
                  </NumberField>
                  <NumberField
                    {...field}
                    minValue={1}
                    value={maxGuests}
                    onChange={(value) => setMaxGuests(value)}
                  >
                    <Label className="text-sm font-medium text-zinc-200">Máximo de invitados</Label>
                    <NumberField.Group>
                      <NumberField.Input />
                    </NumberField.Group>
                  </NumberField>
                </div>
              ) : null}
              <PhoneField
                label="WhatsApp"
                value={whatsapp}
                onChange={(value) => {
                  setWhatsapp(value)
                  if (samePhone) setContact(value)
                }}
              />
              <Checkbox
                variant="secondary"
                isSelected={samePhone}
                onChange={(selectedPhone) => {
                  setSamePhone(selectedPhone)
                  if (selectedPhone) setContact(whatsapp)
                }}
              >
                <Checkbox.Content>
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  <span className="text-sm font-medium text-zinc-200">
                    Usar el mismo número de WhatsApp
                  </span>
                </Checkbox.Content>
              </Checkbox>
              <PhoneField
                label="Teléfono de contacto"
                value={contact}
                onChange={setContact}
                isDisabled={samePhone}
              />
              <Switch isSelected={prices} onChange={setPrices}>
                <span className="text-sm font-medium text-zinc-200">
                  Mostrar precios en la micro-landing
                  <span className="mt-1 block text-sm font-normal text-zinc-400">
                    Los invitados verán el precio de paquetes y extras antes de cotizar.
                  </span>
                </span>
              </Switch>
            </section>
          </div>
        ) : null}

        {step === 3 ? (
          <div className="flex flex-col gap-6">
            <section className={stepCard}>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h2 className="text-2xl font-semibold text-white">Horarios de atención</h2>
                  <p className="mt-1 text-sm text-zinc-400">
                    Define los días y horarios en los que recibes eventos.
                  </p>
                </div>
                <Button variant="secondary" className={secondaryBtn} onPress={applyMonday}>
                  Aplicar horario de Lunes
                </Button>
              </div>
              <div className="flex flex-col gap-4">
                {days.map((day) => (
                  <div
                    key={day.id}
                    className="grid items-end gap-3 rounded-2xl border border-zinc-800/70 bg-background-tertiary/40 p-4 sm:grid-cols-[8rem_1fr_1fr]"
                  >
                    <Checkbox
                      variant="secondary"
                      isSelected={day.active}
                      onChange={(active) =>
                        setDays((current) =>
                          current.map((item) => (item.id === day.id ? { ...item, active } : item)),
                        )
                      }
                    >
                      <Checkbox.Content>
                        <Checkbox.Control>
                          <Checkbox.Indicator />
                        </Checkbox.Control>
                        <span className="text-sm font-medium text-zinc-200">{day.label}</span>
                      </Checkbox.Content>
                    </Checkbox>
                    <TimeField
                      aria-label={`Apertura ${day.label}`}
                      hourCycle={24}
                      granularity="minute"
                      isDisabled={!day.active}
                      value={clock(day.start)}
                      onChange={(value) =>
                        setDays((current) =>
                          current.map((item) =>
                            item.id === day.id
                              ? { ...item, start: formatClock(value, item.start) }
                              : item,
                          ),
                        )
                      }
                    >
                      <Label className="text-sm font-medium text-zinc-200">Apertura</Label>
                      <TimeField.Group variant="secondary">
                        <TimeField.Input>
                          {(segment) => <TimeField.Segment segment={segment} />}
                        </TimeField.Input>
                      </TimeField.Group>
                    </TimeField>
                    <TimeField
                      aria-label={`Cierre ${day.label}`}
                      hourCycle={24}
                      granularity="minute"
                      isDisabled={!day.active}
                      value={clock(day.end)}
                      onChange={(value) =>
                        setDays((current) =>
                          current.map((item) =>
                            item.id === day.id
                              ? { ...item, end: formatClock(value, item.end) }
                              : item,
                          ),
                        )
                      }
                    >
                      <Label className="text-sm font-medium text-zinc-200">Cierre</Label>
                      <TimeField.Group variant="secondary">
                        <TimeField.Input>
                          {(segment) => <TimeField.Segment segment={segment} />}
                        </TimeField.Input>
                      </TimeField.Group>
                    </TimeField>
                  </div>
                ))}
              </div>
            </section>

            <section className={stepCard}>
              <div>
                <h2 className="text-2xl font-semibold text-white">Capacidad y cobro</h2>
                <p className="mt-1 text-sm text-zinc-400">
                  Cupo concurrente y formas de pago que aceptas.
                </p>
              </div>
              <NumberField
                {...field}
                minValue={1}
                value={concurrent}
                onChange={(value) => setConcurrent(value)}
              >
                <Label className="text-sm font-medium text-zinc-200">Eventos al mismo tiempo</Label>
                <NumberField.Group>
                  <NumberField.Input />
                </NumberField.Group>
                <Description>Cupo de eventos que puedes atender en el mismo bloque.</Description>
              </NumberField>
              <CheckboxGroup
                variant="secondary"
                value={payments}
                onChange={setPayments}
                className="grid gap-3 sm:grid-cols-2"
              >
                <Checkbox
                  value="cash"
                  variant="secondary"
                  className="rounded-2xl border border-zinc-800 bg-background-tertiary p-4 data-[selected=true]:border-accent data-[selected=true]:bg-accent/10"
                >
                  <Checkbox.Content>
                    <Checkbox.Control>
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <span className="text-sm font-medium text-zinc-200">
                      Efectivo
                      <span className="mt-1 block text-sm font-normal text-zinc-400">
                        Pago contra entrega o en el evento
                      </span>
                    </span>
                  </Checkbox.Content>
                </Checkbox>
                <Checkbox
                  value="transfer"
                  variant="secondary"
                  className="rounded-2xl border border-zinc-800 bg-background-tertiary p-4 data-[selected=true]:border-accent data-[selected=true]:bg-accent/10"
                >
                  <Checkbox.Content>
                    <Checkbox.Control>
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <span className="text-sm font-medium text-zinc-200">
                      Transferencia
                      <span className="mt-1 block text-sm font-normal text-zinc-400">
                        Depósito interbancario SPEI
                      </span>
                    </span>
                  </Checkbox.Content>
                </Checkbox>
              </CheckboxGroup>
              {payments.includes("transfer") ? (
                <Textarea
                  label="CLABE o instrucciones"
                  value={instructions}
                  onValueChange={setInstructions}
                />
              ) : null}
            </section>
          </div>
        ) : null}

        <div className="flex items-center justify-between gap-3 pt-2">
          {step > 1 ? (
            <Button
              variant="secondary"
              className={secondaryBtn}
              onPress={() => setStep((current) => current - 1)}
            >
              Atrás
            </Button>
          ) : (
            <span />
          )}
          {step < 3 ? (
            <Button
              variant="primary"
              className={primaryBtn}
              onPress={() => setStep((current) => current + 1)}
            >
              Siguiente
            </Button>
          ) : (
            <Button
              variant="primary"
              className={primaryBtn}
              isDisabled={busy}
              onPress={() => void finish()}
            >
              Finalizar configuración
            </Button>
          )}
        </div>
      </div>
    </main>
  )
}
