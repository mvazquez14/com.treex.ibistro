import { createFileRoute } from "@tanstack/react-router"

import { MenuModifiersPage } from "@/pages/menu-modifiers"

export const Route = createFileRoute("/_layout/menu-modifiers")({
  component: MenuModifiersPage,
})
