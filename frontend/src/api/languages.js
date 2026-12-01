// The programming languages an assignment can ask for (SRS 2.6). The names are the ones of the API
// (`language`), of scheduler/internal/language and of grader/harness/languages.py.

export const languages = {
  python: {
    value: 'python',
    label: 'Python 3',
    description: 'Python 3, hanya standard library',
    extension: '.py',
    mime: 'text/x-python',
    editorFilename: 'main.py',
    sample: 'Berkas Python',
  },
  javascript: {
    value: 'javascript',
    label: 'JavaScript (Node.js)',
    description: 'JavaScript (Node.js 24), hanya modul bawaan Node.js',
    extension: '.js',
    mime: 'text/javascript',
    editorFilename: 'main.js',
    sample: 'Berkas JavaScript',
  },
  typescript: {
    value: 'typescript',
    label: 'TypeScript (Node.js)',
    description:
      'TypeScript 5 (tipe diperiksa lebih dulu, lalu dijalankan di Node.js 24), hanya modul bawaan Node.js',
    extension: '.ts',
    mime: 'text/x-typescript',
    editorFilename: 'main.ts',
    sample: 'Berkas TypeScript',
  },
}

export const languageOptions = Object.values(languages)
export const defaultLanguage = 'python'

// An answer without the field (an older server) is Python. A name this dashboard does not know is
// an error: showing the wrong editor and upload rules would be worse than showing nothing.
export function readLanguage(value) {
  if (value === undefined || value === null) {
    return defaultLanguage
  }
  if (typeof value !== 'string' || !Object.hasOwn(languages, value)) {
    throw new Error('Bahasa assignment tidak dikenal oleh dashboard ini.')
  }
  return value
}

export function languageOf(value) {
  return languages[readLanguage(value)]
}
