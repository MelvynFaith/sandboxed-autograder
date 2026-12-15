import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import DescriptionField from './DescriptionField.jsx'

function Harness({ initial }) {
  const [value, setValue] = useState(initial)
  return <DescriptionField onChange={(event) => setValue(event.target.value)} value={value} />
}

afterEach(cleanup)

describe('DescriptionField', () => {
  it('previews the statement with the component students see', () => {
    render(<Harness initial={'# Deret\nHitung **jumlah**.'} />)
    const textarea = screen.getByLabelText('Deskripsi')
    expect(screen.getByRole('button', { name: 'Tulis' })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByRole('button', { name: 'Pratinjau' }))
    const preview = screen.getByRole('region', { name: 'Pratinjau deskripsi' })
    expect(within(preview).getByRole('heading', { level: 2, name: 'Deret' })).toBeInTheDocument()
    expect(within(preview).getByText('jumlah').tagName).toBe('STRONG')
    expect(textarea).not.toBeVisible()
    expect(textarea).not.toBeRequired()

    fireEvent.click(screen.getByRole('button', { name: 'Tulis' }))
    expect(screen.queryByRole('region', { name: 'Pratinjau deskripsi' })).not.toBeInTheDocument()
    expect(textarea).toBeVisible()
    expect(textarea).toBeRequired()
  })

  it('names the lines that start with HTML, which students do not see', () => {
    render(<Harness initial={'Soal\n\n<div>rahasia</div>\n\n```\n<b>kode</b>\n```'} />)
    const textarea = screen.getByLabelText('Deskripsi')
    expect(textarea).toHaveAccessibleDescription(/Baris 3 diawali tag HTML/)

    fireEvent.click(screen.getByRole('button', { name: 'Pratinjau' }))
    const preview = screen.getByRole('region', { name: 'Pratinjau deskripsi' })
    expect(within(preview).queryByText(/rahasia/)).not.toBeInTheDocument()
    expect(within(preview).getByText('<b>kode</b>')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Tulis' }))
    fireEvent.change(textarea, { target: { value: 'Soal tanpa HTML' } })
    expect(screen.queryByText(/diawali tag HTML/)).not.toBeInTheDocument()
    expect(textarea).not.toHaveAccessibleDescription(/HTML/)
  })
})
