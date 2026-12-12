import { LayoutCells, Plus } from "@gravity-ui/icons"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useMemo, useState } from "react"

import { api, money, patchBody } from "@/api"
import { RowActions } from "@/components/master/RowActions"
import {
  DataTableCard as MasterTable,
  LocalFormActions,
  SettingsField as FormRow,
  SettingsSection as FormSection,
  SettingsSectionForm as SettingsShell,
  StatusPill,
} from "@/components/ui-kit"
import { Button, Input, Switch, Textarea } from "@/ui/controls"

type ModifierOption = {
  id?: string
  name: string
  price_delta: string
  is_available: boolean
  display_order: number
}

type ModifierGroup = {
  id: string
  name: string
  description: string
  min_selections: number
  max_selections: number
  allow_option_quantity: boolean
  max_quantity_per_option: number
  free_selections_limit: number
  is_active: boolean
  display_order: number
  linked_item_count: number
  options: ModifierOption[]
}

type GroupForm = {
  name: string
  description: string
  min_selections: number
  max_selections: number
  allow_option_quantity: boolean
  max_quantity_per_option: number
  free_selections_limit: number
  is_active: boolean
  display_order: number
  options: ModifierOption[]
  preset: string
}

type FilterKey = "all" | "required" | "optional" | "inactive"

const emptyOption = (): ModifierOption => ({
  name: "",
  price_delta: "0",
  is_available: true,
  display_order: 0,
})

const emptyForm: GroupForm = {
  name: "",
  description: "",
  min_selections: 1,
  max_selections: 1,
  allow_option_quantity: false,
  max_quantity_per_option: 1,
  free_selections_limit: 0,
  is_active: true,
  display_order: 0,
  options: [emptyOption()],
  preset: "required_single",
}

const PRESETS: { key: string; label: string }[] = [
  { key: "required_single", label: "Selección única obligatoria (Términos)" },
  { key: "optional_multi", label: "Múltiple opcional (Extras)" },
  { key: "quantities", label: "Cantidades / Mitades (Sabores)" },
  { key: "custom", label: "Personalizado" },
]

function applyPreset(preset: string, current: GroupForm): GroupForm {
  if (preset === "required_single") {
    return {
      ...current,
      preset,
      min_selections: 1,
      max_selections: 1,
      allow_option_quantity: false,
      max_quantity_per_option: 1,
      free_selections_limit: 0,
    }
  }
  if (preset === "optional_multi") {
    return {
      ...current,
      preset,
      min_selections: 0,
      max_selections: 5,
      allow_option_quantity: false,
      max_quantity_per_option: 1,
      free_selections_limit: 0,
    }
  }
  if (preset === "quantities") {
    return {
      ...current,
      preset,
      min_selections: 1,
      max_selections: 10,
      allow_option_quantity: true,
      max_quantity_per_option: 10,
      free_selections_limit: 0,
    }
  }
  return { ...current, preset: "custom" }
}

function ruleLabel(row: ModifierGroup): string {
  const parts: string[] = []
  if (row.min_selections > 0) {
    parts.push(`Obligatorio ${row.min_selections}–${row.max_selections}`)
  } else {
    parts.push(`Opcional hasta ${row.max_selections}`)
  }
  if (row.allow_option_quantity) parts.push("Con cantidades")
  if (row.free_selections_limit > 0) {
    parts.push(`${row.free_selections_limit} incluidas`)
  }
  return parts.join(" · ")
}

