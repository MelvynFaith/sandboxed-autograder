import { useId, useRef, useState } from 'react'
import { getQuestionImportTemplate, importAssignmentYaml } from '../../api/assignmentYaml.js'
import CopyButton from '../../components/CopyButton.jsx'
import FocusTrapDialog from '../../components/FocusTrapDialog.jsx'
import { downloadBlob } from '../../components/downloadBlob.js'
import { Button } from '../../components/ui/Button.jsx'

const MAX_YAML_SIZE = 1024 * 1024

// Imports the questions of one assignment from a YAML file (schema_version 3). The dialog stays open
// while the import runs and when the server refuses the file, so the message is read next to the file
// that caused it; it closes only through `onImported`.
function QuestionImportDialog({ assignmentId, onDismiss, onImported, returnFocusRef }) {
  const titleId = useId()
  const [file, setFile] = useState(null)
  const [error, setError] = useState('')
  const [isImporting, setIsImporting] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)
  // undefined: not asked for yet; null: loading; otherwise the example's text.
  const [template, setTemplate] = useState(undefined)
  const templateRequest = useRef(null)

  // One request for the example, shared by "Lihat contoh" and "Unduh contoh".
  function loadTemplate() {
    templateRequest.current ??= getQuestionImportTemplate().then(
      (result) => {
        setTemplate(result.text)
        return result
      },
      (loadError) => {
        templateRequest.current = null
        throw loadError
      },
    )
    return templateRequest.current
  }

  async function showTemplate(event) {
    if (!event.currentTarget.open || template !== undefined) return
    setTemplate(null)
    try {
      await loadTemplate()
    } catch (loadError) {
      setTemplate(undefined)
      setError(loadError.message)
    }
  }

  async function downloadTemplate() {
    setError('')
    setIsDownloading(true)
    try {
      const { text, filename } = await loadTemplate()
      downloadBlob(new Blob([text], { type: 'application/yaml;charset=utf-8' }), filename)
    } catch (downloadError) {
      setError(downloadError.message)
    } finally {
      setIsDownloading(false)
    }
  }

  async function submit(event) {
    event.preventDefault()
    if (!file || isImporting) return
    setError('')
    setIsImporting(true)
    try {
      const result = await importAssignmentYaml(assignmentId, await file.text())
      onImported(result)
    } catch (importError) {
      setError(importError.message)
      setIsImporting(false)
    }
  }

  return (
    <FocusTrapDialog
      labelledBy={titleId}
      onDismiss={isImporting ? undefined : onDismiss}
      returnFocusRef={returnFocusRef}
    >
      <form className="space-y-4" onSubmit={submit}>
        <h2 className="text-lg font-semibold" id={titleId}>Impor soal dari YAML</h2>
        <p className="text-sm text-muted">
          Satu berkas boleh memuat banyak soal beserta batas sumber daya dan test case-nya. Soal dengan
          judul yang sama dengan soal di assignment ini diperbarui; judul baru dibuat sebagai soal baru.
          Soal yang tidak ada di berkas tidak diubah. Bila ada satu entri yang salah, tidak ada yang berubah.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button busy={isDownloading} onClick={downloadTemplate}>
            {isDownloading ? 'Mengunduh...' : 'Unduh contoh berkas'}
          </Button>
        </div>
        <details className="rounded-md border border-line bg-inset px-3 py-2 text-sm" onToggle={showTemplate}>
          <summary className="min-h-6 cursor-pointer font-medium">Lihat isi contoh</summary>
          {template === null && <p className="mt-2 text-muted">Memuat contoh...</p>}
          {typeof template === 'string' && (
            <div className="mt-2 space-y-2">
              <div className="flex justify-end">
                <CopyButton label="Salin contoh berkas" text={template} />
              </div>
              <pre className="max-h-72 overflow-auto rounded-md bg-surface p-3 font-mono text-xs" tabIndex={0}>
                {template}
              </pre>
            </div>
          )}
        </details>
        <label className="block">
          <span className="mb-1 block font-medium">Berkas YAML (maksimal 1 MiB)</span>
          <input
            accept=".yaml,.yml,application/yaml,text/yaml"
            className="block w-full min-w-0 rounded-md border border-line-strong p-2 file:mr-3 file:rounded-md file:border-0 file:bg-inset file:px-3 file:py-1 file:font-medium file:text-ink"
            data-dialog-initial-focus
            onChange={(event) => {
              const selected = event.target.files?.[0] ?? null
              setError('')
              if (selected && selected.size > MAX_YAML_SIZE) {
                event.target.value = ''
                setFile(null)
                setError('Berkas YAML maksimal 1 MiB.')
                return
              }
              setFile(selected)
            }}
            type="file"
          />
        </label>
        {file && <p className="text-sm text-muted">Dipilih: {file.name}</p>}
        {error && (
          <p className="whitespace-pre-line text-sm text-danger" role="alert">{error}</p>
        )}
        <div className="flex flex-wrap gap-3">
          <Button busy={isImporting} disabled={!file} type="submit" variant="primary">
            {isImporting ? 'Mengimpor...' : 'Impor'}
          </Button>
          <Button disabled={isImporting} onClick={onDismiss}>Batal</Button>
        </div>
      </form>
    </FocusTrapDialog>
  )
}

export default QuestionImportDialog
