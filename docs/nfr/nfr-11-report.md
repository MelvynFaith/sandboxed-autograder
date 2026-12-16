# Laporan audit NFR-11: responsif dan aksesibilitas

- Tanggal audit: 2026-10-25
- Commit viewport dan target sentuh yang diukur: `9f44d9f` (kini masuk ke `develop` melalui merge commit #117 `316ab8c7401f5f6f989f738bc110eaacb93ca9b8`).
- Commit axe-core yang dipindai: `9f44d9f` (kini masuk ke `develop` melalui merge commit #117 `316ab8c7401f5f6f989f738bc110eaacb93ca9b8`).
- Commit dialog yang diuji dengan keyboard browser: `b3108a0` (merge commit #116 `01449bd4097d14ee55bc0d9e600ccc5fe2e4bea5` memiliki tree yang sama).
- Lingkungan viewport: frontend mock `VITE_USE_MOCK=true`, Vite `http://127.0.0.1:5177`
- Lingkungan keyboard: frontend mock `VITE_USE_MOCK=true`, Vite `http://127.0.0.1:5176`
- Viewport: 360 × 900, 768 × 900, 1280 × 900 CSS px
- Issue: [#112](https://github.com/MelvynFaith/sandboxed-autograder/issues/112)

> Perombakan antarmuka (PR #196-#211, Des 2026) mengubah shell, rute, dan banyak halaman sesudah audit
> ini. Bagian "Audit ulang — 8 Des 2026" di bagian akhir adalah pengukuran terbaru; tabel rute dan hasil
> 2026-10-25 di atas adalah catatan sejarah dan tidak lagi menggambarkan semua halaman (mis. `/admin`
> kini terbagi menjadi lima layar).

## Ringkasan

Di antara 63 kombinasi halaman konten, peran, dan lebar viewport, tidak ada
overflow horizontal dokumen, field tanpa label, atau tautan/tombol tanpa nama.
Tombol, field, pilihan, tautan navigasi dan aksi, serta label checkbox yang
diukur memenuhi ukuran target minimum 44 × 44 CSS px. Pemindaian axe-core
untuk 21 kombinasi halaman/peran menemukan 0 pelanggaran WCAG 2.0/2.1 A/AA.
Tabel rekap dan administrasi memakai wadah `overflow-x-auto`; pada 360 px
keduanya dapat menggulir di dalam wadah tanpa memperlebar dokumen.

Keyboard diuji memakai managed browser pada sebagian alur: login, register,
Course/enrollment, assignment/test-case, kontrol peran admin, ekspor CSV, dan
dialog hapus, pembatalan submission, serta regrade-all. Browser menerima Tab,
Shift+Tab, Enter, dan Escape pada pemeriksaan tersebut. Ini bukan pemeriksaan
manual lengkap pada setiap kontrol atau perangkat fisik; item yang belum diuji
tetap ditandai `BELUM DIVERIFIKASI, perlu pengecekan manual`.

Chromium Playwright mandiri berhasil diunduh, tetapi tidak dapat dijalankan
karena host tidak memiliki `libnspr4.so`, `libnss3.so`, dan `libasound.so.2`.
Instalasi paket sistem terhalang karena akses sudo interaktif tidak tersedia.
Karena itu hasil keyboard di bawah berasal dari managed browser, bukan dari
Chromium mandiri.

## Rute dan peran

Pemetaan berdasarkan `frontend/src/App.jsx`. Rute proteksi API seperti
kepemilikan course/submission tetap di luar cakupan audit UI ini.

| Rute | Peran yang diizinkan | Catatan akses |
| --- | --- | --- |
| `/login` | Publik | Halaman konten diukur. |
| `/register` | Publik | Halaman konten diukur. |
| `/` | Mahasiswa, dosen, admin | Mengarahkan ke `/assignments`; redirect runtime belum diverifikasi pada pengukuran ini. |
| `/assignments` | Mahasiswa, dosen, admin | Halaman konten diukur untuk semua peran. |
| `/courses` | Dosen, admin | Halaman konten diukur untuk peran yang diizinkan; mahasiswa ditolak melalui redirect ke `/assignments` (runtime belum diverifikasi). |
| `/history` | Mahasiswa | Halaman konten diukur untuk mahasiswa; dosen/admin ditolak melalui redirect (runtime belum diverifikasi). |
| `/lecturer/assignments` | Dosen, admin | Halaman konten diukur untuk peran yang diizinkan; mahasiswa ditolak melalui redirect (runtime belum diverifikasi). |
| `/assignments/:assignmentId`, `.../submit`, `.../submissions` | Mahasiswa | Ditambahkan 24 Nov 2026 (#150), sesudah pengukuran ini; dosen dan admin diarahkan ke `/assignments`. Belum diukur pada 360/768/1280 px. Diperiksa di Chrome desktop pada stack lokal: Tab di editor menambah indentasi, Esc lalu Tab keluar dari editor, target sentuh 44 px pada tautan dan tab, tabel menggulir di dalam kotaknya sendiri. |
| `/admin` | Admin | Halaman konten diukur untuk admin; mahasiswa/dosen ditolak melalui redirect (runtime belum diverifikasi). |
| `/profile` | Mahasiswa, dosen, admin | Halaman konten diukur untuk semua peran. |
| `/lecturer/assignments/:assignmentId/recap` | Dosen, admin | Halaman konten diukur untuk peran yang diizinkan; mahasiswa ditolak melalui redirect (runtime belum diverifikasi). |
| `/submissions/:submissionId/report` | Dosen, admin | Halaman konten diukur untuk peran yang diizinkan; mahasiswa ditolak melalui redirect (runtime belum diverifikasi). |
| `/submissions/:submissionId/code` | Mahasiswa, dosen, admin | Halaman konten diukur untuk semua peran. |
| `*` | Semua; navigasi anonim akhirnya memerlukan login | Fallback mengarahkan ke `/assignments`; redirect runtime belum diverifikasi pada pengukuran ini. |

Rute dinamis menggunakan assignment `4` dan submission `submission-1`.
Rute redirect `/`, fallback `*`, dan pengalihan untuk peran yang tidak diizinkan
tercatat dari konfigurasi rute, bukan hasil navigasi browser yang terukur.

## Hasil viewport per halaman dan peran

Nilai adalah `max(document.documentElement.scrollWidth, body.scrollWidth) /
innerWidth`. Lulus jika lebar dokumen tidak melebihi viewport. Untuk semua
baris berikut, kolom label field dan nama kontrol lulus pada setiap lebar yang
tertera: field isian yang ditemukan semuanya memiliki label aksesibel, dan
setiap tautan/tombol memiliki nama aksesibel. Ukuran target dan keyboard
dijelaskan pada bagian tersendiri.

| Halaman | Peran | 360 px | 768 px | 1280 px |
| --- | --- | ---: | ---: | ---: |
| `/login` | Publik | 360/360 lulus | 768/768 lulus | 1280/1280 lulus |
| `/register` | Publik | 360/360 lulus | 768/768 lulus | 1280/1280 lulus |
| `/assignments` | Mahasiswa | 345/360 lulus | 753/768 lulus | 1265/1280 lulus |
| `/history` | Mahasiswa | 345/360 lulus | 768/768 lulus | 1280/1280 lulus |
| `/profile` | Mahasiswa | 345/360 lulus | 768/768 lulus | 1280/1280 lulus |
| `/submissions/submission-1/code` | Mahasiswa | 360/360 lulus | 768/768 lulus | 1280/1280 lulus |
| `/assignments` | Dosen | 360/360 lulus | 768/768 lulus | 1280/1280 lulus |
| `/courses` | Dosen | 345/360 lulus | 753/768 lulus | 1265/1280 lulus |
| `/lecturer/assignments` | Dosen | 345/360 lulus | 753/768 lulus | 1265/1280 lulus |
| `/profile` | Dosen | 345/360 lulus | 768/768 lulus | 1280/1280 lulus |
| `/lecturer/assignments/4/recap` | Dosen | 360/360 lulus | 768/768 lulus | 1280/1280 lulus |
| `/submissions/submission-1/report` | Dosen | 345/360 lulus | 753/768 lulus | 1265/1280 lulus |
| `/submissions/submission-1/code` | Dosen | 360/360 lulus | 768/768 lulus | 1280/1280 lulus |
| `/assignments` | Admin | 360/360 lulus | 768/768 lulus | 1280/1280 lulus |
| `/courses` | Admin | 345/360 lulus | 753/768 lulus | 1265/1280 lulus |
| `/lecturer/assignments` | Admin | 345/360 lulus | 753/768 lulus | 1265/1280 lulus |
| `/admin` | Admin | 345/360 lulus | 753/768 lulus | 1265/1280 lulus |
| `/profile` | Admin | 345/360 lulus | 768/768 lulus | 1280/1280 lulus |
| `/lecturer/assignments/4/recap` | Admin | 360/360 lulus | 768/768 lulus | 1280/1280 lulus |
| `/submissions/submission-1/report` | Admin | 345/360 lulus | 753/768 lulus | 1265/1280 lulus |
| `/submissions/submission-1/code` | Admin | 360/360 lulus | 768/768 lulus | 1280/1280 lulus |

### Label dan nama kontrol

Audit DOM pada 63 kombinasi route/peran/viewport menemukan:

- 0 field tanpa label terasosiasi atau nama aksesibel.
- 0 tombol/tautan tanpa nama aksesibel.
- Elemen fokus pada alur yang diuji dapat dicapai dengan Tab; urutan seluruh
  kontrol di semua rute/peran belum diuji tuntas.

### Pemindaian axe-core

axe-core 4.10.3 dijalankan pada viewport 360 × 900 CSS px di managed browser,
untuk tag WCAG 2.0 A/AA dan WCAG 2.1 A/AA. Jumlah pelanggaran mencakup semua
tingkat dampak; masing-masing baris berikut menghasilkan 0 pelanggaran.

| Rute | Peran | Pelanggaran |
| --- | --- | ---: |
| `/login` | Publik | 0 |
| `/register` | Publik | 0 |
| `/assignments` | Mahasiswa | 0 |
| `/history` | Mahasiswa | 0 |
| `/profile` | Mahasiswa | 0 |
| `/submissions/submission-1/code` | Mahasiswa | 0 |
| `/assignments` | Dosen | 0 |
| `/courses` | Dosen | 0 |
| `/lecturer/assignments` | Dosen | 0 |
| `/profile` | Dosen | 0 |
| `/lecturer/assignments/4/recap` | Dosen | 0 |
| `/submissions/101/report` | Dosen | 0 |
| `/submissions/101/code` | Dosen | 0 |
| `/assignments` | Admin | 0 |
| `/courses` | Admin | 0 |
| `/lecturer/assignments` | Admin | 0 |
| `/admin` | Admin | 0 |
| `/profile` | Admin | 0 |
| `/lecturer/assignments/4/recap` | Admin | 0 |
| `/submissions/101/report` | Admin | 0 |
| `/submissions/101/code` | Admin | 0 |

### Fokus, urutan Tab, dan dialog

| Pemeriksaan | Hasil |
| --- | --- |
| Tab pada login/register | Managed browser: Tab pertama pada login memfokuskan email; register menelusuri nama, email, password, konfirmasi password, tombol daftar, dan tautan login. |
| Tab pada Course/enrollment | Pemeriksaan lanjutan pada 2026-10-25, managed browser, mock, 360 px: Course menelusuri Nama → Kode → Term → Simpan Course; enrollment menelusuri Email mahasiswa → Tambah enrollment. Enter pada kedua form kosong hanya menampilkan validasi. |
| Tab pada assignment dan resource limit | Pemeriksaan lanjutan pada 2026-10-25, managed browser, mock, 360 px: Judul, Deskripsi dan Deadline tercapai; urutan Tab dari input tanggal tidak dapat dipastikan karena managed browser tidak menunjukkan perubahan fokus. Keenam spinbutton dan tombol assignment dapat dicapai berurutan. Enter pada form kosong memfokuskan field wajib tanpa membuat data. |
| Tab pada form test-case | Pemeriksaan lanjutan pada 2026-10-25, managed browser, mock, 360 px: ID eksternal, Input, Keluaran, Bobot, Mode pencocokan, checkbox tersembunyi, dan tombol tambah dapat difokuskan berurutan. Enter pada form kosong memicu validasi dan tidak membuat data. |
| Tab pada kontrol peran admin | Pemeriksaan terdahulu mencatat select dapat ditelusuri tanpa perubahan peran. Percobaan ulang 2026-10-25 hanya dapat memfokuskan select melalui klik; Tab tidak menunjukkan perpindahan fokus di managed browser. Hasil penuh tetap **BELUM DIVERIFIKASI**. |
| Aktivasi Enter pada ekspor CSV | Managed browser terdahulu menekan Enter pada tombol ekspor; status menyatakan `Rekap nilai diunduh sebagai rekap-assignment-4.csv`. Pemeriksaan lanjutan belum menelusuri seluruh tabel; isi byte CSV belum diperiksa. |
| Tampilan fokus yang terlihat | Login: `:focus-visible` aktif dan browser menampilkan outline 1 px pada field, tombol, dan tautan yang difokuskan. Penilaian visual lengkap untuk seluruh kontrol membutuhkan pengecekan manual di browser normal dan tetap **BELUM DIVERIFIKASI**. |
| Dialog hapus | Managed browser: fokus awal `Batal`; Tab/Shift+Tab berputar antara `Hapus` dan `Batal`; Escape menutup dialog dan fokus kembali ke tombol pemicu. |
| Dialog batalkan submission | Managed browser: fokus awal `Tidak`; Tab/Shift+Tab berputar dengan `Ya, batalkan`; Escape menutup dialog dan fokus kembali ke pemicu. |
| Dialog regrade-all | Managed browser: fokus awal `Batal`; Tab/Shift+Tab berputar dengan `Ya, nilai ulang semua`; Escape menutup dialog dan fokus kembali ke pemicu. |
| Upload submission dengan file | Managed browser memfokuskan tombol pemilih berkas untuk kedua assignment. **BELUM DIVERIFIKASI, perlu pengecekan manual** untuk membuka file chooser, memilih file, dan mengirim submission. |
| Fokus trap dalam tes otomatis | RTL memeriksa Tab/Shift+Tab, Escape, dan pemulihan fokus untuk dialog hapus, pembatalan submission, serta regrade-all. |

### Status, target sentuh, dan tabel

| Pemeriksaan | Hasil |
| --- | --- |
| Status/verdict selain warna | Lulus pemeriksaan implementasi dan DOM: status submission, verdict, dan status pada rekap ditampilkan dengan teks label selain warna. |
| Target sentuh | Pada 63 kombinasi halaman/peran/lebar (360/768/1280 px), semua tombol, field non-checkbox/radio, select, textarea, tautan navigasi, tautan aksi, dan label checkbox yang diukur berukuran minimal 44 × 44 CSS px. Tautan inline `Register` (52 × 19 px) dan `Login` (35 × 19 px) tetap berupa tautan di dalam kalimat dan termasuk pengecualian inline WCAG 2.2 SC 2.5.8. |
| Tabel rekap | Wrapper tabel memiliki `overflow-x-auto`; pada 360 px tabel menggulir di wadahnya sendiri tanpa overflow dokumen. |
| Tabel administrasi | Wrapper daftar pengguna memiliki `overflow-x-auto`; pada 360 px tabel menggulir di wadahnya sendiri tanpa overflow dokumen. |

## Validasi

Validasi yang dijalankan pada branch laporan:

| Perintah | Hasil |
| --- | --- |
| `cd frontend && npm ci` | Lulus |
| `cd frontend && npm run lint` | Lulus |
| `cd frontend && npm test` | Lulus; 24 berkas, 192 tes |
| `cd frontend && npm run build` | Lulus |
| `cd frontend && npm test -- src/pages/LecturerAssignmentsPage.test.jsx -t "confirms assignment deletion and supports Escape to dismiss the dialog"` | Lulus; 1 tes |
| Mutasi sementara kondisi Escape menjadi `Escape-mutation`, lalu jalankan tes Escape | Gagal sesuai harapan karena dialog tetap terbuka; setelah kondisi dipulihkan, tes lulus dan `git diff --exit-code -- frontend/src/pages/LecturerAssignmentsPage.jsx` lulus. |

Viewport: halaman publik dan rute terlindungi diukur pada 360, 768, dan 1280 px;
63 dari 63 kombinasi tidak menunjukkan overflow dokumen atau kontrol terukur
di bawah 44 × 44 px. Pemindaian axe-core 4.10.3 pada 21 kombinasi halaman/peran
mencatat 0 pelanggaran. Pemeriksaan browser keyboard untuk dialog dan alur yang
disebutkan di atas berhasil pada managed browser; Chromium mandiri gagal
diluncurkan karena dependensi sistem tidak tersedia.

## Kesimpulan

Tidak ditemukan kegagalan terukur untuk overflow dokumen, target sentuh yang
diukur, label, nama kontrol, status tekstual, atau scrolling tabel dalam wadah.
axe-core tidak menemukan pelanggaran pada rute/peran yang dipindai. Dialog
konfirmasi yang diuji berfungsi dengan keyboard pada managed browser, tetapi
laporan ini tidak menyatakan seluruh pengalaman keyboard lulus. Fokus terlihat,
dan beberapa alur file chooser sudah diuji pada managed browser. Pemilihan pada
dialog OS native, Tab setelah input tanggal native, isi byte CSV, pemeriksaan
keyboard seluruh kontrol, dan pemeriksaan manual pada perangkat fisik tetap
**BELUM DIVERIFIKASI, perlu pengecekan manual** sebelum menyatakan lulus penuh
NFR-11.

## Follow-up keyboard — 2026-11-12

Dengan mock frontend pada `http://127.0.0.1:5176`, login mahasiswa dan dosen
berhasil dengan urutan Tab dan Enter. Pada mahasiswa, Enter di input file
memicu event file chooser; setelah berkas uji sintetis dipilih, Enter pada
Upload menampilkan sukses mock. Register dan test case menunjukkan urutan fokus
maju yang diharapkan. Form enrollment menampilkan validasi tanpa perubahan data
saat dikirim kosong. Ekspor CSV menampilkan notifikasi dan nama berkas yang
diharapkan; browser tool tidak menghasilkan event download sehingga isi byte
tidak diperiksa.

Dialog hapus dan regrade-all diuji ulang: fokus awal di Batal, Tab dan
Shift+Tab tetap berputar dalam dialog, Escape menutup dialog dan fokus kembali
ke tombol pemicu. Select peran admin dapat difokuskan dan bernama aksesibel;
Space lalu Escape tidak mengubah peran. Nilai ini sengaja tidak disimpan.
Outline fokus yang terukur pada input register dan select admin adalah 1 px
warna `rgb(229, 151, 0)`.

Pengukuran tambahan Course, assignment lecturer, rekap, dan admin pada lebar
360/768/1280 px tidak menemukan overflow horizontal dokumen. Detail tiap
pemeriksaan dan batasannya ada pada [checklist keyboard](./nfr-11-keyboard-checklist.md).
Pemeriksaan tetap parsial: kontrol tanggal native menghentikan pengukuran
urutan Tab di managed browser, pemilihan berkas pada dialog OS native belum
diverifikasi, dan tidak semua kontrol di semua rute diuji. Issue #112 tetap
terbuka sampai langkah tersebut diperiksa pada browser normal.

## Audit ulang — 8 Des 2026 (setelah perombakan antarmuka)

- Kode yang diukur: `develop` `a5ef862` (sudah memuat #208 sampai #211: palet perintah, kartu pada ponsel, tab Pratinjau) ditambah perbaikan ukuran target pada PR ini. Pengukuran dijalankan dua kali, sebelum dan sesudah #209-#211 masuk; hasilnya sama.
- Lingkungan: frontend mock (`VITE_USE_MOCK=true`), Vite `http://localhost:5199`, Chromium headless
  yang digerakkan lewat Chrome DevTools Protocol, tema terang. Lebar 360 px (emulasi ponsel), 768 px, dan
  1280 px. Skrip pengukur tidak disimpan di repositori.
- Cakupan: 28 pasangan rute dan peran (publik 2, mahasiswa 6, dosen 12, admin 8; semua layar administrasi,
  tab assignment dosen, dan rute laporan/kode) pada tiga lebar = 84 kombinasi.

| Pemeriksaan | Hasil |
| --- | --- |
| Overflow horizontal dokumen (`scrollWidth` > lebar viewport) | 0 dari 84 |
| Tautan/tombol tanpa nama aksesibel | 0 dari 84 |
| Field tanpa label atau `aria-label` | 0 dari 84 |
| Halaman tanpa tepat satu `h1` | 0 dari 84 |
| Halaman kosong (teks < 40 karakter) | 0 dari 84 |
| Target lebih kecil dari 24 × 24 CSS px (WCAG 2.2, SC 2.5.8) | Awalnya 20 kombinasi bermasalah; 5 di antaranya tautan (tautan "Kelola" pada tabel soal, tautan Breadcrumb, tautan "Submission #…" pada audit log, judul assignment pada kartu 360 px). Tautan itu diberi tinggi minimal 24-36 px pada PR ini. Sisa 15 kombinasi adalah radio/checkbox bawaan 13 × 13 px (pilihan tema, jenis assignment, test case tersembunyi) di dalam label berukuran minimal 189 × 36 px yang ikut menjadi target klik; diterima sebagai target berupa label. |

### Pemindaian axe-core pada server sungguhan

axe-core 4.14.1 (diunduh ke folder sementara di luar repositori, bukan dependensi proyek) dijalankan dengan
tag `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, dan `wcag22aa`. Lingkungannya stack lokal dengan backend
sungguhan (Nginx dengan CSP repositori di depan backend Go, PostgreSQL, Harness, dan sandbox sungguhan) dan
akun uji sekali pakai pada basis data sementara; bukan server kampus. Cakupan: tiga peran (mahasiswa, dosen,
admin), tema terang dan gelap, lebar 1280 dan 390 px, setiap layar peran itu, ditambah palet perintah yang
terbuka = 100 keadaan halaman.

| Putaran | Hasil |
| --- | --- |
| Pertama | 2 jenis pelanggaran: `label-content-name-mismatch` (WCAG 2.5.3, 24 elemen: tautan "Rekap nilai & CSV" pada daftar assignment dosen dan tautan "Kelola" pada tabel soal punya `aria-label` yang tidak memuat teks yang terlihat) dan `scrollable-region-focusable` (2 elemen: pembungkus tabel audit log yang dapat menggulir tidak dapat dijangkau keyboard bila barisnya tidak memuat tautan) |
| Sesudah perbaikan nama aksesibel dan pembungkus tabel audit | 0 pelanggaran pada 100 keadaan. `aria-label` kini diawali teks yang terlihat ("Kelola test case soal 1", "Rekap nilai & CSV <judul>"); pembungkus tabel audit menjadi `region` bernama "Catatan audit" dengan `tabindex="0"` |

Pemeriksaan ini mencakup kontras warna kedua tema pada keadaan yang dipindai. axe-core hanya menemukan
sebagian masalah aksesibilitas; 0 pelanggaran bukan bukti lulus WCAG.

### Uji browser pada server sungguhan

Dengan stack yang sama, tiga peran masuk lewat formulir, lalu 22 layar dibuka pada 1440, 768, dan 390 px
(66 halaman): tidak ada pengalihan yang tidak diharapkan, overflow horizontal, galat konsol, pelanggaran CSP,
atau respons HTTP 4xx/5xx. Alur mahasiswa lewat antarmuka: mengetik kode di editor, Kirim, status berubah
menjadi "Selesai", "Test 3 dari 3" dengan tiga sel lulus, dinilai oleh sandbox sungguhan; rekap dosen
menampilkan 3 / 3 untuk soal itu. Palet perintah: dosen mencari "kuadrat" dan membuka rekap; admin mencari
"budi" dan daftar pengguna terbuka dengan akun itu. Status "menunggu" dan "berjalan" tidak sempat terlihat
karena penilaian selesai dalam kurang dari 0,75 detik.

Tidak diukur ulang atau tidak dijalankan pada audit ini, sehingga angka lama tidak boleh dianggap berlaku
untuk antarmuka yang baru:

- Ukuran target 44 × 44 px pada pointer kasar (CSS `@media (pointer: coarse)`); pengukuran ini hanya
  memeriksa batas minimum 24 px.
- Pembaca layar (NVDA, VoiceOver), Safari/Firefox, 768 px untuk pemindaian axe-core (hanya 1280 dan 390 px),
  dialog selain palet pada pemindaian axe-core, dan perangkat sentuh fisik.
- Server kampus (semua pengukuran memakai stack lokal).

Pemeriksaan keyboard untuk shell dan palet perintah ditambahkan ke
[checklist keyboard](./nfr-11-keyboard-checklist.md) (baris Skip link dan Palet perintah). Status NFR-11
secara keseluruhan tetap **belum lulus penuh**: item parsial dari audit sebelumnya (kontrol tanggal native,
dialog berkas OS, penelusuran seluruh kontrol, pembaca layar) belum ditutup, dan beberapa halaman sudah berubah
sejak diperiksa. Dua bagian di bawah ini (axe-core dan uji browser pada server sungguhan) ditambahkan sesudah
pengukuran di atas.

## Perubahan formulir dan dialog — 15 Des 2026, diukur 17 Des 2026

Setelah UAT dosen, empat perubahan (#223, #224, #225, #227) menyentuh antarmuka yang sudah diaudit. Pengukuran
dijalankan pada 17 Des 2026 pada versi 1.0.0.

- Lingkungan: stack lokal dengan backend sungguhan (Nginx dengan CSP repositori di depan backend Go,
  PostgreSQL, Harness, sandbox), data contoh, dan sesi yang sudah ada sehingga tidak ada kata sandi yang
  diketik; bukan server kampus. Chromium headless yang digerakkan lewat Chrome DevTools Protocol. Lebar 1280,
  768 (emulasi ponsel/tablet, pointer kasar), dan 360 px (pointer kasar), tema terang dan gelap. axe-core 4.14.1
  (diunduh ke folder sementara di luar repositori), tag `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`.
  Skrip pengukur tidak disimpan di repositori.
- Cakupan: 10 keadaan halaman x 3 lebar x 2 tema = **60 pemindaian axe-core**. Keadaan: tab Soal, form soal
  (Python saja, Python dengan JavaScript, JavaScript saja, tanpa bahasa), dialog "Impor soal" (tertutup dan
  dengan contoh terbuka), rekap nilai dengan panduan terbuka, ruang kerja mahasiswa, dan pratinjau mahasiswa.
  Ini pertama kalinya lebar 768 px dipindai dengan axe-core.

| Pemeriksaan | Hasil |
| --- | --- |
| Pelanggaran axe-core | **0 dari 60** |
| Overflow horizontal dokumen | 0 dari 30 (10 keadaan x 3 lebar) |
| Halaman tanpa tepat satu `h1` | 0 dari 30 (ruang kerja mahasiswa tetap satu `h1`, tanpa judul "Deskripsi assignment") |
| Kontrol tanpa nama atau label | 0 dari 30 |
| Target lebih kecil dari 24 x 24 px (WCAG 2.2, SC 2.5.8) | 1 temuan: pemisah lebar soal dan editor pada ruang kerja mahasiswa 1280 px berukuran 20 px lebar (tinggi 776 px). Pemisah ini berasal dari PR #199, bukan dari perubahan 14-15 Des; dapat digeser dengan keyboard. Belum diperbaiki. Kotak centang bahasa 13 px berada di dalam label berukuran >= 36 px yang ikut menjadi target (seperti pada audit 8 Des) |
| Target 44 x 44 px pada pointer kasar (360 dan 768 px, `pointer: coarse` aktif) | Semua kontrol pada form soal, dialog impor, panduan rekap, dan ruang kerja >= 44 x 44 px, kecuali tautan "Lewati ke isi halaman" yang tersembunyi sampai mendapat fokus (terukur 24 x 44 px saat tersembunyi; ukuran saat tampil tidak diukur) |

Keyboard (1280 px, terang; tombol dikirim lewat CDP, bukan papan ketik fisik):

| Pemeriksaan | Hasil |
| --- | --- |
| Tab menjangkau "Impor soal"; Enter membuka dialog; fokus awal di dalam dialog | Lulus |
| Tab menjangkau "Lihat isi contoh"; Enter membukanya dan isi contoh dimuat | Lulus |
| `<pre>` contoh dapat difokus (`tabindex=0`) dan berisi 2.358 karakter | Lulus |
| Tombol "Unduh contoh berkas", "Salin contoh berkas", dan input berkas ada di dalam dialog | Lulus |
| 16 kali Tab dengan dialog terbuka: fokus tidak keluar dari dialog (6 elemen berbeda) | Lulus |
| Esc menutup dialog dan fokus kembali ke "Impor soal" | Lulus |
| "Cara membaca tabel ini": Tab menjangkau, Enter membuka, Spasi menutup | Lulus |
| Form soal dengan Python dan JavaScript: kalimat "Aturan kode hanya tersedia jika Python satu-satunya bahasa." tampil, bagian "Aturan kode" hilang | Lulus |
| Kalimat itu terhubung ke kotak bahasa lewat `aria-describedby` | **Tidak**: kalimat berada di dalam `fieldset` bahasa (terbaca sebagai bagian grup) tetapi tidak ada `aria-describedby` yang merujuk `id="code-rules-language"`. Bukan pelanggaran axe-core; perbaikan kecil yang belum dibuat |
| Pesan galat `role=alert` saat impor tanpa berkas dan tampilan impor yang gagal | Tidak diuji pada pengukuran ini (ada di tes otomatis) |

Yang tetap tidak diukur: pembaca layar, Safari dan Firefox, perangkat sentuh fisik, dialog berkas OS native,
dan server kampus. Status NFR-11 secara keseluruhan tetap **belum lulus penuh** karena item-item itu, tetapi
tidak ada lagi perubahan yang belum diukur sejak audit 8 Des.
