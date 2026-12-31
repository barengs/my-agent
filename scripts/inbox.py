#!/usr/bin/env python3
"""Decision & quick-capture Inbox with multiple-choice options and prompt-injection defense."""
from __future__ import annotations

import argparse
import json
import sys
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
    relative_age,
    save_json_state,
)

STATE_FILE = "inbox.json"


def load_inbox(cfg: Dict[str, Any]) -> Dict[str, Any]:
    data = load_json_state(STATE_FILE, None, cfg)
    if not isinstance(data, dict) or "items" not in data:
        return {"next_seq": 1, "items": []}
    return data


def save_inbox(data: Dict[str, Any], cfg: Dict[str, Any]) -> None:
    save_json_state(STATE_FILE, data, cfg)


def find_item(data: Dict[str, Any], item_id: str) -> Optional[Dict[str, Any]]:
    norm = item_id.lower().strip()
    for it in data["items"]:
        if it["id"].lower() == norm:
            return it
    return None


def parse_options(raw_opts: List[str]) -> List[Dict[str, str]]:
    parsed: List[Dict[str, str]] = []
    letters = "abcdefghijklmnopqrstuvwxyz"
    for idx, raw in enumerate(raw_opts):
        if ":" in raw and len(raw.split(":", 1)[0].strip()) <= 2:
            key, label = raw.split(":", 1)
            parsed.append({"key": key.strip().lower(), "label": label.strip()})
        else:
            key = letters[idx] if idx < len(letters) else str(idx + 1)
            parsed.append({"key": key, "label": raw.strip()})
    return parsed


def parse_links(raw_links: List[str]) -> List[Dict[str, str]]:
    parsed: List[Dict[str, str]] = []
    for raw in raw_links:
        if "|" in raw:
            label, url = raw.split("|", 1)
            parsed.append({"label": label.strip(), "url": url.strip()})
        else:
            parsed.append({"label": raw.strip(), "url": raw.strip()})
    return parsed


def format_for_coordinator(item: Dict[str, Any], first_line: str, cfg: Dict[str, Any]) -> str:
    opts_str = " / ".join(f"{o['key']}: {o['label']}" for o in item.get("options", [])) or "-"
    links_str = " · ".join(f"{l['label']} {l['url']}" for l in item.get("links", [])) or "-"
    lines = [
        f"[Inbox {item['id']}] {first_line}",
        f"Item: {item['title']} | {item['kind']}, {item['urgency']} | dari {item['origin']} | sumber {item['source']}",
        f"Diminta: {item.get('ask') or '-'}",
        f"Pilihan: {opts_str}",
        f"Link: {links_str}",
        f"Terkait: {item.get('related_worker') or '-'}",
        f"Detail lengkap: python3 -I scripts/inbox.py show {item['id']}",
        injection_guard_note(cfg),
    ]
    return "\n".join(lines)


def cmd_add(args: argparse.Namespace, cfg: Dict[str, Any]) -> int:
    data = load_inbox(cfg)
    seq = int(data.get("next_seq", 1))
    item_id = f"i{seq}"
    data["next_seq"] = seq + 1
    ts = now_iso()

    item = {
        "id": item_id,
        "title": args.title,
        "ask": args.ask or f"Tindak lanjut untuk: {args.title}",
        "kind": args.kind,
        "urgency": args.urgency,
        "origin": args.origin or cfg["user"]["name"].lower(),
        "source": args.source,
        "context": args.context or "",
        "options": parse_options(args.option or []),
        "links": parse_links(args.link or []),
        "related_worker": args.worker or "",
        "status": "open",
        "needs_enrichment": not args.note_only and not args.context,
        "created_at": ts,
        "updated_at": ts,
        "history": [
            {
                "ts": ts,
                "local": now_local_short(),
                "message": "ditambahkan ke inbox",
            }
        ],
    }
    data["items"].insert(0, item)
    save_inbox(data, cfg)
    append_event("inbox_added", {"id": item_id, "kind": item["kind"], "urgency": item["urgency"]}, cfg)

    if args.json:
        print(json.dumps(item, indent=2, ensure_ascii=False))
    else:
        print(f"OK: Inbox {item_id} dibuat — {item['title']}")
        if item["needs_enrichment"]:
            print(
                f"\nPrompt untuk {cfg['coordinator']['name']}:\n"
                f"[Inbox {item_id}] lengkapi: {item['title']} | sumber: {item['source']}"
            )
    return 0


