/** Largest value the API's `Decimal(12, 2)` price column holds. */
export const MAX_PRICE = 9_999_999_999.99

const usd = (digits: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
const wholeUsd = usd(0)
const centsUsd = usd(2)

/**
 * `25` → `$25`, `30.5` → `$30.50`. A price is a figure, so it reads the same in every language;
 * in Arabic it is an isolated left-to-right run (otherwise it would show as "$US 25").
 */
export function formatPrice(price: number, intl = 'en-US'): string {
  const text = (Number.isInteger(price) ? wholeUsd : centsUsd).format(price)
  return intl.startsWith('en') ? text : `⁦${text}⁩`
}

/** Typed text → price, or null when it is not a plain amount with up to 2 decimals. */
export function parsePrice(text: string): number | null {
  const value = text.trim().replace(/,/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return null
  const price = Number(value)
  return price <= MAX_PRICE ? price : null
}

/**
 * Splits a list into up to `count` consecutive, near-equal columns — read top-to-bottom, then
 * left-to-right, so a sorted list stays in order. Empty columns are dropped.
 */
export function splitIntoColumns<T>(items: readonly T[], count: number): T[][] {
  const size = Math.ceil(items.length / count)
  if (size === 0) return []
  return Array.from({ length: count }, (_, i) => items.slice(i * size, (i + 1) * size)).filter(
    (column) => column.length > 0,
  )
}

/** Case-insensitive name filter (Arabic and Latin names alike). */
export function matchesSearch(name: string, search: string): boolean {
  const needle = search.trim().toLocaleLowerCase()
  return needle === '' || name.toLocaleLowerCase().includes(needle)
}
