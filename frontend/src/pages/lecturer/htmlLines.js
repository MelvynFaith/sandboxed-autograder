// A line that starts an HTML block in CommonMark: up to three spaces, then an opening or closing
// tag, a comment, a processing instruction, a declaration or CDATA. An autolink such as
// <https://example.com> or <a@b.c> does not match, since the name must end at a space, '>' or '/'.
const htmlBlockStart =
  /^ {0,3}<(?:[A-Za-z][A-Za-z0-9-]*(?:\s|\/?>|$)|\/[A-Za-z][A-Za-z0-9-]*\s*>|!--|\?|![A-Za-z]|!\[CDATA\[)/
const fence = /^ {0,3}(`{3,}|~{3,})/

// The 1-based numbers of the lines that AssignmentDescription drops because they start with HTML
// (it renders with skipHtml). Lines inside a fenced code block are shown as code, so they are
// skipped. This is a check for a hint, not a Markdown parser.
export function htmlLines(text) {
  const found = []
  let openFence = null
  text.split(/\r?\n/).forEach((line, index) => {
    const marker = line.match(fence)?.[1]
    if (openFence) {
      if (marker && marker[0] === openFence[0] && marker.length >= openFence.length) openFence = null
      return
    }
    if (marker) {
      openFence = marker
      return
    }
    if (htmlBlockStart.test(line)) found.push(index + 1)
  })
  return found
}
