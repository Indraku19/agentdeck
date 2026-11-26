# AgentDeck

Lightweight, local-first multi-account AI coding agent manager untuk macOS Apple Silicon. **Saat ini tersedia prototype UI Kanban dan core CLI eksperimental. UI memakai data demo dan belum terhubung ke runtime agent. Isolasi dua akun belum dinyatakan lulus; MVP stabil belum dirilis.**

## Preview UI

```sh
npm ci --ignore-scripts
npm run dev
```

Buka `http://127.0.0.1:5173/`. Board mencakup task/chat, context inspector, review backlog orchestrator, handoff, akun, dan activity. Semua profil, balasan, hasil checks dan rencana adalah simulasi yang diberi label. Tidak ada login atau prompt model nyata yang dijalankan UI.

[Panduan prototype dan tes UI](docs/ui-prototype.md). `npm run build` menghasilkan web statis di `dist/web`; `npm run preview` menyajikan build pada loopback port 4173.

## Mulai

Node.js 24+. Core CLI memakai module bawaan Node; frontend memakai React, Radix Dialog dan Lucide, dengan Vite untuk build lokal. `agy` harus berasal dari instalasi resmi Google. cmux menjadi execution layer; AgentDeck tidak membuat terminal atau IDE.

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

Jalankan start/focus/stop dari terminal **cmux** yang diizinkan socket default. `init` membuat profil privat dan SQLite metadata di `.agentdeck/`. `plan` hanya menampilkan command. Direktori berbeda **tidak** menjamin isolasi macOS Keychain.

Core yang tersedia: profile registry, maksimal dua managed sessions, create/list/focus/stop/reconcile, initial prompt melalui file, dan recovery reservasi unknown. `workspace-open` mengonfirmasi workspace saja, bukan login/readiness. Tidak ada terminal emulator, daemon, token import atau rotasi akun.

**[Ikuti panduan tes manual](docs/manual-testing.md)** untuk login, popup Keychain, restart, concurrency, dan hasil yang perlu dilaporkan. Terminal yang sudah dibuka manual tidak diimpor/dihentikan oleh manager.

Untuk akun personal, [FAQ Google](https://antigravity.google/docs/faq) menyatakan consumer wrapper tidak didukung. MVP memerlukan gate dukungan provider selain keberhasilan isolasi teknis.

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
