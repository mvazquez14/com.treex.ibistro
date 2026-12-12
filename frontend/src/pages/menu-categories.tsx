import { Tag, Plus } from "@gravity-ui/icons"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"

import { api, patchBody } from "@/api"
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

type Category = {
  id: string
  name: string
  description: string
  display_order: number
  is_active: boolean
}

type CategoryForm = {
  name: string
  description: string
  display_order: number
  is_active: boolean
}

const emptyForm: CategoryForm = {
  name: "",
  description: "",
  display_order: 0,
  is_active: true,
}

export function MenuCategoriesPage() {
  const client = useQueryClient()
  const categories = useQuery({
    queryKey: ["restaurant-menu-categories"],
    queryFn: () => api<Category[]>("/restaurant-menu/categories"),
  })
  const [editing, setEditing] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<CategoryForm>(emptyForm)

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

  function openEdit(row: Category) {
    setEditingId(row.id)
    setForm({
      name: row.name,
      description: row.description || "",
      display_order: row.display_order ?? 0,
      is_active: row.is_active,
    })
    setEditing(true)
  }

  const save = useMutation({
    mutationFn: async () => {
      const payload = {
        name: form.name.trim(),
        description: form.description,
        display_order: Number(form.display_order || 0),
        is_active: form.is_active,
      }
      if (editingId) {
        await api(`/restaurant-menu/categories/${editingId}`, patchBody(payload))
        return
      }
      await api("/restaurant-menu/categories", {
        method: "POST",
        body: JSON.stringify(payload),
      })
    },
    onSuccess: async () => {
      closeForm()
      await client.invalidateQueries({ queryKey: ["restaurant-menu-categories"] })
    },
  })

  if (editing) {
    return (
      <SettingsShell
        title={editingId ? "Editar categoría" : "Nueva categoría"}
        description="Organiza la carta digital (entradas, platos fuertes, bebidas…)."
        icon={<Tag width={22} height={22} />}
        onReset={() => {
          if (editingId) {
            const row = (categories.data ?? []).find((item) => item.id === editingId)
            if (row) {
              setForm({
                name: row.name,
                description: row.description || "",
                display_order: row.display_order ?? 0,
                is_active: row.is_active,
              })
            }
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
        <FormSection title="Categoría" description="Datos visibles al filtrar la carta y el POS.">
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
          <FormRow label="Orden">
            <Input
              hideLabel
              label="Orden"
              value={String(form.display_order)}
              onValueChange={(value) =>
                setForm((current) => ({
                  ...current,
                  display_order: Number(value || 0),
                }))
              }
            />
          </FormRow>
          <FormRow label="Activa">
            <Switch
              isSelected={form.is_active}
              onValueChange={(value) => setForm((current) => ({ ...current, is_active: value }))}
            />
          </FormRow>
          <LocalFormActions
            saveLabel={editingId ? "Guardar cambios" : "Crear categoría"}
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
      title="Categorías de carta"
      description="Lista y administra las categorías de la carta del restaurante."
      rows={categories.data ?? []}
      searchText={(row) => `${row.name} ${row.description}`}
      extra={
        <Button
          className="rounded-full bg-accent text-accent-foreground font-semibold"
          onPress={openCreate}
        >
          <Plus width={16} height={16} /> Nueva categoría
        </Button>
      }
      columns={[
        {
          key: "name",
          label: "Categoría",
          render: (row) => (
            <div>
              <p className="text-base font-semibold text-white">{row.name}</p>
              <p className="text-sm text-zinc-400">{row.description || "Sin descripción"}</p>
            </div>
          ),
        },
        {
          key: "order",
          label: "Orden",
          render: (row) => <span className="tabular-nums">{row.display_order}</span>,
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
                    `/restaurant-menu/categories/${row.id}`,
                    patchBody({ is_active: value }),
                  ).then(() =>
                    client.invalidateQueries({ queryKey: ["restaurant-menu-categories"] }),
                  )
                }}
              />
              <StatusPill color={row.is_active ? "success" : "warning"}>
                {row.is_active ? "Activa" : "Inactiva"}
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
                await api(`/restaurant-menu/categories/${row.id}`, { method: "DELETE" })
                await client.invalidateQueries({ queryKey: ["restaurant-menu-categories"] })
              }}
            />
          ),
        },
      ]}
    />
  )
}
