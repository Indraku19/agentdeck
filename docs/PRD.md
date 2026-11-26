# AgentDeck — PRD awal

Status: rancangan kondisional; 26 November 2026. Authentication gate belum lulus. Akun pengguna personal; FAQ Google menyatakan consumer wrapper tidak didukung. Dukungan resmi harus diselesaikan sebelum implementasi MVP meskipun uji teknis nantinya lulus.

## Arah produk yang diperbarui

AgentDeck ditujukan sebagai alternatif Orca + Flow yang lebih ringan. Target akhirnya orkestrasi lintas akun/provider, dengan project context bersama: Antigravity lebih dahulu, kemudian Codex dan Claude Code melalui subscription CLI. Satu project dapat mencakup beberapa repo; agent menerima brief, aturan, keputusan, progres dan referensi artefak yang relevan, tanpa membagikan percakapan privat secara otomatis.

Board Kanban menjadi halaman utama project. Satu kartu adalah task, dengan detail/chat/changes/context di panel kanan. Orchestrator menyiapkan draft backlog untuk ditinjau; workflow manual, plan-and-approve dan automatic nantinya memakai engine serta permission model yang sama. Handoff ke akun lain tetap pilihan eksplisit pengguna.

Prototype UI sudah tersedia untuk menilai alur tersebut dengan data demo. UI tidak mengakses SQLite CLI atau menjalankan agent, dan ketiga mode workflow belum dieksekusi. Lihat [ui-prototype.md](ui-prototype.md) untuk cakupan aktual dan QA.

## Masalah dan pengguna

Developer macOS yang memiliki akun personal/work atau project client berbeda ingin dua agent Antigravity berjalan bersamaan tanpa logout/login berulang. Akun dipilih secara eksplisit oleh pengguna, dan identitas harus dapat diverifikasi sebelum menjalankan task.

## Sasaran

- Dua akun sah, dua sesi simultan, workspace terpisah, resume setelah restart.
- Pengelola lokal ringan berbasis Node.js/TypeScript dan SQLite metadata.
- Terminal, permission prompt dan interaksi agent tetap di cmux/agy resmi.
- Pengguna dapat melihat akun yang dipilih, status belum diverifikasi, status proses, dan alasan task gagal.

## Cakupan MVP setelah gate

CLI untuk profile registration, login handoff resmi, start/list/focus/stop sesi, dispatch prompt ke akun pilihan, dan resume conversation terikat profil. Local status view sederhana hanya setelah core stabil. Account identity dari adapter/provider resmi atau observasi yang jelas sumbernya; label profile tidak diperlakukan sebagai identitas terautentikasi.

Di luar cakupan: terminal emulator, IDE, inference proxy, cloud synchronization, token vault buatan sendiri, auto-rotation berdasarkan kuota, quota scraping dan private API. Tidak menjanjikan dukungan akun personal paralel sebelum diuji.

## Acceptance criteria

1. Seluruh case autentikasi di protokol dua akun PASS pada versi terpin.
2. Dispatch A tidak masuk sesi B; resume yang salah ditolak sebelum eksekusi.
3. Status launching/running/waiting-user/exited/failed/unknown dibedakan; terminal text tidak dianggap API status yang andal.
4. Limit hanya menghentikan/mengantrikan akun terkait. Tidak memilih akun lain otomatis.
5. DB dan log aplikasi tidak memuat raw credential, authorization code atau OAuth URL.
6. Hanya sesi milik AgentDeck yang dapat dihentikan, berbasis reference terverifikasi.
7. Target awal overhead manager idle RSS <100 MiB, CPU idle <1%, concurrency default dua. Ini target, belum hasil ukur. Anggaran keseluruhan dua agent ditetapkan setelah PoC di RAM 16 GB; memory pressure harus tetap terkendali.

## User flow

Daftarkan profil → login di aplikasi resmi → verifikasi identitas → pilih profil dan workspace → mulai sesi cmux → lihat izin/hasil di terminal → fokus atau stop. Jika identitas ambigu, dispatch ditolak sampai diverifikasi. Tidak ada login ulang tersembunyi.

## Risiko produk

Global keyring collision adalah risiko kelayakan utama. Jika tidak ada mekanisme independen yang resmi atau terbukti stabil, hentikan MVP multi-account pada macOS user tunggal dan dokumentasikan alternatif (user OS terpisah atau enterprise ADC) beserta perubahan UX/billing. Jangan mengubah tujuan diam-diam menjadi account switcher.
