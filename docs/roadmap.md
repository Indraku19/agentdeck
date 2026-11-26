# Implementation roadmap

## Status prototype UI

Atas keputusan desain pengguna, Kanban dijadikan pusat workspace dengan chat per task, warna minimal gelap dan label English. Prototype React/Vite sudah mengimplementasikan interaksi demo, shared context inspector, review backlog, handoff, akun/activity dan responsive layouts. Ini berjalan terpisah dari core CLI. Integrasi service/ACP, autentikasi nyata, context indexing, scheduler/workflow engine dan packaging Tauri tetap pekerjaan berikutnya; tidak dianggap selesai oleh simulasi UI.

## Phase 0 — Research & Authentication Feasibility (aktif)

Audit lima repository terpin, dokumentasi resmi dan executable lokal. Siapkan command plan dua profil dan tests tanpa token. Jalankan PoC dua login melalui cmux; ukur identity collision, backend reuse, restart, refresh, revoke dan resource usage. Deliverables: research report, evidence matrix, PoC dan dokumen desain.

Exit: acceptance gate dua akun PASS **dan** jalur produk didukung provider. Saat ini keduanya belum terpenuhi; akun pengguna personal dan FAQ membatasi consumer wrapper. Jika collision, hentikan jalur profil filesystem dan evaluasi mekanisme resmi lain. Jangan memperbaiki collision dengan token swapping.

## Phase 1 — Headless MVP core (setelah GO)

Atas arahan pengguna untuk build dahulu dan tes manual nanti, sebagian core dibuat sebagai **prototype eksperimental**: SQLite profile/session registry, cmux launch/list/focus/stop/reconcile, dua reservasi maksimum, initial prompt file, dan recovery unknown. Ini bukan pernyataan authentication gate lulus atau rilis MVP stabil. Manual runtime verification masih diperlukan.

SQLite registry/migrations, provider auth capability gate, cmux adapter tervalidasi, explicit account/workspace binding, start/list/focus/stop, dua sesi maksimum dan ownership reconciliation. Estimasi awal 3–5 hari kerja setelah auth contract stabil.

Exit: dua sesi nyata bisa dikelola setelah restart manager tanpa salah target, metadata tanpa credential, overhead manager diukur.

## Phase 2 — Prompt dan session reliability

Dispatch idempotency, explicit conversation resume, readiness detection, failure/unknown recovery, bounded queues per akun dan version compatibility checks. Estimasi 3–5 hari; stop/reconnect/limit tidak merotasi akun.

Exit: integration tests serta real two-account regression lulus; tidak ada duplicate dispatch saat reconnect.

## Phase 3 — Minimal local interface

Local status view opsional setelah core teruji. Identitas, status, pilih workspace, focus cmux. Tidak menambahkan terminal renderer atau IDE. Estimasi 2–4 hari, disesuaikan hasil core dan pilihan UX pengguna.

## Phase 4 — Packaging dan hardening

macOS ARM64 distribution, permissions, crash/log review, dependency/license inventory, resource soak test dan update policy. Estimasi 2–4 hari. Rilis hanya dengan batas versi yang didukung serta dokumentasi kelemahan isolasi UID yang jelas.

Estimasi adalah planning ranges, bukan komitmen. Phase 0 bergantung pada dua login manual, cmux, dan waktu refresh alami; tidak dapat dipercepat dengan mengasumsikan keberhasilan.
