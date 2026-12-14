# Perbaikan Pemuatan Layer Pola Ruang (.pmtiles) untuk Cloudflare Pages

Menangani kegagalan pemuatan file `.pmtiles` (khususnya layer Pola Ruang RTRW serta arsip RDTR dan Struktur Ruang) saat aplikasi dideploy ke Cloudflare Pages melalui kombinasi optimasi header HTTP Range/CDN, normalisasi nama aset, dan mekanisme fallback pembacaan arsip yang tangguh.

## User Review & Critical Decisions

> [!IMPORTANT]
> Pertanyaan klarifikasi telah disajikan pada tahap sebelumnya dan belum ada preferensi khusus yang dipilih. Rencana di bawah menggunakan pendekatan **perbaikan penuh siap-deploy langsung di Cloudflare Pages (Recommended)** tanpa memerlukan konfigurasi bucket eksternal (Cloudflare R2), namun tetap kompatibel jika suatu saat file dipindahkan ke R2.

- **Keputusan Rekomendasi 1 — Strategi Pembacaan PMTiles**: Menggunakan custom PMTiles `Source` yang memprioritaskan HTTP `Range` request (`206 Partial Content`), namun otomatis beralih ke pengunduhan penuh ke memori (`ArrayBuffer`) jika Cloudflare Pages mengembalikan `200 OK`, memotong `Content-Length`, atau menyisipkan kompresi edge (`gzip`/`br`).
- **Keputusan Rekomendasi 2 — Normalisasi Nama File Pola Ruang**: Mengganti nama aset Pola Ruang RTRW dari nama yang mengandung spasi dan tanda kurung (`... (erase).pmtiles`) menjadi slug URL-safe huruf kecil tanpa spasi agar tidak bermasalah pada pencocokan aset statis dan aturan redirect Cloudflare Pages.
- **Keputusan Opsional — Dashboard Cloudflare**: Selain konfigurasi file header di proyek, disertakan panduan singkat menonaktifkan kompresi otomatis untuk ekstensi `.pmtiles` di Cache Rule Cloudflare apabila menggunakan custom domain di balik proxy Cloudflare.

---

## 1. Overview & Core Concept

- **Mengapa Gagal di Cloudflare Pages**:
  1. **Konflik HTTP Range Request & Kompresi Edge Cloudflare**: Pustaka `pmtiles` mengirim header `Range: bytes=...` dan menuntut respons `206 Partial Content` dengan byte mentah yang panjangnya persis sesuai permintaan. Di Cloudflare Pages, kompresi otomatis (`gzip`/`br`), penghapusan/perubahan `Content-Length`, atau pengembalian status `200 OK` menyebabkan parser `pmtiles` langsung gagal (*"Server returned no content-length header or content-length exceeding request"* atau *"Wrong magic number"*).
  2. **Karakter Khusus pada Nama File**: Aset Pola Ruang RTRW memiliki spasi dan tanda kurung `(...)` yang rawan gagal dicocokkan oleh aturan asset routing atau menghasilkan fallback HTML (`index.html`) alih-alih file biner.
  3. **Belum Ada Header Khusus & Penanganan Error UI**: Proyek belum memiliki konfigurasi header Cloudflare Pages untuk file `.pmtiles`, dan kegagalan inisialisasi arsip sebelumnya hanya dicatat di konsol browser tanpa pemberitahuan atau tombol muat ulang bagi pengguna.
- **Target Pengguna**: Admin/operator aplikasi SinTaru Kabupaten Purworejo dan masyarakat umum yang mengakses peta Cek ITR melalui deployment Cloudflare Pages.
- **Manfaat Utama**: Layer Pola Ruang RTRW (6,3 MB) serta seluruh layer `.pmtiles` lainnya dapat dimuat konsisten di lokal maupun Cloudflare Pages, baik dengan dukungan `Range` maupun fallback otomatis.

---

## 2. User Experience & Visual Design

- **Alur Pengguna (Loading, Error & Recovery)**:
  - *State Normal*: Saat pengguna membuka peta dan mengaktifkan layer Pola Ruang atau Struktur Ruang, data tile vektor dirender mulus tanpa perubahan tampilan antarmuka utama.
  - *State Gagal / Fallback*: Jika browser atau jaringan mengalami kendala saat mengambil arsip `.pmtiles`, kartu kontrol layer pada panel sidebar peta menampilkan status ringkas penyebab kegagalan (misalnya respons HTML/404 atau koneksi gagal) beserta tombol aksi **Muat Ulang Layer** tanpa memblokir peta dasar.
- **Identitas Visual & Konsistensi Tema**:
  - Mempertahankan penuh sistem desain **SinTaru Kabupaten Purworejo** (palet permukaan `#FAF7FB`, teks `#2E0B38`, aksen `#15803D`, tipografi `Onest` dan `JetBrains Mono`).
  - Indikator status error/muat ulang menggunakan gaya kartu status ringan dan tombol inline yang menyatu dengan panel kontrol layer yang sudah ada.

---

## 3. Key Product Decisions & Trade-Offs