def cmd_enrich(args: argparse.Namespace, cfg: Dict[str, Any]) -> int:
    data = load_inbox(cfg)
    item = find_item(data, args.id)
    if not item:
        print(f"Inbox '{args.id}' tidak ditemukan.", file=sys.stderr)
        return 1
    ts = now_iso()
    if args.title:
        item["title"] = args.title
    if args.ask:
        item["ask"] = args.ask
    if args.context:
        item["context"] = args.context
    if args.worker is not None:
        item["related_worker"] = args.worker
    if args.option:
        item["options"] = parse_options(args.option)
    if args.link:
        item["links"] = parse_links(args.link)
    item["needs_enrichment"] = False
    item["updated_at"] = ts
    item.setdefault("history", []).append(
        {
            "ts": ts,
            "local": now_local_short(),
            "message": f"dilengkapi oleh {cfg['coordinator']['name']}",
        }
    )
    save_inbox(data, cfg)
    if args.json:
        print(json.dumps(item, indent=2, ensure_ascii=False))
    else:
        print(f"OK: Inbox {item['id']} dilengkapi.")
    return 0


def cmd_list(args: argparse.Namespace, cfg: Dict[str, Any]) -> int:
    data = load_inbox(cfg)
    items = data.get("items", [])
    if not args.all:
        items = [i for i in items if i.get("status") == "open"]
    if args.kind:
        items = [i for i in items if i.get("kind") == args.kind]

    if args.json:
        print(
            json.dumps(
                {
                    "coordinator": cfg["coordinator"]["name"],
                    "ui_labels": cfg["ui_labels"],
                    "open_count": sum(1 for i in data.get("items", []) if i.get("status") == "open"),
                    "items": items,
                },
                indent=2,
                ensure_ascii=False,
            )
        )
        return 0

    rows = [
        [
            it["id"],
            it["status"],
            it["kind"],
            it["urgency"],
            relative_age(it.get("created_at")),
            it["title"][:55],
        ]
        for it in items
    ]
    print(format_table(["ID", "Status", "Jenis", "Urgensi", "Umur", "Judul"], rows))
    return 0


def cmd_show(args: argparse.Namespace, cfg: Dict[str, Any]) -> int:
    data = load_inbox(cfg)
    item = find_item(data, args.id)
    if not item:
        print(f"Inbox '{args.id}' tidak ditemukan.", file=sys.stderr)
        return 1
    if args.json:
        print(json.dumps(item, indent=2, ensure_ascii=False))
        return 0
    print(f"=== INBOX {item['id'].upper()} [{item['kind']}/{item['urgency']}/{item['status']}] ===")
    print(f"Judul   : {item['title']}")
    print(f"Diminta : {item.get('ask') or '-'}")
    print(f"Asal    : {item['origin']} ({item['source']})")
    if item.get("links"):
        print("\nLink:")
        for l in item["links"]:
            print(f"  - {l['label']}: {l['url']}")
    if item.get("context"):
        print(f"\n{cfg['ui_labels']['context_from_coordinator']}:")
        print(f"  {item['context']}")
    if item.get("options"):
        print(f"\nPilihan ({cfg['ui_labels']['send_to_coordinator']}):")
        for o in item["options"]:
            print(f"  [{o['key']}] {o['label']}")
    if item.get("related_worker"):
        print(f"\nTerkait : {item['related_worker']}")
    print("\nRiwayat:")
    for h in item.get("history", [])[-10:]:
        print(f"  [{h.get('local', '-')}] {h.get('message')}")
    return 0


def cmd_choose(args: argparse.Namespace, cfg: Dict[str, Any]) -> int:
    data = load_inbox(cfg)
    item = find_item(data, args.id)
    if not item:
        print(f"Inbox '{args.id}' tidak ditemukan.", file=sys.stderr)
        return 1
    key = args.choice.strip().lower()
    matched = next((o for o in item.get("options", []) if o["key"] == key), None)
    if not matched:
        print(f"Pilihan '{key}' tidak ditemukan di Inbox {item['id']}.", file=sys.stderr)
        return 1

    ts = now_iso()
    item["selected_option"] = matched
    item["updated_at"] = ts
    item.setdefault("history", []).append(
        {
            "ts": ts,
            "local": now_local_short(),
            "message": f"{cfg['user']['name']} memilih {matched['key']}: {matched['label']}",
        }
    )
    if args.close:
        item["status"] = "done"
        item["closed_at"] = ts
        append_event("inbox_done", {"id": item["id"], "choice": matched["key"]}, cfg)
    save_inbox(data, cfg)

    prompt = format_for_coordinator(item, f"pilih: {matched['key']}: {matched['label']}", cfg)
    print(prompt)
    return 0


