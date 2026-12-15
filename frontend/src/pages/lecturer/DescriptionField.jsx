import { useState } from 'react'
import AssignmentDescription from '../../components/AssignmentDescription.jsx'
import { htmlLines } from './htmlLines.js'

const code = 'rounded bg-inset px-1 font-mono text-xs text-ink'
const modeButton =
  'rounded-md px-3 py-1 text-sm font-medium aria-pressed:bg-surface aria-pressed:text-ink aria-pressed:shadow-sm text-muted hover:text-ink'

// The problem statement with a Write and a Preview mode. The preview is the component students
// see, so what the lecturer checks is what is shown. Lines that start with HTML are named under
// the field, because AssignmentDescription drops them without a trace.
function DescriptionField({ onChange, value }) {
  const [isPreviewing, setIsPreviewing] = useState(false)
  const dropped = htmlLines(value)

  return (
    <div>
      <div className="mb-1 flex flex-wrap items-end justify-between gap-2">
        <label className="font-medium" htmlFor="assignment-description">
          Deskripsi
        </label>
        <div className="flex gap-1 rounded-lg bg-inset p-1" role="group" aria-label="Tampilan deskripsi">
          <button
            aria-pressed={!isPreviewing}
            className={modeButton}
            onClick={() => setIsPreviewing(false)}
            type="button"
          >
            Tulis
          </button>
          <button
            aria-pressed={isPreviewing}
            className={modeButton}
            onClick={() => setIsPreviewing(true)}
            type="button"
          >
            Pratinjau
          </button>
        </div>
      </div>
      <textarea
        aria-describedby={`description-help${dropped.length ? ' description-html' : ''}`}
        className="w-full rounded-md border border-line-strong p-2 font-mono text-sm"
        hidden={isPreviewing}
        id="assignment-description"
        name="description"
        onChange={onChange}
        required={!isPreviewing}
        rows="10"
        value={value}
      />
      {isPreviewing && (
        <div
          aria-label="Pratinjau deskripsi"
          className="min-h-40 rounded-md border border-line bg-canvas px-4 pb-4"
          role="region"
        >
          <AssignmentDescription text={value} />
        </div>
      )}
      <p className="mt-1 text-sm text-muted" id="description-help">
        Ditulis dalam Markdown: judul dengan <code className={code}>#</code>, daftar dengan{' '}
        <code className={code}>-</code>, kode dengan <code className={code}>`kode`</code> atau blok
        yang diapit <code className={code}>```</code>. Mahasiswa melihatnya seperti di Pratinjau.
      </p>
      {dropped.length > 0 && (
        <p
          className="mt-2 rounded-md border border-attention/40 bg-attention-tint px-3 py-2 text-sm text-ink"
          id="description-html"
        >
          Baris {dropped.join(', ')} diawali tag HTML.
          HTML tidak ditampilkan kepada mahasiswa: baris itu dan teks sesudahnya sampai baris
          kosong berikutnya tidak muncul. Tulis tanpa HTML atau masukkan ke blok kode.
        </p>
      )}
    </div>
  )
}

export default DescriptionField
