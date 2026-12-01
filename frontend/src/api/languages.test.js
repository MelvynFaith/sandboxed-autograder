import { describe, expect, it } from 'vitest'
import { defaultLanguage, languageOf, languageOptions, languages, readLanguage } from './languages.js'

describe('readLanguage', () => {
  it('reads a known language', () => {
    expect(readLanguage('python')).toBe('python')
    expect(readLanguage('javascript')).toBe('javascript')
    expect(readLanguage('typescript')).toBe('typescript')
  })

  it('treats a missing field as the default, which is Python', () => {
    expect(defaultLanguage).toBe('python')
    expect(readLanguage(undefined)).toBe('python')
    expect(readLanguage(null)).toBe('python')
  })

  it.each(['', 'Python', 'TypeScript', 'go', 3, ['python'], {}, 'constructor', '__proto__'])(
    'refuses %j instead of guessing an editor',
    (value) => {
      expect(() => readLanguage(value)).toThrow('Bahasa assignment tidak dikenal')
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

  it('looks a language up by the name the API uses', () => {
    expect(languageOf('javascript').extension).toBe('.js')
    expect(languageOf('typescript').extension).toBe('.ts')
    expect(languageOf(undefined).extension).toBe('.py')
  })
})
