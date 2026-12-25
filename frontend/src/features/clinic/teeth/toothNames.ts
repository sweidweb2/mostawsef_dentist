import { isPrimaryTooth, isRightTooth, isUpperTooth, sortTeeth, toothKind } from '@shared/teeth'

import type { Translate } from '@/i18n'

/** "Upper right first molar" (the patient's sides), in the clinic's language. */
export function toothName(code: string, t: Translate): string {
  return t(isPrimaryTooth(code) ? 'teeth.namePrimary' : 'teeth.name', {
    arch: isUpperTooth(code) ? t('teeth.upper') : t('teeth.lower'),
    side: isRightTooth(code) ? t('teeth.right') : t('teeth.left'),
    kind: t(`teeth.kinds.${toothKind(code)}`),
  })
}

/** "16, 26": codes in FDI order, as one LTR-safe line. */
export const teethList = (codes: readonly string[]) => sortTeeth(codes).join(', ')
