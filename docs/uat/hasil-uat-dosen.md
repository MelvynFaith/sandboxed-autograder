# Hasil UAT bersama dosen pengampu: daftar revisi dan penyelesaiannya

Dokumen ini mencatat tujuh revisi yang diminta dosen setelah UAT (SRS 11.5, BAB XIV: "laporan hasil UAT
beserta daftar defect dan penyelesaiannya"). Ia melengkapi [skenario UAT](skenario-uat.md) dan
[alur dosen](alur-dosen.md). Hasil UAT dinyatakan **Pass**; rincian langkah per langkah dari skenario itu tidak
dimuat di repositori.

UAT dilaksanakan pada **12 Desember 2026** bersama satu dosen Program Studi Informatika dan dinyatakan
**Pass**. Yang tercatat di repositori adalah tujuh revisi di bawah.

## Revisi dan penyelesaian

| No. | Permintaan dosen | Penyelesaian | PR | Status |
|---|---|---|---|---|
| 1 | Bahasa jangan dipaksa tercentang satu; boleh dilepas, tetapi membuat soal gagal bila tidak ada bahasa. | Kotak bahasa terakhir tidak lagi dikunci. Form menolak penyimpanan dengan pesan "Pilih minimal satu bahasa untuk soal ini." | #223 | digabung |
| 2 | Bagian aturan kode tidak perlu tampil bila Python tidak dipilih; keterangannya dipendekkan. | Bagian "Aturan kode" hanya tampil bila Python satu-satunya bahasa; bila Python dipilih bersama bahasa lain, satu kalimat menjelaskan alasannya. Aturan yang tersembunyi tidak ikut disimpan. Teks bantuan diperpendek. | #223 | digabung |
| 3 | Ganti label "nama yang dilarang" menjadi library atau fungsi. | Label menjadi "Library atau fungsi yang dilarang", contoh `math, sorted, eval`. | #223 | digabung |
| 4 | Ruang kerja mahasiswa tidak menampilkan deskripsi. | Bagian "Deskripsi assignment" dihapus dari ruang kerja mahasiswa dan dari pratinjau mahasiswa dosen; soal tetap menampilkan pernyataannya. Catatan: teks yang hanya ditulis di deskripsi assignment tidak lagi sampai ke mahasiswa. | #224 | digabung |
| 5 | Tambahkan contoh (templat) YAML untuk impor test case. | Server menyediakan berkas contoh beranotasi (`GET /question-import-template`); dialog impor menampilkan, menyalin, dan mengunduhnya. Sebuah tes memastikan contoh itu diterima oleh kode impor yang sama. | #226, #227 | digabung |
| 6 | YAML per assignment, bukan per soal; tombol impor soal di samping "Tambah soal". | Berkas `schema_version: 3` memuat banyak soal; tombol "Impor soal" dan "Ekspor YAML" ada di tab Soal. Judul yang ada diperbarui, judul baru dibuat, satu entri salah membatalkan semuanya. Impor per soal dihapus dari tab Test case (endpoint per soal tetap ada). | #226, #227 | digabung |
| 7 | Apa itu "submission terakhir" dan di mana batas 100 pada rekap nilai? | Rekap diberi panduan "Cara membaca tabel ini": submission terakhir adalah submission terbaru mahasiswa; kolom soal memakai nilai terbaik; "/ 100" adalah jumlah bobot test case, bukan batas tetap (dua soal masing-masing 100 menjadi / 200). | #225 | digabung |

## Verifikasi ulang pada versi 1.0.0 (17 Des 2026)

Setiap revisi diperiksa ulang di peramban (Chromium headless) pada stack lokal dengan backend, Harness, dan
sandbox sungguhan, data contoh, pada versi 1.0.0. Ini **bukan** pemeriksaan di server kampus dan bukan
pemeriksaan ulang oleh dosen.

| No. | Pemeriksaan | Hasil |
|---|---|---|
| 1 | Kotak bahasa terakhir dapat dilepas; menyimpan tanpa bahasa ditolak dengan "Pilih minimal satu bahasa untuk soal ini." | Lulus |
| 2 | Bagian "Aturan kode" tampil hanya bila Python satu-satunya bahasa; bila Python dipilih bersama JavaScript, bagian itu hilang dan satu kalimat menjelaskan alasannya | Lulus |
| 3 | Label "Library atau fungsi yang dilarang" | Lulus |
| 4 | Ruang kerja mahasiswa tidak memuat "Deskripsi assignment"; pernyataan soal tampil; tetap satu judul `h1` | Lulus |
| 5 | Dialog "Impor soal" menampilkan contoh dari server (`schema_version: 3`, beranotasi, 2.358 karakter), yang dapat dibuka dengan keyboard | Lulus |
| 6 | Ekspor assignment menghasilkan satu berkas `schema_version: 3` berisi 2 soal; mengimpornya lewat dialog melaporkan "0 soal dibuat, 0 diperbarui, 2 tidak berubah"; jumlah soal tetap 2 | Lulus |
| 7 | Panduan "Cara membaca tabel ini" menjelaskan submission terakhir (paling baru), kolom soal (nilai tertinggi), nilai total, dan angka setelah garis miring (jumlah bobot, bukan batas 100) | Lulus (isi dibaca; bukan pencocokan otomatis) |

Pengukuran aksesibilitas untuk perubahan yang sama ada di [laporan NFR-11](../nfr/nfr-11-report.md): 0
pelanggaran axe-core pada 60 pemindaian, tanpa overflow pada 360, 768, dan 1280 px.

## Belum diverifikasi

- Revisi 1-7 **belum diperiksa di peramban pada server kampus** (pemasangan 15 Des melewati langkah itu) dan
  belum diperlihatkan kembali kepada dosen.
- Rincian langkah per langkah dari [skenario UAT](skenario-uat.md) pada 12 Des tidak dimuat di repositori.
- Revisi 4 mengubah apa yang dilihat mahasiswa; dosen perlu mengetahui bahwa deskripsi assignment kini hanya
  terlihat oleh dosen.
