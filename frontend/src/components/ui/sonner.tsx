import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from 'lucide-react'
import { Toaster as Sonner, type ToasterProps } from 'sonner'

import { LOCALES } from '@/i18n'
import { themeScheme } from '@/lib/theme'
import { useLocaleStore } from '@/stores/localeStore'
import { useThemeStore } from '@/stores/themeStore'

const Toaster = ({ ...props }: ToasterProps) => {
  const scheme = themeScheme(useThemeStore((s) => s.theme))
  // Mounted outside the routes: follow the language on screen (Arabic in the clinic → RTL).
  const dir = LOCALES[useLocaleStore((s) => s.activeLocale)].dir

  return (
    <Sonner
      theme={scheme}
      className="toaster group"
      dir={dir}
      // The toast corner sits at the reading end: bottom-right in LTR, bottom-left in RTL.
      position={dir === 'rtl' ? 'bottom-left' : 'bottom-right'}
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
          '--border-radius': 'var(--radius)',
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: 'cn-toast',
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
