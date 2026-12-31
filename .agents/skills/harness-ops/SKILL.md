---
name: harness-ops
description: >-
  Operasional harian AI Agent Harness (Ahmad): mengelola tracker worker,
  inbox keputusan, spawn/resume worker berbasis git worktree, sinkronisasi
  PR/Issue GitHub, dan integrasi panel Herdr.
---

# Harness Operations Skill

Gunakan skill ini setiap kali mengelola worker, inbox, board, kanban, proyek, atau mod Herdr di workspace `/Users/rofi/Develop/harness`.

## 1. Cek Konfigurasi & Kesehatan Sistem
```bash
./bin/harness config
./bin/harness doctor
./bin/harness boot
```

## 2. Pindai & Temukan Proyek
```bash
python3 -I scripts/device.py projects
python3 -I scripts/device.py scan
python3 -I scripts/device.py resolve <nama-repo>
```

## 3. Kelola Worker (Isolasi Git Worktree)
- Lihat semua worker aktif:
  ```bash
  python3 -I scripts/tracker.py active-workers
  ```
- Spawn worker baru (standby atau langsung diberi tugas):
  ```bash
  python3 -I scripts/worker.py spawn <worker-id> --repo <nama-repo> --title "<deskripsi>" [--task "<tugas>"] [--heavy] [--engine agy|opencode|claude]
  ```
- Simpan `conversation_id` agar bisa di-resume setelah restart:
  ```bash
  python3 -I scripts/tracker.py set-session <worker-id|coordinator> <conversation-id>
  ```
- Cetak perintah resume atau kirim pesan headless ke worker:
  ```bash
  python3 -I scripts/worker.py resume-cmd <worker-id>
  python3 -I scripts/worker.py send <worker-id> "<pesan>"
  ```
- Bersihkan worktree & tutup worker:
  ```bash
  python3 -I scripts/worker.py clean <worker-id>
  ```

## 4. Kelola Tracker, Board, Kanban & Ringkasan
```bash
python3 -I scripts/tracker.py board [--json]
python3 -I scripts/tracker.py kanban [--json]
python3 -I scripts/tracker.py stats --days 7 [--json]
python3 -I scripts/tracker.py show <worker-id> [--json]
python3 -I scripts/tracker.py progress <worker-id> "<pesan>" --phase build --next "<langkah berikutnya>" [--decision "<pertanyaan>"] [--report "<ringkasan>"]
python3 -I scripts/tracker.py done <worker-id> --note "<catatan>"
```

## 5. Kelola Inbox Keputusan & Quick Capture
```bash
python3 -I scripts/inbox.py add "<judul/ide>" --kind todo --urgency normal
python3 -I scripts/inbox.py enrich <id> --context "<konteks>" --ask "<pertanyaan>" --option "a: opsi 1" --option "b: opsi 2" --worker <worker-id>
python3 -I scripts/inbox.py list [--json]
python3 -I scripts/inbox.py show <id> [--json]
python3 -I scripts/inbox.py choose <id> a --close
python3 -I scripts/inbox.py done <id>
```

## 6. Sinkronisasi PR & Issue GitHub
```bash
python3 -I scripts/sync_github.py sync
python3 -I scripts/sync_github.py prs [--stale] [--json]
python3 -I scripts/sync_github.py issues [--stale] [--json]
```

## 7. Integrasi Panel Herdr
Ketika Herdr sudah terpasang (`~/.config/herdr-app/AGENTS.md` tersedia):
1. Baca `~/.config/herdr-app/AGENTS.md` sampai tuntas.
2. Buat mod kustom di `~/.config/herdr-app/mods/` (Board, Inbox, PR, Issue, Kanban, Ringkasan, Worker) yang memanggil skrip di atas dengan flag `--json`.
3. Validasi dengan `herdr-app check`.