def cmd_reply(args: argparse.Namespace, cfg: Dict[str, Any]) -> int:
    data = load_inbox(cfg)
    item = find_item(data, args.id)
    if not item:
        print(f"Inbox '{args.id}' tidak ditemukan.", file=sys.stderr)
        return 1
    ts = now_iso()
    item["updated_at"] = ts
    item.setdefault("history", []).append(
        {
            "ts": ts,
            "local": now_local_short(),
            "message": f"{cfg['user']['name']}: {args.message}",
        }
    )
    save_inbox(data, cfg)
    print(format_for_coordinator(item, args.message, cfg))
    return 0


def cmd_done(args: argparse.Namespace, cfg: Dict[str, Any]) -> int:
    data = load_inbox(cfg)
    item = find_item(data, args.id)
    if not item:
        print(f"Inbox '{args.id}' tidak ditemukan.", file=sys.stderr)
        return 1
    ts = now_iso()
    item["status"] = "done"
    item["closed_at"] = ts
    item["updated_at"] = ts
    item.setdefault("history", []).append(
        {
            "ts": ts,
            "local": now_local_short(),
            "message": args.note or "ditutup (done)",
        }
    )
    save_inbox(data, cfg)
    append_event("inbox_done", {"id": item["id"]}, cfg)
    print(f"OK: Inbox {item['id']} ditutup.")
    return 0


def main() -> int:
    cfg = load_config()
    parser = argparse.ArgumentParser(description="Decision & idea inbox for AI Agent Harness")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_add = sub.add_parser("add", help="Add a new inbox item")
    p_add.add_argument("title", help="Item title or quick idea")
    p_add.add_argument("--ask", default="", help="Question or action requested")
    p_add.add_argument("--kind", default="todo", choices=["decision", "todo", "review", "info"])
    p_add.add_argument("--urgency", default="normal", choices=["normal", "today", "urgent"])
    p_add.add_argument("--origin", default="")
    p_add.add_argument("--source", default="cli")
    p_add.add_argument("--context", default="")
    p_add.add_argument("--worker", default="")
    p_add.add_argument("--option", action="append", help="Option as 'a: label' (repeatable)")
    p_add.add_argument("--link", action="append", help="Link as 'Label|URL' (repeatable)")
    p_add.add_argument("--note-only", action="store_true")
    p_add.add_argument("--json", action="store_true")

    p_enr = sub.add_parser("enrich", help="Enrich an inbox item with context, links, and options")
    p_enr.add_argument("id")
    p_enr.add_argument("--title", default="")
    p_enr.add_argument("--ask", default="")
    p_enr.add_argument("--context", default="")
    p_enr.add_argument("--worker", default=None)
    p_enr.add_argument("--option", action="append")
    p_enr.add_argument("--link", action="append")
    p_enr.add_argument("--json", action="store_true")

    p_list = sub.add_parser("list", help="List inbox items")
    p_list.add_argument("--all", action="store_true", help="Include closed items")
    p_list.add_argument("--kind", choices=["decision", "todo", "review", "info"])
    p_list.add_argument("--json", action="store_true")

    p_show = sub.add_parser("show", help="Show inbox item details")
    p_show.add_argument("id")
    p_show.add_argument("--json", action="store_true")

    p_ch = sub.add_parser("choose", help="Pick an option and emit injection-safe prompt for coordinator")
    p_ch.add_argument("id")
    p_ch.add_argument("choice", help="Option key (e.g. a, b, c)")
    p_ch.add_argument("--close", action="store_true", help="Also mark inbox item done")

    p_rep = sub.add_parser("reply", help="Reply freely to an inbox item and emit prompt for coordinator")
    p_rep.add_argument("id")
    p_rep.add_argument("message")

    p_done = sub.add_parser("done", help="Close an inbox item")
    p_done.add_argument("id")
    p_done.add_argument("--note", default="")

    args = parser.parse_args()
    if args.cmd == "add":
        return cmd_add(args, cfg)
    if args.cmd == "enrich":
        return cmd_enrich(args, cfg)
    if args.cmd == "list":
        return cmd_list(args, cfg)
    if args.cmd == "show":
        return cmd_show(args, cfg)
    if args.cmd == "choose":
        return cmd_choose(args, cfg)
    if args.cmd == "reply":
        return cmd_reply(args, cfg)
    if args.cmd == "done":
        return cmd_done(args, cfg)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
