# System architecture — kondisional

## Local application service, Parallel Runtime & UI saat ini

`web/` adalah React/Vite SPA dengan Kanban, detail/chat task, context inspector, draft backlog review, handoff, onboarding project/repository, manajemen worktree, diff inspector, akun + token monitor, dan panel eksekusi paralel 2 agent. UI terhubung ke local HTTP + SQLite application service (`src/server.ts`, `src/workspace/*`) menggunakan kontrak bersama di `shared/workspace.ts` dan `shared/commands.ts`.

- **Isolasi penyimpanan**: state UI/workspace disimpan di `.agentdeck/workspace.db` (schema v5 dengan migrasi non-destruktif dari v1–v4, termasuk `workspace_accounts`, `workspace_agents`, `workspace_room_messages`, `workspace_usage_ledger`, dan `workspace_check_runs`), terpisah dari `.agentdeck/metadata.db` milik CLI eksperimental. Worktree per task dikelola di `.agentdeck/worktrees/`. `workspace.reset` hanya mereset data sample di `workspace.db` dan mempertahankan akun serta daftar agent yang sudah ada.
- **Multi-account Auth Gate & Parallel Runtime (`src/workspace/agy-adapter.ts`, `src/workspace/runtime.ts`)**: login tetap lewat CLI resmi `agy` dalam environment terisolasi (`candidateEnvironment` / `env -i`). Runtime hanya mengeksekusi akun berstatus `user-confirmed`, menegakkan maks 2 slot aktif bersamaan, 1 slot per akun, dan direktori kerja terpisah per run. Prompt dikirim via `stdin` (bukan argv); output NDJSON `stream-json` diparsing untuk teks, `conversation_id`, usage token, dan `429` rate limit. Limit hanya memblokir akun terkait tanpa rotasi otomatis.
- **Group Chat Room Coordinator (`src/workspace/room.ts`)**: `GroupRoomCoordinator` berbagi kapasitas global 2 slot dan lock 1 run per akun dengan dispatch task Kanban. Satu akun dapat menghosting beberapa agent (`WorkspaceAgent`); balasan lintas akun berjalan paralel sedangkan agent pada akun yang sama antri sekuensial. Delegasi PM (`orchestrator`) hanya melakukan auto-trigger depth-1 pada developer `@handle` untuk mencegah loop, menolak eksekusi akun `unverified`/`429` secara jujur tanpa rotasi otomatis, dan menyimpan riwayat room ke SQLite.
- **Recorded Check Runner & DAG Workflow Engine (`src/workspace/checks.ts`, `src/workspace/runtime.ts`)**: mengeksekusi command check nyata dalam environment allowlist terisolasi dengan batas konkurensi, timeout, dan redaksi secret sebelum disimpan ke `workspace_check_runs`. Scheduler DAG memvalidasi ketiadaan siklus dependensi (`DEPENDENCY_CYCLE`), menghormati dependensi `Done` serta auth/quota gate, dan mendukung mode `Manual workflow`, `Plan & approve`, dan `Automatic`.
- **Git worktree & real context indexer**: path repository divalidasi lewat `git rev-parse --show-toplevel` tanpa shell interpolation; file sensitif (`.env*`, `*.pem`, `credentials.json`, dll.) dan symlink dilewati saat indexing maupun difilter dari `diffPreview`, disertai redaksi pola secret.
- **Keamanan loopback**: server hanya bind ke `127.0.0.1`, memvalidasi `Host`, `Origin`, `Sec-Fetch-Site`, cookie session `HttpOnly; SameSite=Strict`, batas body 256 KiB, redaksi pola secret sebelum tersimpan, dan sanitasi error internal.
- **Batas saat ini**: isolasi Keychain macOS penuh untuk akun personal tetap bergantung pada verifikasi manual pengguna (`two-account-protocol.md`); adapter Codex/Claude dan Tauri packaging masih pending.

Target berikutnya adalah satu local application service untuk web dan desktop, provider adapters, runner IPC melalui cmux, project context revisions, conversation bindings, DAG workflow dan permissions. Dukungan Codex/Claude menyusul setelah Gemini; native protocol dan auth masing-masing tidak diasumsikan sama dengan ACP.

