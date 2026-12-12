import { createFileRoute, Outlet, redirect } from "@tanstack/react-router"

import { isPureRestaurant } from "@/components/ui-kit/AppShell"

export const Route = createFileRoute("/_layout/reservations")({
  beforeLoad: ({ context }) => {
    const types = context.session.provider_types || [
      context.session.provider_type || "catering",
    ]
    if (isPureRestaurant(types)) {
      throw redirect({ to: "/orders" })
    }
  },
  component: () => <Outlet />,
})
