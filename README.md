# AgentDeck

Lightweight, local-first multi-account AI coding agent manager untuk macOS Apple Silicon. **UI Kanban kini terhubung ke local application service dan SQLite (`workspace.db`), mendukung minimal 2 akun Antigravity terpisah, eksekusi paralel 2 agent (mis. Backend + Frontend pada worktree terpisah), dan monitoring penggunaan token serta rate limit per akun. Isolasi Keychain macOS penuh untuk akun personal tetap memerlukan konfirmasi pengguna setelah login resmi; jalur packaging Tauri dan adapter Codex/Claude menyusul.**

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

Lalu buka `http://127.0.0.1:4317/`. Semua listener hanya mengikat loopback (`127.0.0.1`), bukan LAN. Opsional: atur `AGENTDECK_ALLOWED_ROOTS` (dipisahkan `:` / `;`) untuk membatasi direktori tempat repository Git lokal dapat ditautkan.

## Status Implementasi Saat Ini

### 1. Yang sudah berfungsi (UI + Local Service + SQLite + Parallel Runtime)

- **Multi-account Antigravity & Auth Capability Gate**: profil terisolasi (`account-a`, `account-b`, atau profil tambahan via UI) dengan direktori privat `0700` dan environment `env -i` terpisah (`HOME`/`GEMINI_HOME`/`XDG`). Login tersedia langsung lewat modal **Sign in with Google** di UI (menjalankan `agy acp --login` resmi secara terisolasi tanpa menyimpan URL OAuth, kode otorisasi, atau token mentah) serta opsi lanjutan `cmux`/terminal manual di panel collapsible, dan dispatch menolak akun `unverified` (`AUTH_UNVERIFIED`) atau `collision-detected` (`AUTH_COLLISION`) sampai pengguna mengonfirmasi identitas.
- **Eksekusi Paralel 2 Agent ([src/workspace/agy-adapter.ts](file:///Users/indra/Documents/mindrakusuma/agentdeck/src/workspace/agy-adapter.ts), [src/workspace/runtime.ts](file:///Users/indra/Documents/mindrakusuma/agentdeck/src/workspace/runtime.ts))**: menjalankan hingga 2 proses `agy --print --output-format stream-json` secara bersamaan lewat `POST /api/runtime/dispatch` atau `POST /api/runtime/dispatch-parallel` dengan batasan ketat: maks 2 slot aktif (`CAPACITY`), 1 run per akun (`ACCOUNT_BUSY`), dan larangan berbagi direktori kerja (`WORKDIR_COLLISION` — tiap task memakai worktree Git terisolasi).
- **Recorded Check Runner ([src/workspace/checks.ts](file:///Users/indra/Documents/mindrakusuma/agentdeck/src/workspace/checks.ts))**: mengeksekusi command test/lint nyata di worktree atau repo task dengan environment allowlist terisolasi dan redaksi secret otomatis (`workspace_check_runs`), memperbarui `task.checks` dari hasil `passed` nyata untuk membuka transisi `Review → Done`.
- **DAG Workflow Engine & Scheduler**: mendukung `Manual workflow`, `Plan & approve` (eksekusi batch task DAG-ready lewat tombol **Run ready batch**), dan `Automatic` (scheduler event-driven yang mempromosikan task setelah dependensi `Done`, membuat worktree, mengirim giliran agent, lalu menjalankan `checkCommand` repo secara otomatis sebelum human acceptance).
- **Monitoring Token & Rate Limit (`workspace_usage_ledger`)**: mencatat input/output/cache/total token, model terakhir, jumlah turn, dan hit `429` rate limit per akun secara persisten di SQLite. Mendukung soft token budget per akun (status `warning` pada >=80%) dan isolasi `429` (`limited` + `task.blocked = 'Account limit'`) **tanpa auto-rotation antar akun** — handoff ke akun lain tetap eksplisit oleh pengguna.
- **Git worktree terisolasi & real Diff/Indexer**: buat/hapus worktree per task (`agentdeck/<task-id>`) di `.agentdeck/worktrees/`, inspeksi diff nyata tanpa file sensitif, dan indexing repository nyata untuk `ContextPacket` immutable.
- **Persisten di SQLite (`.agentdeck/workspace.db`)**: schema v4 (migrasi non-destruktif dari v1/v2/v3), `workspace.reset` mempertahankan akun yang sudah terdaftar/dikonfirmasi, optimistic version checking (`409 VERSION_CONFLICT`), command idempotency, dan SSE invalidation antar-tab (`/api/events`).

### 2. Data sample & batas yang masih berlaku

- **Data sample bawaan**: project seed awal (`Commerce Platform`, `Developer Docs`, `Playground`) berstatus `sample-fixture` sampai ditautkan ke repo Git lokal; check command hanya berjalan pada project yang sudah menautkan repo/worktree Git lokal.
- **Batasan isolasi & kebijakan consumer**: `HOME`/`GEMINI_HOME` memisahkan file profil lokal saja dan tidak menjamin isolasi macOS Keychain; status akun mengandalkan konfirmasi pengguna setelah login resmi. Lihat [two-account-protocol.md](docs/research/two-account-protocol.md) dan [FAQ Google](https://antigravity.google/docs/faq).

### 3. Yang masih pending (Milestone berikutnya)

- **Adapter Codex CLI & Claude Code (Milestone 5+)**: dukungan multi-provider setelah Antigravity.
- **Desktop Tauri & soak test macOS ARM64**.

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
