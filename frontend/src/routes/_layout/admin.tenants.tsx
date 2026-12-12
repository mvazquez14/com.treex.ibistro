import { createFileRoute } from "@tanstack/react-router"

import { AdminTenantsPage } from "@/pages/admin/tenants"

export const Route = createFileRoute("/_layout/admin/tenants")({
  component: AdminTenantsPage,
})
