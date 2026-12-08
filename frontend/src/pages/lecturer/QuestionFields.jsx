import { constructOptions, maxForbiddenNames } from '../../api/codeRules.js'
import { isPythonOnly, languageOptions, languages } from '../../api/languages.js'
import {
  limitPresets,
  limitsMatchPreset,
  presetForm,
  presetKeyFor,
  resourceLimitFields,
} from './assignmentFields.js'

// The fields that belong to a question: its languages, its code rules and its resource limits.
// Used by the question form and, for the first question, by the new-assignment form. While a question is
// being created, adding or removing Node.js moves the limits to the matching preset as long as the
// lecturer has not changed them; a change is never overwritten, and an existing question is never
// changed behind the lecturer's back (`followPreset` is off there).
function QuestionFields({ form, limitForm, onFormChange, onLimitChange, followPreset = false }) {
  const presetKey = presetKeyFor(form.languages)
  const section = 'space-y-4 border-t border-line pt-5 first-of-type:border-t-0 first-of-type:pt-0'
  const legend = 'mb-1 text-base font-semibold'
  const pythonOnly = isPythonOnly(form.languages)
  const nodeLanguages = form.languages.filter((name) => name !== 'python').map((name) => languages[name].label)

  function toggleLanguage(value, checked) {
    const next = checked ? [...form.languages, value] : form.languages.filter((item) => item !== value)
    // The order the dashboard offers the languages in, so the saved list reads the same every time.
    const nextLanguages = languageOptions.map((option) => option.value).filter((name) => next.includes(name))
    onFormChange({ languages: nextLanguages })
    const nextKey = presetKeyFor(nextLanguages)
    if (followPreset && nextKey !== presetKey && limitsMatchPreset(limitForm, presetKey)) {
      applyPreset(nextKey)
    }
  }

  function applyPreset(key) {
    const values = presetForm(key)
    for (const { name } of resourceLimitFields) {
      onLimitChange(name, values[name])
    }
  }

  function toggleConstruct(value, checked) {
    onFormChange({
      forbidden_constructs: checked
        ? [...form.forbidden_constructs, value]
        : form.forbidden_constructs.filter((item) => item !== value),
    })
  }

  return (
    <>
      <fieldset className={section}>
        <legend className={legend}>Bahasa</legend>
        <div
          aria-describedby="language-help"
          aria-label="Bahasa yang diterima"
          className="space-y-2"
          role="group"
        >
          {languageOptions.map((option) => {
            const isChecked = form.languages.includes(option.value)
            return (
              <label className="flex items-start gap-2" key={option.value}>
                <input
                  checked={isChecked}
                  className="mt-1"
                  disabled={isChecked && form.languages.length === 1}
                  onChange={(event) => toggleLanguage(option.value, event.target.checked)}
                  type="checkbox"
                  value={option.value}
                />
                <span>
                  {option.label}{' '}
                  <code className="rounded bg-inset px-1 font-mono text-xs text-muted">{option.extension}</code>
                </span>
              </label>
            )
          })}
        </div>
        <p className="mt-1 text-sm text-muted" id="language-help">
          Mahasiswa memilih salah satu bahasa yang diterima saat mengirim. Soal harus menerima minimal satu
          bahasa. Menghapus bahasa hanya menghentikan pengiriman baru dalam bahasa itu; submission yang sudah
          masuk tetap dinilai dalam bahasanya.
        </p>
      </fieldset>
      <fieldset className={section}>
        <legend className={legend}>Aturan kode</legend>
        {!pythonOnly && (
          <p className="text-sm text-attention" id="code-rules-language">
            Aturan kode hanya bisa dipakai jika Python satu-satunya bahasa soal ini. Kosongkan aturan kode
            sebelum menyimpan soal dengan bahasa lain.
          </p>
        )}
        <p className="text-sm text-muted" id="code-rules-help">
          Opsional. Kode yang melanggar satu aturan tidak dijalankan: semua test case mendapat status
          RULE_VIOLATION dan nilai 0, dengan nomor baris pelanggaran pada test case yang terlihat.
          Aturan ini alat pengajaran, bukan batas keamanan: pemanggilan yang disembunyikan, misalnya
          lewat <code className="rounded bg-inset px-1 font-mono text-xs text-ink">getattr</code>,{' '}
          <code className="rounded bg-inset px-1 font-mono text-xs text-ink">eval</code> atau{' '}
          <code className="rounded bg-inset px-1 font-mono text-xs text-ink">map</code>, tetap
          lolos kecuali namanya ikut dilarang. Untuk soal tanpa perulangan, centang for, while, dan
          comprehension.
        </p>
        <div
          aria-describedby="code-rules-help"
          aria-label="Konstruksi yang dilarang"
          className="space-y-2"
          role="group"
        >
          {constructOptions.map((option) => (
            <label className="flex items-start gap-2" key={option.value}>
              <input
                checked={form.forbidden_constructs.includes(option.value)}
                className="mt-1"
                onChange={(event) => toggleConstruct(option.value, event.target.checked)}
                type="checkbox"
              />
              <span>
                {option.label}{' '}
                <code className="rounded bg-inset px-1 font-mono text-xs text-muted">{option.example}</code>
              </span>
            </label>
          ))}
        </div>
        <div>
          <label className="mb-1 block font-medium" htmlFor="forbidden-names">
            Nama yang dilarang
          </label>
          <input
            aria-describedby="code-names-help"
            className="w-full rounded-md border border-line-strong p-2 font-mono"
            id="forbidden-names"
            name="forbidden_names"
            onChange={(event) => onFormChange({ forbidden_names: event.target.value })}
            placeholder="sorted, sum, map"
            value={form.forbidden_names}
          />
          <p className="mt-1 text-sm text-muted" id="code-names-help">
            Pisahkan dengan koma atau spasi, maksimal {maxForbiddenNames} nama. Dicocokkan dengan nama
            variabel dan fungsi, nama atribut, dan nama modul yang di-import.
          </p>
        </div>
      </fieldset>
      <fieldset className={section}>
        <legend className={legend}>Batas sumber daya</legend>
        <p className="text-sm text-muted" id="limits-help">
          Berlaku untuk setiap test case soal ini. Ukuran tmpfs ditambah 16 MB tidak boleh melebihi
          batas memori, dan dua kali output maksimum harus lebih kecil dari ukuran tmpfs.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            className="min-h-9 rounded-md border border-line-strong bg-surface px-3 text-sm font-medium hover:bg-inset"
            onClick={() => applyPreset(presetKey)}
            type="button"
          >
            Isi nilai usulan {limitPresets[presetKey].label}
          </button>
          <p className="text-sm text-muted">
            {limitPresets[presetKey].values.cpu_time_ms / 1000} detik CPU,{' '}
            {limitPresets[presetKey].values.memory_mb} MB memori,{' '}
            {limitPresets[presetKey].values.max_processes} proses. Ubah sesuai kebutuhan soal.
          </p>
        </div>
        {nodeLanguages.length > 0 && (
          <p className="text-sm text-attention" id="limits-language-help">
            Node.js sendiri memakai sekitar 128 MB memori dan beberapa proses. Untuk{' '}
            {nodeLanguages.join(', ')}, isi batas memori minimal 128 MB dan jumlah proses
            minimal 16, atau program akan gagal sebelum sempat berjalan.
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {resourceLimitFields.map(({ name, label }) => (
            <label className="block" key={name}>
              <span className="mb-1 block font-medium">{label}</span>
              <input
                aria-describedby="limits-help"
                className="w-full rounded-md border border-line-strong p-2"
                min="1"
                name={name}
                onChange={(event) => onLimitChange(name, event.target.value)}
                required
                step="1"
                type="number"
                value={limitForm[name]}
              />
            </label>
          ))}
        </div>
      </fieldset>
    </>
  )
}

export default QuestionFields
