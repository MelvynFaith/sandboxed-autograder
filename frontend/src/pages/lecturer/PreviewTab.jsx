import { useOutletContext } from 'react-router-dom'
import { ProblemView } from '../assignment/ProblemTab.jsx'

// What a student sees of this assignment: the same view as their problem page, with the examples
// limited to the test cases left visible (a hidden one is never sent to a student, FR-03). Nothing can be
// submitted from here.
function PreviewTab() {
  const { assignment, questions } = useOutletContext()
  return (
    <section aria-labelledby="preview-title">
      <h2 className="sr-only" id="preview-title">Pratinjau mahasiswa</h2>
      <p className="mt-1 rounded-md bg-inset px-4 py-3 text-sm text-muted">
        Begini mahasiswa melihat soal ini. Contoh hanya memuat test case yang terlihat; test case
        tersembunyi tidak tampil. Dari sini tidak ada yang bisa dikirim.
      </p>
      <ProblemView
        assignment={assignment}
        questions={questions}
        showSubmitLink={false}
        windowState="closed"
      />
    </section>
  )
}

export default PreviewTab