export function MenuModifiersPage() {
  const client = useQueryClient()
  const groups = useQuery({
    queryKey: ["restaurant-menu-modifiers"],
    queryFn: () => api<ModifierGroup[]>("/restaurant-menu/modifier-groups"),
  })
  const [editing, setEditing] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<GroupForm>(emptyForm)
  const [filter, setFilter] = useState<FilterKey>("all")

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get("new") === "1") {
      setEditingId(null)
      setForm(emptyForm)
      setEditing(true)
    }
  }, [])

  const rows = useMemo(() => {
    const all = groups.data ?? []
    if (filter === "required") return all.filter((row) => row.min_selections > 0 && row.is_active)
    if (filter === "optional") return all.filter((row) => row.min_selections === 0 && row.is_active)
    if (filter === "inactive") return all.filter((row) => !row.is_active)
    return all
  }, [groups.data, filter])

  function closeForm() {
    setEditing(false)
    setEditingId(null)
    setForm(emptyForm)
  }

  function openCreate() {
    setEditingId(null)
    setForm(emptyForm)
    setEditing(true)
  }

  function openEdit(row: ModifierGroup) {
    setEditingId(row.id)
    setForm({
      name: row.name,
      description: row.description || "",
      min_selections: row.min_selections,
      max_selections: row.max_selections,
      allow_option_quantity: row.allow_option_quantity,
      max_quantity_per_option: row.max_quantity_per_option,
      free_selections_limit: row.free_selections_limit,
      is_active: row.is_active,
      display_order: row.display_order,
      options: (row.options || []).map((option, index) => ({
        id: option.id,
        name: option.name,
        price_delta: String(option.price_delta ?? "0"),
        is_available: option.is_available,
        display_order: option.display_order ?? index,
      })),
      preset: "custom",
    })
    setEditing(true)
  }

  const save = useMutation({
    mutationFn: async () => {
      const payload = {
        name: form.name.trim(),
        description: form.description,
        min_selections: Number(form.min_selections || 0),
        max_selections: Number(form.max_selections || 1),
        allow_option_quantity: form.allow_option_quantity,
        max_quantity_per_option: Number(form.max_quantity_per_option || 1),
        free_selections_limit: Number(form.free_selections_limit || 0),
        is_active: form.is_active,
        display_order: Number(form.display_order || 0),
        options: form.options
          .filter((option) => option.name.trim())
          .map((option, index) => ({
            id: option.id || undefined,
            name: option.name.trim(),
            price_delta: Number(option.price_delta || 0),
            is_available: option.is_available,
            display_order: index,
          })),
      }
      if (editingId) {
        await api(`/restaurant-menu/modifier-groups/${editingId}`, patchBody(payload))
        return
      }
      await api("/restaurant-menu/modifier-groups", {
        method: "POST",
        body: JSON.stringify(payload),
      })
    },
    onSuccess: async () => {
      closeForm()
      await client.invalidateQueries({ queryKey: ["restaurant-menu-modifiers"] })
      await client.invalidateQueries({ queryKey: ["restaurant-menu-items"] })
    },
  })

  if (editing) {
    return (
      <SettingsShell
        title={editingId ? "Editar grupo" : "Nuevo grupo de variantes"}
        description="Catálogo reutilizable de términos, guarniciones, sabores y extras."
        icon={<LayoutCells width={22} height={22} />}
        onReset={() => {
          if (editingId) {
            const row = (groups.data ?? []).find((item) => item.id === editingId)
            if (row) openEdit(row)
            return
          }
          setForm(emptyForm)
        }}
        action={
          <Button variant="flat" onPress={closeForm}>
            Cancelar
          </Button>
        }
      >
        <FormSection title="Reglas" description="Define cómo elige el comensal este grupo.">
          <FormRow label="Nombre">
            <Input
              hideLabel
              label="Nombre"
              value={form.name}
              onValueChange={(value) => setForm((current) => ({ ...current, name: value }))}
            />
          </FormRow>
          <FormRow label="Descripción">
            <Textarea
              value={form.description}
              onValueChange={(value) => setForm((current) => ({ ...current, description: value }))}
            />
          </FormRow>
          <FormRow label="Preset">
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((preset) => (
                <Button
                  key={preset.key}
                  size="sm"
                  variant={form.preset === preset.key ? "solid" : "bordered"}
                  className={
                    form.preset === preset.key
                      ? "bg-accent text-accent-foreground font-semibold"
                      : undefined
                  }
                  onPress={() => setForm((current) => applyPreset(preset.key, current))}
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          </FormRow>
          <FormRow label="Mín. / Máx.">
            <div className="flex gap-3">
              <Input
                hideLabel
                label="Mínimo"
                value={String(form.min_selections)}
                onValueChange={(value) =>
                  setForm((current) => ({
                    ...current,
                    preset: "custom",
                    min_selections: Number(value || 0),
                  }))
                }
              />
              <Input
                hideLabel
                label="Máximo"
                value={String(form.max_selections)}
                onValueChange={(value) =>
                  setForm((current) => ({
                    ...current,
                    preset: "custom",
                    max_selections: Number(value || 1),
                  }))
                }
              />
            </div>
          </FormRow>
          <FormRow label="Cantidades">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Switch
                isSelected={form.allow_option_quantity}
                onValueChange={(value) =>
                  setForm((current) => ({
                    ...current,
                    preset: "custom",
                    allow_option_quantity: value,
                    max_quantity_per_option: value ? Math.max(current.max_quantity_per_option, 2) : 1,
                  }))
                }
              >
                Permitir − / + por opción
              </Switch>
              {form.allow_option_quantity ? (
                <Input
                  hideLabel
                  label="Máx. por opción"
                  className="sm:w-40"
                  value={String(form.max_quantity_per_option)}
                  onValueChange={(value) =>
                    setForm((current) => ({
                      ...current,
                      preset: "custom",
                      max_quantity_per_option: Number(value || 1),
                    }))
                  }
                />
              ) : null}
            </div>
          </FormRow>
          <FormRow label="Incluidas gratis">
            <Input
              hideLabel
              label="Selecciones incluidas"
              value={String(form.free_selections_limit)}
              onValueChange={(value) =>
                setForm((current) => ({
                  ...current,
                  preset: "custom",
                  free_selections_limit: Number(value || 0),
                }))
              }
            />
          </FormRow>
          <FormRow label="Activo">
            <Switch
              isSelected={form.is_active}
              onValueChange={(value) => setForm((current) => ({ ...current, is_active: value }))}
            />
          </FormRow>
        </FormSection>

        <FormSection title="Opciones" description="Cada opción puede tener un cargo extra y estado de disponibilidad.">
          <div className="space-y-3 sm:col-span-12">
            {form.options.map((option, index) => (
              <div
                key={option.id || `new-${index}`}
                className="grid gap-3 rounded-2xl border border-zinc-800/80 bg-background-tertiary p-4 sm:grid-cols-12 sm:items-center"
              >
                <div className="sm:col-span-5">
                  <Input
                    hideLabel
                    label="Opción"
                    value={option.name}
                    onValueChange={(value) =>
                      setForm((current) => {
                        const next = [...current.options]
                        next[index] = { ...next[index], name: value }
                        return { ...current, options: next }
                      })
                    }
                  />
                </div>
                <div className="sm:col-span-3">
                  <Input
                    hideLabel
                    label="+$ MXN"
                    value={option.price_delta}
                    onValueChange={(value) =>
                      setForm((current) => {
                        const next = [...current.options]
                        next[index] = { ...next[index], price_delta: value }
                        return { ...current, options: next }
                      })
                    }
                  />
                </div>
                <div className="flex items-center gap-3 sm:col-span-4">
                  <Switch
                    isSelected={option.is_available}
                    onValueChange={(value) =>
                      setForm((current) => {
                        const next = [...current.options]
                        next[index] = { ...next[index], is_available: value }
                        return { ...current, options: next }
                      })
                    }
                  >
                    {option.is_available ? "Disponible" : "Agotado"}
                  </Switch>
                  <Button
                    variant="flat"
                    size="sm"
                    onPress={() =>
                      setForm((current) => ({
                        ...current,
                        options: current.options.filter((_, position) => position !== index),
                      }))
                    }
                  >
                    Quitar
                  </Button>
                </div>
              </div>
            ))}
            <Button
              variant="bordered"
              onPress={() =>
                setForm((current) => ({
                  ...current,
                  options: [...current.options, emptyOption()],
                }))
              }
            >
              <Plus width={16} height={16} /> Agregar opción
            </Button>
          </div>
          <LocalFormActions
            saveLabel={editingId ? "Guardar cambios" : "Crear grupo"}
            saving={save.isPending}
            onCancel={closeForm}
            onSave={() => save.mutateAsync()}
          />
        </FormSection>
      </SettingsShell>
    )
  }

  return (
    <MasterTable
      crumbs={["Dashboard", "Menú y Carta"]}
      title="Variantes y Extras"
      description="Grupos reutilizables de modificadores para varios platillos."
      rows={rows}
      searchText={(row) =>
        `${row.name} ${row.description} ${row.options.map((option) => option.name).join(" ")}`
      }
      extra={
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ["all", "Todos"],
              ["required", "Obligatorios"],
              ["optional", "Opcionales"],
              ["inactive", "Inactivos"],
            ] as const
          ).map(([key, label]) => (
            <Button
              key={key}
              size="sm"
              variant={filter === key ? "solid" : "bordered"}
              className={filter === key ? "bg-accent text-accent-foreground font-semibold" : undefined}
              onPress={() => setFilter(key)}
            >
              {label}
            </Button>
          ))}
          <Button
            className="rounded-full bg-accent text-accent-foreground font-semibold"
            onPress={openCreate}
          >
            <Plus width={16} height={16} /> Nuevo grupo
          </Button>
        </div>
      }
      columns={[
        {
          key: "name",
          label: "Grupo",
          render: (row) => (
            <div>
              <p className="text-base font-semibold text-white">{row.name}</p>
              <p className="text-sm text-zinc-400">
                {(row.options || [])
                  .slice(0, 4)
                  .map((option) =>
                    Number(option.price_delta) > 0
                      ? `${option.name} (+${money(option.price_delta)})`
                      : option.name,
                  )
                  .join(" · ") || "Sin opciones"}
                {(row.options || []).length > 4 ? "…" : ""}
              </p>
            </div>
          ),
        },
        {
          key: "rule",
          label: "Regla",
          render: (row) => <span className="text-sm text-zinc-300">{ruleLabel(row)}</span>,
        },
        {
          key: "links",
          label: "Platillos",
          render: (row) => (
            <span className="text-sm text-zinc-300 tabular-nums">
              {row.linked_item_count} platillo{row.linked_item_count === 1 ? "" : "s"}
            </span>
          ),
        },
        {
          key: "active",
          label: "Estado",
          render: (row) => (
            <div className="flex items-center gap-2">
              <Switch
                size="sm"
                isSelected={row.is_active}
                onValueChange={(value) => {
                  void api(
                    `/restaurant-menu/modifier-groups/${row.id}/toggle`,
                    patchBody({ is_active: value }),
                  ).then(() =>
                    client.invalidateQueries({ queryKey: ["restaurant-menu-modifiers"] }),
                  )
                }}
              />
              <StatusPill color={row.is_active ? "success" : "warning"}>
                {row.is_active ? "Activo" : "Inactivo"}
              </StatusPill>
            </div>
          ),
        },
        {
          key: "actions",
          label: "Acciones",
          className: "text-right",
          render: (row) => (
            <RowActions
              summary={<p>{row.name}</p>}
              onEdit={() => openEdit(row)}
              onDelete={async () => {
                await api(`/restaurant-menu/modifier-groups/${row.id}`, { method: "DELETE" })
                await client.invalidateQueries({ queryKey: ["restaurant-menu-modifiers"] })
                await client.invalidateQueries({ queryKey: ["restaurant-menu-items"] })
              }}
            />
          ),
        },
      ]}
    />
  )
}
