import { Outlet } from 'react-router-dom'

import { TopLoader } from '@/components/feedback/top-loader'

/** App root: the navigation progress bar + the matched route. */
export function RootLayout() {
  return (
    <>
      <TopLoader />
      <Outlet />
    </>
  )
}
