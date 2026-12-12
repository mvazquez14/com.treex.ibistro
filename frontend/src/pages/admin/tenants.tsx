import { Dropdown, Label, Modal } from "@heroui/react"
import { Ellipsis as MoreHorizontal } from "@gravity-ui/icons"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useMemo, useState } from "react"
import { toast } from "@heroui/react"

import { api, patchBody } from "@/api"
import { DataTableCard as MasterTable, StatusPill } from "@/components/ui-kit"
import { Button, Checkbox, Input, Select, SelectItem, Switch } from "@/ui/controls"

type Overview = {
  total_tenants: number
  active_plan_tenants: number
  verified_concierge_tenants: number
  by_provider_type: Record<string, number>
  modules: string[]
  module_labels: Record<string, string>
}

type Tenant = {
  id: string
  business_name: string
  slug: string
  contact_phone: string
  whatsapp_phone: string
  provider_types: string[]
  has_active_plan: boolean
  is_verified_concierge: boolean
  concierge_priority_score: number
  enabled_modules: string[]
}

type ProviderType = { code: string; label: string }

const GIRO_LABELS: Record<string, string> = {
  catering: "Catering",
  event_venue: "Terrazas",
  restaurant: "Restaurante",
  decoration: "Decoración",
  furniture_rental: "Mobiliario",
  audio_lighting: "Audio",
  floral_design: "Floral",
  bar_mixology: "Bar",
  photo_video: "Foto/Video",
}

