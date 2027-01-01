import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import {
  type CalendarBlockInput,
  type CalendarBlockScope,
  type CalendarBlockUpdate,
  createCalendarBlock,
  deleteCalendarBlock,
  listCalendarBlocks,
  updateCalendarBlock,
} from '@/services/calendarBlocks'

/**
 * The blocks one doctor's calendar shows in its visible range (theirs and the whole clinic's), and
 * their create / edit / delete. A failed load just
 * shows no blocks (the appointments stay usable); a failed change shows a toast. Every change
 * reloads the blocks: one edit of a repeating block can change many days.
 */
export function useCalendarBlocks(range: { from: string; to: string } | null, doctorId: string) {
  const { toastError } = useI18n()
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: queryKeys.calendarBlocks.range(range?.from ?? '', range?.to ?? '', doctorId),
    queryFn: ({ signal }) => listCalendarBlocks({ ...range!, doctorId }, signal),
    enabled: range !== null,
    placeholderData: keepPreviousData,
  })
  const onSettled = () => queryClient.invalidateQueries({ queryKey: queryKeys.calendarBlocks.all })

  const create = useMutation({
    mutationFn: createCalendarBlock,
    onError: (error) => toastError(error, 'calendarBlocks.toast.createFailed'),
    onSettled,
  })
  const update = useMutation({
    mutationFn: ({ id, input }: { id: string; input: CalendarBlockUpdate }) =>
      updateCalendarBlock(id, input),
    onError: (error) => toastError(error, 'calendarBlocks.toast.saveFailed'),
    onSettled,
  })
  const remove = useMutation({
    mutationFn: ({
      id,
      target,
    }: {
      id: string
      target: { scope: CalendarBlockScope; date?: string }
    }) => deleteCalendarBlock(id, target),
    onError: (error) => toastError(error, 'calendarBlocks.toast.deleteFailed'),
    onSettled,
  })

  return {
    occurrences: query.data ?? [],
    create: (input: CalendarBlockInput) => create.mutate(input),
    update: (id: string, input: CalendarBlockUpdate) => update.mutate({ id, input }),
    remove: (id: string, target: { scope: CalendarBlockScope; date?: string }) =>
      remove.mutate({ id, target }),
  }
}
