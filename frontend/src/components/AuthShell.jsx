import { ResultStrip } from './TestStrip.jsx'
import BrandMark from './BrandMark.jsx'

// A sample grading result drawn with the real components, so the side of the page shows what the product
// does instead of a picture of something else. The data is made up and the whole block is decoration:
// it is hidden from assistive technology and holds nothing to click.
const sampleResults = [
  { testCaseId: 1, verdict: 'PASSED', hidden: false },
  { testCaseId: 2, verdict: 'PASSED', hidden: false },
  { testCaseId: 3, verdict: 'PASSED', hidden: false },
  { testCaseId: 4, verdict: 'FAILED', hidden: false },
  { testCaseId: 5, verdict: 'PASSED', hidden: true },
  { testCaseId: 6, verdict: 'TIMEOUT', hidden: true },
]

function ProductAside() {
  return (
    <aside aria-hidden="true" className="hidden items-center justify-center bg-inset p-12 lg:flex">
      <div className="w-full max-w-md space-y-6">
        <div className="space-y-2">
          <p className="text-[1.375rem] leading-tight font-semibold tracking-tight">
            Dinilai test demi test, di dalam sandbox.
          </p>
          <p className="text-muted">
            Kode dijalankan terisolasi dengan batas waktu dan memori. Anda melihat hasil tiap test case,
            bukan hanya satu angka.
          </p>
        </div>
        <div className="space-y-4 rounded-lg border border-line bg-surface p-5">
          <div className="flex items-baseline justify-between gap-3">
            <p className="font-medium">Latihan Dasar, soal 1</p>
            <p className="tabular-nums text-muted">Skor 66 / 100</p>
          </div>
          <ResultStrip results={sampleResults} />
          <ul className="divide-y divide-line text-sm">
            <li className="flex justify-between py-2"><span>Test 1 sampai 3</span><span className="text-success">Lulus</span></li>
            <li className="flex justify-between py-2"><span>Test 4</span><span className="text-danger">Gagal</span></li>
            <li className="flex justify-between py-2"><span>Test tersembunyi</span><span className="text-muted">Hanya status dan skor</span></li>
          </ul>
        </div>
      </div>
    </aside>
  )
}

// The frame of the sign-in, register and first-password pages: the form on one side and, from 1024 px,
// a sample of the product on the other.
function AuthShell({ title, subtitle, children }) {
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="bg-surface lg:bg-canvas">
        <main className="mx-auto flex min-h-screen w-full max-w-sm flex-col justify-center px-4 py-10">
          <div className="flex flex-col items-start">
            <BrandMark className="h-10 w-10" />
            <h1 className="mt-4 text-2xl font-semibold tracking-tight">{title}</h1>
            <p className="mt-1 text-muted">{subtitle}</p>
          </div>
          {children}
        </main>
      </div>
      <ProductAside />
    </div>
  )
}

export default AuthShell
