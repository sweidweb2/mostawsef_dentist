import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CircleCheck,
  CircleX,
  Download,
  Info,
  LoaderCircle,
  type LucideIcon,
  RefreshCw,
} from 'lucide-react'
import { toast } from 'sonner'

import { formatDateTime } from '@/components/data-table'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { type DesktopUpdateState, type DesktopUpdateStatus, getDesktop } from '@/lib/desktop'
import { queryKeys } from '@/lib/query'

import { InstallUpdateDialog } from './InstallUpdateDialog'

/** While something is moving, follow it closely; otherwise catch the automatic checks. */
const BUSY_POLL_MS = 1_000
const IDLE_POLL_MS = 30_000

const BUSY: ReadonlySet<DesktopUpdateState['kind']> = new Set([
  'checking',
  'downloading',
  'installing',
])

type StateView = { icon: LucideIcon; tone: string; title: string; detail?: string; spin?: boolean }

function describeState(state: DesktopUpdateState): StateView {
  switch (state.kind) {
    case 'unsupported':
      return {
        icon: Info,
        tone: 'text-muted-foreground',
        title: 'Updates work only in the installed app',
        detail: 'This is a development run of the desktop app.',
      }
    case 'idle':
      return {
        icon: Info,
        tone: 'text-muted-foreground',
        title: 'Not checked yet',
        detail: 'The app checks by itself shortly after it starts, then every 4 hours.',
      }
    case 'checking':
      return { icon: LoaderCircle, spin: true, tone: 'text-primary', title: 'Checking…' }
    case 'up-to-date':
      return { icon: CircleCheck, tone: 'text-action-success', title: 'This is the latest version' }
    case 'downloading':
      return {
        icon: Download,
        tone: 'text-primary',
        title: `Downloading version ${state.version}… ${state.percent}%`,
        detail: 'You can keep working. The install button appears when the download is done.',
      }
    case 'ready':
      return {
        icon: Download,
        tone: 'text-primary',
        title: `Version ${state.version} is downloaded and ready to install`,
        detail:
          'Install it now, or leave it: it is installed by itself the next time the app is fully closed.',
      }
    case 'installing':
      return {
        icon: LoaderCircle,
        spin: true,
        tone: 'text-primary',
        title: `Installing version ${state.version}…`,
        detail: 'The app is closing. It opens again by itself when the install is done.',
      }
    case 'error':
      return {
        icon: CircleX,
        tone: 'text-destructive',
        title: 'The last check failed',
        detail: `Check the internet connection and try again. (${state.message})`,
      }
  }
}

/** SUPER portal · Settings · App updates — check GitHub now and install a downloaded version. */
export function AppUpdatesCard() {
  const updates = getDesktop()?.updates ?? null

  return (
    <Card>
      <CardHeader>
        <CardTitle>App updates</CardTitle>
        <CardDescription>
          New versions are published on GitHub. The app looks for them by itself; check now to see
          right away.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {updates ? (
          <AppUpdatesPanel updates={updates} />
        ) : (
          <Alert>
            <Info aria-hidden />
            <AlertTitle>Only in the desktop app</AlertTitle>
            <AlertDescription>
              Updates are checked and installed by the desktop app. Open this page there.
            </AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  )
}

type Updates = NonNullable<NonNullable<ReturnType<typeof getDesktop>>['updates']>

function AppUpdatesPanel({ updates }: { updates: Updates }) {
  const queryClient = useQueryClient()
  const key = queryKeys.appUpdates.status()
  const [confirmVersion, setConfirmVersion] = useState<string | null>(null)

  const status = useQuery({
    queryKey: key,
    queryFn: () => updates.status(),
    refetchInterval: (query) =>
      query.state.data && BUSY.has(query.state.data.state.kind) ? BUSY_POLL_MS : IDLE_POLL_MS,
  })

  const check = useMutation({
    mutationFn: () => updates.check(),
    // Show "Checking…" at once (the answer can take a few seconds).
    onMutate: () =>
      queryClient.setQueryData<DesktopUpdateStatus | null>(key, (old) =>
        old ? { ...old, state: { kind: 'checking' } } : old,
      ),
    onSuccess: (next) => {
      if (next) queryClient.setQueryData(key, next)
      if (next?.state.kind === 'up-to-date') toast.success('This is the latest version')
    },
    onError: () => toast.error('Could not check for updates'),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: key }),
  })

  const install = useMutation({
    mutationFn: () => updates.install(),
    onSuccess: async (started) => {
      setConfirmVersion(null)
      // Not started while the update is still ready: the user chose "Go back" to save a form.
      if (!started && (await updates.status())?.state.kind !== 'ready') {
        toast.error('Nothing to install', { description: 'Check for updates first.' })
      }
      void queryClient.invalidateQueries({ queryKey: key })
    },
    onError: () => toast.error('The install could not start'),
  })

  const data = status.data
  if (!data) {
    return status.isPending ? (
      <p className="text-sm text-muted-foreground">Loading…</p>
    ) : (
      <p className="text-sm text-destructive">The desktop app did not answer. Restart it.</p>
    )
  }

  const { state } = data
  const view = describeState(state)
  const Icon = view.icon
  const canCheck = !BUSY.has(state.kind) && state.kind !== 'ready' && state.kind !== 'unsupported'

  return (
    <div className="flex flex-col gap-5">
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
        <dt className="text-muted-foreground">Installed version</dt>
        <dd className="font-medium" data-testid="current-version">
          {data.currentVersion}
        </dd>
        <dt className="text-muted-foreground">Last check</dt>
        <dd data-testid="last-checked">
          {data.lastCheckedAt
            ? `${formatDateTime(data.lastCheckedAt)} · ${data.lastCheckManual ? 'from this button' : 'automatic'}`
            : 'Not yet'}
        </dd>
      </dl>

      <div role="status" aria-live="polite" className="flex items-start gap-3">
        <Icon
          aria-hidden
          className={`mt-0.5 size-5 shrink-0 ${view.tone} ${view.spin ? 'animate-spin' : ''}`}
        />
        <div className="flex flex-col gap-1">
          <p className="font-medium">{view.title}</p>
          {view.detail ? <p className="text-sm text-muted-foreground">{view.detail}</p> : null}
          {state.kind === 'downloading' ? (
            <div
              className="mt-1 h-2 w-64 max-w-full overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-label="Download"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={state.percent}
            >
              <div
                className="h-full bg-primary transition-all"
                style={{ width: `${state.percent}%` }}
              />
            </div>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          onClick={() => check.mutate()}
          disabled={!canCheck || check.isPending}
        >
          <RefreshCw aria-hidden className={check.isPending ? 'animate-spin' : undefined} />
          Check for updates
        </Button>
        {state.kind === 'ready' ? (
          <Button onClick={() => setConfirmVersion(state.version)}>
            <Download aria-hidden />
            Install version {state.version}
          </Button>
        ) : null}
      </div>

      <InstallUpdateDialog
        version={confirmVersion}
        isPending={install.isPending}
        onClose={() => setConfirmVersion(null)}
        onConfirm={() => install.mutate()}
      />
    </div>
  )
}
