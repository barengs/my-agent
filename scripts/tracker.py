#!/usr/bin/env python3
"""Worker & task tracker (single source of truth for CLI and Herdr mods)."""
from __future__ import annotations

import argparse
import json
import sys
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (
    append_event,
    format_table,
    injection_guard_note,
    load_config,
    load_json_state,
    now_iso,
    now_local_short,
    parse_iso,
    read_events,
    relative_age,
    save_json_state,
)

STATE_FILE = "tracker.json"
VALID_STATUSES = ("queued", "working", "needs_approval", "needs_decision", "idle", "done", "dropped")
VALID_PHASES = ("build", "review", "ship")
ACTIVE_STATUSES = ("queued", "working", "needs_approval", "needs_decision", "idle")


def default_state(cfg: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "coordinator": {
            "name": cfg["coordinator"]["name"],
            "slug": cfg["coordinator"]["slug"],
            "conversation_id": None,
            "engine": cfg["coordinator"]["engine"],
            "model": cfg["coordinator"]["model"],
            "updated_at": now_iso(),
        },
        "items": {},
    }


def load_tracker(cfg: Dict[str, Any]) -> Dict[str, Any]:
    data = load_json_state(STATE_FILE, None, cfg)
    if not isinstance(data, dict) or "items" not in data:
        return default_state(cfg)
    data.setdefault("coordinator", default_state(cfg)["coordinator"])
    data["coordinator"]["name"] = cfg["coordinator"]["name"]
    data["coordinator"]["slug"] = cfg["coordinator"]["slug"]
    return data


def save_tracker(data: Dict[str, Any], cfg: Dict[str, Any]) -> None:
    save_json_state(STATE_FILE, data, cfg)


def active_items(data: Dict[str, Any]) -> List[Dict[str, Any]]:
    items = [it for it in data["items"].values() if it.get("status") in ACTIVE_STATUSES]
    return sorted(items, key=lambda x: x.get("updated_at", ""), reverse=True)


def cmd_add(args: argparse.Namespace, cfg: Dict[str, Any]) -> int:
    data = load_tracker(cfg)
    if args.id in data["items"] and not args.force:
        print(f"Item '{args.id}' sudah ada. Gunakan --force untuk menimpa.", file=sys.stderr)
        return 1
    active_count = len(active_items(data))
    max_w = int(cfg["limits"]["max_workers"])
    if args.id not in data["items"] and active_count >= max_w:
        print(f"Batas maksimal worker aktif ({max_w}) sudah tercapai.", file=sys.stderr)
        return 1

    ts = now_iso()
    item = {
        "id": args.id,
        "title": args.title,
        "kind": args.kind,
        "repo": args.repo or "",
        "repo_path": args.repo_path or "",
        "worktree_path": args.worktree_path or "",
        "branch": args.branch or "",
        "base_branch": args.base_branch or "main",
        "engine": args.engine or cfg["engines"]["default"],
        "model": args.model or cfg["engines"]["worker_default_model"],
        "conversation_id": args.conversation_id or "",
        "tab_id": args.tab_id or f"w-{args.id}",
        "status": args.status,
        "phase": args.phase,
        "next_step": args.next or f"Menunggu tugas dari {cfg['user']['name']}",
        "approval": args.approval or "",
        "decision": args.decision or "",
        "last_report": "",
        "pr_number": args.pr or "",
        "cost_usd": 0.0,
        "created_at": ts,
        "updated_at": ts,
        "history": [
            {
                "ts": ts,
                "local": now_local_short(),
                "status": args.status,
                "phase": args.phase,
                "message": f"Worker dibuat: {args.title}",
            }
        ],
    }
    data["items"][args.id] = item
    save_tracker(data, cfg)
    append_event("worker_created", {"id": args.id, "kind": args.kind, "engine": item["engine"]}, cfg)
    if args.json:
        print(json.dumps(item, indent=2, ensure_ascii=False))
    else:
        print(f"OK: item '{args.id}' ditambahkan ({item['status']}/{item['phase']}).")
    return 0


