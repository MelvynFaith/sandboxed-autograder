import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { passedText, verdictLabel, verdictLabels, verdictMarks, verdictStyles } from './status.js'
import { LiveStrip, ResultStrip } from './TestStrip.jsx'

afterEach(cleanup)

describe('status maps', () => {
  it('has a label, a style and a mark for every verdict', () => {
    const verdicts = Object.keys(verdictStyles)

    expect(Object.keys(verdictLabels).sort()).toEqual([...verdicts].sort())
    expect(Object.keys(verdictMarks).sort()).toEqual([...verdicts].sort())
  })

  it('falls back to the enum for a verdict it does not know', () => {
    expect(verdictLabel('PASSED')).toBe('Lulus')
    expect(verdictLabel('NEW_VERDICT')).toBe('NEW_VERDICT')
  })

  it('counts the passed tests', () => {
    expect(passedText([{ verdict: 'PASSED' }, { verdict: 'FAILED' }, { verdict: 'PASSED' }])).toBe(
      '2 dari 3 test lulus',
    )
  })
})

describe('ResultStrip', () => {
  it('has one cell per test with the verdict as text, and marks a hidden test', () => {
    render(
      <ResultStrip
        results={[
          { testCaseId: 1, verdict: 'PASSED', hidden: false },
          { testCaseId: null, verdict: 'TIMEOUT', hidden: true },
          { testCaseId: 3, verdict: 'SECURITY_VIOLATION', hidden: false },
        ]}
      />,
    )

    const cells = within(screen.getByRole('list', { name: 'Hasil per test case' })).getAllByRole('listitem')
    expect(cells).toHaveLength(3)
    expect(cells[0]).toHaveTextContent('Test 1: Lulus')
    expect(cells[1]).toHaveTextContent('Test 2: Waktu habis (tersembunyi)')
    expect(cells[1]).toHaveClass('border-dashed')
    expect(cells[0]).not.toHaveClass('border-dashed')
    expect(cells[2]).toHaveTextContent('Test 3: Pelanggaran keamanan')
  })

  it('draws nothing without results and still draws a verdict it does not know', () => {
    const { container, rerender } = render(<ResultStrip results={[]} />)
    expect(container).toBeEmptyDOMElement()

    rerender(<ResultStrip results={[{ testCaseId: 1, verdict: 'NEW_VERDICT', hidden: false }]} />)
    expect(screen.getByText('Test 1: NEW_VERDICT')).toBeInTheDocument()
  })
})

describe('LiveStrip', () => {
  it('reports the progress as a progress bar and fills the finished cells', () => {
    const { container } = render(<LiveStrip current={2} running total={5} />)

    const bar = screen.getByRole('progressbar', { name: 'Progress pengujian' })
    expect(bar).toHaveAttribute('aria-valuenow', '2')
    expect(bar).toHaveAttribute('aria-valuemax', '5')
    const cells = container.querySelectorAll('[role="progressbar"] > span')
    expect(cells).toHaveLength(5)
    expect(cells[0]).toHaveClass('bg-accent-tint')
    expect(cells[1]).toHaveClass('bg-accent-tint')
    expect(cells[2]).toHaveClass('motion-safe:animate-pulse')
    expect(cells[3]).not.toHaveClass('motion-safe:animate-pulse')
  })

  it('does not pulse a cell when nothing is running', () => {
    const { container } = render(<LiveStrip current={2} running={false} total={5} />)

    expect(container.querySelector('[class*="animate-pulse"]')).toBeNull()
  })
})
