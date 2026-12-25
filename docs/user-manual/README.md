# Panduan pengguna

Panduan singkat untuk **mahasiswa**, **dosen**, dan **administrator** Sandboxed Autograder, versi 1.1.0.
Semua tangkapan layar memakai data contoh (akun dan nilai rekaan) pada instalasi lokal; tampilan di server
kampus sama. Tangkapan layar diambil pada lebar 1440 px; layar ponsel dan tablet memakai tata letak yang
sama dalam satu kolom.

Panduan ini hanya menjelaskan yang bisa Anda lihat dan lakukan di aplikasi. Cara memasang dan merawat
server ada di [`infra/README.md`](../../infra/README.md).

## Untuk semua peran

- **Masuk.** Buka alamat aplikasi, isi email dan kata sandi, lalu pilih **Masuk**. Pendaftaran mandiri
  (**Daftar**) selalu membuat akun **mahasiswa**; akun dosen dan administrator dibuat atau diubah oleh
  administrator.
- **Kata sandi.** Panjang minimal 8 karakter dan tidak boleh termasuk kata sandi yang umum dipakai
  (misalnya `password123`); formulir memberi tahu alasannya bila ditolak. Bila administrator mereset kata
  sandi Anda, Anda diminta memilih yang baru pada masuk berikutnya. Setelah 10 kali salah memasukkan kata
  sandi dalam 15 menit, tunggu sampai 15 menit itu lewat sebelum mencoba lagi.
- **Navigasi.** Menu di kiri sesuai peran Anda. Kolom **Cari cepat** (atau tombol **Ctrl K**) membuka
  palet perintah untuk melompat ke layar, assignment, atau Course.
- **Profil.** Berisi data akun, tampilan (ikuti sistem, terang, atau gelap), dan ganti kata sandi.
- **Waktu** ditampilkan dalam WIB.
- **Keluar** mengakhiri sesi dan menghapus kode yang tersimpan sementara di peramban.

![Halaman masuk](screenshots/login.png)

## Mahasiswa

### 1. Daftar Assignment

Layar pertama memuat assignment dari Course yang Anda ikuti, diurutkan menurut tenggat, dengan status
(Dibuka, Terlambat, Ditutup), nilai Anda, dan penyaring. Pilih judulnya untuk membukanya.

![Daftar assignment mahasiswa](screenshots/st-assignments.png)

### 2. Ruang kerja

Di layar lebar soal ada di kiri dan editor di kanan; di layar sempit keduanya bertumpuk.

- **Soal** menampilkan batas sumber daya (waktu CPU per test, waktu total, memori, keluaran), pernyataan
  soal, dan **contoh**: test case yang dosen buka, dengan tombol **Salin**. Test case tersembunyi tidak
  ditampilkan.
- Assignment dengan beberapa soal punya pilihan **Soal** di atas editor. Bahasa yang dipakai ditetapkan
  dosen per soal; bila ada lebih dari satu, pilih salah satunya.
- **Sumber kode**: tulis di editor (Tab menambah indentasi; **Esc** lalu **Tab** keluar dari editor
  dengan papan ketik) atau unggah satu berkas (maksimal 256 KB). Kode yang Anda ketik tersimpan otomatis
  di peramban ini dan hilang saat Anda keluar.
- Pilih **Kirim**. Status mengikuti proses penilaian secara langsung. Bila sambungan langsung putus,
  status tetap diperbarui dari server.
- Ada batas pengiriman agar server adil bagi semua: satu submission aktif per assignment, jeda minimal
  antar pengiriman, dan jumlah maksimum per assignment. Angka pastinya ditetapkan administrator; bila
  ditolak, layar menyebut alasan dan berapa lama menunggu.
- Setelah tenggat, submission diterima tetapi ditandai **terlambat** sampai batas terlambat; sesudahnya
  formulir tidak tersedia. Tidak ada pengurangan nilai otomatis.

![Ruang kerja mahasiswa](screenshots/st-workspace.png)

### 3. Submission saya dan laporan

Tab **Submission saya** mendaftar pengiriman Anda untuk assignment itu: waktu, soal, bahasa, status, dan
nilai. **Laporan** membuka hasil per test case:

- Pita kotak kecil di atas laporan memberi satu kotak per test case (hijau lulus; garis putus-putus berarti
  tersembunyi).
