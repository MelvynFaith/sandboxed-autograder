'use strict'
// Type-check and compile main.ts to JavaScript. The Harness copies this file next to main.ts and runs it
// as the compile phase of a TypeScript submission, inside sandbox-exec (it is not student code).
//
//   stdout: the emitted JavaScript (CommonJS, ES2022), only when there is no error at all.
//   stderr: one line per diagnostic, "TSDIAG<TAB>line<TAB>code<TAB>message", at most MAX_DIAGNOSTICS.
//   exit:   0 compiled; 1 the code has errors; 2 the compiler itself failed (the Harness treats this as
//           an internal error, not as the student's mistake).
//
// The compiler only reads: the TypeScript package and @types/node under ROOT, and main.ts. Every other
// path (a "/// <reference path>" or an import that points elsewhere) looks like a file that does not exist.

const path = require('node:path')

const ROOT = '/usr/local/lib/node_modules'
const SOURCE = path.resolve('main.ts')
const MAX_DIAGNOSTICS = 20

const ts = require(ROOT + '/typescript')

const options = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.CommonJS,
  moduleResolution: ts.ModuleResolutionKind.Node10,
  lib: ['lib.es2022.d.ts'],
  types: ['node'],
  typeRoots: [ROOT + '/@types'],
  strict: true,
  skipLibCheck: true,
  noEmitOnError: true,
  newLine: ts.NewLineKind.LineFeed,
}

function allowed(file) {
  const resolved = path.resolve(file)
  return resolved === SOURCE || resolved.startsWith(ROOT + '/')
}

const host = ts.createCompilerHost(options, true)
const { fileExists, readFile, directoryExists, getSourceFile } = host
host.fileExists = (file) => allowed(file) && fileExists.call(host, file)
host.readFile = (file) => (allowed(file) ? readFile.call(host, file) : undefined)
host.directoryExists = (dir) => (allowed(dir + '/') || path.resolve(dir) === path.dirname(SOURCE)) && directoryExists.call(host, dir)
host.getSourceFile = (file, ...rest) => (allowed(file) ? getSourceFile.call(host, file, ...rest) : undefined)
host.realpath = (file) => file

let emitted = null
host.writeFile = (file, text) => {
  if (file.endsWith('.js')) emitted = text
}

function flat(text) {
  return String(text).replace(/\s+/g, ' ').trim()
}

function diagnosticLine(d) {
  let line = 0
  if (d.file && d.start !== undefined) line = d.file.getLineAndCharacterOfPosition(d.start).line + 1
  const text = flat(ts.flattenDiagnosticMessageText(d.messageText, ' '))
  return { line, code: d.code, text }
}

function main() {
  const program = ts.createProgram([SOURCE], options, host)
  const errors = ts
    .getPreEmitDiagnostics(program)
    .filter((d) => d.category === ts.DiagnosticCategory.Error)
    .map(diagnosticLine)
    .sort((a, b) => a.line - b.line)
  if (errors.length > 0) {
    const lines = errors.slice(0, MAX_DIAGNOSTICS).map((e) => `TSDIAG\t${e.line}\t${e.code}\t${e.text}`)
    if (errors.length > MAX_DIAGNOSTICS) lines.push(`TSMORE\t${errors.length - MAX_DIAGNOSTICS}`)
    process.stderr.write(lines.join('\n') + '\n')
    return 1
  }
  const result = program.emit()
  if (result.emitSkipped || emitted === null) {
    process.stderr.write('compiler produced no output\n')
    return 2
  }
  process.stdout.write(emitted)
  return 0
}

try {
  process.exitCode = main()
} catch (error) {
  process.stderr.write(`compiler failure: ${flat(error && error.stack ? error.stack : error)}\n`)
  process.exitCode = 2
}
