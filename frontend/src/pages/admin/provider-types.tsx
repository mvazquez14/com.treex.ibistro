import { Modal } from "@heroui/react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { toast } from "@heroui/react"

import { api, jsonBody, patchBody } from "@/api"
import { DataTableCard as MasterTable, StatusPill } from "@/components/ui-kit"
import { Button, Input, Select, SelectItem, Switch, Textarea } from "@/ui/controls"

type ProviderType = {
  id: string
  code: string
  label: string
  supports_recipes: boolean
  requires_capacity: boolean
  supports_security_deposit: boolean
  default_pricing_type: string
  nav_section_label: string
  landing_headline: string
  guest_count_label: string
  concierge_keywords: string[]
  is_active: boolean
}

const PRICING_OPTIONS = [
  { id: "PER_GUEST", label: "Por invitado" },
  { id: "PER_UNIT", label: "Por unidad" },
  { id: "PER_EVENT", label: "Por evento" },
]

const emptyForm = {
  code: "",
  label: "",
  supports_recipes: false,
  requires_capacity: false,
  supports_security_deposit: false,
  default_pricing_type: "PER_GUEST",
  nav_section_label: "",
  landing_headline: "",
  guest_count_label: "Invitados",
  concierge_keywords: "",
  is_active: true,
}