- Test case yang terlihat menampilkan input, output yang diharapkan, dan output program Anda.
- Test case tersembunyi hanya menampilkan status, skor, waktu, dan memori, **tanpa input atau output**.
- Status per test case: **Lulus**, **Gagal**, **Waktu habis**, **Memori melebihi batas**, **Error saat
  berjalan**, **Error sintaks**, **Pelanggaran keamanan** (program mencoba operasi yang dilarang di dalam
  kotak pasir), **Melanggar aturan kode** (aturan yang dosen tetapkan), dan **Gagal kompilasi**
  (TypeScript).
- **Kode** membuka kode yang Anda kirim; **Batalkan** tersedia untuk submission yang masih antre.

![Laporan per test case](screenshots/st-laporan-ok.png)

Status pada daftar menggambarkan proses penilaian, bukan nilainya: **Selesai** dengan skor 0 berarti semua
test gagal, sedangkan **Gagal** berarti proses penilaiannya sendiri bermasalah (bukan salah Anda; kirim
ulang atau hubungi dosen).

### 4. Riwayat

**Riwayat** menampilkan semua submission Anda di semua assignment, dengan penyaring Course, assignment,
dan status.

![Riwayat submission](screenshots/st-history.png)

### Latihan dan pre-test

Assignment berjenis **Latihan** tidak dinilai dan boleh dicoba berapa kali pun; **Pre-test** tidak dinilai
dan dibatasi jumlah percobaannya ("maks. N percobaan, tidak dinilai" tampil di assignment). Nilainya tidak
masuk rekap dosen.

## Dosen

### 1. Course dan mahasiswa

**Course** menampilkan daftar Course di kiri dan detailnya di kanan. Buat Course lewat tombol **Course
baru**. Mahasiswa didaftarkan satu per satu dengan email atau dari berkas CSV berisi email; hasil impor
melaporkan berapa yang masuk, yang sudah terdaftar, yang emailnya tidak ditemukan, dan yang bukan
mahasiswa. Satu baris salah tidak membatalkan yang lain, dan mengunggah berkas yang sama dua kali tidak
mengubah apa pun. **Keluarkan** meminta konfirmasi.

![Course](screenshots/lc-courses.png)

### 2. Kelola Assignment

Pilih Course, lalu **Assignment baru** atau buka yang ada. Daftar menampilkan jenis, jumlah soal, tenggat
(WIB), dan jendela pengumpulan.

![Daftar assignment dosen](screenshots/lc-assignments.png)

Satu assignment punya lima tab:

**Pengaturan.** Judul, deskripsi (Markdown, dengan tab **Pratinjau**), jenis (**Dinilai**, **Latihan**,
**Pre-test**), tenggat, dan batas terlambat. Deskripsi assignment hanya terlihat oleh dosen; yang dibaca
mahasiswa adalah pernyataan setiap soal.

![Pengaturan assignment](screenshots/lc-settings.png)

**Soal.** Daftar soal assignment, dengan bahasa, aturan kode, dan jumlah test case tiap soal. Nilai
assignment adalah jumlah nilai terbaik setiap soal.

- **Tambah soal** dan **Ubah** membuka panel di sisi kanan: judul, pernyataan (Markdown), **Bahasa** (Python
  3, JavaScript, TypeScript; pilih minimal satu), **Aturan kode** (hanya untuk Python: konstruksi seperti
  `for` atau `while`, serta library atau fungsi yang dilarang, misalnya `math, sorted, eval`; ini alat
  pengajaran, bukan batas keamanan), dan **batas sumber daya** (waktu CPU, waktu total, memori, ukuran
  tmpfs, keluaran maksimum, jumlah proses maksimum). Soal baru diisi saran batas yang masuk akal.
- Panel menolak penutupan yang membuang isian tanpa konfirmasi.
- Soal terakhir sebuah assignment tidak bisa dihapus.

![Formulir soal](screenshots/lc-question-form.png)

**Impor dan ekspor YAML.** Satu berkas YAML memuat banyak soal beserta batas dan test case-nya.
**Ekspor YAML** mengunduh semua soal assignment; **Impor soal** membuka dialog yang menyediakan contoh
berkas beranotasi (lihat, salin, atau unduh). Soal berjudul sama diperbarui, judul baru dibuat, soal yang
tidak ada di berkas tidak diubah, dan satu entri yang salah membatalkan seluruh impor. Berkas memakai
`schema_version: 3`.