def cmd_progress(args: argparse.Namespace, cfg: Dict[str, Any]) -> int:
    data = load_tracker(cfg)
    item = data["items"].get(args.id)
    if not item:
        print(f"Item '{args.id}' tidak ditemukan di tracker.", file=sys.stderr)
        return 1

    ts = now_iso()
    if args.phase:
        item["phase"] = args.phase
    if args.next is not None:
        item["next_step"] = args.next
    if args.report is not None:
        item["last_report"] = args.report
    if args.pr is not None:
        item["pr_number"] = args.pr
    if args.cost is not None:
        item["cost_usd"] = float(args.cost)

    if args.approval:
        item["approval"] = args.approval
        item["status"] = "needs_approval"
    elif args.decision:
        item["decision"] = args.decision
        item["approval"] = ""
        item["status"] = "needs_decision"
    elif args.status:
        item["status"] = args.status
        if args.status in ("working", "idle", "done", "dropped"):
            item["decision"] = ""
            item["approval"] = ""

    item["updated_at"] = ts
    item.setdefault("history", []).append(
        {
            "ts": ts,
            "local": now_local_short(),
            "status": item["status"],
            "phase": item["phase"],
            "message": args.message,
        }
    )
    item["history"] = item["history"][-50:]
    save_tracker(data, cfg)
    append_event(
        "worker_progress",
        {
            "id": args.id,
            "status": item["status"],
            "phase": item["phase"],
            "decision": bool(item["decision"]),
        },
        cfg,
    )
    if args.json:
        print(json.dumps(item, indent=2, ensure_ascii=False))
    else:
        print(f"OK: [{args.id}] -> {item['status']}/{item['phase']}: {args.message}")
    return 0


def cmd_set_session(args: argparse.Namespace, cfg: Dict[str, Any]) -> int:
    data = load_tracker(cfg)
    ts = now_iso()
    if args.id == cfg["coordinator"]["slug"] or args.id == "coordinator":
        data["coordinator"]["conversation_id"] = args.conversation_id
        if args.engine:
            data["coordinator"]["engine"] = args.engine
        if args.model:
            data["coordinator"]["model"] = args.model
        data["coordinator"]["updated_at"] = ts
        save_tracker(data, cfg)
        print(f"OK: session koordinator ({cfg['coordinator']['name']}) disimpan: {args.conversation_id}")
        return 0

    item = data["items"].get(args.id)
    if not item:
        print(f"Item '{args.id}' tidak ditemukan.", file=sys.stderr)
        return 1
    item["conversation_id"] = args.conversation_id
    if args.tab_id:
        item["tab_id"] = args.tab_id
    if args.worktree_path:
        item["worktree_path"] = args.worktree_path
    if args.branch:
        item["branch"] = args.branch
    item["updated_at"] = ts
    save_tracker(data, cfg)
    print(f"OK: session worker '{args.id}' disimpan: {args.conversation_id}")
    return 0


def cmd_close(args: argparse.Namespace, cfg: Dict[str, Any], target_status: str) -> int:
    data = load_tracker(cfg)
    item = data["items"].get(args.id)
    if not item:
        print(f"Item '{args.id}' tidak ditemukan.", file=sys.stderr)
        return 1
    ts = now_iso()
    item["status"] = target_status
    item["decision"] = ""
    item["updated_at"] = ts
    item["closed_at"] = ts
    msg = args.note or f"Ditutup sebagai {target_status}"
    item.setdefault("history", []).append(
        {
            "ts": ts,
            "local": now_local_short(),
            "status": target_status,
            "phase": item["phase"],
            "message": msg,
        }
    )
    save_tracker(data, cfg)
    append_event(f"worker_{target_status}", {"id": args.id, "kind": item.get("kind", "kode")}, cfg)
    print(f"OK: item '{args.id}' ditandai {target_status}.")
    return 0


def cmd_show(args: argparse.Namespace, cfg: Dict[str, Any]) -> int:
    data = load_tracker(cfg)
    item = data["items"].get(args.id)
    if not item:
        print(f"Item '{args.id}' tidak ditemukan.", file=sys.stderr)
        return 1
    if args.json:
        print(json.dumps(item, indent=2, ensure_ascii=False))
        return 0
    wt_exists = bool(item.get("worktree_path")) and Path(item["worktree_path"]).exists()
    print(f"=== {item['id']} — {item['title']} ===")
    print(f"Status     : {item['status']} | Fase: {item['phase']} | Jenis: {item.get('kind', '-')}")
    print(f"Engine     : {item.get('engine')} ({item.get('model')})")
    print(f"Session ID : {item.get('conversation_id') or '-'}")
    print(f"Repo       : {item.get('repo') or '-'} ({item.get('repo_path') or '-'})")
    print(f"Branch     : {item.get('branch') or '-'} <- {item.get('base_branch') or 'main'}")
    print(f"Worktree   : {item.get('worktree_path') or '-'} ({'ada' if wt_exists else 'tidak ada'})")
    print(f"Berikutnya : {item.get('next_step') or '-'}")
    if item.get("approval"):
        print(f"Perlu Izin : {item['approval']}")
    if item.get("decision"):
        print(f"Keputusan  : {item['decision']}")
    if item.get("last_report"):
        print(f"Laporan    : {item['last_report']}")
    print("\nRiwayat terbaru:")
    for h in item.get("history", [])[-8:]:
        print(f"  [{h.get('local', '-')}] ({h.get('status')}/{h.get('phase')}) {h.get('message')}")
    return 0


