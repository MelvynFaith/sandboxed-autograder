import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import SubmissionReport from './SubmissionReport.jsx'

afterEach(cleanup)

function reportWith(verdict) {
  return {
    status: 'COMPLETED',
    totalScore: 0,
    maxScore: 1,
    results: [
      {
        testCaseId: 'tc_01',
        externalId: 'tc_01',
        verdict,
        score: 0,
        executionTimeMs: 0,
        memoryKb: 0,
        hidden: false,
        errorMessage: 'Baris 1: contoh',
        input: '3\n',
        expectedOutput: '9\n',
        actualOutput: '',
        truncated: false,
      },
    ],
  }
}

describe('SubmissionReport', () => {
  it.each(['RULE_VIOLATION', 'COMPILE_ERROR'])(
    'shows no time or memory for %s, because the program never ran',
    (verdict) => {
      render(<SubmissionReport report={reportWith(verdict)} />)

      expect(screen.getByText('Skor')).toBeInTheDocument()
      expect(screen.queryByText('Waktu eksekusi')).not.toBeInTheDocument()
      expect(screen.queryByText('Penggunaan memori')).not.toBeInTheDocument()
    },
  )

  it('shows time and memory for a program that ran', () => {
    render(<SubmissionReport report={reportWith('FAILED')} />)

    expect(screen.getByText('Waktu eksekusi')).toBeInTheDocument()
    expect(screen.getByText('Penggunaan memori')).toBeInTheDocument()
  })
})
