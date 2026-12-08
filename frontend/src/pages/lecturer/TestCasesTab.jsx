import { useEffect, useRef, useState } from 'react'
import { useLocation, useOutletContext, useSearchParams } from 'react-router-dom'
import {
  createTestCase,
  deleteTestCase,
  exportTestCasesYaml,
  getTestCases,
  importTestCasesYaml,
  updateTestCase,
} from '../../api/testcases.js'
import ConfirmDeleteDialog from '../../components/ConfirmDeleteDialog.jsx'
import FormFeedback from '../../components/FormFeedback.jsx'
import EmptyState from '../../components/ui/EmptyState.jsx'
import { Table, TBody, Td, TFoot, Th, THead, Tr } from '../../components/ui/Table.jsx'
import { testCaseDeleteConsequence } from './deleteTexts.js'
import { useFeedback } from './useFeedback.js'

const matchModes = ['EXACT', 'WHITESPACE_INSENSITIVE']
const matchModeLabels = { EXACT: 'Persis', WHITESPACE_INSENSITIVE: 'Abaikan spasi' }
const MAX_YAML_SIZE = 1024 * 1024
const emptyTestCase = {
  external_id: '',
  input: '',
  expected_output: '',
  weight: '',
  is_hidden: false,
  match_mode: 'WHITESPACE_INSENSITIVE',
}

// The first line of a test case's input or output for the table, with a mark when there is more.
function preview(text) {
  const [first, ...rest] = (text ?? '').split('\n')
  const isCut = first.length > 60 || rest.some((line) => line !== '')
  return isCut ? `${first.slice(0, 60)}…` : first
}

// What an import changed, for the notice under the form: the test cases, and the languages and code rules
// of the question when a schema_version 2 file set them.
function importSummary(result) {
  const parts = [`Impor YAML selesai: ${result.created} dibuat, ${result.updated} diperbarui.`]
  if (result.languagesChanged) parts.push('Bahasa soal diubah.')
  if (result.codeRulesChanged) parts.push('Aturan kode soal diubah.')
  return parts.join(' ')
}

