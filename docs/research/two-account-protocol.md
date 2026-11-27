# PoC dua akun — protokol dan acceptance gate

Status 26 November 2026: **PARTIAL / UNVERIFIED**. Login A dan short restart tanpa popup teramati/dikonfirmasi; pengguna melaporkan tiga terminal berakun berbeda. Refresh dan independensi backend belum diuji. Atas arahan pengguna, uji berikutnya manual memakai [panduan ini](../manual-testing.md); unit tests bukan bukti isolasi autentikasi. Lihat [live-test.md](live-test.md).

## Prasyarat

- cmux macOS terpasang dan berjalan; CLI `cmux ping` berhasil. Periksa versi dan capability terhadap kontrak source yang dipin.
- `agy --version` dan `agy --help` direkam; versi saat audit 1.5.14 ARM64.
- Dua akun uji sah A dan B; pengguna menyelesaikan browser OAuth sendiri. Gunakan akun uji dan sebaiknya macOS user uji terpisah agar sesi utama tidak terganggu.
- Boleh mengonsumsi permintaan model minimal untuk uji. Tidak ada pengalihan akun saat limit tercapai.
- Jangan menyalin token host, mengubah Keychain search list, menjalankan `agm switch`, atau menggunakan `/logout` sebelum dampak global diketahui.

## Hipotesis

H1: proses baru dengan HOME/GEMINI_HOME terpisah mendapatkan identitas terpisah. H1 dapat gagal karena Keychain dibagikan ke semua proses pengguna macOS yang sama. XDG dan HOME hanya kandidat pemisahan file, bukan sandbox keamanan.

H2: SDK/ADC enterprise mendukung pemilihan kredensial per proses. Ini jalur riset alternatif yang mengubah entitlement/billing; belum dibuktikan pada build ini dan bukan pengganti otomatis subscription personal.

Variabel `ANTIGRAVITY_CREDENTIAL_SCOPE` ditemukan sebagai string binary, tetapi semantik, namespace Keychain, dan dukungan resminya belum diketahui. Jangan mengaktifkannya sebagai kontrak produk. Memalsukan SSH atau menonaktifkan DBus tidak membuktikan isolasi Keychain macOS.

## Langkah

1. Jalankan doctor, prepare, plan dari README. Pastikan profil A/B kosong pada uji pertama dan workspace scratch berbeda. Catat versi OS, agy, cmux dan hash binary.
2. Simpan baseline identitas sesi host **secara manual**, tanpa ekspor token atau screenshot email ke repository. Jika memakai macOS user uji, baseline host bisa tidak ada.
3. Buka kandidat A melalui cmux. Selesaikan login resmi. Amati identitas dari header/account UI resmi, bukan jawaban model atau file token. Catat hanya `A` sebagai alias. Jika A masuk otomatis ke akun host, tandai collision dan hentikan login B sampai lingkungan uji aman.
4. Buka B saat A tetap hidup. Login sebagai akun berbeda. Jika B langsung memakai A, atau login B mengubah identitas A/host: hasil **FAIL**. Jangan menulis ulang token global untuk membuat tampilan seolah terisolasi.
5. Verifikasi identitas A dan B kembali dari UI resmi, lalu jalankan prompt nonmutasi `Reply exactly A_READY` dan `Reply exactly B_READY` secara bersamaan. Respons marker hanya membuktikan dispatch, **bukan identitas**. Catat start/end monotonic/wall-clock agar overlap terbukti.
6. Tutup lalu buka ulang proses A, kemudian B. Periksa identitas dan conversation ID masing-masing; resume hanya conversation milik profil itu. Hindari `--continue` lintas profil. Pastikan host tetap sama.
7. Uji refresh setelah masa berlaku sesi/access token terlewati secara alami; jangan membaca atau mengedit token. Periksa kembali identitas A/B dan lakukan permintaan ringan. Jika masa refresh tidak diketahui, status refresh tetap `NOT TESTED`, bukan PASS.
8. Uji putus jaringan, reconnect, terminate A saat B aktif. Verifikasi B tetap berjalan. Revocation/logout hanya di lingkungan uji disposable setelah perilaku global jelas; cek B/host tidak ikut keluar.
9. Ukur RSS seluruh process tree (termasuk shared backend), CPU idle dan peak, waktu startup serta memory pressure/swap saat dua sesi aktif. Tidak boleh menjumlahkan shared process dua kali.
10. Simpan bukti terstruktur berupa versi, alias, case ID, timestamp, expected/observed, observer, backend/session reference dan hasil. Jangan simpan email, browser authorization URL/code, prompt sensitif, terminal dump, refresh/access token, atau raw credential file.

## Matriks hasil saat ini

| Case | Hasil | Bukti |
|---|---|---|
| Node/agy ARM64 | PASS lokal | doctor + `file agy`; lihat environment.json |
| Direktori A/B berbeda, mode 0700 | PASS lokal | automated tests + prepare |
| Environment host credential/LS tidak diwariskan | PASS kontrak | allowlist environment tests |
| Shell escaping | PASS kontrak | nilai berisi quote, substitution dan backtick tetap literal |
| cmux launch/socket | PARTIAL | app ARM64 terpasang, CLI resmi A diluncurkan melalui UI; socket eksternal dibatasi default |
| Dua login / identitas resmi berbeda | PARTIAL | A teramati; pengguna melaporkan tiga akun berbeda; mapping backend belum diverifikasi |
| Dispatch nyata overlap | NOT RUN | bergantung login dan cmux |
| Restart / resume isolation | PARTIAL | A restart langsung login; B dan conversation resume belum diuji |
| Refresh / revoke isolation | NOT RUN | sesi belum diuji melewati refresh alami |
| RSS / CPU dua agent | NOT RUN | belum ada pengukuran terkontrol pada dua profil terpetakan |

## Keputusan gate

GO hanya jika identitas berbeda tetap benar setelah login B, parallel prompt, restart/resume, refresh, serta host tidak berubah; cmux berjalan dan resource budget terukur. FAIL pada collision identitas. UNKNOWN jika bukti kurang. Keputusan sekarang **UNKNOWN / HOLD MVP**.

Cleanup: keluar dari proses uji di cmux. Hapus direktori `.agentdeck` hanya jika semua proses uji berhenti dan pengguna tidak membutuhkan conversation. Penghapusan file tidak membuktikan token Keychain telah dicabut; revocation dilakukan melalui mekanisme resmi pada akun uji.
