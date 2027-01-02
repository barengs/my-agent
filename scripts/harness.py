#!/usr/bin/env python3
"""Unified CLI entrypoint for Ahmad AI Agent Harness (CLI + Herdr ready)."""
from __future__ import annotations

import argparse
import json
import shlex
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import HARNESS_ROOT, load_config
from tracker import active_items, build_board_payload, load_tracker


def run_script(script_name: str, extra_args: List[str]) -> int:
    cmd = [sys.executable, "-I", str(HARNESS_ROOT / "scripts" / script_name)] + extra_args
    return subprocess.call(cmd)


def cmd_config(cfg: Dict[str, Any], as_json: bool) -> int:
    if as_json:
        print(json.dumps(cfg, indent=2, ensure_ascii=False))
        return 0
    print(f"Koordinator   : {cfg['coordinator']['name']} (slug: {cfg['coordinator']['slug']})")
    print(f"User          : {cfg['user']['name']}")
    print(f"Harness Root  : {HARNESS_ROOT}")
    print(f"Projects Root : {cfg['paths']['projects_root']}")
    print(f"Default Engine: {cfg['engines']['default']} (Coord: {cfg['coordinator']['model']} | Worker: {cfg['engines']['worker_default_model']})")
    print(f"Max Workers   : {cfg['limits']['max_workers']} (saran aktif paralel: {cfg['limits']['recommended_active_workers']})")
    print(f"Herdr Config  : {cfg['herdr']['config_dir']}")
    return 0


def cmd_doctor(cfg: Dict[str, Any], as_json: bool) -> int:
    herdr_dir = Path(cfg["herdr"]["config_dir"]).expanduser()
    projects_root = Path(cfg["paths"]["projects_root"]).expanduser()
    checks = {
        "python3": shutil.which("python3") or None,
        "git": shutil.which("git") or None,
        "gh": shutil.which("gh") or None,
        "agy": shutil.which("agy") or None,
        "opencode": shutil.which("opencode") or None,
        "claude": shutil.which("claude") or None,
        "herdr_app": shutil.which("herdr-app") or shutil.which("herdr") or None,
        "hc": shutil.which("hc") or None,
        "herdr_config_exists": herdr_dir.exists(),
        "herdr_agents_md_exists": (herdr_dir / "AGENTS.md").exists(),
        "projects_root_exists": projects_root.exists(),
    }
    if as_json:
        print(json.dumps(checks, indent=2))
        return 0
    print("=== HARNESS DOCTOR ===")
    for k, v in checks.items():
        status = "OK" if v else "BELUM ADA"
        detail = f" ({v})" if isinstance(v, str) else ""
        print(f"  [{status:9s}] {k}{detail}")
    if not checks["herdr_app"] and not checks["hc"]:
        print("\nCatatan: Herdr belum terpasang. Install dari https://herdr.dev lalu jalankan ulang `harness doctor`.")
    return 0


def coordinator_launch_cmd(cfg: Dict[str, Any], data: Dict[str, Any]) -> List[str]:
    coord = cfg["coordinator"]
    engine = coord["engine"]
    prof = cfg["engines"]["profiles"][engine]
    cmd = [prof["bin"]]
    if engine == "agy":
        if prof.get("mode_flag") and coord.get("mode"):
            cmd += [prof["mode_flag"], coord["mode"]]
        if prof.get("model_flag") and coord.get("model"):
            cmd += [prof["model_flag"], coord["model"]]
        conv_id = data.get("coordinator", {}).get("conversation_id")
        if conv_id and prof.get("resume_flag"):
            cmd += [prof["resume_flag"], conv_id]
    return cmd


def cmd_boot(args: argparse.Namespace, cfg: Dict[str, Any]) -> int:
    data = load_tracker(cfg)
    board = build_board_payload(cfg)

    if args.start_server and shutil.which("agy"):
        print("Memastikan `agy server` berjalan...")
        subprocess.call(["agy", "server", "start"])

    # Check active worktree integrity
    missing_wt = []
    for w in active_items(data):
        wt = w.get("worktree_path")
        if wt and not Path(wt).exists():
            missing_wt.append((w["id"], wt))

    s = board["summary"]
    print(f"=== BOOT HARNESS — {cfg['coordinator']['name']} untuk {cfg['user']['name']} ===")
    print(
        f"Worker aktif: {s['active_workers']}/{s['max_workers']} | "
        f"Perlu dijawab: {s['needs_decision_count']} | "
        f"Inbox buka: {s['open_inbox_count']}"
    )
    if missing_wt:
        print("\nPeringatan: worktree berikut tidak ditemukan di disk:")
        for wid, wt in missing_wt:
            print(f"  - {wid}: {wt}")

    launch_cmd = coordinator_launch_cmd(cfg, data)
    shell_str = f"cd {shlex.quote(str(HARNESS_ROOT))} && " + " ".join(shlex.quote(c) for c in launch_cmd)
    print(f"\nPerintah jalankan/resume {cfg['coordinator']['name']}:\n  {shell_str}")

    if args.launch:
        subprocess.run(launch_cmd, cwd=str(HARNESS_ROOT))
    return 0


