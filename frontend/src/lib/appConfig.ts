/**
 * Public app config from Vite env (`VITE_*`). Never put secrets here — these ship to the browser.
 */
export const APP_NAME: string = import.meta.env.VITE_APP_NAME?.trim() || 'MyApp'

export const APP_ENV: string = import.meta.env.VITE_APP_ENV?.trim() || import.meta.env.MODE
