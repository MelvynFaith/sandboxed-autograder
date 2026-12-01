import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { credentialsCsv, downloadTextFile, importUsersCsv, userImportTemplate } from './userImport.js'

beforeEach(() => {
  localStorage.clear()
  vi.stubEnv('VITE_USE_MOCK', 'false')
})

afterEach(() => {
  localStorage.clear()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('importUsersCsv', () => {
  it('posts the file as text/csv and maps the answer', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        created: [{ name: 'Ani', email: 'ani@example.test', role: 'STUDENT', password: 'K7QM-2XWD-9HPT' }],
        already_exists: ['lama@example.test'],
        invalid: [{ line: 4, message: 'Email tidak valid.' }],
      }),
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(importUsersCsv('name,email\nAni,ani@example.test\n')).resolves.toEqual({
      created: [{ name: 'Ani', email: 'ani@example.test', role: 'STUDENT', password: 'K7QM-2XWD-9HPT' }],
      alreadyExists: ['lama@example.test'],
      invalid: [{ line: 4, message: 'Email tidak valid.' }],
    })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/admin/users/import')
    expect(init.method).toBe('POST')
    expect(init.headers.get('Content-Type')).toBe('text/csv')
    expect(init.body).toBe('name,email\nAni,ani@example.test\n')
  })

  it('rejects an empty file, an API error and a malformed answer', async () => {
    await expect(importUsersCsv('  \n')).rejects.toThrow('Berkas CSV tidak boleh kosong.')

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        json: async () => ({ error: { code: 'invalid_csv', message: 'Baris pertama harus memuat kolom name dan email.' } }),
      }),
    )
    await expect(importUsersCsv('nim\n1\n')).rejects.toThrow('kolom name dan email')

    for (const answer of [
      { created: 'many', already_exists: [], invalid: [] },
      { created: [{ name: 'A', email: 'a@x.test', role: 'ADMIN', password: 'X' }], already_exists: [], invalid: [] },
      { created: [{ name: 'A', email: 'a@x.test', role: 'STUDENT', password: '' }], already_exists: [], invalid: [] },
      { created: [], already_exists: [3], invalid: [] },
      { created: [], already_exists: [], invalid: [{ line: 'x', message: 'm' }] },
    ]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => answer }))
      await expect(importUsersCsv('name,email\nA,a@x.test\n')).rejects.toThrow('tidak sesuai format')
    }
  })
})

describe('credentialsCsv', () => {
  it('writes a header and one row per account, with a byte order mark and CRLF', () => {
    const text = credentialsCsv([
      { name: 'Ani', email: 'ani@example.test', role: 'STUDENT', password: 'K7QM-2XWD-9HPT' },
      { name: 'Dewi', email: 'dewi@example.test', role: 'LECTURER', password: 'AAAA-BBBB-CCCC' },
    ])
    expect(text).toBe(
      '﻿name,email,role,password\r\n' +
        'Ani,ani@example.test,STUDENT,K7QM-2XWD-9HPT\r\n' +
        'Dewi,dewi@example.test,LECTURER,AAAA-BBBB-CCCC\r\n',
    )
  })

  it('quotes cells with a comma, a quote or a line break', () => {
    const text = credentialsCsv([{ name: 'Ani, "A."\nB', email: 'a@x.test', role: 'STUDENT', password: 'P' }])
    expect(text).toContain('"Ani, ""A.""\nB",a@x.test')
  })

  it.each(['=1+1', '+SUM(A1)', '-2+3', '@cmd', '\tx'])('marks %j as text so a spreadsheet does not run it', (name) => {
    const row = credentialsCsv([{ name, email: 'a@x.test', role: 'STUDENT', password: 'P' }]).split('\r\n')[1]
    expect(row.startsWith(`'${name}`) || row.startsWith(`"'${name}`)).toBe(true)
  })
})

describe('the import template', () => {
  it('has the columns the server asks for and a role of each kind', () => {
    const [header, ...rows] = userImportTemplate.trim().split('\r\n')
    expect(header).toBe('name,email,role')
    expect(rows.map((row) => row.split(',')[2])).toEqual(['mahasiswa', 'dosen'])
  })
})

describe('downloadTextFile', () => {
  it('saves the text under the name and releases the object URL', async () => {
    const createObjectURL = vi.fn().mockReturnValue('blob:one')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
      expect(this.download).toBe('akun-baru.csv')
      expect(this.href).toBe('blob:one')
    })

    downloadTextFile('akun-baru.csv', 'a,b\r\n')

    expect(click).toHaveBeenCalledTimes(1)
    const blob = createObjectURL.mock.calls[0][0]
    expect(await blob.text()).toBe('a,b\r\n')
    expect(blob.type).toBe('text/csv;charset=utf-8')
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:one')
    expect(document.querySelector('a[download]')).toBeNull()
    click.mockRestore()
  })
})
