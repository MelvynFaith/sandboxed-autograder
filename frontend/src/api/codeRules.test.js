import { describe, expect, it } from 'vitest'
import {
  describeCodeRules,
  formatNames,
  hasCodeRules,
  maxForbiddenNames,
  parseNames,
  readCodeRules,
  validateCodeRules,
} from './codeRules.js'

describe('readCodeRules', () => {
  it('reads the rules of an answer', () => {
    expect(readCodeRules({ constructs: ['for', 'import'], names: ['sorted'] })).toEqual({
      constructs: ['for', 'import'],
      names: ['sorted'],
    })
  })

  it('treats a missing or malformed field as no rule', () => {
    const none = { constructs: [], names: [] }
    expect(readCodeRules(undefined)).toEqual(none)
    expect(readCodeRules(null)).toEqual(none)
    expect(readCodeRules('for')).toEqual(none)
    expect(readCodeRules({ constructs: 'for', names: 5 })).toEqual(none)
  })

  it('drops constructs it does not know and names that are not text', () => {
    expect(readCodeRules({ constructs: ['for', 'goto', 3], names: ['sum', 4, null] })).toEqual({
      constructs: ['for'],
      names: ['sum'],
    })
  })
})

describe('names field', () => {
  it('splits on commas and spaces, without duplicates or empty names', () => {
    expect(parseNames('sorted, sum  map,,sorted\n eval ')).toEqual(['sorted', 'sum', 'map', 'eval'])
    expect(parseNames('')).toEqual([])
    expect(parseNames(' , ')).toEqual([])
  })

  it('formats names back into one line', () => {
    expect(formatNames(['sorted', 'sum'])).toBe('sorted, sum')
    expect(parseNames(formatNames(['a', 'b']))).toEqual(['a', 'b'])
  })
})

describe('validateCodeRules', () => {
  it('accepts no rule, constructs and identifiers', () => {
    expect(validateCodeRules({ constructs: [], names: [] })).toBeNull()
    expect(validateCodeRules({ constructs: ['for', 'while'], names: ['sorted', '_x', 'Map2'] })).toBeNull()
  })

  it('accepts the limits', () => {
    const names = Array.from({ length: maxForbiddenNames }, (_, i) => `n${i}`)
    names[0] = 'a'.repeat(64)
    expect(validateCodeRules({ constructs: [], names })).toBeNull()
  })

  it.each([
    [{ constructs: ['goto'], names: [] }, 'tidak dikenal'],
    [{ constructs: [], names: ['not valid'] }, '"not valid"'],
    [{ constructs: [], names: ['os.path'] }, '"os.path"'],
    [{ constructs: [], names: ['1x'] }, '"1x"'],
    [{ constructs: [], names: ['a'.repeat(65)] }, 'maksimal 64'],
    [{ constructs: [], names: Array.from({ length: 21 }, (_, i) => `n${i}`) }, 'maksimal 20'],
  ])('rejects %j', (rules, message) => {
    expect(validateCodeRules(rules)).toContain(message)
  })
})

describe('describing the rules', () => {
  it('tells whether there is any rule', () => {
    expect(hasCodeRules({ constructs: [], names: [] })).toBe(false)
    expect(hasCodeRules({ constructs: ['for'], names: [] })).toBe(true)
    expect(hasCodeRules({ constructs: [], names: ['sum'] })).toBe(true)
  })

  it('writes one line per construct, in a fixed order, and one for the names', () => {
    expect(describeCodeRules({ constructs: ['import', 'for'], names: ['sorted', 'sum'] })).toEqual([
      'Perulangan for tidak boleh dipakai.',
      'import tidak boleh dipakai.',
      'Nama ini tidak boleh muncul di kode: sorted, sum.',
    ])
    expect(describeCodeRules({ constructs: [], names: [] })).toEqual([])
  })
})
