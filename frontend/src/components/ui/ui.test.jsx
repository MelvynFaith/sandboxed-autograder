import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Button, ButtonLink, IconButton } from './Button.jsx'
import EmptyState from './EmptyState.jsx'
import PageHeader from './PageHeader.jsx'
import Panel from './Panel.jsx'
import { PageSkeleton, Skeleton } from './Skeleton.jsx'
import { Table, TBody, Td, TFoot, Th, THead, Tr } from './Table.jsx'
import { cx } from './cx.js'

afterEach(cleanup)

describe('cx', () => {
  it('joins the names that are set', () => {
    expect(cx('a', false, null, undefined, 'b')).toBe('a b')
  })
})

describe('Button', () => {
  it('is a button that does not submit a form unless asked to', () => {
    const onSubmit = vi.fn((event) => event.preventDefault())
    render(
      <form onSubmit={onSubmit}>
        <Button>Batal</Button>
        <Button type="submit" variant="primary">Simpan</Button>
      </form>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }))
    expect(onSubmit).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Simpan' }))
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('is disabled and says it is busy while an action runs', () => {
    const onClick = vi.fn()
    render(<Button busy onClick={onClick}>Simpan</Button>)
    const button = screen.getByRole('button', { name: 'Simpan' })
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
    fireEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('has no busy attribute when idle', () => {
    render(<Button>Simpan</Button>)
    expect(screen.getByRole('button')).not.toHaveAttribute('aria-busy')
  })

  it('uses the theme colours of its variant, never a raw colour', () => {
    render(
      <>
        <Button variant="primary">P</Button>
        <Button variant="danger">D</Button>
        <Button variant="ghost">G</Button>
      </>,
    )
    expect(screen.getByText('P').className).toContain('bg-primary')
    expect(screen.getByText('D').className).toContain('bg-danger-solid')
    expect(screen.getByText('G').className).toContain('text-muted')
  })
})

describe('ButtonLink', () => {
  it('is a link to the address', () => {
    render(
      <MemoryRouter>
        <ButtonLink to="/lecturer/assignments/new" variant="primary">Assignment baru</ButtonLink>
      </MemoryRouter>,
    )
    expect(screen.getByRole('link', { name: 'Assignment baru' })).toHaveAttribute(
      'href',
      '/lecturer/assignments/new',
    )
  })
})

describe('IconButton', () => {
  it('is named by its label and shows it as a tooltip', () => {
    render(<IconButton label="Tutup menu"><svg aria-hidden="true" /></IconButton>)
    const button = screen.getByRole('button', { name: 'Tutup menu' })
    expect(button).toHaveAttribute('title', 'Tutup menu')
  })
})

describe('Panel', () => {
  it('is a flat bordered section on the sheet', () => {
    render(<Panel aria-label="Ringkasan">isi</Panel>)
    const panel = screen.getByRole('region', { name: 'Ringkasan' })
    expect(panel.className).toContain('border-line')
    expect(panel.className).not.toContain('shadow')
  })

  it('can be another element', () => {
    render(<Panel as="div" data-testid="p">isi</Panel>)
    expect(screen.getByTestId('p').tagName).toBe('DIV')
  })
})

describe('EmptyState', () => {
  it('says why it is empty and offers the action', () => {
    render(
      <EmptyState action={<button type="button">Tambah soal</button>} title="Belum ada soal">
        Tambahkan soal agar mahasiswa bisa mengumpulkan kode.
      </EmptyState>,
    )
    expect(screen.getByText('Belum ada soal')).toBeInTheDocument()
    expect(screen.getByText(/Tambahkan soal agar/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tambah soal' })).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('needs nothing but a title', () => {
    render(<EmptyState title="Kosong" />)
    expect(screen.getByText('Kosong')).toBeInTheDocument()
  })
})

describe('Skeleton', () => {
  it('is hidden from assistive technology', () => {
    const { container } = render(<Skeleton className="h-4" />)
    expect(container.firstChild).toHaveAttribute('aria-hidden', 'true')
  })

  it('announces a loading page once', () => {
    render(<PageSkeleton rows={2} />)
    expect(screen.getByRole('status')).toHaveTextContent('Memuat halaman')
  })
})

describe('PageHeader', () => {
  it('has one h1, the trail with the current page last, and the actions', () => {
    render(
      <MemoryRouter>
        <PageHeader
          actions={<button type="button">Simpan</button>}
          title="Soal"
          trail={[{ label: 'Kelola Assignment', to: '/lecturer/assignments' }, { label: 'Fibonacci' }]}
        />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { level: 1, name: 'Soal' })).toBeInTheDocument()
    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' })
    expect(within(trail).getByRole('link', { name: 'Kelola Assignment' })).toHaveAttribute(
      'href',
      '/lecturer/assignments',
    )
    expect(within(trail).getByText('Fibonacci')).toHaveAttribute('aria-current', 'page')
    expect(within(trail).queryByRole('link', { name: 'Fibonacci' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Simpan' })).toBeInTheDocument()
  })

  it('has no breadcrumb without a trail', () => {
    render(<PageHeader title="Profil" />)
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
  })
})

describe('Table', () => {
  it('keeps the roles of a table and names each cell after its column', () => {
    render(
      <Table>
        <caption>Contoh</caption>
        <THead>
          <Tr>
            <Th>Nama</Th>
            <Th>Nilai</Th>
          </Tr>
        </THead>
        <TBody>
          <Tr>
            <Th scope="row">Ayu</Th>
            <Td label="Nilai">90</Td>
          </Tr>
        </TBody>
        <TFoot>
          <Tr>
            <Th scope="row">Total</Th>
            <Td label="Nilai">90</Td>
          </Tr>
        </TFoot>
      </Table>,
    )

    expect(screen.getByRole('table', { name: 'Contoh' })).toHaveClass('reflow')
    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Nama', 'Nilai'])
    expect(screen.getAllByRole('rowheader').map((header) => header.textContent)).toEqual(['Ayu', 'Total'])
    expect(screen.getAllByRole('cell').map((cell) => cell.getAttribute('data-label'))).toEqual(['Nilai', 'Nilai'])
    expect(screen.getAllByRole('row')).toHaveLength(3)
  })
})
