import { describe, expect, it } from 'vitest'
import { normalize, rankEntries, scoreEntry, tokenize } from './matching.js'

const entries = [
  { id: 'a', label: 'Dasar Algoritma', hint: 'CS101' },
  { id: 'b', label: 'Struktur Data', hint: 'CS102', keywords: 'pohon graf' },
  { id: 'c', label: 'Rekap Struktur Data' },
]

describe('palette matching', () => {
  it('ignores case and accents', () => {
    expect(normalize('PemrogramÁn')).toBe('pemrogramán'.normalize('NFD').replace(/\p{M}/gu, ''))
    expect(tokenize('  Struktur   DATA ')).toEqual(['struktur', 'data'])
  })

  it('keeps everything while nothing is typed', () => {
    expect(rankEntries(entries, '')).toBe(entries)
    expect(rankEntries(entries, '   ')).toBe(entries)
  })

  it('needs every word to be found', () => {
    expect(rankEntries(entries, 'struktur algoritma')).toEqual([])
    expect(rankEntries(entries, 'data struktur').map((entry) => entry.id)).toEqual(['b', 'c'])
  })

  it('puts a start of the label before a start of a word before the rest', () => {
    const ranked = rankEntries(entries, 'data').map((entry) => entry.id)
    // "Struktur Data" has it at the start of a word, "Rekap Struktur Data" too; the hint-only
    // match of another entry would come last.
    expect(ranked).toEqual(['b', 'c'])
    expect(rankEntries(entries, 'das')[0].id).toBe('a')
    expect(scoreEntry(entries[0], ['das'])).toBe(0)
    expect(scoreEntry(entries[0], ['goritma'])).toBe(2)
    expect(scoreEntry(entries[0], ['cs101'])).toBe(3)
  })

  it('finds an entry by its keywords and keeps the order of equal scores', () => {
    expect(rankEntries(entries, 'pohon').map((entry) => entry.id)).toEqual(['b'])
    expect(rankEntries(entries, 'struktur').map((entry) => entry.id)).toEqual(['b', 'c'])
  })
})
