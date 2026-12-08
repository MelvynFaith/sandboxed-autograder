export const PAGE_SIZE = 50

export const roleLabels = {
  STUDENT: 'Mahasiswa',
  LECTURER: 'Dosen',
  ADMIN: 'Admin',
}

export const dateTimeFormatter = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'long',
  timeStyle: 'medium',
  timeZone: 'Asia/Jakarta',
})

export const fieldClass = 'min-h-9 rounded-md border border-line-strong bg-surface px-3 text-sm'