export function AdminTenantsPage() {
  const client = useQueryClient()
  const [giro, setGiro] = useState("all")
  const [plan, setPlan] = useState("all")
  const [editing, setEditing] = useState<Tenant | null>(null)
  const [verified, setVerified] = useState(false)
  const [priority, setPriority] = useState("100")
  const [modules, setModules] = useState<string[]>([])

  const overview = useQuery({
    queryKey: ["platform-overview"],
    queryFn: () => api<Overview>("/platform/overview"),
  })
  const tenants = useQuery({
    queryKey: ["platform-tenants"],
    queryFn: () => api<Tenant[]>("/platform/tenants"),
  })
  const providerTypes = useQuery({
    queryKey: ["platform-provider-types"],
    queryFn: () => api<ProviderType[]>("/platform/provider-types"),
  })

  const rows = useMemo(() => {
    let list = tenants.data ?? []
    if (giro !== "all") list = list.filter((row) => row.provider_types.includes(giro))
    if (plan === "active") list = list.filter((row) => row.has_active_plan)
    if (plan === "inactive") list = list.filter((row) => !row.has_active_plan)
    return list
  }, [tenants.data, giro, plan])

  const save = useMutation({
    mutationFn: () => {
      if (!editing) throw new Error("Sin comercio")
      return api(`/platform/tenants/${editing.id}`, patchBody({
        is_verified_concierge: verified,
        concierge_priority_score: Number(priority) || 0,
        enabled_modules: modules,
      }))
    },
    onSuccess: async () => {
      setEditing(null)
      toast.success("Comercio actualizado")
      await client.invalidateQueries({ queryKey: ["platform-tenants"] })
      await client.invalidateQueries({ queryKey: ["platform-overview"] })
    },
    onError: (reason: Error) => toast.danger(reason.message),
  })

  const impersonate = useMutation({
    mutationFn: (id: string) =>
      api<{ redirect_url: string }>(`/platform/tenants/${id}/impersonate`, { method: "POST" }),
    onSuccess: (body) => {
      window.location.href = body.redirect_url || "/dashboard/"
    },
    onError: (reason: Error) => toast.danger(reason.message),
  })

  const clone = useMutation({
    mutationFn: (id: string) =>
      api(`/platform/tenants/${id}/clone-catalog`, { method: "POST" }),
    onSuccess: async () => {
      toast.success("Catálogo clonado")
      await client.invalidateQueries({ queryKey: ["platform-tenants"] })
    },
    onError: (reason: Error) => toast.danger(reason.message),
  })

  function openEdit(row: Tenant) {
    setEditing(row)
    setVerified(row.is_verified_concierge)
    setPriority(String(row.concierge_priority_score))
    setModules([...row.enabled_modules])
  }

  const moduleLabels = overview.data?.module_labels ?? {
    catering_core: "Núcleo de catering",
    concierge_bot: "Concierge",
    pos_lite: "Punto de venta",
  }
  const moduleIds = overview.data?.modules ?? ["catering_core", "concierge_bot", "pos_lite"]

  return (
    <>
      <div className="mx-auto w-[70%] space-y-4 px-4 pt-8 sm:px-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <Kpi label="Comercios" value={overview.data?.total_tenants ?? "—"} />
          <Kpi label="Plan activo" value={overview.data?.active_plan_tenants ?? "—"} />
          <Kpi label="Verificados Concierge" value={overview.data?.verified_concierge_tenants ?? "—"} />
        </div>
        <div className="flex flex-wrap gap-3">
          <Select
            label="Giro"
            selectedKeys={[giro]}
            onChange={(event) => setGiro(event.target.value)}
            className="w-48"
          >
            <SelectItem id="all">Todos los giros</SelectItem>
            {(providerTypes.data ?? []).map((item) => (
              <SelectItem key={item.code} id={item.code}>
                {item.label}
              </SelectItem>
            ))}
          </Select>
          <Select
            label="Plan"
            selectedKeys={[plan]}
            onChange={(event) => setPlan(event.target.value)}
            className="w-48"
          >
            <SelectItem id="all">Todos</SelectItem>
            <SelectItem id="active">Plan activo</SelectItem>
            <SelectItem id="inactive">Sin plan</SelectItem>
          </Select>
        </div>
      </div>
      <MasterTable
        crumbs={["Admin", "Proveedores"]}
        title="Proveedores y Comercios"
        description="Administra cuentas, planes activos, verificación Concierge y módulos habilitados."
        rows={rows}
        searchText={(row) =>
          `${row.business_name} ${row.slug} ${row.whatsapp_phone} ${row.contact_phone}`
        }
        columns={[
          { key: "index", label: "#", render: () => null, exportValue: () => "" },
          {
            key: "name",
            label: "Comercio",
            render: (row) => (
              <div>
                <p className="text-base font-semibold text-white">{row.business_name}</p>
                <p className="text-sm text-zinc-400">
                  /{row.slug}
                  {row.whatsapp_phone || row.contact_phone
                    ? ` · ${row.whatsapp_phone || row.contact_phone}`
                    : ""}
                </p>
              </div>
            ),
            exportValue: (row) => row.business_name,
          },
          {
            key: "giros",
            label: "Giros",
            render: (row) => (
              <div className="flex flex-wrap gap-1">
                {row.provider_types.map((code) => (
                  <span
                    key={code}
                    className="rounded-full border border-zinc-700 px-2 py-0.5 text-xs text-zinc-300"
                  >
                    {GIRO_LABELS[code] ?? code}
                  </span>
                ))}
              </div>
            ),
            exportValue: (row) => row.provider_types.join(", "),
          },
          {
            key: "status",
            label: "Estado",
            render: (row) => (
              <div className="flex flex-wrap gap-1">
                <StatusPill color={row.has_active_plan ? "success" : "default"}>
                  {row.has_active_plan ? "Plan Activo" : "Sin plan"}
                </StatusPill>
                {row.is_verified_concierge ? (
                  <StatusPill color="warning">Verificado Concierge</StatusPill>
                ) : null}
              </div>
            ),
            exportValue: (row) =>
              `${row.has_active_plan ? "activo" : "inactivo"};${row.is_verified_concierge ? "verificado" : ""}`,
          },
          {
            key: "priority",
            label: "Prioridad",
            render: (row) => (
              <span className="tabular-nums font-semibold">{row.concierge_priority_score}</span>
            ),
            exportValue: (row) => String(row.concierge_priority_score),
          },
          {
            key: "actions",
            label: "Acciones",
            className: "text-right",
            render: (row) => (
              <div className="flex justify-end">
                <Dropdown>
                  <Button isIconOnly size="sm" variant="light" aria-label="Acciones">
                    <MoreHorizontal width={18} height={18} />
                  </Button>
                  <Dropdown.Popover>
                    <Dropdown.Menu>
                      <Dropdown.Item id="cfg" textValue="Configurar" onAction={() => openEdit(row)}>
                        <Label>Configurar módulos y prioridad</Label>
                      </Dropdown.Item>
                      <Dropdown.Item
                        id="enter"
                        textValue="Entrar"
                        onAction={() => impersonate.mutate(row.id)}
                      >
                        <Label>Entrar a la cuenta</Label>
                      </Dropdown.Item>
                      <Dropdown.Item
                        id="clone"
                        textValue="Clonar"
                        onAction={() => clone.mutate(row.id)}
                      >
                        <Label>Clonar catálogo</Label>
                      </Dropdown.Item>
                    </Dropdown.Menu>
                  </Dropdown.Popover>
                </Dropdown>
              </div>
            ),
          },
        ]}
      />

      <Modal.Backdrop isOpen={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <Modal.Container>
          <Modal.Dialog className="max-h-[85vh] w-full max-w-[min(32rem,calc(100vw-2rem))] overflow-y-auto">
            <Modal.CloseTrigger />
            <Modal.Header>
              <Modal.Heading>Configurar {editing?.business_name}</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-zinc-200">Verificado para Concierge</span>
                <Switch isSelected={verified} onValueChange={setVerified} />
              </div>
              <Input
                label="Prioridad Concierge"
                type="number"
                value={priority}
                onValueChange={setPriority}
              />
              <div className="space-y-2">
                <p className="text-sm font-medium text-zinc-200">Módulos habilitados</p>
                {moduleIds.map((id) => (
                  <Checkbox
                    key={id}
                    isSelected={modules.includes(id)}
                    onChange={(checked) =>
                      setModules((current) =>
                        checked ? [...current, id] : current.filter((item) => item !== id),
                      )
                    }
                  >
                    {moduleLabels[id] ?? id}
                  </Checkbox>
                ))}
              </div>
            </Modal.Body>
            <Modal.Footer>
              <Button variant="light" onPress={() => setEditing(null)}>
                Cancelar
              </Button>
              <Button
                className="bg-accent text-accent-foreground font-semibold"
                isLoading={save.isPending}
                onPress={() => save.mutate()}
              >
                Guardar
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  )
}

function Kpi({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-2xl border border-zinc-800/80 bg-background-secondary p-5">
      <p className="text-sm text-zinc-400">{label}</p>
      <p className="mt-1 text-3xl font-bold tabular-nums text-white">{value}</p>
    </div>
  )
}
