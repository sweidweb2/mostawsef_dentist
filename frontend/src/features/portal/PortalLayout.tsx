import { LayoutDashboard, type LucideIcon } from 'lucide-react'
import { Navigate, NavLink, Outlet, useMatch } from 'react-router-dom'

import { Separator } from '@/components/ui/separator'
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from '@/components/ui/sidebar'
import { APP_NAME } from '@/lib/appConfig'
import { useAuthStore } from '@/stores/authStore'

import { UserMenu } from './components/UserMenu'

type PortalNavItem = { to: string; label: string; icon: LucideIcon }

const NAV_ITEMS: readonly PortalNavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
]

function PortalNavLink({ to, label, icon: Icon }: PortalNavItem) {
  const isActive = useMatch({ path: to, end: false }) !== null

  return (
    <SidebarMenuItem>
      <SidebarMenuButton isActive={isActive} tooltip={label} render={<NavLink to={to} />}>
        <Icon aria-hidden />
        <span>{label}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

/**
 * Signed-in (super admin) shell — the shadcn sidebar: collapsible app sidebar (Ctrl/⌘+B or the
 * trigger) + an inset page with a top bar (trigger · avatar menu).
 * Route middleware (`requireAuthLoader`) guards entry; this also reacts while mounted —
 * sign-out or an expired session (refresh failed) sends the user back to sign-in.
 */
export function PortalLayout() {
  const isSignedIn = useAuthStore((s) => Boolean(s.user))

  if (!isSignedIn) {
    return <Navigate to="/login" replace />
  }

  return (
    <SidebarProvider>
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" render={<NavLink to="/dashboard" />}>
                <span className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sm font-semibold text-sidebar-primary-foreground">
                  {APP_NAME.charAt(0).toUpperCase()}
                </span>
                <span className="truncate font-semibold">{APP_NAME}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>

        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Portal</SidebarGroupLabel>
            <SidebarGroupContent>
              <nav aria-label="Main">
                <SidebarMenu>
                  {NAV_ITEMS.map((item) => (
                    <PortalNavLink key={item.to} {...item} />
                  ))}
                </SidebarMenu>
              </nav>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarRail />
      </Sidebar>

      <SidebarInset>
        <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-4">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mr-2 h-4" />
          <span className="text-sm font-medium text-muted-foreground">Admin portal</span>
          <div className="ml-auto">
            <UserMenu />
          </div>
        </header>
        <div className="flex-1">
          <Outlet />
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
