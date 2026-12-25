import type { SVGProps } from 'react'

/** A molar, drawn like lucide's icons (lucide has no tooth): stroke follows the text colour. */
export function ToothIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M7 3.5c-2.5 0-4 2-4 4.5 0 2.2.9 3.6 1.6 5.4.6 1.6.8 3.6 1.2 5.3.3 1.3.8 2.3 1.8 2.3 1.3 0 1.6-1.6 2-3.4.3-1.6.8-3.1 2.4-3.1s2.1 1.5 2.4 3.1c.4 1.8.7 3.4 2 3.4 1 0 1.5-1 1.8-2.3.4-1.7.6-3.7 1.2-5.3.7-1.8 1.6-3.2 1.6-5.4 0-2.5-1.5-4.5-4-4.5-2 0-3 1.2-5 1.2S9 3.5 7 3.5z" />
    </svg>
  )
}
