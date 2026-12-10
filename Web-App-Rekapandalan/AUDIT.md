# AUDIT REPO REKAP ANDALAN TERHADAP SPEC

> Dokumen audit sementara sebelum pembersihan dan implementasi ulang sesuai SPEC.
> Catatan sumber kebenaran: file `.clinerules` yang ada di repo saat ini baru berisi **Bagian 1–3 (42 baris)** dan masih mencantumkan draf lama (`4 peran`, `Layar Timer/DP`, tanpa Bagian 6, tanpa `manifest.json`/`sw.js`). Audit di bawah membandingkan kode repo saat ini terhadap **ketentuan SPEC terbaru** yang Anda tetapkan serta menandai bagian `.clinerules` yang juga perlu diselaraskan.

---

## 1. Tabel Selisih Kode Saat Ini vs SPEC

| Aspek | Kondisi Kode Saat Ini | Target SPEC | Status / Tindak Lanjut |
| :--- | :--- | :--- | :--- |
| **Struktur Folder & File** | Hanya ada `.clinerules`, `index.html`, `dashboard.html`, `livescore.html`, `superadmin.html`. Folder `css/`, `js/`, `gas/` serta `manifest.json` dan `sw.js` belum ada padahal direferensikan oleh seluruh HTML. | Sesuai Bagian 6 SPEC (`index.html`, `dashboard.html`, `livescore.html`, `css/style.css`, `js/*.js`, `gas/Code.gs`, `manifest.json`, `sw.js`), tanpa `superadmin.html`. | Hapus `superadmin.html`; buat kerangka folder `css/`, `js/`, `gas/`, `manifest.json`, dan `sw.js` (selesai pada tahap audit ini). |
| **Jumlah & Nama Peran** | `dashboard.html` (baris 95–97, 129–135) mendefinisikan 5 label peran (`SUPERADMIN`, `ADMIN`, `OPERATOR`, `JURI`, `TIMER`). `index.html` (baris 179) menyebut Super Admin, Admin Lomba, Operator, Juri, Timer. `superadmin.html` (baris 96) menyebut `ADMIN Event`. | Hanya **3 peran**: `Super Admin`, `Penyelenggara (xxx)`, dan `Juri (JJJ)`. Tidak ada peran `ADMIN`, `OPERATOR`, atau `TIMER` terpisah. | Hapus peran `ADMIN`, `OPERATOR`, `TIMER` di HTML/JS/auth; standarkan istilah ke `Super Admin`, `Penyelenggara`, dan `Juri`. |
| **Alur Login & Pusat Super Admin** | `index.html` (baris 158–161) memisahkan mode login `Akun Event` vs `Super Admin Pusat`, banyak tombol portal Super Admin (`btn-top-superadmin`, `btn-superadmin-open`, `btn-card-superadmin`, `btn-hero-superadmin`). `dashboard.html` (baris 90–93) me-redirect `SUPERADMIN` dengan `kodeEvent === 'PUSAT'` ke `superadmin.html`. | **Login satu pintu** menuju `dashboard.html` yang sama untuk Super Admin (SPEC Bagian 3 poin 1). Tidak ada `superadmin.html` terpisah. | Hapus `superadmin.html`; satukan alur login ke `dashboard.html` dan pindahkan fitur buat event + kelola akun Penyelenggara ke tab terkait. |
| **Navigasi Atas (Header)** | `index.html` (baris 17–50), `dashboard.html` (baris 16–47), dan `superadmin.html` (baris 14–41) memakai **dual top-bar** (`div.utility-bar` + `header.app-header`), lalu `dashboard.html` menambah `<nav id="role-tabs" class="tabs">` di `<main>` (baris 51). Tidak ada sidebar. | **1 bar atas tunggal**, TANPA sidebar, TANPA dual top-bar (`utility-bar` ditiadakan). | Buang `.utility-bar` di `index.html` dan `dashboard.html`, gabungkan informasi esensial ke 1 bar atas tunggal. |
| **Nama 5 Tab Dashboard** | `dashboard.html` (baris 99–105, 53–57) memakai 5 tab lama: `Overview`, `Peserta`, `Setting`, `Rekap Nilai`, `Rekap Juara` (`#panel-overview`, `#panel-peserta`, `#panel-setting`, `#panel-rekap-nilai`, `#panel-rekap-juara`). | 5 tab di `dashboard.html` yang sama untuk Penyelenggara dan Super Admin (dengan penamaan tab sesuai SPEC terbaru). | Ganti nama 5 tab lama beserta ID/label jika SPEC terbaru mengubah penamaannya *(catatan: `.clinerules` saat ini belum memuat daftar nama 5 tab baru)*. |
| **Panel Timer / DP** | `dashboard.html` (baris 62–64, 97, 115–119, 171, 301–350, 358, 468–532, 541) memiliki peran `TIMER`, layar `<section id="panel-timer">`, dan logika stopwatch terpisah. | Tidak ada peran `TIMER` maupun layar Timer terpisah. **Timer & penalti** adalah **panel di Tab 4** yang dioperasikan oleh **Penyelenggara**. | Buang peran `TIMER`, `#panel-timer`, dan handler stopwatch dari shell `dashboard.html`; pindahkan menjadi panel di modul Tab 4 (`tab-rekap-nilai.js`). |
| **Layar Juri** | `dashboard.html` (baris 59–61, 111–113, 206–299, 406–466, 518–523) menanam seluruh UI dan logika layar Juri langsung di inline `<script>` halaman HTML, memanggil `ensureTeamSheet` & `setBlock`. | Peran **Juri (`JJJ`)** tetap ada, namun arsitektur harus bersih & modular (satu file satu tanggung jawab, tidak menumpuk di inline script `dashboard.html`). | Ekstrak layar Juri dari inline script `dashboard.html` ke modul JS terstruktur dan pastikan hanya memakai 3 peran sesuai SPEC. |
| **Live Score** | `livescore.html` (18 baris) sudah minimal tanpa `utility-bar`, memuat `css/style.css`, `js/config.js`, `js/api.js`, `js/livescore.js`. | Layar penuh Live Score kustom tanpa dependensi peran login. | Pertahankan struktur `livescore.html`, lengkapi implementasi `js/livescore.js` dan link PWA bila diperlukan. |

