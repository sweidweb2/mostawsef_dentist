import { type CrudListApi, useCrudList } from '@/hooks/useCrudList'
import { queryKeys } from '@/lib/query'
import {
  createDoctor,
  deleteDoctor,
  type Doctor,
  type DoctorInput,
  listAllDoctors,
  updateDoctor,
} from '@/services/doctors'

const doctorsApi: CrudListApi<Doctor, DoctorInput> = {
  // Every page: a list cut at the API's page size would hide doctors from every picker.
  list: listAllDoctors,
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
