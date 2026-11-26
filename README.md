# AgentDeck

Lightweight, local-first multi-account AI coding agent manager untuk macOS Apple Silicon. **UI Kanban kini terhubung ke local application service dan SQLite (`workspace.db`), termasuk project/repository onboarding, Git worktree per task, real diff inspection, dan real repository context indexing. Runtime agent nyata, ACP, isolasi dua akun, dan orkestrasi otomatis belum terhubung; MVP stabil belum dirilis.**

## Menjalankan UI & Local Workspace Service

```sh
npm ci --ignore-scripts
npm run dev
```

`npm run dev` menjalankan local workspace service (`http://127.0.0.1:4317`) dan Vite dev server (`http://127.0.0.1:5173`) bersama-sama dengan proxy `/api` dan `/healthz`. Untuk build produksi dan single-origin serving:

```sh
npm run build
npm run serve
```

Lalu buka `http://127.0.0.1:4317/`. Semua listener hanya mengikat loopback (`127.0.0.1`), bukan LAN. Opsional: atur `AGENTDECK_ALLOWED_ROOTS` (dipisahkan `;` atau `:`) untuk membatasi direktori tempat repository Git lokal dapat ditautkan.

## Status Implementasi Saat Ini

### 1. Yang sudah berfungsi (UI + Local Service + SQLite + Git Engine)

- **Persisten di SQLite (`.agentdeck/workspace.db`)**: daftar project dan repository, state board, task, brief, acceptance criteria, percakapan, antrean instruksi, activity log, context revisions per project, immutable context packets, dan preferences tersimpan terpisah dari `metadata.db` CLI (schema v2 dengan migrasi otomatis dari v1).
- **Project & repository onboarding**: buat/perbarui/hapus project dengan path repository Git lokal nyata (`validateGitRepo`), lengkap dengan guardrail terhadap path relatif, direktori sistem, non-Git, atau penghapusan repo yang masih dipakai task.
- **Git worktree terisolasi & real Changes tab**: buat/hapus worktree per task (`agentdeck/<task-id>`) di `.agentdeck/worktrees/`, menolak penghapusan worktree kotor tanpa `force`, serta membaca `git status`/diff preview nyata dengan eksklusi file sensitif (`.env*`, `*.pem`, `credentials.json`, dll.) dan redaksi secret.
- **Real repository context indexer**: membaca daftar file dan cuplikan aman (`README.md`, `AGENTS.md`, `package.json` non-secret, dll.) dari repository tertaut sambil melewati symlink dan file sensitif; snapshot tertaut dibekukan ke dalam `ContextPacket` immutable saat instruksi diantrekan.
- **Typed command API & sinkronisasi**: optimistic version checking (`409 VERSION_CONFLICT`), command idempotency (`IDEMPOTENCY_CONFLICT` bila payload berbeda), transaksi SQLite `BEGIN IMMEDIATE`, dan SSE invalidation antar-tab (`/api/events`).
- **Validasi server-side**: aturan lifecycle (`Backlog → Ready → In progress → Review → Done`), dependensi task, batas 2 slot aktif, kepemilikan akun per turn aktif, serta review evidence sebelum `Done`.
- **Queue, cancel & explicit handoff**: instruksi baru disimpan sebagai antrean lokal (`Queued — runtime not connected`) tanpa membuat balasan agent palsu, dapat dibatalkan (`instruction.cancel`), dan handoff akun ditolak (`PENDING_INSTRUCTIONS`) sampai antrean sumber diselesaikan/dibatalkan.
- **Keamanan loopback**: validasi `Host`, `Origin`, `Sec-Fetch-Site`, cookie session `HttpOnly; SameSite=Strict`, batas ukuran body 256 KiB, redaksi pola secret, sanitasi error, serta `Reset sample data` yang hanya mereset `workspace.db`.

### 2. Data sample / fixture yang masih digunakan

- **Profil akun & project bawaan**: akun `Personal` / `Work` dan tiga project seed awal (`Commerce Platform`, `Developer Docs`, `Playground`) masih berupa fixture demo bila belum ditautkan ke repository lokal (`sourceStatus: 'sample-fixture'`).
- **Recorded checks**: angka `checks` pada kartu task masih data sample; eksekusi test runner otomatis belum dihubungkan ke UI.