---

## 2. Daftar Fitur dari `superadmin.html` yang Harus Dipindah (BELUM Dipindah)

Sebelum `superadmin.html` dihapus, berikut inventaris fitur di dalamnya yang wajib dipindahkan ke `dashboard.html` (untuk peran `Super Admin`):

1. **Ringkasan KPI Multi-Event** (`#sa-kpi-total`, `#sa-kpi-aktif`, `#sa-kpi-draft`, `#sa-kpi-peserta` — baris 47–64):
   - *Target*: **Tab 1** (`Overview` / tab pertama) saat pengguna masuk sebagai `Super Admin`.
2. **Direktori Seluruh Event & Pindah Ruang Kerja Event** (`#sa-search-event`, `#btn-sa-refresh`, `#sa-events-grid` — baris 73–88):
   - *Target*: **Tab 1** (`Overview` / selector event di bar atas tunggal + daftar event di Tab 1) agar `Super Admin` dapat memilih dan mengelola event mana pun langsung di `dashboard.html`.
3. **Buat Event LKBB Baru** (modal `#panel-create-event` / `#form-create-event` — baris 37, 162–237):
   - Field yang ada: `ce-kode`, `ce-nama`, `ce-pj`, `ce-instansi`, `ce-tanggal`, `ce-status`, `ce-jenjang` (`SD/MI`, `SMP/MTs`, `SMA/SMK/MA`, `Purna/Umum`), `ce-admin-user` (harus diubah istilahnya menjadi **Penyelenggara**), `ce-admin-pin`, `ce-deskripsi`.
   - *Target*: **Tab 1** (aksi `+ Buat Event Baru` khusus `Super Admin`).
4. **Manajemen Akun Penyelenggara per Event** (`#sa-panel-admins`, `#form-sa-admin`, `#sa-admin-tbody` — baris 91–154):
   - Fitur saat ini: pilih event (`sa-adm-event`), mode akun (`PRIMARY` / `EXTRA`), nama lengkap (`sa-adm-nama`), username (`sa-adm-user`), PIN 4–6 digit (`sa-adm-pin`), dan tabel daftar kredensial per event.
   - *Target*: **Tab 2** (`Peserta` / manajemen akun) khusus `Super Admin`, dengan penamaan peran diubah dari `ADMIN` / `Admin Lomba` menjadi **`Penyelenggara (xxx)`**.

