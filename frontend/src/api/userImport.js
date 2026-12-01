import { apiRequest, throwApiError } from './client.js'

// The accounts an administrator creates from a CSV file. Each new account has a one-time password that
// the server shows once, in this answer only; its owner must replace it at the first login.

const importRoles = new Set(['STUDENT', 'LECTURER'])

function readCreated(entry) {
  if (
    typeof entry?.name !== 'string' ||
    typeof entry?.email !== 'string' ||
    !importRoles.has(entry?.role) ||
    typeof entry?.password !== 'string' ||
    !entry.password
  ) {
    throw new Error('Respons impor akun tidak sesuai format yang diharapkan.')
  }
  return { name: entry.name, email: entry.email, role: entry.role, password: entry.password }
}

function readImportResult(payload) {
  if (
    !Array.isArray(payload?.created) ||
    !Array.isArray(payload?.already_exists) ||
    !payload.already_exists.every((email) => typeof email === 'string') ||
    !Array.isArray(payload?.invalid) ||
    !payload.invalid.every((row) => Number.isInteger(row?.line) && typeof row?.message === 'string')
  ) {
    throw new Error('Respons impor akun tidak sesuai format yang diharapkan.')
  }
  return {
    created: payload.created.map(readCreated),
    alreadyExists: payload.already_exists,
    invalid: payload.invalid,
  }
}

function mockImport(document) {
  const [header, ...lines] = document.split(/\r?\n/).filter((line) => line.trim())
  const columns = header.split(/[,;]/).map((cell) => cell.trim().toLowerCase())
  const created = []
  const invalid = []
  lines.forEach((line, index) => {
    const cells = line.split(/[,;]/).map((cell) => cell.trim())
    const name = cells[columns.indexOf('name')] ?? cells[columns.indexOf('nama')] ?? ''
    const email = cells[columns.indexOf('email')] ?? ''
    if (!name || !email.includes('@')) {
      invalid.push({ line: index + 2, message: 'Email tidak valid.' })
      return
    }
    created.push({ name, email: email.toLowerCase(), role: 'STUDENT', password: `MOCK-${index + 1}ABC-XYZ2` })
  })
  return readImportResult({ created, already_exists: [], invalid })
}

// Sends the text of a CSV file with the columns name and email, and optionally role. Rows that do not
// validate come back in `invalid`; the other rows are created.
export async function importUsersCsv(document) {
  if (typeof document !== 'string' || !document.trim()) {
    throw new Error('Berkas CSV tidak boleh kosong.')
  }
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    return mockImport(document)
  }

  const response = await apiRequest('/admin/users/import', {
    method: 'POST',
    headers: { 'Content-Type': 'text/csv' },
    body: document,
  })
  if (!response.ok) {
    await throwApiError(response, `Gagal mengimpor akun (${response.status}).`)
  }
  return readImportResult(await response.json())
}

// A spreadsheet runs a cell that starts with one of these as a formula, so the file with the passwords
// marks such a cell as text.
const formulaStart = /^[=+\-@\t\r]/

function csvCell(value) {
  const text = formulaStart.test(value) ? `'${value}` : value
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

// The file the administrator hands out: one row per new account with its one-time password. It starts
// with a byte order mark so that a spreadsheet reads the names as UTF-8.
export function credentialsCsv(created) {
  const rows = [['name', 'email', 'role', 'password'], ...created.map((u) => [u.name, u.email, u.role, u.password])]
  return `﻿${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`
}

// The example file for the import form.
export const userImportTemplate = 'name,email,role\r\nContoh Mahasiswa,mahasiswa@example.com,mahasiswa\r\nContoh Dosen,dosen@example.com,dosen\r\n'

// Offers text as a file to save. The object URL is released as soon as the download starts.
export function downloadTextFile(filename, text, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
