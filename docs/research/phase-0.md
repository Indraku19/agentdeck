# Phase 0 — Research & Authentication Feasibility

Audit 26 November 2026; source snapshots lengkap di [references.json](references.json). Workspace awal kosong; Git dan tooling Phase 0 dibuat pada sesi ini. Audit ini membaca jalur yang relevan, bukan audit keamanan menyeluruh seluruh dependency semua produk.

## Keputusan saat ini

**HOLD MVP.** Isolasi teknis dua akun personal belum diuji. Jalur resmi yang menjamin dua sesi consumer independen di macOS user yang sama belum ditemukan dalam sumber yang diperiksa. Akun pengguna dikonfirmasi sebagai Personal Google / AI Pro / Ultra. Ada gate dukungan produk tambahan: [FAQ resmi Google](https://antigravity.google/docs/faq) membatasi penggunaan headless CLI untuk scripting/CI dan menyatakan wrapper aplikasi/agent pihak ketiga tidak didukung pada consumer plan. Ini pernyataan dukungan provider yang harus diselesaikan sebelum MVP; bukan temuan bahwa semua penggunaan terminal biasa dilarang.

Jangan menyimpulkan autentikasi paralel mustahil: mekanisme selector/scope pada versi tertentu masih perlu diverifikasi. Jangan menyimpulkan berhasil dari README, nama profil, keberadaan token file atau respons model. Kelayakan teknis dan dukungan resmi adalah dua gate berbeda; hasil teknis PASS tidak otomatis menghapus gate produk.

## Lingkungan terverifikasi

macOS 26.7.2, `arm64`; Node 24.21.0; `agy` 1.5.14 pada `~/.local/bin/agy` adalah Mach-O ARM64. `--help` mengonfirmasi print, interactive prompt, conversation resume dan ACP tersedia. Tidak ada opsi account/profile isolation di top-level help yang diamati. `GEMINI_HOME` dan scoped keyring tidak boleh dianggap kontrak resmi hanya dari referensi.

cmux belum tersedia saat baseline doctor, kemudian berhasil dipasang (app/CLI 0.65.2 (113), cask 0.65.2.2); Mach-O universal memuat ARM64. Default socket membatasi akses ke proses turunan cmux: manager dari terminal eksternal ditolak. Uji langsung memakai UI terminal cmux tanpa melonggarkan akses socket. Status terkini di [environment.json](environment.json). `sysctl` mengonfirmasi Apple M4 dan 17.179.869.184 byte RAM (16 GiB); throughput/RSS dua agent belum diukur. Kompatibilitas binary ARM64 tidak membuktikan concurrency memenuhi anggaran memori.

## Audit repository

### mqnoy/orca-antigravity-flow

[worker/main.mjs](https://github.com/mqnoy/orca-antigravity-flow/blob/b88a571ee17fbaa331b03f273f35db8b128afe46/worker/main.mjs) memuat:

- `buildAgyCommand` (sekitar 199–263): override HOME/GEMINI_HOME; command terminal menambahkan SSH_CONNECTION dan mengosongkan DBus. Prompt lewat `-i` atau file yang dibaca shell. Ini kandidat pemisahan file; DBus tidak mengisolasi macOS Keychain.
- `checkAccountAuthStatus` (sekitar 901–975): membaca beberapa kandidat token/account files; keberadaan field token atau teks nonkosong diperlakukan sebagai login. Itu bukan verifikasi live identity atau independensi refresh.
- `fetchAccountQuota` (sekitar 1030–1090): menjalankan `agy -p /usage` dengan timeout; sanitasi environment menghapus sejumlah shared LS variables. Launch interactive dan quota check memiliki environment berbeda, sehingga satu jalur tidak membuktikan jalur lain aman.
- Login command sekitar 1809 memakai HOME/GEMINI_HOME dan DBus berbeda lagi. Perlu uji masing-masing execution path.

Manifest menyatakan MIT, plugin trusted worker dengan terminal send/read serta workspace write. Runtime plugin Node/Orca, tidak memberikan bukti ARM64 authentication. Ambil gagasan account/workflow binding; jangan adopsi status login berbasis keberadaan file atau menganggap spoof SSH sebagai mekanisme resmi.

### stablyai/orca

[native-macos-credentials.ts](https://github.com/stablyai/orca/blob/3e227259249d2daa02ce89f927036bb931fcd1b1/src/main/antigravity/native-macos-credentials.ts) mengakses target Keychain default `gemini` / `antigravity`. [native-account-service.ts](https://github.com/stablyai/orca/blob/3e227259249d2daa02ce89f927036bb931fcd1b1/src/main/antigravity/native-account-service.ts) `selectAccount` menulis credential terpilih ke backend aktif lalu readback; `prepareForLaunch` memeriksa bahwa akun terpilih masih aktif. Ini account switching dengan integrity checks, bukan bukti isolasi akun paralel.

[native-credential-backend.ts](https://github.com/stablyai/orca/blob/3e227259249d2daa02ce89f927036bb931fcd1b1/src/main/antigravity/native-credential-backend.ts) membedakan keyring, file store remote/WSL dan fallback marker. Ia menolak authority ambigu saat fallback. [antigravity-host-acp.ts](https://github.com/stablyai/orca/blob/3e227259249d2daa02ce89f927036bb931fcd1b1/src/main/antigravity/antigravity-host-acp.ts) menjelaskan bahwa host agy memakai login/history sendiri dan GEMINI_HOME pada binding itu bukan isolator sign-in. Jalur managed pada [antigravity-agy-orca-home.ts](https://github.com/stablyai/orca/blob/3e227259249d2daa02ce89f927036bb931fcd1b1/src/main/antigravity/antigravity-agy-orca-home.ts) memakai `--gemini-dir`/`--app-data-dir`; jangan menyamakan jalur ACP managed dengan `agy` interaktif di terminal.

[agent-launch-prompt-delivery.ts](https://github.com/stablyai/orca/blob/3e227259249d2daa02ce89f927036bb931fcd1b1/src/main/agent-launch/agent-launch-prompt-delivery.ts) membedakan journaled, handoff terminal dan unconfirmed. Pelajaran utama: PTY write tidak membuktikan prompt dikonsumsi. ACP memiliki structured session/operation IDs; terminal memerlukan status tidak pasti ketika acceptance tidak teramati.

MIT; distribution scripts menyediakan target macOS ARM64. Tidak perlu mengadopsi keseluruhan Electron IDE/dependency graph untuk manager ringan. Tidak menjalankan native account/token read functions Orca pada mesin pengguna.

### manaflow-ai/cmux

[CLI/CMUXCLI+TerminalCreation.swift](https://github.com/manaflow-ai/cmux/blob/fcb16b6718a5bb1999b06615b3a2d2dc0545654d/CLI/CMUXCLI%2BTerminalCreation.swift) meneruskan command awal sebagai `initial_input` ke `workspace.create`, dengan Enter; shell menafsirkan string tersebut. [docs/cli-contract.md](https://github.com/manaflow-ai/cmux/blob/fcb16b6718a5bb1999b06615b3a2d2dc0545654d/docs/cli-contract.md) merinci workspace/surface IDs, CLI dan environment workspace yang dapat disimpan ke disk. `--layout` dapat mengabaikan command awal. Karena itu gunakan argv CLI, quote shell secara ketat, tanpa secret dalam command/env manifest, dan hindari layout pada PoC.

Execution layer cocok: native Swift/AppKit + Ghostty, PTY dan socket API sudah ada. Release workflow memverifikasi ARM64/x86_64; deployment target source macOS 14.0. Source HEAD lebih baru bisa berbeda dari release terpasang; capability/help runtime tetap harus diperiksa.

[LICENSE](https://github.com/manaflow-ai/cmux/blob/fcb16b6718a5bb1999b06615b3a2d2dc0545654d/LICENSE) menyatakan default GPL-3.0-or-later dengan komponen server tertentu berlisensi berbeda. Gunakan cmux sebagai aplikasi eksternal; jika kelak membundel/menyalin komponen, lakukan license review terpisah. Tidak membangun terminal lagi.

### herdrdev/herdr

[src/integration/targets.rs](https://github.com/herdrdev/herdr/blob/e8d7d9705a7a2c89cef4dd42079379f05685af87/src/integration/targets.rs) memasang lifecycle hooks Antigravity; [src/integration/env.rs](https://github.com/herdrdev/herdr/blob/e8d7d9705a7a2c89cef4dd42079379f05685af87/src/integration/env.rs) menyebut hooks global di `~/.gemini/config`, berbeda dari runtime files di `~/.gemini/antigravity-cli`. Ini observabilitas session, bukan OAuth isolation.

[src/cli/agent/bindings.rs](https://github.com/herdrdev/herdr/blob/e8d7d9705a7a2c89cef4dd42079379f05685af87/src/cli/agent/bindings.rs) mendefinisikan prompt/await, termasuk kegagalan ketika agent blocked atau tak teramati mulai working. [src/persist/writer.rs](https://github.com/herdrdev/herdr/blob/e8d7d9705a7a2c89cef4dd42079379f05685af87/src/persist/writer.rs) menyimpan snapshot/recovery history. Pelajaran: state machine dan readiness eksplisit; jangan membaca terminal text sebagai bukti turn completion.

Apache-2.0, Rust TUI/PTY/VT runtime. Release workflow mencantumkan `aarch64-apple-darwin`; build tidak dijalankan. Tidak memakai terminal runtime Herdr bersamaan dengan membangun runtime baru; cmux tetap pilihan execution layer.

### shyim/agm

[internal/credstore/credstore.go](https://github.com/shyim/agm/blob/064861a1e26088fe8ac914188fe883e0fc11b982/internal/credstore/credstore.go) memakai konstanta service/account global. Writer macOS menghapus matching item, menulis item pengganti dan mengizinkan akses luas (`-A`). Credential melewati argv `security -w`; berpotensi terlihat pada inspeksi proses. Jangan adopsi pola tersebut.

[internal/api/api.go](https://github.com/shyim/agm/blob/064861a1e26088fe8ac914188fe883e0fc11b982/internal/api/api.go) mendefinisikan client OAuth pihak produk dan flow loopback. Pada path yang diaudit, authorization URL/callback tidak memiliki validasi state/PKCE yang terlihat. Reuse client produk pihak lain tidak menjadi bukti integrasi resmi yang didukung. AgentDeck tidak menyalin client constants atau menerapkan flow itu.

[internal/crypto/crypto.go](https://github.com/shyim/agm/blob/064861a1e26088fe8ac914188fe883e0fc11b982/internal/crypto/crypto.go) memakai AES-GCM, tetapi master key default disimpan di `.mk` berdekatan dengan store. Enkripsi ini tidak memberi boundary terhadap pembaca yang dapat mengakses kedua file. `auto-switch` berdasarkan quota bertentangan dengan constraint proyek dan tidak digunakan.

Go memiliki jalur darwin, tetapi binary/build ARM64 tidak diuji. README menunjuk LICENSE, sementara file LICENSE tidak ada pada snapshot; jangan menyalin implementasinya tanpa izin/lisensi yang jelas.

## Mekanisme resmi dan batas bukti

| Jalur | Bukti resmi | Independen per akun pada mesin ini? |
|---|---|---|
| Personal browser OAuth + keyring | [Authenticate](https://antigravity.google/docs/install) | Belum; dokumen menyebut local credential sharing |
| SSH OAuth manual | Authenticate | Flow login resmi; bukan bukti isolasi Keychain macOS lokal |
| Enterprise / Google Cloud ADC | Authenticate | Kandidat per-process credentials, billing/entitlement berbeda; belum diuji |
| Gemini API key dengan provider setting | Authenticate | Jalur key resmi; bukan dua sesi subscription personal |
| SDK enterprise/API key | Authenticate + SDK docs | Alternatif riset, bukan implementasi Node manager saat ini |
| HOME/GEMINI_HOME, profile IDE | Referensi pihak ketiga | Pemisahan file kandidat saja |

String binary lokal menyebut `AGY_ACCOUNT` dan `ANTIGRAVITY_CREDENTIAL_SCOPE`. Keberadaan string bukan kontrak, tidak menjelaskan provisioning/refresh/keyring namespace, dan belum ada dokumentasi resmi terkait yang ditemukan. Tidak digunakan pada PoC. Antigravity proprietary binary bukan source terbuka yang dapat diaudit sepenuhnya; klaim internalnya dibatasi pada observasi executable dan dokumentasi.

[Changelog resmi v1.5.9](https://antigravity.google/docs/changelog) menjelaskan fallback file untuk sisa sesi ketika write Keychain gagal, agar dialog Keychain tidak berulang pada setiap refresh. Ini tidak menjanjikan isolasi antar-akun atau menghilangkan dialog pada process restart. Pada uji A pengguna memilih Cancel pada popup Reset/Cancel; provider membuat file credential berizin 0600 di profil kandidat. Hanya metadata file diperiksa; pembuktian persistence dan authority harus berasal dari perilaku restart/identitas, bukan membaca token.

## Security dan kelayakan

Credential tetap milik provider; metadata manager tidak memiliki secret. Jangan impor credential, menyalin token ke SQLite, menyimpan terminal transcript atau OAuth URL/code. Direktori 0700 mengurangi akses user lain tetapi bukan sandbox UID yang sama; agent dapat membaca file lain sesuai permission. Shared backend, browser SSO dan credential store dapat tetap berbagi identitas walau folder berbeda.

PoC memverifikasi tooling dan pemisahan file/environment. Login interaktif A serta short restart tanpa popup telah dikonfirmasi pengguna; header A terlihat setelah restart. Popup Keychain awal menawarkan Reset/Cancel dan pengguna memilih Cancel. Pengguna melaporkan tiga terminal dengan tiga akun berbeda; independensi backend, overlap request serta refresh belum diverifikasi. Atas arahan pengguna, uji interaktif dihentikan dan core CLI SQLite/cmux dibangun untuk tes manual berikutnya. [Protokol dua akun](two-account-protocol.md) memuat collision stop condition, restart/resume, refresh/revoke, host invariance, resource measurements, dan definisi GO/FAIL/UNKNOWN. Hasil aktual diperbarui di [live-test.md](live-test.md), instruksi di [manual-testing.md](../manual-testing.md).

**Rekomendasi:** selesaikan uji observasi direct official CLI; jangan membangun dashboard. Untuk target consumer, minta klarifikasi/dukungan resmi provider atau ubah requirement secara eksplisit ke jalur enterprise/API yang didukung sebelum MVP. Pisahkan bukti feasibility teknis dari persetujuan dukungan produk. User OS terpisah/VM mungkin memberi boundary lebih kuat tetapi menambah UX dan memory cost; belum diuji dan bukan rekomendasi final.
