# AI Agent Harness — Ahmad (untuk Gus)

AI Agent Harness pribadi berbasis **single coordinator + multi-worker** yang terinspirasi dari pola *Herdr + multi-session agent*, dirancang **multi-engine** (`agy` Antigravity CLI sebagai default, dengan dukungan `opencode` dan `claude`) serta siap langsung dipakai di **CLI** maupun dihubungkan ke **panel UI Herdr**.

## Konfigurasi Pusat (`config.json`)

Semua pengaturan utama ada di satu file: [`config.json`](./config.json).
- **Koordinator:** `Ahmad` (`slug: ahmad`)
- **Panggilan user:** `Gus`
- **Root folder proyek:** `/Users/rofi/Develop`
- **Engine default:** `agy` (Koordinator: `Gemini Neon (High)`, Worker rutin: `Gemini Helium (High)`, Worker berat: `Gemini Neon (High)`)
- **Batas worker:** `20` (rekomendasi aktif paralel: `5`)

Jika suatu saat ingin mengganti nama koordinator, panggilan user, model default, atau root proyek, cukup ubah di `config.json` — seluruh skrip CLI, brief worker, dan label UI otomatis ikut menyesuaikan.

## Struktur Folder

```text
harness/
├── config.json                      # Konfigurasi pusat (Single Source of Truth)
├── AGENTS.md                        # Aturan koordinator & guardrails (auto-read oleh agy)
├── AHMAD.md                         # Persona & SOP operasional koordinator
├── bin/harness                      # CLI utama yang ringkas
├── docs/
│   ├── projects.md                  # Katalog proyek & konvensi repo
│   └── worker-brief.md              # Template brief otomatis untuk tiap worker
├── .agents/skills/harness-ops/      # Skill Antigravity untuk operasional harness
├── scripts/
│   ├── common.py                    # Loader config, atomic JSON, event log, anti-injection
│   ├── device.py                    # Scanner & resolver repo di /Users/rofi/Develop
│   ├── tracker.py                   # State worker, Board, Kanban, dan Ringkasan
│   ├── inbox.py                     # Inbox keputusan (pilihan a/b/c) & quick capture
│   ├── worker.py                    # Spawn/resume/send/clean worker dengan git worktree
│   ├── sync_github.py               # Sinkronisasi PR & Issue GitHub via `gh` CLI
│   └── harness.py                   # Entrypoint terpadu + doctor, boot, launch-agent
└── state/                           # State lokal (tracker.json, inbox.json, briefs/, cache GH)
```

## Quickstart di CLI

```bash
cd /Users/rofi/Develop/harness

# 1. Cek kesiapan tool (agy, Herdr, git, gh, folder proyek)
./bin/harness doctor

# 2. Pindai semua repo Git di /Users/rofi/Develop
./bin/harness projects scan

# 3. Lihat Board ringkasan
./bin/harness board

# 4. Spawn worker terisolasi (git worktree + branch feature/<id> + brief otomatis)
./bin/harness worker spawn api-backend --repo nama-repo --title "Worker backend API"
# Tambah --heavy untuk pakai Gemini Neon, atau --engine opencode untuk OpenCode

# 5. Tambah ide/keputusan ke Inbox
./bin/harness inbox add "Riset integrasi payment gateway" --kind todo --urgency today
./bin/harness inbox list

# 6. Sinkronisasi PR & Issue GitHub
./bin/harness sync
./bin/harness prs
./bin/harness issues --stale
```

## Setelah Mac Restart / Auto-Start

- **Tutup jendela Herdr / Mac Sleep:** tidak perlu jalankan ulang — `agy server` dan `hc` tetap menjaga sesi.
- **Setelah Restart:** semua state (`state/tracker.json`, `state/inbox.json`, git worktree, dan riwayat percakapan `agy`) tetap utuh di disk. Jalankan:
  ```bash
  ./bin/harness boot --start-server --launch
  ```
- **Auto-start `agy server` saat login macOS (opsional):**
  ```bash
  ./bin/harness launch-agent --write
  ```

## Langkah Integrasi dengan Herdr (`herdr.dev`)

1. Install **Herdr App** dari <https://herdr.dev> dan buka sekali agar `~/.config/herdr-app/AGENTS.md` terbentuk.
2. Pastikan terdeteksi dengan `./bin/harness doctor`.
3. Buka sesi `agy` di `/Users/rofi/Develop/harness` di dalam Herdr, lalu berikan prompt:
   ```text
   Read ~/.config/herdr-app/AGENTS.md, lalu buatkan panel mod Herdr (Board, Inbox, PR, Issue, Kanban, Ringkasan, Worker) yang mengambil data JSON dari skrip di /Users/rofi/Develop/harness/scripts/ (--json) dan memakai label dari config.json.
   ```
