/**
 * Up to two letters from a person's name: the first letter of the first two words ("Lina
 * Haddad" → "LH", "أحمد سالم" → "أس"), or one letter for a one-word name.
 */
export function nameInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  // `[...word]` keeps a letter made of two UTF-16 units whole.
  const letters = words.slice(0, 2).map((word) => [...word][0] ?? '')
  return letters.join('').toLocaleUpperCase() || '?'
}