- **Keputusan 1 — Custom Resilient PMTiles Source dengan Fallback In-Memory**:
  - *Pendekatan*: Membungkus akses jaringan `.pmtiles` dengan sumber data khusus yang menguji HTTP `Range` terlebih dahulu, memvalidasi header biner `PMTiles` (menolak respons `text/html` dari SPA fallback), lalu otomatis mengunduh penuh arsip ke memori satu kali jika `Range` tidak didukung atau terkompresi oleh CDN.
  - *Alasan*: Ukuran seluruh file `.pmtiles` pada proyek ini relatif ringkas (9 KB hingga 6,3 MB, di bawah batas 25 MiB per file Cloudflare Pages), sehingga fallback ke memori tetap cepat dan menjamin peta selalu tampil meski pengaturan proxy Cloudflare belum diubah.
  - *Alternatif yang Dipertimbangkan*: Memindahkan seluruh file ke Cloudflare R2. Ditolak sebagai syarat wajib agar pengguna bisa langsung deploy satu repositori ke Cloudflare Pages tanpa menyiapkan layanan penyimpanan tambahan.
- **Keputusan 2 — Konfigurasi Header Cloudflare Pages (`no-transform` & CORS)**:
  - *Pendekatan*: Menambahkan konfigurasi header statis Cloudflare Pages khusus pola `/*.pmtiles` dengan `Content-Type: application/vnd.pmtiles`, `Accept-Ranges: bytes`, `Cache-Control: public, max-age=86400, no-transform`, serta header `Access-Control-Allow-Origin` dan `Access-Control-Expose-Headers`.
  - *Alasan*: Memberi sinyal eksplisit ke edge CDN agar tidak melakukan transformasi/kompresi ulang terhadap payload `.pmtiles` dan mengekspos `Content-Range` serta `ETag` ke browser.
- **Keputusan 3 — Penamaan Aset URL-Safe**:
  - *Pendekatan*: Mengubah nama aset Pola Ruang RTRW menjadi huruf kecil dengan garis bawah tanpa spasi maupun tanda kurung, lalu memperbarui seluruh referensi pemanggilan di aplikasi.
  - *Alasan*: Menghindari perbedaan encoding `%20` / `(` / `)` antar server statis, bundler, dan aturan routing Cloudflare Pages.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

- **Diagram Arsitektur Alur Pemuatan PMTiles**:

```text
┌────────────────────────────────────────────────────────────────────┐
│                   Antarmuka Peta & Kontrol Layer                   │
│   (Toggle Pola Ruang / RDTR / Struktur + Status & Tombol Retry)    │
└─────────────────────────────────┬──────────────────────────────────┘
                                  │ init() / renderTileToCanvas()
                                  ▼
┌────────────────────────────────────────────────────────────────────┐
│               PmtilesVectorLayerController (Leaflet)               │
└─────────────────────────────────┬──────────────────────────────────┘
                                  │ PMTiles(ResilientSource)
                                  ▼
┌────────────────────────────────────────────────────────────────────┐
│                    ResilientPmtilesSource                          │
│  1. Request HTTP Range (bytes=offset-end)                          │
│  2. Validasi: bukan text/html, status 206, & magic bytes "PM"      │
│  3. Jika Range gagal / 200 OK / ETag / kompresi CDN bermasalah:    │
│     ──► Fallback: Fetch 1x full ArrayBuffer ──► Slice di Memori    │
└─────────────────────────────────┬──────────────────────────────────┘
                                  │ HTTPS GET / Range
                                  ▼
┌────────────────────────────────────────────────────────────────────┐
│               Cloudflare Pages Static Asset Edge                   │
│  • Aset .pmtiles URL-safe (<= 6,3 MB, di bawah batas 25 MiB)       │
│  • Header khusus: no-transform, Accept-Ranges: bytes, MIME & CORS  │
└────────────────────────────────────────────────────────────────────┘
```

- **Model Data & State**:
  - Setiap arsip `.pmtiles` (Pola Ruang RTRW, RDTR PWJ-KTA, RDTR Border YIA, Struktur Ruang Transportasi, Struktur Perkotaan) memiliki state status pemuatan (`loading` | `ready` | `error`), pesan error diagnostik singkat bila gagal, dan aksi muat ulang independen.
  - Cache memori fallback pada `ResilientPmtilesSource` hanya dialokasikan secara *lazy* jika mode `Range` terdeteksi gagal pada runtime.
- **Pemetaan Interaksi & State**:
  - Saat aplikasi dibuka, kelima controller PMTiles diinisialisasi paralel; jika `Range` berjalan normal pada Cloudflare Pages, hanya header + tile viewport yang diunduh.
  - Jika Cloudflare mengembalikan respons `200 OK` tanpa panjang yang cocok atau header `Content-Encoding` mengganggu offset byte, source otomatis beralih ke full-buffer slice dan melanjutkan rendering layer tanpa error ke pengguna.
  - Jika file benar-benar tidak ditemukan (`404`) atau dibajak SPA fallback menjadi HTML (`text/html`), error tertangkap jelas dan ditampilkan pada panel layer terkait beserta tombol **Coba Lagi**.
