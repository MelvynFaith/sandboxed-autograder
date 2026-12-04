import { constructOptions, maxForbiddenNames } from '../../api/codeRules.js'
import { languageOptions, languages } from '../../api/languages.js'
import { resourceLimitFields } from './assignmentFields.js'

// The fields that belong to a question: its language, its code rules and its resource limits.
// Used by the question form and, for the first question, by the new-assignment form.
function QuestionFields({ form, limitForm, onFormChange, onLimitChange }) {
  const section = 'space-y-4 border-t border-line pt-5 first-of-type:border-t-0 first-of-type:pt-0'
  const legend = 'mb-1 text-base font-semibold'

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
        <div>
          <label className="mb-1 block font-medium" htmlFor="question-language">
            Bahasa pemrograman
          </label>
          <select
            aria-describedby="language-help"
            className="w-full max-w-xs rounded-md border border-line-strong bg-surface p-2"
            id="question-language"
            name="language"
            onChange={(event) => onFormChange({ language: event.target.value })}
            value={form.language}
          >
            {languageOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <p className="mt-1 text-sm text-muted" id="language-help">
            Mahasiswa hanya dapat mengirim berkas {languages[form.language]?.extension ?? ''} untuk
            soal ini. Bahasa tidak dapat diubah setelah ada submission.
          </p>
        </div>
      </fieldset>
      {form.language === 'python' && (
        <fieldset className={section}>
          <legend className={legend}>Aturan kode</legend>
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
      )}
      <fieldset className={section}>
        <legend className={legend}>Batas sumber daya</legend>
        <p className="text-sm text-muted" id="limits-help">
          Berlaku untuk setiap test case soal ini. Ukuran tmpfs ditambah 16 MB tidak boleh melebihi
          batas memori, dan dua kali output maksimum harus lebih kecil dari ukuran tmpfs.
        </p>
        {form.language !== 'python' && (
          <p className="text-sm text-attention" id="limits-language-help">
            Node.js sendiri memakai sekitar 128 MB memori dan beberapa proses. Untuk{' '}
            {languages[form.language]?.label}, isi batas memori minimal 128 MB dan jumlah proses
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
