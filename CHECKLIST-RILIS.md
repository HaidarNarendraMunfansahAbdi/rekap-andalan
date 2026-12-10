# Checklist Rilis REKAP ANDALAN

Status disiapkan 10 Desember 2026. Centang lokal berarti diuji dengan fixture atau mock; bukan pengganti uji pada GAS/Sheets produksi.

## Pemeriksaan lokal

- [x] GitHub Pages menyajikan aset dari root secara relatif; validasi lokal semua referensi HTML/manifest berhasil setelah pemindahan.
- [x] Mock master index: find/list/create/sync tetap benar saat kolom diurutkan ulang/ditambah; helper setup menambahkan header hilang di kanan tanpa menimpa isi lama.
- [x] Mock login: lima kegagalan mengunci kombinasi username/event 600 detik; PIN salah, event tak dikenal, dan akun terkunci menerima pesan sama; Audit_Log tidak memuat PIN.
- [x] Uji timer/mesin juara dengan mock: penyimpanan menambah kolom tipe tanpa menghapus baris lama, menyimpan total terpisah, dan Penalti Peringkat/Umum/tanpa potongan/fallback lama menghasilkan nilai sesuai mode gelar.
- [x] Antrean IndexedDB: 10 slot Juri × 10 kiriman, perangkat offline, state antrean dibuka ulang pada halaman lain, waktu dimajukan 30 menit, lalu online. Mock penerima menerima 100/100 kiriman satu kali, urutan FIFO terjaga, tidak ada POST saat offline.
- [x] Tab Rekap pada viewport 390 × 844 dengan simulasi CPU 4×: 100 tim dan 10 slot Juri dirender dalam sekitar 90 ms. Ini simulasi browser desktop, bukan pengukuran ponsel menengah.
- [x] Kartu nilai Tab 4: Panah berpindah nilai, Enter memilih, Tab menuju kontrol berikutnya; target tombol terukur 48 × 48 px.
- [x] Rasio kontras palet: teks Navy/Ice 15,37:1; Emerald 7,29:1; Amber 6,84:1; Coral 7,60:1; putih/Navy 17,39:1.
- [x] Helper cetak menghasilkan ukuran halaman F4 215 × 330 mm dan A4 210 × 297 mm, latar putih, kop, dan tabel.
- [x] Hash PIN PBKDF2 cocok dengan implementasi Node.js standar (salt UTF-8); salt berbeda, PIN benar/salah, dan deteksi hash lama untuk migrasi terverifikasi dengan mock lokal.
- [x] Pemeriksaan sintaks JavaScript/GAS dan `git diff --check`.

## Wajib diverifikasi sebelum rilis

- [ ] Uji offline 30 menit pada perangkat Juri sungguhan dengan GAS aktif; pastikan kiriman bertahan setelah reload, tersinkron tepat sekali, dan status terkunci benar.
- [ ] Uji 10 akun Juri berbeda mengirim pada saat bersamaan ke event uji; bandingkan semua sel per-Juri di Sheets sebelum/sesudah dan pastikan tidak ada nilai tertimpa.
- [ ] Ukur waktu tulis blok `setValues()` di GAS Executions/logs; target tiap blok matriks <1 detik.
- [ ] Ukur render 100 tim pada ponsel menengah yang akan dipakai panitia, termasuk gulir tabel dan interaksi input.
- [ ] Periksa keluaran cetak nyata/Print Preview untuk F4 dan A4: ringkasan Form Nilai, lembar OMR, Cue Card, Berita Acara, dan PDF rincian tim. Pastikan tabel, logo, bubble, serta tanda sudut tidak terpotong.
- [ ] Uji keterbacaan langsung di bawah matahari dan navigasi Tab 4 dengan keyboard fisik; rasio kontras terhitung belum menggantikan uji lapangan.

## Rilis GitHub Pages: domain uji `.my.id` → domain rilis `.id`

- [ ] Tetapkan nama host uji dan rilis yang sebenarnya; placeholder di bawah bukan nama domain final.
- [ ] Aktifkan GitHub Pages pada repo dan set custom domain uji, misalnya `uji.<domain>.my.id`; buat `CNAME` berisi satu hostname tersebut.
- [ ] Untuk subdomain, arahkan record CNAME ke `<akun>.github.io`. Domain apex/root tidak dapat memakai CNAME DNS biasa; gunakan record A/ALIAS yang didukung provider.
- [ ] Tunggu DNS dan sertifikat HTTPS aktif; verifikasi halaman, manifest, aset, dan URL GAS melalui hostname uji.
- [ ] Setelah checklist uji lulus, ganti custom domain dan isi `CNAME` ke hostname `.id`, perbarui DNS, tunggu HTTPS, lalu uji ulang landing, login, dashboard, dan Live Score.
- [ ] Pastikan host uji dan rilis menunjuk konfigurasi GAS/database yang tepat; jangan memakai database event produksi untuk uji.

