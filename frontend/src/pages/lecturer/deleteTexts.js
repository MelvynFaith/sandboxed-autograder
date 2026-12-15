// What the confirmation says follows from what the server does (scheduler/internal/courses): deleting an
// assignment cascades to its questions, test cases and limits but is refused while submissions exist;
// a question or test case that was answered is hidden (soft delete) instead of removed, and a test case
// change makes the grades of that question stale (FR-22).
export const assignmentDeleteConsequence =
  'Soal, test case, dan batas sumber dayanya ikut dihapus dan tidak dapat dipulihkan. ' +
  'Assignment yang sudah punya submission tidak dapat dihapus.'

export const questionDeleteConsequence =
  'Test case dan batas sumber daya soal ini ikut dihapus. Soal yang sudah dikerjakan mahasiswa ' +
  'tidak lagi tampil, tetapi submission lamanya tetap tersimpan.'

export const testCaseDeleteConsequence =
  'Nilai submission yang sudah ada pada soal ini menjadi usang sampai dinilai ulang di Rekap nilai. ' +
  'Test case yang sudah dipakai disembunyikan, bukan dihapus dari riwayat nilai.'
