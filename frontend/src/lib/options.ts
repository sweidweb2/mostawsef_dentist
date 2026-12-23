/** `{ KEY: 'Label' }` → select options `[{ value: 'KEY', label: 'Label' }]`, in key order. */
export function optionsOf<K extends string>(labels: Record<K, string>) {
  return (Object.keys(labels) as K[]).map((value) => ({ value, label: labels[value] }))
}
