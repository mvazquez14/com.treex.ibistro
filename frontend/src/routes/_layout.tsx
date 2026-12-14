import { createFileRoute, Outlet, redirect } from "@tanstack/react-router"
import { useEffect, useState } from "react"

import {
  fetchMembership,
  getSession,
  type MembershipPublic,
  type Session,
} from "@/api"
import { ExpiredSubscriptionDrawer } from "@/components/billing/ExpiredSubscriptionDrawer"
import { AppShell } from "@/components/shell/AppShell"

export const Route = createFileRoute("/_layout")({
  beforeLoad: async ({ location }) => {
    const session = await getSession()
    if (!session.authenticated) {
      window.location.href = "/login"
      throw redirect({ href: "/login" })
    }
    if (session.is_superuser && !session.impersonating) {
      const onAdmin = location.pathname.startsWith("/admin")
      if (!onAdmin) {
        throw redirect({ to: "/admin/tenants" })
      }
      return { session }
    }
    if (session.onboarding_completed === false) {
      throw redirect({ to: "/onboarding" })
    }
    return { session }
  },
  component: function Layout() {
    const { session } = Route.useRouteContext()
    return <LayoutBody session={session} />
  },
})

function LayoutBody({ session }: { session: Session }) {
  const [membership, setMembership] = useState<MembershipPublic | null>(null)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get("billing_sync") !== "1") return
    let cancelled = false
    ;(async () => {
      try {
        const row = await fetchMembership("ibistro")
        if (!cancelled) setMembership(row)
      } catch {
        // Keep claim-based session fields if refresh fails.
      } finally {
        params.delete("billing_sync")
        const next = `${window.location.pathname}${params.toString() ? `?${params}` : ""}${window.location.hash}`
        window.history.replaceState({}, "", next)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <AppShell session={session}>
      <Outlet />
      {!session.is_superuser || session.impersonating ? (
        <ExpiredSubscriptionDrawer
          session={session}
          membershipOverride={membership}
        />
      ) : null}
    </AppShell>
  )
}