def cmd_active_workers(args: argparse.Namespace, cfg: Dict[str, Any]) -> int:
    data = load_tracker(cfg)
    items = active_items(data)
    max_w = cfg["limits"]["max_workers"]
    if args.json:
        print(
            json.dumps(
                {
                    "coordinator": data["coordinator"],
                    "active_count": len(items),
                    "max_workers": max_w,
                    "workers": items,
                },
                indent=2,
                ensure_ascii=False,
            )
        )
        return 0
    print(f"Koordinator: {cfg['coordinator']['name']} | Worker aktif: {len(items)}/{max_w}\n")
    rows = [
        [
            it["id"],
            it["status"],
            it["phase"],
            it.get("engine", "-"),
            relative_age(it.get("updated_at")),
            (it.get("decision") or it.get("next_step") or "-")[:60],
        ]
        for it in items
    ]
    print(format_table(["Worker", "Status", "Fase", "Engine", "Update", "Fokus / Keputusan"], rows))
    return 0


def build_board_payload(cfg: Dict[str, Any]) -> Dict[str, Any]:
    data = load_tracker(cfg)
    inbox_data = load_json_state("inbox.json", {"items": []}, cfg)
    prs_data = load_json_state("github_prs.json", {"prs": []}, cfg)
    issues_data = load_json_state("github_issues.json", {"issues": []}, cfg)

    workers = active_items(data)
    needs_approval = [w for w in workers if w.get("status") == "needs_approval"]
    needs_decision = [w for w in workers if w.get("status") == "needs_decision"]
    working = [w for w in workers if w.get("status") in ("working", "idle")]
    queued = [w for w in workers if w.get("status") == "queued"]
    open_inbox = [i for i in inbox_data.get("items", []) if i.get("status") == "open"]

    return {
        "generated_at": now_iso(),
        "coordinator": data["coordinator"],
        "user": cfg["user"],
        "ui_labels": cfg["ui_labels"],
        "summary": {
            "active_workers": len(workers),
            "max_workers": cfg["limits"]["max_workers"],
            "needs_approval_count": len(needs_approval),
            "needs_decision_count": len(needs_decision),
            "open_inbox_count": len(open_inbox),
            "open_prs_count": len(prs_data.get("prs", [])),
            "open_issues_count": len(issues_data.get("issues", [])),
        },
        "needs_approval": needs_approval,
        "needs_decision": needs_decision,
        "working": working,
        "queued": queued,
    }


def cmd_board(args: argparse.Namespace, cfg: Dict[str, Any]) -> int:
    payload = build_board_payload(cfg)
    if args.json:
        print(json.dumps(payload, indent=2, ensure_ascii=False))
        return 0
    s = payload["summary"]
    print(f"=== BOARD {cfg['coordinator']['name'].upper()} (untuk {cfg['user']['name']}) ===")
    print(
        f"Worker: {s['active_workers']}/{s['max_workers']} | "
        f"Perlu Dijawab: {s['needs_decision_count']} | "
        f"Inbox: {s['open_inbox_count']} | "
        f"PR: {s['open_prs_count']} | Issue: {s['open_issues_count']}"
    )
    if payload["needs_decision"]:
        print("\n[01 / PERLU DIJAWAB]")
        for w in payload["needs_decision"]:
            print(f"  - {w['id']}: ? {w['decision']}")
    if payload["working"]:
        print("\n[02 / DIKERJAIN & SIAGA]")
        for w in payload["working"]:
            print(f"  - {w['id']} [{w['status']}/{w['phase']}] -> {w['next_step']}")
    return 0


