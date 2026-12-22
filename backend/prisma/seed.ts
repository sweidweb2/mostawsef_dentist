/**
 * Local/dev seed — the example SUPER (clinic owner) account and the clinic's price list.
 * Passwords are intentional placeholders for local use only — never use in production.
 */
import 'dotenv/config'

import { PrismaPg } from '@prisma/adapter-pg'
import bcrypt from 'bcryptjs'

import { PrismaClient, type Role } from '../src/generated/prisma/client.js'
import { SEED_WORK_CATEGORIES } from './seed-data/work-categories.js'

const BCRYPT_ROUNDS = 12

const SEED_USERS: Array<{
  email: string
  password: string
  role: Role
  firstName: string
  lastName: string
}> = [
  {
    email: 'super@example.com',
    password: 'password',
    role: 'SUPER',
    firstName: 'Super',
    lastName: 'User',
  },
]

/** Dev sample data for the clinic calendar. */
const SEED_DOCTORS = [
  { id: 'seed-doctor-1', name: 'Dr. Rami Khoury', phone: '+961 70 100 001' },
  { id: 'seed-doctor-2', name: 'Dr. Lina Haddad', phone: '+961 70 100 002' },
]

const SEED_PATIENTS = [
  { fileNumber: 'F-0001', fullName: 'Ahmad Saleh', phone: '+961 71 200 001' },
  { fileNumber: 'F-0002', fullName: 'Maya Nassar', phone: '+961 71 200 002' },
  { fileNumber: 'F-0003', fullName: 'Karim Fares', phone: '+961 71 200 003' },
]

async function main() {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) {
    throw new Error('DATABASE_URL is required to seed')
  }

  const adapter = new PrismaPg({ connectionString })
  const prisma = new PrismaClient({ adapter })

  try {
    for (const seed of SEED_USERS) {
      const passwordHash = await bcrypt.hash(seed.password, BCRYPT_ROUNDS)
      const displayName = `${seed.firstName} ${seed.lastName}`

      const user = await prisma.user.upsert({
        where: { email: seed.email },
        create: {
          email: seed.email,
          passwordHash,
          role: seed.role,
          status: 'ACTIVE',
          profile: {
            create: {
              firstName: seed.firstName,
              lastName: seed.lastName,
              displayName,
            },
          },
        },
        update: {
          passwordHash,
          role: seed.role,
          status: 'ACTIVE',
          profile: {
            upsert: {
              create: {
                firstName: seed.firstName,
                lastName: seed.lastName,
                displayName,
              },
              update: {
                firstName: seed.firstName,
                lastName: seed.lastName,
                displayName,
              },
            },
          },
        },
      })

      console.info(`[prisma seed] upserted ${user.role} ${user.email}`)
    }

    // Price list: upsert by unique name so re-seeding refreshes prices without duplicates.
    await prisma.$transaction(
      SEED_WORK_CATEGORIES.map(({ name, price }) =>
        prisma.workCategory.upsert({
          where: { name },
          create: { name, price },
          update: { price },
        }),
      ),
    )
    console.info(`[prisma seed] upserted ${SEED_WORK_CATEGORIES.length} work categories`)

    // Sample doctors (fixed ids) and patients (unique file number) so the appointment form has
    // something to pick in development.
    await prisma.$transaction(
      SEED_DOCTORS.map(({ id, name, phone }) =>
        prisma.doctor.upsert({
          where: { id },
          create: { id, name, phone },
          update: { name, phone },
        }),
      ),
    )
    await prisma.$transaction(
      SEED_PATIENTS.map(({ fileNumber, fullName, phone }) =>
        prisma.patient.upsert({
          where: { fileNumber },
          create: { fileNumber, fullName, phone },
          update: { fullName, phone },
        }),
      ),
    )
    console.info(
      `[prisma seed] upserted ${SEED_DOCTORS.length} doctors, ${SEED_PATIENTS.length} patients`,
    )
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
