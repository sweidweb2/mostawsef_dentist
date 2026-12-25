import type { ToothKind } from '@shared/teeth'

/**
 * Tooth artwork — original vector drawings made for this app (no third-party source).
 * Replace this file with professional artwork without touching the chart's logic: keep one
 * `ToothArt` per kind, drawn as an UPPER tooth seen from the front (roots up, crown down,
 * cervical line around y = 52, incisal/occlusal edge near y = 100), `width` units wide.
 * The chart flips it for the lower arch and mirrors it for the patient's left side.
 */
export type ToothArt = {
  /** Width of the drawing in chart units (the height is always 100). */
  width: number
  /** Root(s), drawn behind the crown. */
  roots: string[]
  /** The crown outline: the clickable, colourable part. */
  crown: string
  /** Detail lines on the crown (cusps, grooves), stroked lightly. */
  details: string[]
  /** A soft highlight on the enamel. */
  highlight: string
}

const centralIncisor: ToothArt = {
  width: 34,
  roots: ['M6 56 C6 38 10 16 15.5 5 Q17 2.5 18.5 5 C24 16 28 38 28 56 Z'],
  crown:
    'M5 52 C3 66 1.5 84 3 94 Q4.5 99 10 99.5 L24 99.5 Q29.5 99 31 94 C32.5 84 31 66 29 52 Q17 48 5 52 Z',
  details: ['M11 97 L11.5 84', 'M23 97 L22.5 84'],
  highlight: 'M9 60 C8 70 8 80 9.5 88 Q12 82 12 70 Q11.5 62 9 60 Z',
}

const lateralIncisor: ToothArt = {
  width: 28,
  roots: ['M5.5 56 C5.5 40 9 20 13 8 Q14 5.5 15 8 C19 20 22.5 40 22.5 56 Z'],
  crown:
    'M4.5 52 C2.5 65 1.5 82 3 92 Q5 98.5 10 98.5 L18.5 98.5 Q23.5 98 25 92 C26.5 82 25.5 65 23.5 52 Q14 48.5 4.5 52 Z',
  details: ['M14 96 L14 86'],
  highlight: 'M8 60 C7 70 7 78 8.5 86 Q10.5 80 10.5 70 Q10 63 8 60 Z',
}

const canine: ToothArt = {
  width: 32,
  roots: ['M6 56 C5.5 36 10 12 15 1.5 Q16 -0.5 17 1.5 C22 12 26.5 36 26 56 Z'],
  crown:
    'M5 52 C2 64 1.5 78 6 88 L14.5 99 Q16 100.5 17.5 99 L26 88 C30.5 78 30 64 27 52 Q16 48 5 52 Z',
  details: ['M16 97 L16 74'],
  highlight: 'M9 60 C7.5 68 8 78 11 85 Q12.5 76 12 68 Q11 62 9 60 Z',
}

const firstPremolar: ToothArt = {
  width: 31,
  roots: [
    'M5.5 57 C5 42 7 24 10 13 Q11.5 9.5 13 13 C14 26 15 42 15.5 57 Z',
    'M15.5 57 C16 42 17 26 18 13 Q19.5 9.5 21 13 C24 24 26 42 25.5 57 Z',
  ],
  crown:
    'M5 53 C1.5 65 1.5 80 5.5 89 Q9 96 15.5 99 Q22 96 25.5 89 C29.5 80 29.5 65 26 53 Q15.5 49.5 5 53 Z',
  details: ['M15.5 97 L15.5 80', 'M8 88 Q11.5 84 15.5 85', 'M23 88 Q19.5 84 15.5 85'],
  highlight: 'M8.5 61 C7 69 7.5 77 10 83 Q11.5 75 11 68 Q10.5 63 8.5 61 Z',
}

const secondPremolar: ToothArt = {
  width: 30,
  roots: ['M5.5 57 C5.5 42 8.5 22 13 10 Q15 6 17 10 C21.5 22 24.5 42 24.5 57 Z'],
  crown:
    'M5 53 C1.5 65 1.5 80 5.5 89 Q9.5 96.5 15 98.5 Q20.5 96.5 24.5 89 C28.5 80 28.5 65 25 53 Q15 49.5 5 53 Z',
  details: ['M15 96 L15 82', 'M8 88 Q11 84.5 15 85.5', 'M22 88 Q19 84.5 15 85.5'],
  highlight: 'M8.5 61 C7 69 7.5 77 10 83 Q11.5 75 11 68 Q10.5 63 8.5 61 Z',
}

const molarCrown =
  'M5 54 C1 65 0.5 81 4 91 Q7 98.5 13 97.5 Q17.5 94 22.5 97.5 Q27.5 94 32.5 97.5 Q38.5 98.5 41.5 91 C45 81 44.5 65 40.5 54 Q23 49.5 5 54 Z'
const molarDetails = ['M13 96 Q14.5 88 22.5 87 Q30.5 88 32 96', 'M22.5 87 L22.5 78']
const molarHighlight = 'M9 62 C7.5 70 8 79 10.5 85 Q12.5 77 12 70 Q11 64 9 62 Z'

const firstMolar: ToothArt = {
  width: 45,
  roots: [
    // Mesiobuccal, distobuccal and (behind, between them) palatal roots.
    'M17 57 C17.5 42 20 24 22.5 10 Q24 6.5 25.5 10 C27.5 24 29 42 29.5 57 Z',
    'M6 58 C3.5 44 4.5 26 8.5 14 Q10.5 10 12.5 14 C14 28 16 44 18 58 Z',
    'M27 58 C29 44 31 28 32.5 14 Q34.5 10 36.5 14 C40.5 26 41.5 44 39 58 Z',
  ],
  crown: molarCrown,
  details: molarDetails,
  highlight: molarHighlight,
}

const secondMolar: ToothArt = {
  ...firstMolar,
  roots: [
    'M17 57 C17.5 44 20 28 22.5 15 Q24 11.5 25.5 15 C27.5 28 29 44 29.5 57 Z',
    'M7 58 C5 46 7 30 11 18 Q13 14 15 18 C16 30 17 44 19 58 Z',
    'M26 58 C28 44 29 30 30 18 Q32 14 34 18 C38 30 40 46 38 58 Z',
  ],
}

const thirdMolar: ToothArt = {
  width: 41,
  roots: [
    // Shorter, often fused roots.
    'M7 58 C5.5 46 8 32 13 22 Q20.5 14 28 22 C33 32 35.5 46 34 58 Z',
  ],
  crown:
    'M5 55 C1.5 66 1 81 4 90 Q7 97.5 12.5 97 Q16.5 94 20.5 97 Q24.5 94 28.5 97 Q34 97.5 37 90 C40 81 39.5 66 36 55 Q20.5 51 5 55 Z',
  details: ['M12.5 96 Q14 89 20.5 88 Q27 89 28.5 96'],
  highlight: molarHighlight,
}

export const TOOTH_ART: Record<ToothKind, ToothArt> = {
  centralIncisor,
  lateralIncisor,
  canine,
  firstPremolar,
  secondPremolar,
  firstMolar,
  secondMolar,
  thirdMolar,
}

/** Primary (baby) teeth: the same shapes, smaller. */
export const PRIMARY_SCALE = 0.74

/** Enamel, root and outline tones (the chart's own palette, readable in light and dark). */
export const TOOTH_TONES = {
  enamelLight: '#fdfaf1',
  enamelDark: '#e8dcc0',
  rootLight: '#e6d2a8',
  rootDark: '#c4a676',
  outline: '#7d6b4f',
  detail: '#b7a27c',
} as const
