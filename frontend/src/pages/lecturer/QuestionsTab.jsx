import { useEffect, useRef, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { exportAssignmentYaml } from '../../api/assignmentYaml.js'
import { hasCodeRules } from '../../api/codeRules.js'
import { deleteQuestion } from '../../api/questions.js'
import { isPythonOnly, languages } from '../../api/languages.js'
import ConfirmDeleteDialog from '../../components/ConfirmDeleteDialog.jsx'
import FocusTrapDialog from '../../components/FocusTrapDialog.jsx'
import FormFeedback from '../../components/FormFeedback.jsx'
import { downloadBlob } from '../../components/downloadBlob.js'
import { CloseIcon } from '../../components/icons.js'
import { Button, IconButton } from '../../components/ui/Button.jsx'
import { Table, TBody, Td, Th, THead, Tr } from '../../components/ui/Table.jsx'
import QuestionForm from './QuestionForm.jsx'
import QuestionImportDialog from './QuestionImportDialog.jsx'
import { questionDeleteConsequence } from './deleteTexts.js'
import { useFeedback } from './useFeedback.js'

// The questions of an assignment, in order. Each one has its own statement, languages, code rules,
// resource limits and test cases; a student submits to one question at a time.
// How many test cases a question has and what it is worth. A question without any cannot be graded,
// which is worth saying in words, in the warning colour.
function TestCaseFigures({ figures }) {
  if (figures.count === 0) {
    return <span className="block text-attention">Belum ada test case</span>
  }
  return (
    <span className="block tabular-nums">
      {figures.count} test, nilai maks {figures.maxScore}
      {figures.hidden > 0 && <span className="block text-xs text-muted">{figures.hidden} tersembunyi</span>}
    </span>
  )
}

// What an import did, for the notice above the table: the questions first, then their test cases.
function importSummary(result) {
  const unchanged = result.questions.filter((entry) => entry.action === 'unchanged').length
  const testCasesCreated = result.questions.reduce((sum, entry) => sum + entry.testCasesCreated, 0)
  const testCasesUpdated = result.questions.reduce((sum, entry) => sum + entry.testCasesUpdated, 0)
  return (
    `Impor YAML selesai: ${result.questionsCreated} soal dibuat, ${result.questionsUpdated} diperbarui` +
    `${unchanged > 0 ? `, ${unchanged} tidak berubah` : ''}. ` +
    `Test case: ${testCasesCreated} dibuat, ${testCasesUpdated} diperbarui.`
  )
}

function QuestionsTab() {
  const { assignment, questions, onQuestionsChanged } = useOutletContext()
  const { error, success, revision, setError, setSuccess } = useFeedback()
  // null, { mode: 'create' } or { mode: 'edit', question }. The form is in a drawer over the table.
  const [editor, setEditor] = useState(null)
  // Whether something was typed in the drawer, and whether Escape asked about throwing it away. Batal is
  // a deliberate choice and closes at once; only Escape and the close button ask.
  const dirty = useRef(false)
  const [confirmingDiscard, setConfirmingDiscard] = useState(false)
  const editorTrigger = useRef(null)
  const addButton = useRef(null)
  const restoreAddFocus = useRef(false)
  const drawerBody = useRef(null)
  const lastField = useRef(null)
  const [pendingDelete, setPendingDelete] = useState(null)
  const deleteTrigger = useRef(null)
  const [isImportOpen, setIsImportOpen] = useState(false)
  const [isExporting, setIsExporting] = useState(false)
  const importTrigger = useRef(null)
  const tableCell = 'px-4 py-3'

  function openEditor(next, event) {
    dirty.current = false
    setConfirmingDiscard(false)
    // The "Ubah" button stays on the page, so focus goes back to it; "Tambah soal" is hidden while the
    // drawer is open, so focus goes to its new copy once the drawer is gone (the effect below).
    editorTrigger.current = next.mode === 'edit' ? event.currentTarget : null
    restoreAddFocus.current = next.mode === 'create'
    setEditor(next)
  }

  function closeEditor() {
    dirty.current = false
    setConfirmingDiscard(false)
    setError('')
    setEditor(null)
  }

  function requestClose() {
    if (dirty.current) {
      // Remember where the user was, so that "Lanjut mengedit" can put them back there.
      if (!confirmingDiscard) {
        const active = document.activeElement
        lastField.current = drawerBody.current?.contains(active) && active.tagName !== 'BUTTON' ? active : null
      }
      setConfirmingDiscard(true)
    } else {
      closeEditor()
    }
  }

  // The question disappears together with the button that was pressed; without this, focus would fall to the
  // page behind the drawer.
  function keepEditing() {
    const target = lastField.current?.isConnected
      ? lastField.current
      : drawerBody.current?.querySelector('[data-dialog-initial-focus]')
    target?.focus()
    setConfirmingDiscard(false)
  }

  useEffect(() => {
    if (editor === null && restoreAddFocus.current) {
      restoreAddFocus.current = false
      addButton.current?.focus()
    }
  }, [editor])

  async function confirmDelete() {
    if (!pendingDelete) return
    try {
      await deleteQuestion(pendingDelete.id)
      setPendingDelete(null)
      setSuccess('Soal berhasil dihapus.')
      await onQuestionsChanged()
    } catch (deleteError) {
      setPendingDelete(null)
      setError(deleteError.message)
    }
  }

  async function exportQuestions() {
    setError('')
    setSuccess('')
    setIsExporting(true)
    try {
      const { blob, filename } = await exportAssignmentYaml(assignment.id)
      downloadBlob(blob, filename)
      setSuccess('Soal berhasil diekspor sebagai YAML.')
    } catch (exportError) {
      setError(exportError.message)
    } finally {
      setIsExporting(false)
    }
  }

  async function handleImported(result) {
    setIsImportOpen(false)
    setSuccess(importSummary(result))
    try {
      await onQuestionsChanged()
    } catch (reloadError) {
      setError(`YAML berhasil diimpor, tetapi data terbaru gagal dimuat: ${reloadError.message}`)
    }
  }

  async function handleSaved(saved, message) {
    dirty.current = false
    setEditor(null)
    setSuccess(message)
    try {
      await onQuestionsChanged()
    } catch (reloadError) {
      setError(reloadError.message)
    }
    return saved
  }

  return (
    <div className="space-y-6">
      <FormFeedback announcementKey={revision} error={editor ? '' : error} success={success} />
      <section aria-labelledby="questions-title" className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold" id="questions-title">Soal</h2>
            <p className="mt-1 text-sm text-muted">
              {questions.length} soal. Nilai assignment adalah jumlah nilai terbaik setiap soal.
              {questions.length === 1 && ' Sebuah assignment selalu punya minimal satu soal; tambahkan soal lain dulu bila ingin mengganti yang ini.'}
            </p>
          </div>
          {editor === null && (
            <div className="flex flex-wrap gap-2">
              <button
                className="rounded-md border border-line-strong px-4 py-2 font-medium hover:bg-raised disabled:opacity-60"
                disabled={isExporting}
                onClick={exportQuestions}
                type="button"
              >
                {isExporting ? 'Mengekspor YAML...' : 'Ekspor YAML'}
              </button>
              <button
                className="rounded-md border border-line-strong px-4 py-2 font-medium hover:bg-raised"
                onClick={(event) => {
                  importTrigger.current = event.currentTarget
                  setError('')
                  setSuccess('')
                  setIsImportOpen(true)
                }}
                type="button"
              >
                Impor soal
              </button>
              <button
                className="rounded-md bg-accent px-4 py-2 font-medium text-white hover:bg-accent-hover"
                onClick={(event) => openEditor({ mode: 'create' }, event)}
                ref={addButton}
                type="button"
              >
                Tambah soal
              </button>
            </div>
          )}
        </div>
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <Table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">Soal assignment {assignment.title}</caption>
            <THead>
              <Tr className="border-b border-line-strong">
                <Th className={tableCell}>Urutan</Th>
                <Th className={tableCell}>Judul</Th>
                <Th className={tableCell}>Bahasa</Th>
                <Th className={tableCell}>Aturan kode</Th>
                <Th className={tableCell}>Test case</Th>
                <Th className={tableCell}>Aksi</Th>
              </Tr>
            </THead>
            <TBody className="divide-y divide-line">
              {questions.map((question) => (
                <Tr
                  className={editor?.mode === 'edit' && editor.question.id === question.id ? 'bg-accent-tint' : undefined}
                  key={question.id}
                >
                  <Th className={`${tableCell} font-medium`} scope="row">{question.position}</Th>
                  <Td className={tableCell} label="Judul">{question.title}</Td>
                  <Td className={tableCell} label="Bahasa">
                    {question.languages.map((name) => languages[name].label).join(', ')}
                  </Td>
                  <Td className={tableCell} label="Aturan kode">
                    {!isPythonOnly(question.languages)
                      ? 'Tidak berlaku'
                      : hasCodeRules(question.codeRules) ? 'Ada' : 'Tidak ada'}
                  </Td>
                  <Td className={tableCell} label="Test case">
                    {question.figures && <TestCaseFigures figures={question.figures} />}
                    <Link
                      aria-label={`Kelola test case soal ${question.position}`}
                      className="inline-flex min-h-9 min-w-11 items-center font-medium text-link hover:underline"
                      to={`../testcases?question=${encodeURIComponent(question.id)}`}
                    >
                      Kelola
                    </Link>
                  </Td>
                  <Td className={tableCell}>
                    <div className="flex gap-2">
                      <button
                        aria-label={`Ubah soal ${question.position}`}
                        className="rounded-md border border-line-strong px-3 py-1.5 font-medium hover:bg-raised"
                        onClick={(event) => openEditor({ mode: 'edit', question }, event)}
                        type="button"
                      >
                        Ubah
                      </button>
                      {questions.length > 1 ? (
                        <button
                          aria-label={`Hapus soal ${question.position}`}
                          className="rounded-md border border-danger/50 px-3 py-1.5 font-medium text-danger"
                          onClick={(event) => {
                            deleteTrigger.current = event.currentTarget
                            event.currentTarget.focus()
                            setPendingDelete({ id: question.id, position: question.position, title: question.title })
                          }}
                          type="button"
                        >
                          Hapus
                        </button>
                      ) : (
                        <span className="self-center text-muted">Soal terakhir</span>
                      )}
                    </div>
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </div>
      </section>
      {editor && (
        <FocusTrapDialog
          labelledBy="question-drawer-title"
          onDismiss={requestClose}
          returnFocusRef={editorTrigger}
          variant="drawer"
        >
          <div
            className="space-y-5"
            onChangeCapture={() => { dirty.current = true }}
            onInputCapture={() => { dirty.current = true }}
            ref={drawerBody}
          >
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-lg font-semibold" id="question-drawer-title">
                {editor.mode === 'edit' ? 'Ubah soal' : 'Tambah soal'}
              </h2>
              <IconButton label="Tutup" onClick={requestClose}>
                <CloseIcon />
              </IconButton>
            </div>
            {confirmingDiscard && (
              <div className="space-y-3 rounded-md border border-attention/40 bg-attention-tint p-4" role="alert">
                <p>Perubahan pada soal ini belum disimpan. Buang perubahan dan tutup?</p>
                <div className="flex flex-wrap gap-2">
                  <Button autoFocus onClick={keepEditing}>Lanjut mengedit</Button>
                  <Button onClick={closeEditor}>Buang perubahan</Button>
                </div>
              </div>
            )}
            <FormFeedback announcementKey={revision} error={error} success="" />
            <QuestionForm
              assignmentId={assignment.id}
              key={editor.mode === 'edit' ? editor.question.id : 'create'}
              onCancel={closeEditor}
              onSaved={handleSaved}
              question={editor.mode === 'edit' ? editor.question : null}
              setError={setError}
              setSuccess={setSuccess}
            />
          </div>
        </FocusTrapDialog>
      )}
      {isImportOpen && (
        <QuestionImportDialog
          assignmentId={assignment.id}
          onDismiss={() => setIsImportOpen(false)}
          onImported={handleImported}
          returnFocusRef={importTrigger}
        />
      )}
      {pendingDelete && (
        <ConfirmDeleteDialog
          consequence={questionDeleteConsequence}
          onConfirm={confirmDelete}
          onDismiss={() => setPendingDelete(null)}
          returnFocusRef={deleteTrigger}
          subject={`soal ${pendingDelete.position}: ${pendingDelete.title}`}
        />
      )}
    </div>
  )
}

export default QuestionsTab