def cmd_launch_agent(args: argparse.Namespace, cfg: Dict[str, Any]) -> int:
    agy_bin = shutil.which("agy") or "/Users/rofi/.local/bin/agy"
    plist_path = Path.home() / "Library" / "LaunchAgents" / "com.harness.agy-server.plist"
    plist_xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.harness.agy-server</string>
  <key>ProgramArguments</key>
  <array>
    <string>{agy_bin}</string>
    <string>server</string>
    <string>run</string>
  </array>
  <key>WorkingDirectory</key>
  <string>{HARNESS_ROOT}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>{HARNESS_ROOT}/state/agy-server.out.log</string>
  <key>StandardErrorPath</key>
  <string>{HARNESS_ROOT}/state/agy-server.err.log</string>
</dict>
</plist>
"""
    if args.write:
        plist_path.parent.mkdir(parents=True, exist_ok=True)
        plist_path.write_text(plist_xml, encoding="utf-8")
        print(f"LaunchAgent ditulis ke: {plist_path}")
        print(f"Aktifkan dengan:\n  launchctl load -w {shlex.quote(str(plist_path))}")
    else:
        print(plist_xml)
        print(f"# Simpan ke {plist_path} atau jalankan: ./bin/harness launch-agent --write")
    return 0


def main() -> int:
    cfg = load_config()
    if len(sys.argv) < 2:
        return run_script("tracker.py", ["board"])

    cmd = sys.argv[1]
    rest = sys.argv[2:]

    passthrough = {
        "board": ("tracker.py", ["board"] + rest),
        "kanban": ("tracker.py", ["kanban"] + rest),
        "stats": ("tracker.py", ["stats"] + rest),
        "tracker": ("tracker.py", rest),
        "inbox": ("inbox.py", rest or ["list"]),
        "worker": ("worker.py", rest),
        "projects": ("device.py", rest or ["scan"]),
        "sync": ("sync_github.py", ["sync"] + rest),
        "prs": ("sync_github.py", ["prs"] + rest),
        "issues": ("sync_github.py", ["issues"] + rest),
        "usage": ("usage.py", rest or ["summary"]),
        "quota": ("usage.py", ["quota"] + rest),
    }
    if cmd in passthrough:
        script_name, script_args = passthrough[cmd]
        return run_script(script_name, script_args)

    parser = argparse.ArgumentParser(
        prog="harness",
        description=f"AI Agent Harness CLI ({cfg['coordinator']['name']} untuk {cfg['user']['name']})",
    )
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_cfg = sub.add_parser("config", help="Tampilkan konfigurasi pusat")
    p_cfg.add_argument("--json", action="store_true")

    p_doc = sub.add_parser("doctor", help="Cek kesiapan agy, Herdr, git, gh, dan folder proyek")
    p_doc.add_argument("--json", action="store_true")

    p_boot = sub.add_parser("boot", help="Cek status setelah restart & tampilkan/jalankan perintah resume koordinator")
    p_boot.add_argument("--start-server", action="store_true", help="Sekalian jalankan `agy server start`")
    p_boot.add_argument("--launch", action="store_true", help="Langsung buka sesi koordinator")

    p_la = sub.add_parser("launch-agent", help="Buat macOS LaunchAgent agar `agy server` auto-start saat login")
    p_la.add_argument("--write", action="store_true", help="Tulis langsung ke ~/Library/LaunchAgents/")

    args = parser.parse_args()
    if args.cmd == "config":
        return cmd_config(cfg, args.json)
    if args.cmd == "doctor":
        return cmd_doctor(cfg, args.json)
    if args.cmd == "boot":
        return cmd_boot(args, cfg)
    if args.cmd == "launch-agent":
        return cmd_launch_agent(args, cfg)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
