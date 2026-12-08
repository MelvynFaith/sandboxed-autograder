import { useRef, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { hasCodeRules } from '../../api/codeRules.js'
import { deleteQuestion } from '../../api/questions.js'
import { isPythonOnly, languages } from '../../api/languages.js'
import ConfirmDeleteDialog from '../../components/ConfirmDeleteDialog.jsx'
import FormFeedback from '../../components/FormFeedback.jsx'
import QuestionForm from './QuestionForm.jsx'
import { questionDeleteConsequence } from './deleteTexts.js'
import { useFeedback } from './useFeedback.js'

// The questions of an assignment, in order. Each one has its own statement, languages, code rules,
// resource limits and test cases; a student submits to one question at a time.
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
          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">Soal assignment {assignment.title}</caption>
            <thead>
              <tr className="border-b border-line-strong">
                <th className={tableCell} scope="col">Urutan</th>
                <th className={tableCell} scope="col">Judul</th>
                <th className={tableCell} scope="col">Bahasa</th>
                <th className={tableCell} scope="col">Aturan kode</th>
                <th className={tableCell} scope="col">Test case</th>
                <th className={tableCell} scope="col">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {questions.map((question) => (
                <tr
                  className={editor?.mode === 'edit' && editor.question.id === question.id ? 'bg-accent-tint' : undefined}
                  key={question.id}
                >
                  <th className={`${tableCell} font-medium`} scope="row">{question.position}</th>
                  <td className={tableCell}>{question.title}</td>
                  <td className={tableCell}>
                    {question.languages.map((name) => languages[name].label).join(', ')}
                  </td>
                  <td className={tableCell}>
                    {!isPythonOnly(question.languages)
                      ? 'Tidak berlaku'
                      : hasCodeRules(question.codeRules) ? 'Ada' : 'Tidak ada'}
                  </td>
                  <td className={tableCell}>
                    <Link
                      aria-label={`Test case soal ${question.position}`}
                      className="inline-flex min-h-9 items-center font-medium text-link hover:underline"
                      to={`../testcases?question=${encodeURIComponent(question.id)}`}
                    >
                      Kelola
                    </Link>
                  </td>
                  <td className={tableCell}>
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
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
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