def cmd_kanban(args: argparse.Namespace, cfg: Dict[str, Any]) -> int:
    data = load_tracker(cfg)
    cols = {
        "antre": [],
        "dikerjain": [],
        "perlu_dijawab": [],
        "selesai": [],
    }
    for it in data["items"].values():
        st = it.get("status")
        if st == "queued":
            cols["antre"].append(it)
        elif st in ("working", "idle"):
            cols["dikerjain"].append(it)
        elif st in ("needs_approval", "needs_decision"):
            cols["perlu_dijawab"].append(it)
        elif st == "done":
            cols["selesai"].append(it)
    if args.json:
        print(json.dumps({"generated_at": now_iso(), "columns": cols}, indent=2, ensure_ascii=False))
        return 0
    labels = [
        ("01 ANTRE", cols["antre"]),
        ("02 DIKERJAIN", cols["dikerjain"]),
        ("03 PERLU DIJAWAB", cols["perlu_dijawab"]),
        ("04 SELESAI", cols["selesai"]),
    ]
    for title, items in labels:
        print(f"\n[{title}] ({len(items)})")
        if not items:
            print("  (kosong)")
        for it in items:
            extra = f" | ? {it['decision']}" if it.get("decision") else f" -> {it.get('next_step')}"
            print(f"  - {it['id']} [{it['phase']}/{it['status']}] {it['title']}{extra}")
    return 0


def cmd_stats(args: argparse.Namespace, cfg: Dict[str, Any]) -> int:
    days = args.days
    events = read_events(days=days, cfg=cfg)
    data = load_tracker(cfg)
    inbox_data = load_json_state("inbox.json", {"items": []}, cfg)

    workers_started = sum(1 for e in events if e.get("type") == "worker_created")
    items_done = sum(1 for e in events if e.get("type") == "worker_done")
    inbox_added = sum(1 for e in events if e.get("type") == "inbox_added")
    inbox_done = sum(1 for e in events if e.get("type") == "inbox_done")

    by_day: Dict[str, Dict[str, int]] = defaultdict(lambda: {"created": 0, "done": 0, "inbox_in": 0, "inbox_out": 0})
    for ev in events:
        dt = parse_iso(ev.get("ts"))
        if not dt:
            continue
        day_key = dt.astimezone().strftime("%Y-%m-%d")
        t = ev.get("type")
        if t == "worker_created":
            by_day[day_key]["created"] += 1
        elif t == "worker_done":
            by_day[day_key]["done"] += 1
        elif t == "inbox_added":
            by_day[day_key]["inbox_in"] += 1
        elif t == "inbox_done":
            by_day[day_key]["inbox_out"] += 1

    payload = {
        "days": days,
        "generated_at": now_iso(),
        "kpi": {
            "active_workers": len(active_items(data)),
            "workers_started": workers_started,
            "items_done": items_done,
            "inbox_added": inbox_added,
            "inbox_done": inbox_done,
            "inbox_open": sum(1 for i in inbox_data.get("items", []) if i.get("status") == "open"),
        },
        "daily": dict(sorted(by_day.items())),
    }
    if args.json:
        print(json.dumps(payload, indent=2, ensure_ascii=False))
        return 0
    k = payload["kpi"]
    print(f"=== RINGKASAN {days} HARI TERAKHIR ===")
    print(f"Worker aktif       : {k['active_workers']}/{cfg['limits']['max_workers']}")
    print(f"Worker dijalankan  : {k['workers_started']}")
    print(f"Item selesai       : {k['items_done']}")
    print(f"Inbox masuk/selesai: {k['inbox_added']} / {k['inbox_done']} (masih buka: {k['inbox_open']})")
    return 0


def cmd_format_prompt(args: argparse.Namespace, cfg: Dict[str, Any]) -> int:
    data = load_tracker(cfg)
    item = data["items"].get(args.id)
    if not item:
        print(f"Item '{args.id}' tidak ditemukan.", file=sys.stderr)
        return 1
    lines = [
        f"[Kanban {item['id']}] {args.instruction}",
        f"Item: {item['title']} | status {item['status']}, fase {item['phase']} | engine {item.get('engine')}",
        f"Sesi worker: {item.get('conversation_id') or '-'} | branch {item.get('branch') or '-'} | worktree {item.get('worktree_path') or '-'}",
        f"Terakhir: {item.get('next_step') or '-'}",
    ]
    if item.get("decision"):
        lines.append(f"Keputusan yang ditunggu: {item['decision']}")
    lines.append(f"Detail lengkap: python3 -I scripts/tracker.py show {item['id']}")
    lines.append(injection_guard_note(cfg))
    print("\n".join(lines))
    return 0


