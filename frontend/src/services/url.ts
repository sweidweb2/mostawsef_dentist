/** Query string from the defined, non-empty values only. */
export function toQueryString(params: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') query.set(key, String(value))
  }
  return query.toString()
}

/** `/resource/<id>` with the id escaped. */
export const withId = (base: string, id: string) => `${base}/${encodeURIComponent(id)}`