---

## 3. Bagian `dashboard.html` yang Harus Dibuang / Diganti (Rencana Pembersihan Berikutnya)

Bagian-bagian spesifik pada `dashboard.html` yang menyimpang dari SPEC dan harus dibuang/diganti pada fase perbaikan berikutnya:

1. **Dual Top-Bar (`utility-bar` + `header.app-header`)**:
   - Baris `16–27`: `<div class="utility-bar">...</div>` (termasuk `#btn-back-superadmin` yang mengarah ke `superadmin.html`).
   - Baris `29–47`: `<header class="app-header">...</header>`.
   - Baris `154–156`: kondisi `if (peran === 'SUPERADMIN') $('btn-back-superadmin').style.display = 'inline';`.
   - *Tindakan*: Ganti menjadi **1 bar atas tunggal** tanpa `utility-bar` dan tanpa link kembali ke `superadmin.html`.
2. **Peran `TIMER` dan Layar Timer Terpisah**:
   - Baris `7`: `<meta name="description">` yang masih menyebut `"5 tab admin/operator, layar Juri, dan layar Timer/Petugas Lapangan."`
   - Baris `62–64`: `<section id="panel-timer" class="tab-panel" hidden>`.
   - Baris `95–97`: `isStaff` (`SUPERADMIN`/`ADMIN`/`OPERATOR`) dan `isTimer` (`peran === 'TIMER'`).
   - Baris `115–119`: state global `timerSelectedNo`, `timerInterval`, `timerStartMs`, `timerElapsedSec`, `timerStartClock`.
   - Baris `129–135`: `roleBadgeClass()` yang masih memetakan `ADMIN`, `OPERATOR`, `TIMER`.
   - Baris `171`: teks `'Layar Timer / Petugas Lapangan (DP)'`.
   - Baris `202`, `358`, `541`: logika tampil/sembunyi `#panel-timer` dan pemanggilan `renderTimerView()`.
   - Baris `301–350`: fungsi `formatSec()` dan `renderTimerView()`.
   - Baris `468–515` & `526–531`: event listener `#tm-start`, `#tm-stop`, `#tm-reset`, `#tm-save-btn`, dan `#tm-team-sel`.
   - *Tindakan*: Hapus total peran `TIMER` dan `#panel-timer`; pindahkan fungsionalitas stopwatch & input penalti menjadi **panel di Tab 4** untuk peran **Penyelenggara**.
3. **Redirect ke `superadmin.html`**:
   - Baris `90–93`: `if (!kodeEvent || kodeEvent === 'PUSAT') { window.location.href = session.peran === 'SUPERADMIN' ? 'superadmin.html' : 'index.html'; return; }`.
   - *Tindakan*: Hapus redirect ke `superadmin.html`; `Super Admin` tetap berada di `dashboard.html`.
4. **Tab Bernama Lama & Inline Script Monolitik**:
   - Baris `53–57` & `99–105`: `#panel-overview`, `#panel-peserta`, `#panel-setting`, `#panel-rekap-nilai`, `#panel-rekap-juara` serta label `Overview`, `Peserta`, `Setting`, `Rekap Nilai`, `Rekap Juara`.
   - Baris `78`: `<script src="js/omr-scanner.js"></script>` (perlu dipastikan apakah tetap dipertahankan di Bagian 6 SPEC terbaru).
   - Baris `81–547`: inline `<script>` 467 baris yang mencampur shell dashboard, layar Juri, dan layar Timer — perlu dirampingkan dan dipisah tanggung jawabnya.

---

## 4. Sinkronisasi `.clinerules` yang Diperlukan

- `.clinerules` di repo saat ini berhenti di Bagian 3 dan masih memuat draf lama (`4 peran`, `Layar Timer/DP`, daftar file tanpa `manifest.json` & `sw.js`).
- Disarankan memperbarui `.clinerules` (Bagian 1–6) agar mencantumkan:
  1. Daftar final **3 peran** (`Super Admin`, `Penyelenggara`, `Juri`).
  2. Penamaan resmi **5 tab** terbaru di `dashboard.html`.
  3. Daftar lengkap file pada **Bagian 6** (termasuk `manifest.json`, `sw.js`, dan status `omr-scanner.js` / modul layar juri).
