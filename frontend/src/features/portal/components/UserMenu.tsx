import { useState } from 'react'
import { KeyRound, LogOut } from 'lucide-react'
import { useNavigate } from 'react-router-dom'

import { InlineSpinner } from '@/components/feedback/async-state'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { toastApiError } from '@/services/toast'
import { useAuthStore } from '@/stores/authStore'

import { userInitials } from '../userInitials'

/**
 * Avatar (top right) → dropdown with Sign out. While signing out, a blocking overlay with
 * a spinner stays up until the server has revoked the session and local state is cleared;
 * the portal layout then redirects to sign-in.
 */
export function UserMenu() {
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)
  const navigate = useNavigate()
  const [isSigningOut, setIsSigningOut] = useState(false)

  async function onSignOut() {
    setIsSigningOut(true)
    try {
      await logout()
    } catch (error) {
      // The local session is cleared either way (see authStore.logout).
      toastApiError(error, 'Signed out locally, but the server could not be reached')
    } finally {
      setIsSigningOut(false)
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label="Account menu"
          disabled={isSigningOut}
          className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <Avatar>
            <AvatarFallback>{userInitials(user)}</AvatarFallback>
          </Avatar>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-40">
          <DropdownMenuItem onClick={() => navigate('/account/password')}>
            <KeyRound />
            Change password
          </DropdownMenuItem>
          <DropdownMenuItem disabled={isSigningOut} onClick={() => void onSignOut()}>
            <LogOut />
            Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {isSigningOut ? (
        <div
          className="fixed inset-0 z-[90] grid place-items-center bg-background/70 backdrop-blur-sm"
          aria-live="polite"
        >
          <InlineSpinner label="Signing out…" />
        </div>
      ) : null}
    </>
  )
}
