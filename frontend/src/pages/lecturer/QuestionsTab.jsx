import { useRef, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { hasCodeRules } from '../../api/codeRules.js'
import { deleteQuestion } from '../../api/questions.js'
import { isPythonOnly, languages } from '../../api/languages.js'
import ConfirmDeleteDialog from '../../components/ConfirmDeleteDialog.jsx'
import FormFeedback from '../../components/FormFeedback.jsx'
import { Table, TBody, Td, Th, THead, Tr } from '../../components/ui/Table.jsx'
import QuestionForm from './QuestionForm.jsx'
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

function QuestionsTab() {
  const { assignment, questions, onQuestionsChanged } = useOutletContext()
  const { error, success, revision, setError, setSuccess } = useFeedback()
  // null, { mode: 'create' } or { mode: 'edit', question }.
  const [editor, setEditor] = useState(null)
  const [pendingDelete, setPendingDelete] = useState(null)
  const deleteTrigger = useRef(null)
  const tableCell = 'px-4 py-3'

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

  async function handleSaved(saved, message) {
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
      <FormFeedback announcementKey={revision} error={error} success={success} />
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
            <button
              className="rounded-md bg-accent px-4 py-2 font-medium text-white hover:bg-accent-hover"
              onClick={() => setEditor({ mode: 'create' })}
              type="button"
            >
              Tambah soal
            </button>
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
                      className="inline-flex min-h-9 items-center font-medium text-link hover:underline"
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
                        onClick={() => setEditor({ mode: 'edit', question })}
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
        {editor && (
          <QuestionForm
            assignmentId={assignment.id}
            key={editor.mode === 'edit' ? editor.question.id : 'create'}
            onCancel={() => setEditor(null)}
            onSaved={handleSaved}
            question={editor.mode === 'edit' ? editor.question : null}
            setError={setError}
            setSuccess={setSuccess}
          />
        )}
      </section>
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
