import { describe, expect, it } from 'vitest'
import { htmlLines } from './htmlLines.js'

describe('htmlLines', () => {
  it('finds lines that start with a tag, a closing tag or a comment', () => {
    const text = ['# Soal', '<div>', 'teks', '  </div>', '<!-- catatan -->', '<br/>', '<p class="x">'].join(
      '\n',
    )
    expect(htmlLines(text)).toEqual([2, 4, 5, 6, 7])
  })

  it('ignores autolinks, comparisons, inline tags and indented code', () => {
    const text = [
      '<https://example.com>',
      '<dosen@example.test>',
      '< 5 dan > 3',
      'Gunakan <b>tebal</b> di tengah baris',
      '    <div> di blok kode berindentasi',
    ].join('\n')
    expect(htmlLines(text)).toEqual([])
  })

  it('skips fenced code blocks until the matching fence', () => {
    const text = ['```html', '<div>', '~~~', '<span>', '```', '<section>', '~~~~', '<b>', '~~~~'].join('\r\n')
    expect(htmlLines(text)).toEqual([6])
  })
})