function TestCasesTab() {
  const { questions, onQuestionsChanged } = useOutletContext()
  const location = useLocation()
  const { error, success, revision, setError, setSuccess } = useFeedback(
    location.state?.notice ?? '',
  )
  // Test cases belong to one question; the picker chooses which question this tab works on.
  // The Soal tab links here with `?question=<id>`; without it the first question is chosen.
  const [searchParams] = useSearchParams()
  const requestedQuestion = searchParams.get('question')
  const [questionId, setQuestionId] = useState(
    questions.find((entry) => String(entry.id) === requestedQuestion)?.id ?? questions[0]?.id ?? null,
  )
  const question = questions.find((entry) => entry.id === questionId) ?? questions[0] ?? null
  const [testCases, setTestCases] = useState([])
  const [editingTestCaseId, setEditingTestCaseId] = useState(null)
  const [testCaseForm, setTestCaseForm] = useState(emptyTestCase)
  const [pendingDelete, setPendingDelete] = useState(null)
  const [yamlFile, setYamlFile] = useState(null)
  const [isImportingYaml, setIsImportingYaml] = useState(false)
  const [isExportingYaml, setIsExportingYaml] = useState(false)
  const yamlFileInput = useRef(null)
  const deleteTrigger = useRef(null)
  const formHeading = useRef(null)
  const totalWeight = testCases.reduce((sum, testCase) => sum + testCase.weight, 0)
  const hiddenCount = testCases.filter((testCase) => testCase.hidden).length

  useEffect(() => {
    if (questionId === null) return undefined
    let isCurrent = true
    getTestCases(questionId)
      .then((results) => {
        if (isCurrent) setTestCases(results)
      })
      .catch((loadError) => {
        if (isCurrent) setError(loadError.message)
      })
    return () => {
      isCurrent = false
    }
    // setError only sets state; the test cases are loaded once per question.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questionId])

  function chooseQuestion(event) {
    setQuestionId(event.target.value)
    setTestCases([])
    setEditingTestCaseId(null)
    setTestCaseForm(emptyTestCase)
    setError('')
    setSuccess('')
  }

  async function saveTestCase(event) {
    event.preventDefault()
    setError('')
    setSuccess('')
    const weight = Number(testCaseForm.weight)
    if (!Number.isInteger(weight) || weight <= 0 || weight > 2_147_483_647) {
      setError('Bobot harus berupa bilangan bulat positif.')
      return
    }
    const payload = { ...testCaseForm, external_id: testCaseForm.external_id.trim(), weight }
    try {
      const savedTestCase = editingTestCaseId
        ? await updateTestCase(editingTestCaseId, payload)
        : await createTestCase(questionId, payload)
      setTestCases((current) =>
        current.some((entry) => entry.id === savedTestCase.id)
          ? current.map((entry) => (entry.id === savedTestCase.id ? savedTestCase : entry))
          : [...current, savedTestCase],
      )
      setEditingTestCaseId(null)
      setTestCaseForm(emptyTestCase)
      setSuccess(editingTestCaseId ? 'Test case berhasil diperbarui.' : 'Test case berhasil ditambahkan.')
    } catch (saveError) {
      setError(saveError.message)
    }
  }

  async function exportTestCases() {
    setError('')
    setSuccess('')
    setIsExportingYaml(true)
    try {
      const { blob, filename } = await exportTestCasesYaml(questionId)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 0)
      setSuccess('Test case berhasil diekspor sebagai YAML.')
    } catch (exportError) {
      setError(exportError.message)
    } finally {
      setIsExportingYaml(false)
    }
  }

  async function importTestCases(event) {
    event.preventDefault()
    if (!yamlFile || !question) return

    setError('')
    setSuccess('')
    setIsImportingYaml(true)
    try {
      const result = await importTestCasesYaml(questionId, await yamlFile.text())
      setYamlFile(null)
      if (yamlFileInput.current) {
        yamlFileInput.current.value = ''
      }
      setSuccess(importSummary(result))
      try {
        setTestCases(await getTestCases(questionId))
        // The languages and code rules belong to the question, which the other tabs show too.
        if (result.languagesChanged || result.codeRulesChanged) await onQuestionsChanged?.()
      } catch (refreshError) {
        setError(`YAML berhasil diimpor, tetapi data terbaru gagal dimuat: ${refreshError.message}`)
      }
    } catch (importError) {
      setError(importError.message)
    } finally {
      setIsImportingYaml(false)
    }
  }

  async function confirmDeleteTestCase() {
    if (!pendingDelete) {
      return
    }

    try {
      await deleteTestCase(pendingDelete.id)
      setTestCases((current) => current.filter((entry) => entry.id !== pendingDelete.id))
      setSuccess('Test case berhasil dihapus.')
    } catch (deleteError) {
      setError(deleteError.message)
    } finally {
      setPendingDelete(null)
    }
  }

  function requestDelete(id, externalId, event) {
    deleteTrigger.current = event.currentTarget
    event.currentTarget.focus()
    setPendingDelete({ id, externalId })
  }

  function editTestCase(testCase) {
    setEditingTestCaseId(testCase.id)
    setTestCaseForm({
      external_id: testCase.externalId,
      input: testCase.input,
      expected_output: testCase.expectedOutput,
      weight: String(testCase.weight),
      is_hidden: testCase.hidden,
      match_mode: testCase.matchMode,
    })
    formHeading.current?.focus()
  }

  const tableCell = 'px-4 py-3'

  // The last question can be deleted; test cases belong to a question, so there is nothing to show.
  if (!question) {
    return (
      <p className="rounded-lg border border-line bg-surface p-4 text-muted" role="status">
        Assignment ini belum punya soal, jadi belum ada test case. Tambahkan soal di tab Soal.
      </p>
    )
  }

  return (
    <div className="space-y-6">
      <FormFeedback announcementKey={revision} error={error} success={success} />
      <section aria-labelledby="testcases-title" className="space-y-6">
        {questions.length > 1 && (
          <div>
            <label className="mb-1 block font-medium" htmlFor="testcase-question">Soal</label>
            <select
              className="w-full max-w-md rounded-md border border-line-strong bg-surface p-2"
              id="testcase-question"
              onChange={chooseQuestion}
              value={questionId ?? ''}
            >
              {questions.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  Soal {entry.position}: {entry.title}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold" id="testcases-title">
              Test case — soal {question.position}: {question.title}
            </h2>
            <p className="mt-1 text-sm text-muted">
              {testCases.length} test case, {hiddenCount} tersembunyi. Nilai maksimum{' '}
              {totalWeight}.
            </p>
          </div>
          <button
            className="rounded-md border border-line-strong px-4 py-2 font-medium hover:bg-raised disabled:opacity-60"
            disabled={isExportingYaml}
            onClick={exportTestCases}
            type="button"
          >
            {isExportingYaml ? 'Mengekspor YAML...' : 'Ekspor YAML'}
          </button>
        </div>
        {testCases.length === 0 ? (
          <EmptyState title="Belum ada test case">
            Tambahkan lewat form di bawah atau impor berkas YAML, agar submission dapat dinilai.
          </EmptyState>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-line bg-surface">
            <Table className="w-full border-collapse text-left text-sm">
              <caption className="sr-only">Test case soal ini</caption>
              <THead>
                <Tr className="border-b border-line-strong">
                  <Th className={tableCell}>ID</Th>
                  <Th className={`${tableCell} text-right`}>Bobot</Th>
                  <Th className={tableCell}>Input</Th>
                  <Th className={tableCell}>Keluaran</Th>
                  <Th className={tableCell}>Mode pencocokan</Th>
                  <Th className={tableCell}>Visibilitas</Th>
                  <Th className={tableCell}>Aksi</Th>
                </Tr>
              </THead>
              <TBody className="divide-y divide-line">
                {testCases.map((testCase) => (
                  <Tr
                    className={editingTestCaseId === testCase.id ? 'bg-accent-tint' : undefined}
                    key={testCase.id}
                  >
                    <Th className={`${tableCell} font-mono font-medium`} scope="row">
                      {testCase.externalId}
                    </Th>
                    <Td className={`${tableCell} tabular-nums sm:text-right`} label="Bobot">{testCase.weight}</Td>
                    <Td className={`${tableCell} max-w-48 truncate font-mono text-xs`} label="Input" title={testCase.input}>
                      {preview(testCase.input) || <span className="text-muted">kosong</span>}
                    </Td>
                    <Td className={`${tableCell} max-w-48 truncate font-mono text-xs`} label="Keluaran" title={testCase.expectedOutput}>
                      {preview(testCase.expectedOutput) || <span className="text-muted">kosong</span>}
                    </Td>
                    <Td className={tableCell} label="Mode pencocokan" title={testCase.matchMode}>
                      {matchModeLabels[testCase.matchMode] ?? testCase.matchMode}
                    </Td>
                    <Td className={tableCell} label="Visibilitas">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                          testCase.hidden ? 'bg-inset text-muted' : 'bg-accent-tint text-link'
                        }`}
                      >
                        {testCase.hidden ? 'Tersembunyi' : 'Terlihat'}
                      </span>
                    </Td>
                    <Td className={tableCell}>
                      <div className="flex gap-2">
                        <button
                          aria-label={`Ubah ${testCase.externalId}`}
                          className="rounded-md border border-line-strong px-3 py-1.5 font-medium hover:bg-raised"
                          onClick={() => editTestCase(testCase)}
                          type="button"
                        >
                          Ubah
                        </button>
                        <button
                          aria-label={`Hapus ${testCase.externalId}`}
                          className="rounded-md border border-danger/50 px-3 py-1.5 font-medium text-danger"
                          onClick={(event) => requestDelete(testCase.id, testCase.externalId, event)}
                          type="button"
                        >
                          Hapus
                        </button>
                      </div>
                    </Td>
                  </Tr>
                ))}
              </TBody>
              <TFoot>
                <Tr className="border-t border-line-strong">
                  <Th className={tableCell} scope="row">Total bobot</Th>
                  <Td className={`${tableCell} font-semibold tabular-nums sm:text-right`} label="Bobot">
                    {totalWeight}
                  </Td>
                  <Td className={tableCell} colSpan="5" />
                </Tr>
              </TFoot>
            </Table>
          </div>
        )}
        <p className="rounded-md border border-line bg-inset px-4 py-3 text-sm text-muted">
          Menambah, mengubah, atau menghapus test case membuat nilai submission yang sudah ada pada
          soal ini berstatus usang. Nilai tidak dinilai ulang otomatis: nilai ulang di tab Rekap nilai.
        </p>
        <form className="space-y-4 rounded-lg border border-line bg-surface p-5" onSubmit={saveTestCase}>
          <h3 className="text-lg font-semibold outline-none" ref={formHeading} tabIndex="-1">
            {editingTestCaseId ? 'Ubah test case' : 'Tambah test case'}
          </h3>
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              { name: 'external_id', label: 'ID eksternal (opsional)' },
              { name: 'weight', label: 'Bobot', type: 'number' },
            ].map(({ name, label, type }) => (
              <label className="block" key={name}>
                <span className="mb-1 block font-medium">{label}</span>
                <input
                  className="w-full rounded-md border border-line-strong p-2"
                  min={type === 'number' ? '1' : undefined}
                  name={name}
                  onChange={(event) =>
                    setTestCaseForm((current) => ({ ...current, [name]: event.target.value }))
                  }
                  required={name === 'weight'}
                  step={type === 'number' ? '1' : undefined}
                  type={type ?? 'text'}
                  value={testCaseForm[name]}
                />
              </label>
            ))}
            {[
              { name: 'input', label: 'Input' },
              { name: 'expected_output', label: 'Keluaran yang diharapkan' },
            ].map(({ name, label }) => (
              <label className="block" key={name}>
                <span className="mb-1 block font-medium">{label}</span>
                <textarea
                  className="w-full rounded-md border border-line-strong p-2 font-mono text-sm"
                  name={name}
                  onChange={(event) =>
                    setTestCaseForm((current) => ({ ...current, [name]: event.target.value }))
                  }
                  rows="5"
                  spellCheck="false"
                  value={testCaseForm[name]}
                />
              </label>
            ))}
          </div>
          <div>
            <label className="mb-1 block font-medium" htmlFor="test-case-match-mode">
              Mode pencocokan output
            </label>
            <select
              aria-describedby="match-mode-help"
              className="w-full rounded-md border border-line-strong p-2 sm:w-auto"
              id="test-case-match-mode"
              onChange={(event) =>
                setTestCaseForm((current) => ({ ...current, match_mode: event.target.value }))
              }
              value={testCaseForm.match_mode}
            >
              {matchModes.map((mode) => <option key={mode}>{mode}</option>)}
            </select>
            <p className="mt-1 text-sm text-muted" id="match-mode-help">
              WHITESPACE_INSENSITIVE (bawaan) mengabaikan perbedaan spasi, tab, dan baris baru,
              termasuk baris baru di akhir keluaran print(). EXACT membandingkan keluaran apa
              adanya; bila memilih EXACT, sertakan baris baru di akhir keluaran yang diharapkan.
            </p>
          </div>
          <label className="flex items-center gap-2">
            <input
              checked={testCaseForm.is_hidden}
              onChange={(event) =>
                setTestCaseForm((current) => ({ ...current, is_hidden: event.target.checked }))
              }
              type="checkbox"
            />
            Test case tersembunyi
          </label>
          <div className="flex flex-wrap gap-3">
            <button
              className="rounded-md bg-accent px-4 py-2 font-medium text-white hover:bg-accent-hover"
              type="submit"
            >
              {editingTestCaseId ? 'Simpan test case' : 'Tambah test case'}
            </button>
            {editingTestCaseId && (
              <button
                className="rounded-md border border-line-strong px-4 py-2 hover:bg-raised"
                onClick={() => {
                  setEditingTestCaseId(null)
                  setTestCaseForm(emptyTestCase)
                }}
                type="button"
              >
                Batal ubah
              </button>
            )}
          </div>
        </form>
        <form
          className="space-y-3 rounded-lg border border-line bg-surface p-5"
          onSubmit={importTestCases}
        >
          <h3 className="text-lg font-semibold">Impor test case dari YAML</h3>
          <p className="text-sm text-muted">
            Test case dengan ID eksternal yang sudah ada diperbarui; yang lain ditambahkan.
            Berkas versi 2 yang memuat languages atau code_rules juga mengubah bahasa dan aturan kode
            soal ini; berkas versi 1 tidak menyentuhnya.
          </p>
          <label className="block">
            <span className="mb-1 block font-medium">Berkas YAML (maksimal 1 MiB)</span>
            <input
              accept=".yaml,.yml,application/yaml,text/yaml"
              className="block w-full min-w-0 rounded-md border border-line-strong p-2 file:mr-3 file:rounded-md file:border-0 file:bg-inset file:px-3 file:py-1 file:font-medium file:text-ink"
              onChange={(event) => {
                const selectedFile = event.target.files?.[0] ?? null
                setError('')
                setSuccess('')
                if (selectedFile && selectedFile.size > MAX_YAML_SIZE) {
                  event.target.value = ''
                  setYamlFile(null)
                  setError('Berkas YAML maksimal 1 MiB.')
                  return
                }
                setYamlFile(selectedFile)
              }}
              ref={yamlFileInput}
              type="file"
            />
          </label>
          {yamlFile && <p className="text-sm text-muted">Dipilih: {yamlFile.name}</p>}
          <button
            className="rounded-md bg-accent px-4 py-2 font-medium text-white hover:bg-accent-hover disabled:opacity-60"
            disabled={!yamlFile || isImportingYaml}
            type="submit"
          >
            {isImportingYaml ? 'Mengimpor YAML...' : 'Impor YAML'}
          </button>
        </form>
      </section>
      {pendingDelete && (
        <ConfirmDeleteDialog
          consequence={testCaseDeleteConsequence}
          onConfirm={confirmDeleteTestCase}
          onDismiss={() => setPendingDelete(null)}
          returnFocusRef={deleteTrigger}
          subject={`test case ${pendingDelete.externalId}`}
        />
      )}
    </div>
  )
}

export default TestCasesTab
