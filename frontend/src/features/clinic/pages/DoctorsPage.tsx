import { useCallback, useMemo, useState } from 'react'
import { cn } from 'cn'
import { ChevronLeft, ChevronRight, Pencil, Phone, Plus, Stethoscope } from 'lucide-react'

import { AsyncState } from '@/components/feedback'
import { PageContainer, PageHeader } from '@/components/layout'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useRemoteData } from '@/hooks/useRemoteData'
import { getDoctorsMonthStats } from '@/services/doctors'

import { DoctorDialog, type DoctorDialogState } from '../doctors/DoctorDialog'
import { DoctorStatsChart } from '../doctors/DoctorStatsChart'
import { daysInMonth, emptyCounts, formatMonth, shiftMonth, toMonthKey } from '../doctors/month'
import { useDoctors } from '../doctors/useDoctors'

/** Clinic · Doctors (public) — manage doctors and see each one's appointments for a month. */
export function DoctorsPage() {
  useDocumentTitle('Doctors')

  const { doctors, isLoading, error, reload, create, update, remove } = useDoctors()
  const [dialog, setDialog] = useState<DoctorDialogState>(null)
  const [month, setMonth] = useState(() => toMonthKey(new Date()))

  const loadStats = useCallback(() => getDoctorsMonthStats(month), [month])
  const stats = useRemoteData(loadStats)

  const countsByDoctor = useMemo(
    () =>
      new Map(stats.status === 'success' ? stats.data.data.map((s) => [s.doctorId, s.counts]) : []),
    [stats],
  )
  const zeros = useMemo(() => emptyCounts(daysInMonth(month)), [month])
  const isCurrentMonth = month === toMonthKey(new Date())

  return (
    <PageContainer>
      <PageHeader
        title="Doctors"
        description="The clinic's doctors and their appointments per day."
        actions={
          <Button onClick={() => setDialog({ mode: 'create' })}>
            <Plus aria-hidden />
            New doctor
          </Button>
        }
      />

      <AsyncState isLoading={isLoading} error={error} onRetry={reload}>
        {doctors.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
              <Stethoscope className="size-8 text-muted-foreground" aria-hidden />
              <p className="text-sm text-muted-foreground">No doctors yet.</p>
              <Button variant="outline" onClick={() => setDialog({ mode: 'create' })}>
                <Plus aria-hidden />
                Add the first doctor
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="flex flex-col gap-6">
            <ul
              aria-label="Doctors"
              className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
            >
              {doctors.map((doctor) => (
                <li key={doctor.id}>
                  <Card size="sm" className="h-full">
                    <CardContent className="flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{doctor.name}</p>
                        {doctor.phone ? (
                          <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                            <Phone className="size-3" aria-hidden />
                            {doctor.phone}
                          </p>
                        ) : null}
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Edit ${doctor.name}`}
                        onClick={() => setDialog({ mode: 'edit', doctor })}
                      >
                        <Pencil aria-hidden />
                      </Button>
                    </CardContent>
                  </Card>
                </li>
              ))}
            </ul>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="icon"
                aria-label="Previous month"
                onClick={() => setMonth((m) => shiftMonth(m, -1))}
              >
                <ChevronLeft aria-hidden />
              </Button>
              <h2 className="min-w-36 text-center font-medium" aria-live="polite">
                {formatMonth(month)}
              </h2>
              <Button
                variant="outline"
                size="icon"
                aria-label="Next month"
                onClick={() => setMonth((m) => shiftMonth(m, 1))}
              >
                <ChevronRight aria-hidden />
              </Button>
              {!isCurrentMonth ? (
                <Button variant="ghost" onClick={() => setMonth(toMonthKey(new Date()))}>
                  This month
                </Button>
              ) : null}
            </div>

            {stats.isError ? (
              <AsyncState error={stats.error} onRetry={stats.refetch}>
                {null}
              </AsyncState>
            ) : (
              <ul
                aria-label="Appointments per doctor"
                aria-busy={stats.isLoading}
                className={cn(
                  'flex flex-col gap-4 transition-opacity',
                  stats.isLoading && 'opacity-50',
                )}
              >
                {doctors.map((doctor) => (
                  <li key={doctor.id}>
                    <Card>
                      <CardHeader>
                        <CardTitle>{doctor.name}</CardTitle>
                      </CardHeader>
                      <CardContent>
                        <DoctorStatsChart
                          month={month}
                          label={doctor.name}
                          counts={countsByDoctor.get(doctor.id) ?? zeros}
                        />
                      </CardContent>
                    </Card>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </AsyncState>

      <DoctorDialog
        state={dialog}
        onClose={() => setDialog(null)}
        onSubmit={(input) =>
          dialog?.mode === 'edit' ? update(dialog.doctor.id, input) : create(input)
        }
        onDelete={remove}
      />
    </PageContainer>
  )
}