```mermaid
flowchart LR
  U[Pengguna] --> C[AgentDeck CLI]
  C --> P[Profile registry + auth gate]
  C --> S[Session coordinator]
  P --> DB[(SQLite: metadata)]
  S --> DB
  S --> A[cmux adapter]
  A --> T[cmux workspace/surface]
  T --> G[Official agy process]
  U --> O[Official browser login]
  O --> G
  G --> K[Provider-owned credential store]
  G --> Google[Google services]
```

AgentDeck tidak berada di jalur inference dan tidak menerapkan OAuth client sendiri. Auth gate memutuskan apakah backend/profil telah memiliki bukti isolasi yang sesuai versi. Node manager tidak membaca secret dari credential store. Browser login dan penyimpanan token tetap menjadi tanggung jawab provider resmi.

## Modul

- `profiles`: path privat dan environment kandidat; implementasi Phase 0 tersedia. Tidak menyebut path sebagai security boundary.
- `doctor`: deteksi platform, executable dan opsi CLI tanpa mengirim prompt.
- `poc`: command plan untuk dua profil; tidak menjalankan login otomatis.
- `cmux adapter` (`src/cmux.ts`): workspace create/list/focus/close dengan window/workspace/surface UUID; cmux memiliki PTY dan rendering.
- `session coordinator` (`src/manager.ts`): reservation limit dua, ownership title + UUID, dan reconciliation; status workspace tidak mengklaim process readiness. Tidak membuat terminal sendiri.
- `metadata store` (`src/store.ts`): SQLite transactions + schema version; hanya profile alias, workspace path, UUID, state dan timestamp. Tidak menyimpan output terminal, OAuth secret atau prompt.

## Boundary

HOME/GEMINI_HOME/XDG memisahkan discovery file saja. Proses dalam macOS user yang sama dapat memiliki akses Keychain, filesystem dan backend daemon bersama. `env -i` membatasi inheritance credential/LS endpoint, tetapi proses masih bisa mengakses credential store user yang sama. Shared harness harus diuji selain keyring. cmux juga bukan sandbox autentikasi.

Pada instalasi uji, socket default hanya menerima proses turunan cmux. Manager MVP harus berjalan sebagai child cmux atau memakai integrasi resmi yang menjaga access policy; jangan mengganti ke unrestricted socket agar CLI eksternal bekerja. Direct terminal PoC dapat dijalankan tanpa perubahan policy ini. Keberhasilan menulis command awal bukan bukti agent siap atau prompt dikonsumsi.

## Lifecycle

Prototype start: `--experimental` wajib → validate profile/cwd/prompt path → preflight socket → reserve capacity secara transactional → create record `launching` → create cmux workspace → bind returned IDs → `workspace-open`. Ini tidak mengklaim agy running/authenticated. Jika sebagian gagal, status `unknown`; jangan retry dispatch otomatis karena dapat menggandakan prompt. Production gate profile verified/version akan ditambahkan hanya setelah acceptance evidence tersedia.

Resume: restore metadata → query cmux IDs → validate profile/workspace/conversation binding → resume eksplisit. PID tunggal tidak aman karena PID reuse. Stop hanya target milik sesi; logout bukan operasi stop.

Resume conversation otomatis belum diimplementasikan. Reconcile prototype hanya memeriksa workspace presence + judul `AgentDeck:<session-id>`. Rename/move window manual bisa menghasilkan unknown; pengelola menolak stop target ambigu. Stop menutup seluruh workspace dan prosesnya; tidak mengendalikan terminal manual yang tidak tercatat.

## Resource policy

Satu proses manager, SQLite satu file, polling dibatasi dan berhenti saat tidak ada sesi. Dua agent maksimum secara default. Gunakan event/hook resmi bila tersedia; fallback polling liveness, tanpa scraping transcript menjadi status kebenaran. Tidak menjalankan Electron/dashboard selama Phase 0.