![Impor soal dari YAML](screenshots/lc-import.png)

**Test case.** Tiap soal punya test case dengan input, output yang diharapkan, bobot, dan mode
pencocokan. Test case yang **tersembunyi** tidak pernah menampilkan input atau output kepada mahasiswa.
Mengubah test case pada soal yang sudah punya submission menandai nilai lama sebagai **usang**; tidak ada
penilaian ulang otomatis.

**Batas waktu penilaian.** Satu submission harus selesai dinilai dalam 15 menit, jadi jumlah test case dan
waktu maksimum sebuah soal dibatasi bersama: paling banyak 119 test case dengan 5 detik, atau 69 dengan 10
detik. Perubahan yang melewati batas ini ditolak dengan penjelasan.

**Pratinjau.** Memperlihatkan assignment seperti yang dilihat mahasiswa (hanya test case terbuka).

![Pratinjau mahasiswa](screenshots/lc-preview.png)

**Rekap nilai.** Satu baris per mahasiswa: jumlah submission, nilai total (nilai terbaik per soal),
submission terbaru, dan kolom tiap soal. Gunakan penyaring (Semua, Belum mengumpulkan, Nilai usang,
Terlambat) dan pencarian. Buka **Cara membaca tabel ini** untuk penjelasan kolom: "submission terakhir"
adalah submission terbaru, bukan terbaik; angka setelah garis miring adalah jumlah bobot test case, bukan
batas tetap; dan total yang baru mencakup sebagian soal diberi keterangan "Baru N dari M soal dinilai".
**Laporan** dan **Kode** membuka hasil tiap submission; **Nilai ulang** menilai ulang satu atau semua
submission setelah test case berubah; **Unduh CSV** mengekspor hasil kelas.

![Rekap nilai](screenshots/lc-recap.png)
![Penjelasan kolom rekap](screenshots/lc-recap-guide.png)

## Administrator

Administrator memakai semua layar dosen, ditambah menu **Administrasi** dengan lima layar.

- **Pengguna**: cari dan saring akun, ubah peran, nonaktifkan atau aktifkan akun, dan reset kata sandi.
  Peran administrator terakhir yang aktif tidak bisa diturunkan.
- **Impor akun**: buat banyak akun dari berkas CSV. Setiap akun mendapat kata sandi sementara satu kali
  yang ditampilkan sekali; unduh atau catat sebelum meninggalkan layar. Pemilik akun memilih kata sandi
  sendiri saat masuk pertama.
- **Antrian dan worker**: jumlah submission yang menunggu, worker yang hidup, dan status penilaian.
- **Batas laju**: submission aktif maksimum, jeda antar submission, dan jumlah maksimum per assignment per
  mahasiswa (bawaan 1, 30 detik, 30).
- **Audit log**: siapa melakukan apa dan kapan, termasuk setiap pelanggaran di dalam kotak pasir beserta
  nomor syscall-nya; dapat disaring menurut jenis kejadian dan tanggal.

![Pengguna](screenshots/ad-users.png)
![Batas laju](screenshots/ad-limits.png)
![Audit log](screenshots/ad-audit.png)

Administrator pertama dibuat di server dengan `autograder seed-admin`; bila kata sandi administrator
hilang dan tidak ada administrator lain yang bisa masuk, gunakan `autograder reset-password --email ...`
di server (lihat `infra/README.md`).

## Bila ada masalah

- **Submission tertahan di Antre.** Lihat **Antrian dan worker** (administrator). Server memeriksa dan
  melanjutkan submission yang tertahan saat dinyalakan ulang.
- **Nilai 0 padahal program benar.** Buka laporan: periksa apakah keluaran berbeda hanya di spasi, apakah
  ada **Error sintaks**, atau apakah bahasa yang dipilih sesuai berkasnya.
- **Pelanggaran keamanan.** Program mencoba operasi yang tidak diizinkan di kotak pasir (jaringan, berkas
  di luar direktori kerja, dan sebagainya). Hapus operasi itu dari program.
- **Lupa kata sandi.** Minta administrator mereset kata sandi Anda.
- **Kendala lain.** Hubungi dosen pengampu atau tim pengembang lewat issue di repositori.