def main() -> int:
    cfg = load_config()
    parser = argparse.ArgumentParser(description="Worker & task tracker")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_add = sub.add_parser("add", help="Register a new worker item")
    p_add.add_argument("id", help="Unique worker slug (e.g. toko-backend)")
    p_add.add_argument("title", help="Short worker description")
    p_add.add_argument("--kind", default="kode", choices=["kode", "konten", "tugas", "riset"])
    p_add.add_argument("--repo", default="")
    p_add.add_argument("--repo-path", default="")
    p_add.add_argument("--worktree-path", default="")
    p_add.add_argument("--branch", default="")
    p_add.add_argument("--base-branch", default="main")
    p_add.add_argument("--engine", default="")
    p_add.add_argument("--model", default="")
    p_add.add_argument("--conversation-id", default="")
    p_add.add_argument("--tab-id", default="")
    p_add.add_argument("--status", default="idle", choices=VALID_STATUSES)
    p_add.add_argument("--phase", default="build", choices=VALID_PHASES)
    p_add.add_argument("--next", default="")
    p_add.add_argument("--approval", default="")
    p_add.add_argument("--decision", default="")
    p_add.add_argument("--pr", default="")
    p_add.add_argument("--force", action="store_true")
    p_add.add_argument("--json", action="store_true")

    p_prog = sub.add_parser("progress", help="Update worker progress/status")
    p_prog.add_argument("id", help="Worker slug")
    p_prog.add_argument("message", help="Short progress update")
    p_prog.add_argument("--phase", choices=VALID_PHASES)
    p_prog.add_argument("--status", choices=VALID_STATUSES)
    p_prog.add_argument("--next", dest="next", default=None)
    p_prog.add_argument("--report", default=None)
    p_prog.add_argument("--approval", default=None)
    p_prog.add_argument("--decision", default=None)
    p_prog.add_argument("--pr", default=None)
    p_prog.add_argument("--cost", type=float, default=None)
    p_prog.add_argument("--json", action="store_true")

    p_sess = sub.add_parser("set-session", help="Save conversation_id for coordinator or worker")
    p_sess.add_argument("id", help="Worker slug or 'coordinator'")
    p_sess.add_argument("conversation_id", help="Engine conversation/session ID")
    p_sess.add_argument("--engine", default="")
    p_sess.add_argument("--model", default="")
    p_sess.add_argument("--tab-id", default="")
    p_sess.add_argument("--worktree-path", default="")
    p_sess.add_argument("--branch", default="")

    p_done = sub.add_parser("done", help="Mark worker item as done")
    p_done.add_argument("id")
    p_done.add_argument("--note", default="")

    p_drop = sub.add_parser("drop", help="Mark worker item as dropped")
    p_drop.add_argument("id")
    p_drop.add_argument("--note", default="")

    p_show = sub.add_parser("show", help="Show detailed info of one worker item")
    p_show.add_argument("id")
    p_show.add_argument("--json", action="store_true")

    p_act = sub.add_parser("active-workers", help="List all active workers")
    p_act.add_argument("--json", action="store_true")

    p_board = sub.add_parser("board", help="Render Board overview")
    p_board.add_argument("--json", action="store_true")

    p_kb = sub.add_parser("kanban", help="Render Kanban columns")
    p_kb.add_argument("--json", action="store_true")

    p_st = sub.add_parser("stats", help="Render Ringkasan stats")
    p_st.add_argument("--days", type=int, default=7)
    p_st.add_argument("--json", action="store_true")

    p_fp = sub.add_parser("format-prompt", help="Format injection-safe Kanban prompt for coordinator")
    p_fp.add_argument("id")
    p_fp.add_argument("instruction")

    args = parser.parse_args()
    if args.cmd == "add":
        return cmd_add(args, cfg)
    if args.cmd == "progress":
        return cmd_progress(args, cfg)
    if args.cmd == "set-session":
        return cmd_set_session(args, cfg)
    if args.cmd == "done":
        return cmd_close(args, cfg, "done")
    if args.cmd == "drop":
        return cmd_close(args, cfg, "dropped")
    if args.cmd == "show":
        return cmd_show(args, cfg)
    if args.cmd == "active-workers":
        return cmd_active_workers(args, cfg)
    if args.cmd == "board":
        return cmd_board(args, cfg)
    if args.cmd == "kanban":
        return cmd_kanban(args, cfg)
    if args.cmd == "stats":
        return cmd_stats(args, cfg)
    if args.cmd == "format-prompt":
        return cmd_format_prompt(args, cfg)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
