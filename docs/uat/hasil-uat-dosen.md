# Hasil UAT bersama dosen pengampu: daftar revisi dan penyelesaiannya

Dokumen ini mencatat tujuh revisi yang diminta dosen setelah UAT (SRS 11.5, BAB XIV: "laporan hasil UAT
beserta daftar defect dan penyelesaiannya"). Ia melengkapi [skenario UAT](skenario-uat.md) dan
[alur dosen](alur-dosen.md); hasil langkah per langkah dari skenario itu belum ada di sini.

UAT dilaksanakan pada **12 Desember 2026** bersama satu dosen Program Studi Informatika. Hasil
langkah per langkah dari skenario UAT tidak dicatat; yang tercatat adalah tujuh revisi di bawah.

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

## Belum diverifikasi

- Revisi 1-7 telah lolos tes otomatis dan CI, tetapi **belum diperiksa di peramban pada server kampus**, dan
  belum diperlihatkan kembali kepada dosen.
- Perubahan ini baru ada di `develop`; pemasangan ulang pada server kampus dilakukan tim.
- Revisi 4 mengubah apa yang dilihat mahasiswa; dosen perlu mengetahui bahwa deskripsi assignment kini hanya
  terlihat oleh dosen.
