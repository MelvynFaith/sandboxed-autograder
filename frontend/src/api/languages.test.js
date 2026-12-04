import { describe, expect, it } from 'vitest'
import {
  defaultLanguage,
  isPythonOnly,
  languageOptions,
  languages,
  languagesOf,
  readLanguages,
} from './languages.js'

describe('readLanguages', () => {
  it('reads a known list and returns it in the dashboard order, without repeats', () => {
    expect(readLanguages(['typescript'])).toEqual(['typescript'])
    expect(readLanguages(['typescript', 'python'])).toEqual(['python', 'typescript'])
    expect(readLanguages(['javascript', 'javascript', 'python'])).toEqual(['python', 'javascript'])
  })

  it('treats a missing field as the default, which is Python', () => {
    expect(defaultLanguage).toBe('python')
    expect(readLanguages(undefined)).toEqual(['python'])
    expect(readLanguages(null)).toEqual(['python'])
  })

  it.each([[[]], ['python'], [['Python']], [['go']], [[3]], [[{}]], [['constructor']], [['__proto__']], [['python', 'cobol']]])(
    'refuses %j instead of guessing an editor',
    (value) => {
      expect(() => readLanguages(value)).toThrow('Bahasa soal tidak dikenal')
    },
  )
})

describe('languages', () => {
  it('describes every option with an extension, a mime type and an editor file name', () => {
    expect(languageOptions.map((option) => option.value)).toEqual(['python', 'javascript', 'typescript'])
    for (const option of languageOptions) {
      expect(option.extension).toMatch(/^\.[a-z]+$/)
      expect(option.editorFilename.endsWith(option.extension)).toBe(true)
      expect(option.mime).toMatch(/^text\//)
      expect(languages[option.value]).toBe(option)
    }
  })

  it('looks the languages of a question up by the names the API uses', () => {
    expect(languagesOf(['javascript']).map((item) => item.extension)).toEqual(['.js'])
    expect(languagesOf(['typescript', 'python']).map((item) => item.extension)).toEqual(['.py', '.ts'])
    expect(languagesOf(undefined).map((item) => item.extension)).toEqual(['.py'])
  })

  it('allows code rules only when Python is the one and only language', () => {
    expect(isPythonOnly(['python'])).toBe(true)
    expect(isPythonOnly(['python', 'javascript'])).toBe(false)
    expect(isPythonOnly(['javascript'])).toBe(false)
  })
})
