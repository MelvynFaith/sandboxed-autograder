import { useEffect, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { getQuestionResourceLimit } from '../../api/questions.js'
import { getTestCases } from '../../api/testcases.js'
import AssignmentDescription from '../../components/AssignmentDescription.jsx'
import CopyButton from '../../components/CopyButton.jsx'
import { describeCodeRules, hasCodeRules } from '../../api/codeRules.js'
import { languagesOf } from '../../api/languages.js'
import { useMediaQuery, WIDE } from '../../hooks/useMediaQuery.js'
import { describeLimits } from './assignmentInfo.js'

const matchModeNotes = {
  EXACT: 'Keluaran dibandingkan persis, termasuk spasi dan baris baru.',
  WHITESPACE_INSENSITIVE: 'Perbedaan spasi dan baris baru diabaikan saat membandingkan.',
}

function ExampleBox({ label, text, copyLabel }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-2 border-b border-line bg-inset px-3 py-1.5">
        <h4 className="text-sm font-semibold">{label}</h4>
        <CopyButton label={copyLabel} text={text} />
      </div>
      <pre className="max-h-64 overflow-auto bg-surface p-3 text-sm">
        {text === '' ? <span className="italic text-muted">(kosong)</span> : text}
      </pre>
    </div>
  )
}

// One question of the problem: its limits, language, code rules and statement, then every test case
// the lecturer left visible, as examples (FR-03: hidden ones are never sent to a student).
function QuestionPanel({ question, windowState, showSubmitLink }) {
  const [limits, setLimits] = useState(null)
  const [examples, setExamples] = useState(null)
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    let isCurrent = true
    Promise.all([getQuestionResourceLimit(question.id), getTestCases(question.id)])
      .then(([limitValues, testCases]) => {
        if (isCurrent) {
          setLimits(limitValues)
          setExamples(testCases.filter((testCase) => !testCase.hidden))
        }
      })
      .catch((error) => {
        if (isCurrent) {
          setLoadError(error.message)
        }
      })
    return () => {
      isCurrent = false
    }
  }, [question.id])

  return (
    <section aria-labelledby={`question-${question.id}`} className="space-y-8">
      <h2 className="text-xl font-semibold" id={`question-${question.id}`}>
        Soal {question.position}: {question.title}
      </h2>
      <div>
        {limits && (
          <dl className="grid grid-cols-1 gap-3 rounded-lg border border-line bg-surface p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            {describeLimits(limits).map((item) => (
              <div key={item.label}>
                <dt className="text-muted">{item.label}</dt>
                <dd className="font-semibold">{item.value}</dd>
              </div>
            ))}
          </dl>
        )}
        <p className="mt-2 text-sm text-muted">
          Bahasa: {languagesOf(question.languages).map((item) => item.label).join(', ')}. Input dibaca dari stdin, keluaran
          ditulis ke stdout.
        </p>
      </div>

      {hasCodeRules(question.codeRules) && (
        <section aria-label={`Aturan kode soal ${question.position}`} className="rounded-lg border border-line bg-surface p-4">
          <h3 className="text-base font-semibold">Aturan kode</h3>
          <ul className="mt-2 list-disc space-y-1 pl-6 text-sm">
            {describeCodeRules(question.codeRules).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-muted">
            Kode yang melanggar aturan tidak dijalankan: setiap test case berstatus RULE_VIOLATION
            dengan nilai 0, dan laporan menyebut baris pertama yang melanggar.
          </p>
        </section>
      )}

      <div>
        <AssignmentDescription text={question.description} />
      </div>

      <section aria-labelledby={`examples-${question.id}`}>
        <h3 className="text-lg font-semibold" id={`examples-${question.id}`}>
          Contoh
        </h3>
        {loadError && (
          <p className="mt-3 text-danger" role="alert">
            Gagal memuat contoh: {loadError}
          </p>
        )}
        {!loadError && examples === null && <p className="mt-3 text-muted">Memuat contoh...</p>}
        {examples?.length === 0 && (
          <p className="mt-3 text-muted">Dosen tidak menampilkan contoh untuk soal ini.</p>
        )}
        {examples?.length > 0 && (
          <ol className="mt-3 space-y-4">
            {examples.map((example, index) => (
              <li
                aria-labelledby={`example-${example.id}`}
                className="overflow-hidden rounded-lg border border-line"
                key={example.id}
              >
                <h4
                  className="bg-inset px-3 py-2 text-sm font-semibold"
                  id={`example-${example.id}`}
                >
                  Contoh {index + 1} ({example.externalId})
                </h4>
                <div className="grid divide-y divide-line border-t border-line md:grid-cols-2 md:divide-x md:divide-y-0">
                  <ExampleBox
                    copyLabel={`Salin input contoh ${index + 1}`}
                    label="Input"
                    text={example.input}
                  />
                  <ExampleBox
                    copyLabel={`Salin output contoh ${index + 1}`}
                    label="Output"
                    text={example.expectedOutput}
                  />
                </div>
                <p className="border-t border-line bg-inset px-3 py-2 text-xs text-muted">
                  {matchModeNotes[example.matchMode]}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>

      {windowState !== 'closed' && showSubmitLink && (
        <p>
          <Link
            className="inline-block rounded-md bg-accent px-4 py-2 font-medium text-white hover:bg-accent-hover"
            to={`submit?question=${encodeURIComponent(question.id)}`}
          >
            Kirim kode untuk soal {question.position}
          </Link>
        </p>
      )}
    </section>
  )
}

// The problem statement of the assignment, then one section per question: each with its own limits,
// language, code rules, statement and examples. The student's page and the lecturer's preview of it
// are this same view, so the preview can never show something else than a student sees.
export function ProblemView({ assignment, questions, windowState, showSubmitLink }) {
  // A single question shares the description of its assignment until the lecturer edits one of them.
  const showStatement =
    questions.length > 1 ||
    (questions.length === 1 &&
      assignment.description.trim() !== '' &&
      assignment.description.trim() !== (questions[0].description ?? '').trim())

  return (
    <div className="mt-6 space-y-12">
      {showStatement && (
        <section aria-labelledby="assignment-statement-heading">
          <h2 className="text-xl font-semibold" id="assignment-statement-heading">
            Deskripsi assignment
          </h2>
          <AssignmentDescription text={assignment.description} />
        </section>
      )}
      {questions.map((question) => (
        <QuestionPanel
          key={question.id}
          question={question}
          showSubmitLink={showSubmitLink}
          windowState={windowState}
        />
      ))}
    </div>
  )
}

// The student's problem page.
function ProblemTab() {
  const { assignment, questions, windowState } = useOutletContext()
  // Next to the editor, a link that only leads to the editor is noise; with several questions it
  // still picks the question the editor is for.
  const wide = useMediaQuery(WIDE)
  return (
    <ProblemView
      assignment={assignment}
      questions={questions}
      showSubmitLink={!wide || questions.length > 1}
      windowState={windowState}
    />
  )
}

export default ProblemTab
