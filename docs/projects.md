# Daftar Proyek & Konvensi

File ini dibaca oleh koordinator (**Ahmad**) untuk mengetahui daftar proyek di bawah `/Users/rofi/Develop`, tujuan tiap repo, cabang utama, dan konvensi khususnya.

> Tip: Jalankan `python3 -I scripts/device.py scan` untuk memindai otomatis semua repo Git di `projects_root` dan memperbarui tabel ini.

## Proyek Aktif

| Alias Worker | Folder Repo | Base Branch | Engine / Model | Catatan & Konvensi |
|---|---|---|---|---|
| `harness` | `/Users/rofi/Develop/harness` | `main` | `agy` / `Gemini Neon (High)` | Repo utama AI Agent Harness (koordinator Ahmad) |
| `compro-umi` | `/Users/rofi/Develop/compro-umi` | `main` | `agy` / `Gemini Helium (High)` | Remote `barengs/compro-umi` |
| `genmatika` | `/Users/rofi/Develop/genmatika` | `main` | `agy` / `Gemini Helium (High)` | Remote `barengs/genmatika` |
| `ruang_modal_dt` | `/Users/rofi/Develop/ruang_modal_dt` | `main` | `agy` / `Gemini Helium (High)` | Remote `barengs/ruang-modal` |
| `skorplus` | `/Users/rofi/Develop/skorplus` | `develop` | `agy` / `Gemini Helium (High)` | Remote `barengs/skorplus` |
| `smk` | `/Users/rofi/Develop/smk` | `main` | `agy` / `Gemini Helium (High)` | Repo Git lokal (tanpa remote) |
| `taoh` | `/Users/rofi/Develop/taoh` | `main` | `agy` / `Gemini Helium (High)` | Remote `barengs/taoh` |
| `web_fakultas` | `/Users/rofi/Develop/web_fakultas` | `main` | `agy` / `Gemini Helium (High)` | Remote `barengs/web-fakultas` |
| `ytm-rs` | `/Users/rofi/Develop/ytm-rs` | `ytm-mobile` | `agy` / `Gemini Helium (High)` | Remote `grapedjuice/ytm-rs` |

## Folder Non-Git di `/Users/rofi/Develop`

Folder tanpa repositori Git terdeteksi saat pindai: `absenkp`, `ciot`, `clone_ojs`, `digitalskill`, `digitalskill2`, `isp_bill`, `pesantren`, `proyek`, `sekolah`, `Tele`, `uim25`, `ujicoba`.

## Konvensi Umum

1. **Isolasi Kerja:** Setiap worker bekerja di git worktree terpisah (`<repo>/.harness/worktrees/<worker_id>`) pada branch `feature/<worker_id>` agar direktori utama tidak tersentuh.
2. **Aksi Eksternal:** Push ke branch publik/protected, pembuatan/merge PR, komentar issue GitHub, deploy, publish, dan migrasi database **wajib izin Gus terlebih dahulu**.
3. **Rahasia & Data Sensitif:** Jangan pernah menampilkan isi `.env`, token, API key, atau data pribadi ke terminal maupun laporan tracker.
