import { createFileRoute } from "@tanstack/react-router"

import { AdminSettingsPage } from "@/pages/admin/settings"

export const Route = createFileRoute("/_layout/admin/settings")({
  component: AdminSettingsPage,
})