## Deploy Google Apps Script

- [ ] Isi Script Properties: `ROOT_FOLDER_ID`; jalankan `setupTemplateDatabase()` dan catat `MASTER_INDEX_ID` serta `TEMPLATE_DB_ID`.
- [ ] Jalankan `setupPinPepper()` tepat satu kali sebelum `setupSuperAdmin()`; jangan mengganti `PIN_PEPPER` setelah hash PIN dibuat.
- [ ] Atur Super Admin dengan kredensial produksi; jangan gunakan PIN contoh/default.
- [ ] Pastikan akun lama berhasil login atau reset PIN; hash SHA-256 lama baru dimigrasikan ke PBKDF2 setelah autentikasi berhasil.
- [ ] Deploy versi GAS terbaru sebagai Web App, **Execute as: Me** dan akses **Anyone**; tinjau log eksekusi setelah tes.
- [ ] Perbarui hanya `WEB_APP_URL` di `js/config.js`; simpan seluruh ID infrastruktur di Script Properties, bukan di frontend.
- [ ] Uji login tiga peran, batas event/jenjang, simpan nilai Juri, idempotensi `transaction_id`, Freeze Live Score, ekspor, dan akses Drive dengan akun uji.

## Checklist pra-event

- [ ] Super Admin membuat event; periksa Nama Event, Penanggung Jawab, Instansi, tanggal, venue, jenjang aktif, dan logo.
- [ ] Isi serta periksa peserta per jenjang; pastikan nomor tampil unik.
- [ ] Buat akun Penyelenggara dan Juri; verifikasi jenjang dan penugasan aspek tiap Juri.
- [ ] Isi Form Nilai, aba-aba, gelar, Tie-Breaker, penalti, dan waktu; pastikan `SELISIH = 0` untuk setiap jenjang.
- [ ] Uji login Juri, satu kiriman lengkap, lock, pemulihan draf offline, dan status Tab 4; Super Admin menguji buka kunci/revisi.
- [ ] Uji Live Score dengan event/jenjang/kolom yang benar; aktifkan Freeze dan pastikan server tidak mengirim nilai publik.
- [ ] Jalankan latihan cetak F4/A4 serta pastikan operator mengetahui prosedur jika jaringan/Drive gagal.

## Bug dan asumsi terbuka

- **Migrasi hash PIN:** hash baru menggunakan PBKDF2-HMAC-SHA256 dengan salt acak dan pepper Script Properties. Hash lama kompatibel untuk login dan ditingkatkan setelah autentikasi sukses; akun yang belum login/reset masih memakai hash SHA-256 cepat. Verifikasi aktual di deployment GAS belum dilakukan. PIN 4–6 digit tetap memiliki ruang tebakan terbatas; lindungi akses GAS/Script Properties dan pantau percobaan login.
- **Asumsi penalti timer:** penalti otomatis kelebihan waktu dikategorikan sebagai Penalti Umum; penalti manual dapat disimpan ke masing-masing kategori. Konfirmasi kategori denda waktu ini sebelum event pertama karena SPEC tidak menetapkannya secara eksplisit.
- **Asumsi batas login:** penghitung kegagalan berumur 10 menit; setelah lima kegagalan, lockout berlangsung 10 menit. Pastikan perilaku ini sesuai kebijakan panitia.
- **Audit login event tidak dikenal:** kegagalan tetap dihitung dan mendapat respons generik, tetapi tidak dapat ditulis ke `Audit_Log` event karena event tersebut tidak ada atau databasenya tidak dapat dibuka.
- **Migrasi Timer_Lapangan:** baris lama tanpa kolom penalti terpisah ditafsirkan sebagai Penalti Umum; penyimpanan berikutnya menambahkan kolom Penalti Peringkat/Umum tanpa menghapus kolom lama.
- **Belum diuji pada layanan nyata:** URL/deployment GAS, Google Sheets, Drive, 10 akun Juri serentak, batas <1 detik, dan printer fisik belum tersedia untuk validasi ini.
- **Asumsi uji offline:** kemajuan 30 menit disimulasikan dengan memajukan jam browser; POST dikirim ke mock penerima. Ini membuktikan persistensi antrean/FIFO klien, bukan keberhasilan GAS atau idempotensi backend di produksi.
- **Domain belum ditetapkan:** nama host `.my.id` dan `.id` belum diberikan; file `CNAME` final belum dibuat.