export function AdminProviderTypesPage() {
  const client = useQueryClient()
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<ProviderType | null>(null)
  const [form, setForm] = useState(emptyForm)

  const types = useQuery({
    queryKey: ["platform-provider-types"],
    queryFn: () => api<ProviderType[]>("/platform/provider-types"),
  })

  function resetForm(row?: ProviderType | null) {
    setEditing(row ?? null)
    if (row) {
      setForm({
        code: row.code,
        label: row.label,
        supports_recipes: row.supports_recipes,
        requires_capacity: row.requires_capacity,
        supports_security_deposit: row.supports_security_deposit,
        default_pricing_type: row.default_pricing_type,
        nav_section_label: row.nav_section_label,
        landing_headline: row.landing_headline,
        guest_count_label: row.guest_count_label,
        concierge_keywords: row.concierge_keywords.join(", "),
        is_active: row.is_active,
      })
    } else {
      setForm(emptyForm)
    }
    setOpen(true)
  }

  const save = useMutation({
    mutationFn: () => {
      const keywords = form.concierge_keywords
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean)
      if (editing) {
        return api(
          `/platform/provider-types/${editing.id}`,
          patchBody({
            label: form.label,
            supports_recipes: form.supports_recipes,
            requires_capacity: form.requires_capacity,
            supports_security_deposit: form.supports_security_deposit,
            default_pricing_type: form.default_pricing_type,
            nav_section_label: form.nav_section_label,
            landing_headline: form.landing_headline,
            guest_count_label: form.guest_count_label,
            concierge_keywords: keywords,
            is_active: form.is_active,
          }),
        )
      }
      return api(
        "/platform/provider-types",
        jsonBody({
          code: form.code.trim().toLowerCase().replace(/\s+/g, "_"),
          label: form.label,
          supports_recipes: form.supports_recipes,
          requires_capacity: form.requires_capacity,
          supports_security_deposit: form.supports_security_deposit,
          default_pricing_type: form.default_pricing_type,
          nav_section_label: form.nav_section_label,
          landing_headline: form.landing_headline,
          guest_count_label: form.guest_count_label,
          concierge_keywords: keywords,
          is_active: form.is_active,
        }),
      )
    },
    onSuccess: async () => {
      setOpen(false)
      toast.success(editing ? "Giro actualizado" : "Giro creado")
      await client.invalidateQueries({ queryKey: ["platform-provider-types"] })
    },
    onError: (reason: Error) => toast.danger(reason.message),
  })

  const toggle = useMutation({
    mutationFn: (row: ProviderType) =>
      api(`/platform/provider-types/${row.id}`, patchBody({ is_active: !row.is_active })),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["platform-provider-types"] })
    },
    onError: (reason: Error) => toast.danger(reason.message),
  })

  return (
    <>
      <MasterTable
        crumbs={["Admin", "Giros y Reglas"]}
        title="Giros y Reglas"
        description="Define giros de proveedor, reglas de capacidad, recetas y etiquetas Concierge."
        rows={types.data ?? []}
        searchText={(row) => `${row.code} ${row.label} ${row.nav_section_label}`}
        createLabel="Nuevo giro"
        onCreate={() => resetForm(null)}
        columns={[
          { key: "index", label: "#", render: () => null, exportValue: () => "" },
          {
            key: "name",
            label: "Giro",
            render: (row) => (
              <div>
                <p className="text-base font-semibold text-white">{row.label}</p>
                <p className="text-sm text-zinc-400">{row.code}</p>
              </div>
            ),
            exportValue: (row) => row.label,
          },
          {
            key: "pricing",
            label: "Precio",
            render: (row) => (
              <span className="text-sm text-zinc-300">
                {PRICING_OPTIONS.find((item) => item.id === row.default_pricing_type)?.label ??
                  row.default_pricing_type}
              </span>
            ),
            exportValue: (row) => row.default_pricing_type,
          },
          {
            key: "flags",
            label: "Reglas",
            render: (row) => (
              <div className="flex flex-wrap gap-1">
                {row.supports_recipes ? (
                  <span className="rounded-full border border-zinc-700 px-2 py-0.5 text-xs text-zinc-300">
                    Recetas
                  </span>
                ) : null}
                {row.requires_capacity ? (
                  <span className="rounded-full border border-zinc-700 px-2 py-0.5 text-xs text-zinc-300">
                    Capacidad
                  </span>
                ) : null}
                {row.supports_security_deposit ? (
                  <span className="rounded-full border border-zinc-700 px-2 py-0.5 text-xs text-zinc-300">
                    Depósito
                  </span>
                ) : null}
              </div>
            ),
            exportValue: (row) =>
              [
                row.supports_recipes ? "recetas" : "",
                row.requires_capacity ? "capacidad" : "",
                row.supports_security_deposit ? "deposito" : "",
              ]
                .filter(Boolean)
                .join(", "),
          },
          {
            key: "status",
            label: "Estado",
            render: (row) => (
              <div className="flex items-center gap-2">
                <Switch
                  isSelected={row.is_active}
                  onValueChange={() => toggle.mutate(row)}
                  aria-label="Activo"
                />
                <StatusPill color={row.is_active ? "success" : "default"}>
                  {row.is_active ? "Activo" : "Inactivo"}
                </StatusPill>
              </div>
            ),
            exportValue: (row) => (row.is_active ? "Activo" : "Inactivo"),
          },
          {
            key: "actions",
            label: "Acciones",
            className: "text-right",
            render: (row) => (
              <div className="flex justify-end">
                <Button size="sm" variant="light" onPress={() => resetForm(row)}>
                  Editar
                </Button>
              </div>
            ),
          },
        ]}
      />

      <Modal.Backdrop isOpen={open} onOpenChange={setOpen}>
        <Modal.Container>
          <Modal.Dialog className="max-h-[85vh] w-full max-w-[min(36rem,calc(100vw-2rem))] overflow-y-auto">
            <Modal.CloseTrigger />
            <Modal.Header>
              <Modal.Heading>{editing ? "Editar giro" : "Nuevo giro"}</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="space-y-4">
              {!editing ? (
                <Input
                  label="Código"
                  value={form.code}
                  onValueChange={(value) => setForm((current) => ({ ...current, code: value }))}
                  placeholder="ej. catering"
                />
              ) : null}
              <Input
                label="Etiqueta"
                value={form.label}
                onValueChange={(value) => setForm((current) => ({ ...current, label: value }))}
              />
              <Select
                label="Tipo de precio por defecto"
                selectedKeys={[form.default_pricing_type]}
                onChange={(event) =>
                  setForm((current) => ({ ...current, default_pricing_type: event.target.value }))
                }
              >
                {PRICING_OPTIONS.map((item) => (
                  <SelectItem key={item.id} id={item.id}>
                    {item.label}
                  </SelectItem>
                ))}
              </Select>
              <Input
                label="Sección de navegación"
                value={form.nav_section_label}
                onValueChange={(value) =>
                  setForm((current) => ({ ...current, nav_section_label: value }))
                }
              />
              <Input
                label="Titular de landing"
                value={form.landing_headline}
                onValueChange={(value) =>
                  setForm((current) => ({ ...current, landing_headline: value }))
                }
              />
              <Input
                label="Etiqueta de invitados"
                value={form.guest_count_label}
                onValueChange={(value) =>
                  setForm((current) => ({ ...current, guest_count_label: value }))
                }
              />
              <Textarea
                label="Palabras Concierge (separadas por coma)"
                value={form.concierge_keywords}
                onValueChange={(value) =>
                  setForm((current) => ({ ...current, concierge_keywords: value }))
                }
              />
              <ToggleRow
                label="Soporta recetas"
                checked={form.supports_recipes}
                onChange={(value) => setForm((current) => ({ ...current, supports_recipes: value }))}
              />
              <ToggleRow
                label="Requiere capacidad"
                checked={form.requires_capacity}
                onChange={(value) =>
                  setForm((current) => ({ ...current, requires_capacity: value }))
                }
              />
              <ToggleRow
                label="Soporta depósito"
                checked={form.supports_security_deposit}
                onChange={(value) =>
                  setForm((current) => ({ ...current, supports_security_deposit: value }))
                }
              />
              <ToggleRow
                label="Activo"
                checked={form.is_active}
                onChange={(value) => setForm((current) => ({ ...current, is_active: value }))}
              />
            </Modal.Body>
            <Modal.Footer>
              <Button variant="light" onPress={() => setOpen(false)}>
                Cancelar
              </Button>
              <Button
                className="bg-accent font-semibold text-accent-foreground"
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

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm font-medium text-zinc-200">{label}</span>
      <Switch isSelected={checked} onValueChange={onChange} />
    </div>
  )
}
