# Panduan tes manual AgentDeck

Build ini adalah **PoC CLI eksperimental**, tanpa dashboard. Login A pernah berhasil dan bertahan setelah restart; Anda melaporkan tiga terminal dengan akun berbeda. Refresh, isolasi backend, dispatch paralel dan resource load belum diverifikasi. Lakukan tes berikut sebelum menyatakan multi-account stabil.

## 1. Persiapan

Gunakan **satu tab terminal kontrol di cmux**. Socket default menolak proses dari luar cmux, termasuk terminal Codex. Tidak perlu login cmux cloud dan jangan melonggarkan socket security.

Tutup proses uji lama memakai Ctrl-C di terminal masing-masing, tanpa `/logout`. AgentDeck hanya mengetahui sesi yang dibuat melalui registry-nya; tiga terminal yang sebelumnya dibuka manual tidak diimpor dan tidak akan dihentikan oleh manager. Ini menghindari dua proses memakai profil yang sama di luar registry.

```sh
cd /Users/indra/Documents/mindrakusuma/agentdeck
npm ci --ignore-scripts
npm run build
npm test
npm run agentdeck -- doctor
npm run agentdeck -- init
npm run agentdeck -- profiles
```

Expected: agy dan cmux tersedia; `socketReachable: true` bila dijalankan di terminal cmux yang diizinkan. Profil `account-a` dan `account-b` berstatus `unverified`. Node mungkin menampilkan experimental warning untuk SQLite; itu bukan error login.

## 2. Buka akun pertama

```sh
npm run agentdeck -- start account-a --experimental
```

Kembali ke tab kontrol setelah workspace baru dibuat. Output memberi `session.id`, `workspace_id`, `window_id`, `surface_id` dan state `workspace-open`. State ini hanya berarti cmux mengonfirmasi workspace dibuat, **bukan** agent sudah login/ready.

Di workspace berjudul `AgentDeck:<session-id>`, selesaikan login resmi menggunakan akun A jika diminta. Periksa email pada header CLI secara manual. Jangan masukkan password/token/code di chat atau database AgentDeck. Jangan rename workspace, tambah tab lain, atau pindahkan workspace ke window berbeda selama tes ownership awal.

Jika ada popup Keychain Reset/Cancel, jangan pilih Reset sebagai workaround. Pada uji awal Cancel diikuti login yang berhasil; keberhasilan tersebut tidak membuktikan Keychain dipakai. Bila masalah berulang, catat teks dialog dan berhenti sebelum mengubah Keychain global.

## 3. Buka akun kedua

```sh
npm run agentdeck -- start account-b --experimental
npm run agentdeck -- sessions
```

Login resmi dengan akun B. Pastikan B berbeda dari A, lalu kembali ke A dan pastikan headernya tetap A. Jika B otomatis memakai A atau login B mengubah A, catat **FAIL — identity collision**, stop tes. Jangan melakukan token swapping.

Expected registry: dua session ID dan workspace UUID berbeda. Batas dua sesi berlaku pada sesi **yang dikelola registry**, bukan semua proses di mesin. Profil tambahan bisa didaftarkan, tetapi start ketiga akan ditolak `CAPACITY` selama dua reservasi masih aktif:

```sh
npm run agentdeck -- profile-add account-c
npm run agentdeck -- start account-c --experimental
```

## 4. Uji prompt

Di A ketik `Reply exactly A_READY. Do not use tools or access any files.` Di B ketik versi `B_READY`. Untuk menguji initial prompt pada launch baru, setelah akun terkait sudah pernah login dan sesi lama dihentikan:

```sh
npm run agentdeck -- start account-a --experimental --prompt-file examples/prompt-a.txt
npm run agentdeck -- start account-b --experimental --prompt-file examples/prompt-b.txt
```

File dibaca shell sesaat sebelum launch, maksimal ukuran yang dicek 64 KiB. Tidak disalin ke DB/log aplikasi. Gunakan prompt nonsensitif: isinya masuk argv provider dan dapat terlihat oleh inspeksi proses atau history/transcript provider. Path file dapat tersimpan dalam command/session metadata cmux. Jangan mengubah/menghapus file sebelum provider dimulai. Shell command substitution membuang newline terakhir. Jika login menghalangi initial prompt, kirim marker manual dan catat delivery awal sebagai belum terbukti.

