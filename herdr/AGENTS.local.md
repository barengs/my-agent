# Setup Pribadi Herdr — Ahmad AI Agent Harness (untuk Gus)

- **Repo Harness:** `/Users/rofi/Develop/harness`
- **Konfigurasi Pusat:** `/Users/rofi/Develop/harness/config.json` (koordinator: `Ahmad`, user: `Gus`, projects root: `/Users/rofi/Develop`, engine default: `agy`)
- **Layout Kustom:** `layouts/ahmad.json` (clone dari `main`, menggunakan `mods/ahmad-tabs` dan `mods/ahmad-harness`).
- **Mods Kustom:**
  - `mods/ahmad-tabs/`: top bar dengan navigasi `Inbox`, `PR`, `Issue`, `Kanban`, `Ringkasan`, serta toggle panel kanan `Board`, `Worker`, `Files`, `Changes`.
  - `mods/ahmad-harness/`: panel kanan (`board`, `worker`) dan overlay (`inbox`, `prs`, `issues`, `kanban`, `stats`) yang memantau `/Users/rofi/Develop/harness/state` secara live via `watchFolder` dan mengirim pesan ke sesi Ahmad lewat `hc send`.
- **Aturan:** Jangan mengedit layout `main` atau mod bawaan Herdr secara langsung. Validasi setiap perubahan mod dengan `herdr-app check`.
