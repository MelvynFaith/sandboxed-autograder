import { describe, expect, it } from 'vitest'
import {
  assignmentToForm,
  limitPresets,
  limitsMatchPreset,
  parseWibDateTime,
  presetForm,
  presetKeyFor,
  toWibDateTime,
  validateResourceLimits,
} from './assignmentFields.js'

describe('limit presets', () => {
  it.each(Object.keys(limitPresets))('the %s preset passes the rules a lecturer is held to', (key) => {
    expect(validateResourceLimits(limitPresets[key].values)).toBeNull()
  })

  it('suits Python alone with the Python preset and anything with Node.js with the Node.js one', () => {
    expect(presetKeyFor(['python'])).toBe('python')
    expect(presetKeyFor(['javascript'])).toBe('node')
    expect(presetKeyFor(['typescript'])).toBe('node')
    expect(presetKeyFor(['python', 'javascript'])).toBe('node')
  })

  it('gives Node.js at least the memory and processes the form warns about', () => {
    expect(limitPresets.node.values.memory_mb).toBeGreaterThanOrEqual(128)
    expect(limitPresets.node.values.max_processes).toBeGreaterThanOrEqual(16)
  })

  it('writes a preset as form text and recognises it again, but not an edited one', () => {
    const form = presetForm('python')

    expect(form.memory_mb).toBe('128')
    expect(limitsMatchPreset(form, 'python')).toBe(true)
    expect(limitsMatchPreset(form, 'node')).toBe(false)
    expect(limitsMatchPreset({ ...form, memory_mb: '129' }, 'python')).toBe(false)
  })
})

// Deadlines are WIB (UTC+7) whatever time zone the browser runs in, so these values hold under any TZ.
describe('WIB date fields', () => {
  it('reads a datetime-local value as WIB', () => {
    expect(new Date(parseWibDateTime('2026-10-12T23:59')).toISOString()).toBe('2026-10-12T16:59:00.000Z')
    expect(new Date(parseWibDateTime('2026-10-13T00:30')).toISOString()).toBe('2026-10-12T17:30:00.000Z')
  })

  it('shows an instant as WIB wall-clock time', () => {
    expect(toWibDateTime('2026-10-12T16:59:00.000Z')).toBe('2026-10-12T23:59')
    expect(toWibDateTime('2026-10-12T17:30:00Z')).toBe('2026-10-13T00:30')
    expect(toWibDateTime(null)).toBe('')
  })

  it('round-trips through the form', () => {
    const form = assignmentToForm({
      title: 'T',
      description: 'D',
      deadlineAt: '2026-10-12T16:59:00.000Z',
      lateUntilAt: '2026-10-13T16:59:00.000Z',
    })
    expect(form.deadline_at).toBe('2026-10-12T23:59')
    expect(new Date(parseWibDateTime(form.late_until_at)).toISOString()).toBe('2026-10-13T16:59:00.000Z')
  })

  it('rejects empty or malformed values', () => {
    expect(parseWibDateTime('')).toBeNaN()
    expect(parseWibDateTime(undefined)).toBeNaN()
    expect(parseWibDateTime('12 Oktober 2026')).toBeNaN()
  })
})
