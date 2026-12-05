// The programming languages a question can allow (SRS 2.6). The names are the ones of the API
// (`languages`), of scheduler/internal/language and of grader/harness/languages.py.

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

// The languages a question allows, in the order the dashboard offers them, without repeats. An answer
// without the field (an older server) is Python. A name this dashboard does not know is an error:
// showing the wrong editor and upload rules would be worse than showing nothing.
export function readLanguages(value) {
  if (value === undefined || value === null) {
    return [defaultLanguage]
  }
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.some((name) => typeof name !== 'string' || !Object.hasOwn(languages, name))
  ) {
    throw new Error('Bahasa soal tidak dikenal oleh dashboard ini.')
  }
  return languageOptions.map((option) => option.value).filter((name) => value.includes(name))
}

export function languagesOf(value) {
  return readLanguages(value).map((name) => languages[name])
}

// The label of a language name for display. A missing name (an answer from an older server) is Python.
export function languageLabel(name) {
  return languages[name ?? defaultLanguage]?.label ?? name
}

// Code rules read Python syntax only, so they are allowed when Python is the one and only language.
export function isPythonOnly(names) {
  return names.length === 1 && names[0] === defaultLanguage
}