Untuk concurrency, kirim prompt ke A lalu B saat A masih working. Catat waktu mulai/selesai dan pastikan ada overlap; dua respons yang berurutan tidak membuktikan concurrency. Marker hanya membuktikan pengiriman/respons, bukan identitas akun. Periksa header resmi secara terpisah.

## 5. Focus, stop, restart

Ganti `SESSION_A` dan `SESSION_B` berikut dengan UUID dari `sessions`:

```sh
npm run agentdeck -- focus SESSION_A
npm run agentdeck -- stop SESSION_A
npm run agentdeck -- start account-a --experimental
```

Stop menutup **seluruh workspace milik sesi itu**, termasuk proses/tab yang ada di dalamnya. Pastikan pekerjaan penting sudah disimpan. Logout tidak dipanggil. Verifikasi B tetap aktif dan restart A tetap memakai akun A tanpa login ulang atau popup. Ulangi untuk B. Jangan menganggap database registry sebagai bukti identitas.

CLI tidak berjalan sebagai daemon. Menutup tab kontrol tidak otomatis menghentikan agent. Saat membuka kembali tab kontrol:

```sh
cd /Users/indra/Documents/mindrakusuma/agentdeck
npm run agentdeck -- reconcile
npm run agentdeck -- sessions
```

`reconcile` mengecek keberadaan workspace dan judul ownership. Workspace masih ada tidak berarti proses agy masih hidup; bila Anda keluar dari agy lewat Ctrl-C, close workspace tersebut dengan `stop` untuk membebaskan reservasi. Window yang hilang/tidak dapat di-query menghasilkan `unknown`, bukan tebakan bahwa sesi sudah selesai.

## 6. Kegagalan yang perlu diuji

| Skenario | Hasil yang diharapkan |
|---|---|
| Start tanpa `--experimental` | Ditolak; tidak meluncurkan agent |
| Start profil yang sudah aktif di registry | `PROFILE_BUSY` |
| Start sesi ketiga | `CAPACITY` |
| Akses socket dari luar cmux | `CMUX_UNAVAILABLE`, tanpa reservation baru |
| Workspace di-rename manual | Focus/stop ditolak `OWNERSHIP_MISMATCH` |
| cmux tidak merespons saat create | Sesi `unknown`, tidak retry launch otomatis |
| Workspace ditutup manual | `reconcile` menandai closed bila list berhasil |
| ID dari terminal manual/unregistered | `SESSION_NOT_FOUND` |

Jika create timeout dan tidak ada UUID target, inspeksi cmux secara manual. Cari workspace berjudul `AgentDeck:<session-id>`, hentikan/tutup jika ada. Hanya **setelah memastikan tidak ada workspace/proses terkait**:

```sh
npm run agentdeck -- resolve-unknown SESSION_ID --confirmed-closed
```

Ini mencatat konfirmasi manual dan membebaskan reservasi. Perintah ini tidak menghentikan proses, tidak memperbaiki credential, dan tidak menandai autentikasi berhasil. Jika manager crash saat `launching`, jalankan `reconcile` dahulu agar status menjadi `unknown`.

## 7. Refresh dan resource

Biarkan dua sesi tetap hidup sampai melewati refresh alami provider, lalu kirim marker lagi dan periksa A/B. Tidak perlu membaca atau mengubah token. Masa refresh tidak diketahui berarti hasil tetap `NOT TESTED`. Uji revoke/logout hanya di akun uji disposable setelah memahami dampak global.

Di Activity Monitor ukur RSS seluruh process tree, CPU idle/peak, memory pressure dan swap; jangan hitung shared backend dua kali. Target manager idle <100 MiB dan CPU <1% adalah target desain; total dua agent pada M4 16 GiB belum diukur. Karena CLI keluar setelah command selesai, ia tidak memiliki daemon idle.

## 8. Laporkan hasil

Gunakan alias A/B, tanpa email atau secret:

```text
agy version:
cmux version:
A login / restart:
B login / restart:
A tetap A setelah B login:
Parallel marker + waktu overlap:
Refresh:
Popup Keychain (teks tanpa password):
RSS / CPU / memory pressure:
Case FAIL / UNKNOWN:
```

Referensi lengkap acceptance gate: [two-account-protocol.md](research/two-account-protocol.md). Dukungan produk terpisah: [FAQ Google](https://antigravity.google/docs/faq) menyatakan wrapper aplikasi/agent pihak ketiga pada consumer plan tidak didukung; technical PASS tidak otomatis menjadikan build ini MVP yang didukung resmi.
