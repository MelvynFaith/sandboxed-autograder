import { describe, expect, it } from 'vitest'
import { dateFormatter, formatScore, longDateFormatter } from './format.js'
import * as grading from './gradingLabels.js'
import * as submission from './submissionLabels.js'

describe('format', () => {
  it('writes a time in WIB, short in lists and long in heads', () => {
    // 16:59 UTC on 12 October is 23:59 in Jakarta.
    const when = new Date('2026-10-12T16:59:00Z')
    expect(dateFormatter.format(when)).toMatch(/12 Okt 2026.*23\.59/)
    expect(longDateFormatter.format(when)).toMatch(/12 Oktober 2026.*23\.59/)
  })

  it('writes a score once there is one', () => {
    expect(formatScore(null, 100)).toBe('Belum dinilai')
    expect(formatScore(85, 100)).toBe('85 / 100')
    expect(formatScore(85, null)).toBe('85')
  })

  it('is what the label modules hand out, so there is one way to write each', () => {
    expect(grading.dateFormatter).toBe(dateFormatter)
    expect(grading.formatScore).toBe(formatScore)
    expect(submission.dateFormatter).toBe(longDateFormatter)
    expect(submission.formatScore).toBe(formatScore)
  })
})
