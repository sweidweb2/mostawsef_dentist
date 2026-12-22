import { type CrudListApi, useCrudList } from '@/hooks/useCrudList'
import { queryKeys } from '@/lib/query'
import {
  createDoctor,
  deleteDoctor,
  type Doctor,
  type DoctorInput,
  listDoctors,
  updateDoctor,
} from '@/services/doctors'

export const doctorsApi: CrudListApi<Doctor, DoctorInput> = {
  list: (signal) => listDoctors(undefined, undefined, signal).then((page) => page.data),
  create: createDoctor,
  update: updateDoctor,
  remove: deleteDoctor,
}

/** Doctors list + CRUD, shared through the query cache by every screen that lists doctors. */
export function useDoctors() {
  const { items, ...rest } = useCrudList(
    queryKeys.doctors.all,
    queryKeys.doctors.list(),
    doctorsApi,
  )
  return { doctors: items, ...rest }
}
