# Technical specification v0.1

Status: Phase 0 dengan core CLI eksperimental yang dibangun atas arahan pengguna; live regression selanjutnya dilakukan manual. Rancangan production MVP di bawah belum menjadi jaminan dukungan/isolation.

## Runtime dan interfaces

Node 24+ native TypeScript stripping; `npm run build` menjalankan `tsc --noEmit` karena runtime mengeksekusi TypeScript langsung. Runtime dependencies nol; SQLite memakai `node:sqlite`. CLI: doctor/init/plan/profiles/profile-add/start/sessions/focus/stop/reconcile/resolve-unknown. Profile ID berupa alias `[a-z][a-z0-9-]{0,31}`, tanpa email; default `account-a` dan `account-b`. Data prototype di repository-local `.agentdeck`, ignored Git; mode root 0700 dan DB 0600. Target packaging kelak `~/Library/Application Support/AgentDeck`.

Auth adapter harus menyediakan capability `independentSessions` dengan bukti dan versi, status `unverified|verified|collision|expired`. Tidak ada adapter yang boleh mengklaim verified karena token file ada. Bila identitas resmi tak tersedia secara programatis, tampilkan verifikasi manual dan jangan menyatakan cryptographic identity validation.

cmux adapter menggunakan `execFile`/spawn argv untuk CLI. Satu-satunya shell string yang diperlukan adalah initial command terminal; setiap nilai di-quote secara POSIX. Tidak menerima custom shell flags atau prompt interpolated langsung. Command awal tidak memuat secret. cmux dapat menyimpan initial command/session environment, sehingga token tidak boleh ditempatkan di sana.

Prototype initial prompt opsional: `start --prompt-file <path>` memvalidasi regular file nonempty <=64 KiB, lalu shell membaca file ke variabel lokal dan memberi `--prompt-interactive` pada official agy. File tidak disalin ke DB/log; isinya dapat terlihat di argv provider dan di history provider. Pengguna menjaga file tetap tersedia sampai proses dimulai. Tidak ada live terminal text injection, streaming status atau delivery acknowledgement. Bila provider login menghalangi prompt, status delivery tetap belum diketahui. ACP adalah opsi masa depan untuk event terstruktur. Tidak ada dangerous permission bypass.

## Implementasi SQLite prototype

Schema aktual di `src/store.ts` (user_version 1): `profiles(id,auth_state)` dengan auth_state selalu unverified; `sessions(id,profile_id,cwd,workspace_id,window_id,surface_id,state,created_at,updated_at)`. State: launching/workspace-open/closed/failed/unknown. `BEGIN IMMEDIATE` melindungi pemeriksaan dua slot dan INSERT; partial unique index mencegah dua reservasi aktif untuk satu profil. Default rollback journal, bukan WAL; tidak ada raw event payload atau prompt.

Socket preflight gagal sebelum reservation tidak menciptakan sesi. Create timeout/malformed response setelah reservation menghasilkan unknown dan tidak diulang otomatis. Focus/stop memverifikasi UUID dan title ownership pada window tercatat. Reconcile mengecek workspace, bukan process readiness. `resolve-unknown --confirmed-closed` merupakan konfirmasi manual untuk melepas reservasi setelah workspace/proses ditutup; tidak meluncurkan/menghentikan agent dan tidak memverifikasi auth.

## SQLite metadata schema production (rancangan lanjutan, belum schema prototype)

```sql
PRAGMA foreign_keys = ON;
CREATE TABLE profiles (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  root_path TEXT NOT NULL UNIQUE,
  backend TEXT NOT NULL,
  auth_state TEXT NOT NULL CHECK(auth_state IN ('unverified','verified','collision','expired')),
  verified_version TEXT,
  verified_at TEXT
);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id),
  workspace_path TEXT NOT NULL,
  cmux_workspace_id TEXT UNIQUE,
  cmux_surface_id TEXT UNIQUE,
  conversation_id TEXT,
  state TEXT NOT NULL CHECK(state IN ('launching','running','waiting-user','exited','failed','unknown')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE dispatches (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id),
  state TEXT NOT NULL CHECK(state IN ('pending','sent','acknowledged','unknown','failed')),
  created_at TEXT NOT NULL
);
```

Tidak ada kolom token, raw auth payload, email, arbitrary JSON event, raw command, atau output. Tidak menyimpan hash prompt secara default untuk menghindari fingerprint teks sensitif. Migration versioned dan transactional; DB corruption tidak memicu login/token import ulang.

## Environment dan path

PoC menggunakan allowlist PATH sistem + prefix toolchain Homebrew/macOS umum, TERM, LANG, HOME, GEMINI_HOME, XDG config/cache, disable updater. Absolute agy executable dipakai. Tidak mewariskan PATH arbitrer, API key, proxy, `NODE_OPTIONS`, LS address/CSRF, conversation/project ID. Custom toolchain path, git config dan SSH credentials tidak diimpor otomatis. Tidak mengubah environment global mesin.

Direktori privat dan penolakan symlink mengurangi kesalahan path; belum melindungi dari malicious process dengan UID sama atau race symlink. Tidak membaca direktori kredensial pengguna saat doctor. Log hanya event code dan session ID; stderr subprocess tidak ditulis mentah. Error proses dapat berisi token/URL sehingga tidak boleh langsung diserialisasi.

## Verification

Automated: profile permission/path, environment secret exclusion, shell injection literal, symlink refusal, plan unverified; SQLite persistence/cross-connection reservation; owned focus/stop; capacity; uncertain launch without duplicate retry; reconciliation; real POSIX prompt argument handling; executable stub transport; CLI native TypeScript smoke. Real acceptance: protokol dua akun, cmux live, identity source, refresh/restart dan resource measurements. Unit/integration stub tidak menggantikan real acceptance.

## Version policy

Pin source commit reference, version agy dan cmux di evidence. Update agy/provider auth semantics mengembalikan feasibility ke unverified sampai smoke test isolasi ulang. AgentDeck tidak memanggil auto-update saat sesi dikelola.
