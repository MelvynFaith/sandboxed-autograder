import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import DeadlineTime from './DeadlineTime.jsx'
import KindBadge from './KindBadge.jsx'

afterEach(cleanup)

describe('KindBadge', () => {
  it('says nothing about a graded assignment', () => {
    const { container } = render(<KindBadge assignment={{ kind: 'GRADED' }} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('says a practice assignment is not graded', () => {
    render(<KindBadge assignment={{ kind: 'PRACTICE', maxAttempts: null }} />)
    expect(screen.getByText('Latihan · tidak dinilai')).toBeInTheDocument()
  })

  it('names the attempt limit of a pre-test', () => {
    render(<KindBadge assignment={{ kind: 'PRETEST', maxAttempts: 2 }} />)
    expect(screen.getByText('Pre-test · maks. 2 percobaan, tidak dinilai')).toBeInTheDocument()
  })
})

describe('DeadlineTime', () => {
  const formatter = new Intl.DateTimeFormat('id-ID', { timeZone: 'UTC', dateStyle: 'short' })

  it('shows a time', () => {
    render(<DeadlineTime formatter={formatter} suffix=" WIB" value="2026-12-01T00:00:00Z" />)
    const text = `${formatter.format(new Date('2026-12-01T00:00:00Z'))} WIB`
    expect(screen.getByText(text)).toHaveAttribute('datetime', '2026-12-01T00:00:00Z')
  })

  it('says an assignment without a deadline has none', () => {
    render(<DeadlineTime formatter={formatter} value={null} />)
    expect(screen.getByText('Tanpa deadline')).toBeInTheDocument()
  })
})