### 3. Yang masih pending (belum terhubung)

- **Isolasi autentikasi dua akun & policy gate (Milestone 3)**: pembuktian isolasi sesi/refresh macOS dan kepatuhan terhadap [FAQ Google](https://antigravity.google/docs/faq) mengenai consumer wrapper belum dinyatakan lulus.
- **Runtime Dispatcher & Provider Adapter (Milestone 4)**: belum ada proses provider nyata (`agy` / ACP) yang dijalankan dari UI; instruksi hanya mengantre secara lokal.
- **Orkestrasi & workflow engine nyata (Milestone 5)**: tiga mode workflow pada draft planner saat ini menyimpan metadata rencana ke Backlog saja tanpa mengeksekusi agent otomatis.
- **Adapter Codex CLI, Claude Code & desktop Tauri (Milestone 6–7)**: direncanakan pada milestone berikutnya.

[Panduan UI dan alur persistence](docs/ui-prototype.md).

## Experimental CLI Core

Node.js 24+. Core CLI memakai module bawaan Node; frontend memakai React, Radix Dialog, dan Lucide, dengan Vite untuk build lokal. `agy` harus berasal dari instalasi resmi Google. cmux menjadi execution layer; AgentDeck tidak membuat terminal atau IDE.

```sh
npm ci --ignore-scripts
npm run build
npm test
npm run doctor
npm run agentdeck -- init
npm run agentdeck -- start account-a --experimental
npm run agentdeck -- start account-b --experimental
npm run agentdeck -- sessions
```

Jalankan start/focus/stop dari terminal **cmux** yang diizinkan socket default. `init` membuat profil privat dan SQLite metadata di `.agentdeck/metadata.db`. `plan` hanya menampilkan command. Direktori berbeda **tidak** menjamin isolasi macOS Keychain.

Core yang tersedia: profile registry, maksimal dua managed sessions, create/list/focus/stop/reconcile, initial prompt melalui file, dan recovery reservasi unknown. `workspace-open` mengonfirmasi workspace saja, bukan login/readiness. Tidak ada terminal emulator, daemon, token import atau rotasi akun.

**[Ikuti panduan tes manual](docs/manual-testing.md)** untuk login, popup Keychain, restart, concurrency, dan hasil yang perlu dilaporkan. Terminal yang sudah dibuka manual tidak diimpor/dihentikan oleh manager.

## Dokumen

- [Hasil riset dan keputusan feasibility](docs/research/phase-0.md)
- [Panduan tes manual](docs/manual-testing.md)
- [Protokol uji dua akun](docs/research/two-account-protocol.md)
- [PRD](docs/PRD.md)
- [System architecture](docs/architecture.md)
- [Technical specification](docs/technical-specification.md)
- [Implementation roadmap](docs/roadmap.md)
- [Snapshot source referensi](docs/research/references.json)

Salinan referensi berada di `.research/references/`, diabaikan Git dan tidak dieksekusi. Tidak ada kode, installer, login helper, atau auto-switch dari referensi yang dijalankan.

## Credits & research references

- [Orca — stablyai/orca](https://github.com/stablyai/orca): ACP integration, prompt delivery, and session lifecycle research.
- [Orca Antigravity Flow — mqnoy/orca-antigravity-flow](https://github.com/mqnoy/orca-antigravity-flow): account profile and orchestration workflow inspiration.
- [cmux — manaflow-ai/cmux](https://github.com/manaflow-ai/cmux): external terminal execution layer and workspace control.
- [Herdr — herdrdev/herdr](https://github.com/herdrdev/herdr): agent lifecycle, readiness and recovery research.
- [agm — shyim/agm](https://github.com/shyim/agm): credential-store and switching behavior research. No code copied; the audited snapshot had no LICENSE file.

Exact audited commits are recorded in [references.json](docs/research/references.json). These are research credits, not claims of affiliation or official provider support. No source code from these applications has been copied into the current implementation; cmux is invoked as a separately installed application.
