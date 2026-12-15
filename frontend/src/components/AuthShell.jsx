import { ResultStrip } from './TestStrip.jsx'
import BrandMark from './BrandMark.jsx'
import cubes from '../assets/login-cubes.jpg'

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

// The sign-in side: a photograph with the same sample result on a frosted panel. The photograph is
// "Abstract cubes" by Pawel Czerwinski (Unsplash licence, free to use), a dark teal that matches the accent;
// the cubes are the boxes the code runs in. It is only decoration. The image is lazy, so a phone, where the
// aside is not displayed, does not download it. The panel is translucent where the browser can blur what
// is behind it and a solid dark surface otherwise (index.css, .glass-dark).
function SceneAside() {
  return (
    <aside aria-hidden="true" className="hidden bg-canvas p-3 lg:block">
      <div className="relative flex h-full min-h-[calc(100vh-1.5rem)] flex-col justify-end overflow-hidden rounded-2xl bg-[#05161b] p-10 text-white">
        <img
          alt=""
          className="absolute inset-0 size-full object-cover"
          decoding="async"
          height="1067"
          loading="lazy"
          src={cubes}
          width="1600"
        />
        <div className="absolute inset-0 bg-[#05161b]/40" />
        <div className="relative w-full max-w-md space-y-6">
          <div className="space-y-2">
            <p className="text-[1.75rem] leading-tight font-semibold tracking-tight">
              Dinilai test demi test, di dalam sandbox.
            </p>
            <p className="text-white/90">
              Kode dijalankan terisolasi dengan batas waktu dan memori. Anda melihat hasil tiap test
              case, bukan hanya satu angka.
            </p>
          </div>
          <div className="glass-dark space-y-4 rounded-xl border border-white/20 p-5">
            <div className="flex items-baseline justify-between gap-3">
              <p className="font-medium">Latihan Dasar, soal 1</p>
              <p className="tabular-nums text-white/80">Skor 66 / 100</p>
            </div>
            <ResultStrip results={sampleResults} />
            <ul className="divide-y divide-white/15 text-sm">
              <li className="flex justify-between py-2"><span>Test 1 sampai 3</span><span>Lulus</span></li>
              <li className="flex justify-between py-2"><span>Test 4</span><span>Gagal</span></li>
              <li className="flex justify-between py-2"><span>Test tersembunyi</span><span className="text-white/80">Hanya status dan skor</span></li>
            </ul>
          </div>
        </div>
        <p className="relative mt-8 text-xs text-white/70">Foto: Pawel Czerwinski, Unsplash</p>
      </div>
    </aside>
  )
}

// The frame of the sign-in, register and first-password pages: the form on one side and, from 1024 px,
// a sample of the product on the other. `scene` swaps that sample for the photograph (sign-in only).
function AuthShell({ title, subtitle, children, scene = false }) {
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className={scene ? 'bg-surface' : 'bg-surface lg:bg-canvas'}>
        <main
          className={`mx-auto flex min-h-screen w-full flex-col justify-center px-4 py-10 ${scene ? 'max-w-[22rem]' : 'max-w-sm'}`}
        >
          <div className="flex flex-col items-start">
            {scene ? (
              <div className="flex items-center gap-2.5">
                <BrandMark className="h-9 w-9" />
                <span className="text-lg font-semibold tracking-tight">Autograder</span>
              </div>
            ) : (
              <BrandMark className="h-10 w-10" />
            )}
            <h1 className={`font-semibold tracking-tight ${scene ? 'mt-10 text-[1.75rem] leading-tight' : 'mt-4 text-2xl'}`}>
              {title}
            </h1>
            <p className="mt-1 text-muted">{subtitle}</p>
          </div>
          {children}
        </main>
      </div>
      {scene ? <SceneAside /> : <ProductAside />}
    </div>
  )
}

export default AuthShell
