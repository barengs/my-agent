#!/usr/bin/env python3
"""Token usage & live Antigravity quota tracker for CLI and Herdr mods."""
from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (
    format_table,
    load_config,
    load_json_state,
    now_iso,
    now_utc,
    parse_iso,
    save_json_state,
)
from tracker import load_tracker

QUOTA_CACHE_FILE = "quota_cache.json"


def format_tokens(n: int) -> str:
    n = int(n or 0)
    if n >= 1_000_000:
        return f"{n / 1_000_000:.2f} jt"
    if n >= 1_000:
        return f"{n / 1_000:.1f} rb"
    return str(n)


def format_reset_in(reset_iso: Optional[str]) -> str:
    dt = parse_iso(reset_iso)
    if not dt:
        return "-"
    secs = int((dt - now_utc()).total_seconds())
    if secs <= 0:
        return "sebentar lagi"
    mins = secs // 60
    hours = mins // 60
    days = hours // 24
    if days > 0:
        rem_h = hours % 24
        return f"{days}h {rem_h}j"
    if hours > 0:
        rem_m = mins % 60
        return f"{hours}j {rem_m}m"
    return f"{mins}m"


def short_model_name(model_id: str) -> str:
    m = (model_id or "unknown").strip()
    low = m.lower()
    for fam in ("neon", "helium", "carbon", "hydrogen", "argon", "opus", "sonnet"):
        if fam in low:
            # e.g. gemini-4-neon-high -> Neon (high)
            effort = ""
            for ef in ("xhigh", "high", "medium", "low"):
                if low.endswith(f"-{ef}") or low.endswith(f"({ef})"):
                    effort = f" ({ef})"
                    break
            return f"{fam.capitalize()}{effort}"
    return m


def rate_for_model(model_id: str, cfg: Dict[str, Any]) -> Dict[str, float]:
    rates = cfg.get("usage", {}).get("model_rates_per_1m", {})
    low = (model_id or "").lower()
    for key, val in rates.items():
        if key != "default" and key in low:
            return val
    return rates.get("default", {"input": 1.5, "cache_read": 0.15, "output": 8.0})


def estimate_cost(inp: int, cache: int, out: int, model_id: str, cfg: Dict[str, Any]) -> float:
    r = rate_for_model(model_id, cfg)
    return (
        (inp / 1_000_000.0) * float(r.get("input", 0))
        + (cache / 1_000_000.0) * float(r.get("cache_read", 0))
        + (out / 1_000_000.0) * float(r.get("output", 0))
    )


def detect_worker_id(
    conv_id: str,
    first_lines: List[str],
    tracker_data: Dict[str, Any],
    cfg: Dict[str, Any],
) -> Optional[str]:
    # 1. Exact conversation_id match in tracker.json
    coord = tracker_data.get("coordinator", {})
    if coord.get("conversation_id") and coord["conversation_id"] == conv_id:
        return cfg["coordinator"]["slug"]
    items = tracker_data.get("items", {})
    for wid, item in items.items():
        if item.get("conversation_id") == conv_id:
            return wid

    # 2. Heuristic match from early prompt text (brief path or worktree path)
    blob = "\n".join(first_lines)
    m = re.search(r"state/briefs/([a-zA-Z0-9._-]+)\.md", blob)
    if m:
        return m.group(1)
    for wid, item in items.items():
        wt = item.get("worktree_path") or ""
        if wt and wt in blob:
            return wid
    ws = cfg.get("coordinator", {}).get("workspace") or ""
    if ws and ws in blob and "koordinator" in blob.lower():
        return cfg["coordinator"]["slug"]
    return None


def scan_transcripts(days: int, cfg: Dict[str, Any]) -> Dict[str, Any]:
    brain_dir = Path(cfg.get("usage", {}).get("brain_dir", "~/.gemini/antigravity-cli/brain")).expanduser()
    ctx_window = int(cfg.get("usage", {}).get("context_window_default", 1_000_000))
    tracker_data = load_tracker(cfg)

    now_local = datetime.now().astimezone()
    today_key = now_local.strftime("%Y-%m-%d")
    cutoff_date = (now_local - timedelta(days=max(0, days - 1))).strftime("%Y-%m-%d")

    today = {"turns": 0, "input_tokens": 0, "cache_read_tokens": 0, "output_tokens": 0, "total_tokens": 0, "est_cost_usd": 0.0}
    period = {"turns": 0, "input_tokens": 0, "cache_read_tokens": 0, "output_tokens": 0, "total_tokens": 0, "est_cost_usd": 0.0}
    by_model_today: Dict[str, Dict[str, Any]] = {}
    by_model_period: Dict[str, Dict[str, Any]] = {}
    daily: Dict[str, Dict[str, Any]] = {}
    by_worker: Dict[str, Dict[str, Any]] = {}
    sessions_scanned = 0

    def add_bucket(target: Dict[str, Any], inp: int, cache: int, out: int, cost: float) -> None:
        target["turns"] += 1
        target["input_tokens"] += inp
        target["cache_read_tokens"] += cache
        target["output_tokens"] += out
        target["total_tokens"] += inp + cache + out
        target["est_cost_usd"] = round(target["est_cost_usd"] + cost, 4)

    def ensure_model(store: Dict[str, Dict[str, Any]], model_id: str) -> Dict[str, Any]:
        if model_id not in store:
            store[model_id] = {
                "model": model_id,
                "label": short_model_name(model_id),
                "turns": 0,
                "input_tokens": 0,
                "cache_read_tokens": 0,
                "output_tokens": 0,
                "total_tokens": 0,
                "est_cost_usd": 0.0,
            }
        return store[model_id]

    if brain_dir.exists():
        try:
            entries = sorted(brain_dir.iterdir())
        except PermissionError:
            entries = []
        for entry in entries:
            log_file = entry / ".system_generated" / "logs" / "transcript.jsonl"
            if not log_file.is_file():
                continue
            conv_id = entry.name
            sessions_scanned += 1
            first_lines: List[str] = []
            sess_turns = 0
            sess_in = 0
            sess_cache = 0
            sess_out = 0
            sess_cost = 0.0
            sess_last_ctx = 0
            sess_last_model = ""
            sess_last_ts = ""
            sess_today_in = 0
            sess_today_cache = 0
            sess_today_out = 0
            sess_today_cost = 0.0

            try:
                with log_file.open("r", encoding="utf-8", errors="ignore") as f:
                    for idx, line in enumerate(f):
                        if idx < 4:
                            first_lines.append(line[:2000])
                        if '"input_tokens"' not in line and '"output_tokens"' not in line:
                            continue
                        try:
                            rec = json.loads(line)
                        except json.JSONDecodeError:
                            continue
                        inp = int(rec.get("input_tokens") or 0)
                        cache = int(rec.get("cache_read_tokens") or 0)
                        out = int(rec.get("output_tokens") or 0)
                        if inp == 0 and cache == 0 and out == 0:
                            continue
                        model_id = str(rec.get("model") or "unknown")
                        cost = estimate_cost(inp, cache, out, model_id, cfg)
                        ts_str = rec.get("created_at") or ""
                        dt = parse_iso(ts_str)
                        day_key = dt.astimezone().strftime("%Y-%m-%d") if dt else today_key

                        sess_turns += 1
                        sess_in += inp
                        sess_cache += cache
                        sess_out += out
                        sess_cost += cost
                        sess_last_ctx = inp + cache
                        sess_last_model = model_id
                        if ts_str:
                            sess_last_ts = ts_str

                        if day_key == today_key:
                            add_bucket(today, inp, cache, out, cost)
                            add_bucket(ensure_model(by_model_today, model_id), inp, cache, out, cost)
                            sess_today_in += inp
                            sess_today_cache += cache
                            sess_today_out += out
                            sess_today_cost += cost

                        if day_key >= cutoff_date:
                            add_bucket(period, inp, cache, out, cost)
                            add_bucket(ensure_model(by_model_period, model_id), inp, cache, out, cost)
                            if day_key not in daily:
                                daily[day_key] = {
                                    "turns": 0,
                                    "input_tokens": 0,
                                    "cache_read_tokens": 0,
                                    "output_tokens": 0,
                                    "total_tokens": 0,
                                    "est_cost_usd": 0.0,
                                }
                            add_bucket(daily[day_key], inp, cache, out, cost)
            except OSError:
                continue

            if sess_turns == 0:
                continue

            wid = detect_worker_id(conv_id, first_lines, tracker_data, cfg)
            if wid:
                prev = by_worker.get(wid)
                # Keep the most recently active session for context %, accumulate total tokens
                if not prev:
                    by_worker[wid] = {
                        "worker_id": wid,
                        "conversation_id": conv_id,
                        "model": sess_last_model,
                        "model_label": short_model_name(sess_last_model),
                        "turns": sess_turns,
                        "input_tokens": sess_in,
                        "cache_read_tokens": sess_cache,
                        "output_tokens": sess_out,
                        "total_tokens": sess_in + sess_cache + sess_out,
                        "today_tokens": sess_today_in + sess_today_cache + sess_today_out,
                        "today_cost_usd": round(sess_today_cost, 4),
                        "est_cost_usd": round(sess_cost, 4),
                        "context_tokens": sess_last_ctx,
                        "context_window": ctx_window,
                        "context_pct": round(min(100.0, (sess_last_ctx / max(1, ctx_window)) * 100.0), 1),
                        "last_ts": sess_last_ts,
                    }
                else:
                    prev["turns"] += sess_turns
                    prev["input_tokens"] += sess_in
                    prev["cache_read_tokens"] += sess_cache
                    prev["output_tokens"] += sess_out
                    prev["total_tokens"] += sess_in + sess_cache + sess_out
                    prev["today_tokens"] += sess_today_in + sess_today_cache + sess_today_out
                    prev["today_cost_usd"] = round(prev["today_cost_usd"] + sess_today_cost, 4)
                    prev["est_cost_usd"] = round(prev["est_cost_usd"] + sess_cost, 4)
                    if sess_last_ts >= prev["last_ts"]:
                        prev["conversation_id"] = conv_id
                        prev["model"] = sess_last_model
                        prev["model_label"] = short_model_name(sess_last_model)
                        prev["context_tokens"] = sess_last_ctx
                        prev["context_pct"] = round(min(100.0, (sess_last_ctx / max(1, ctx_window)) * 100.0), 1)
                        prev["last_ts"] = sess_last_ts

    # Sort model lists by total_tokens desc
    models_today = sorted(by_model_today.values(), key=lambda x: x["total_tokens"], reverse=True)
    models_period = sorted(by_model_period.values(), key=lambda x: x["total_tokens"], reverse=True)

    return {
        "days": days,
        "today_date": today_key,
        "sessions_scanned": sessions_scanned,
        "context_window_default": ctx_window,
        "today": today,
        "period": period,
        "models_today": models_today,
        "models_period": models_period,
        "daily": dict(sorted(daily.items())),
        "by_worker": by_worker,
    }


def parse_quota_response(raw: Dict[str, Any]) -> Dict[str, Any]:
    groups = raw.get("command", {}).get("data", {}).get("groups", [])
    buckets_map: Dict[str, Dict[str, Any]] = {}
    for grp in groups:
        gname = grp.get("name", "")
        for b in grp.get("buckets", []):
            bid = b.get("id", "")
            rem = float(b.get("remaining_fraction", 0.0))
            rem_pct = round(max(0.0, min(100.0, rem * 100.0)), 1)
            used_pct = round(max(0.0, min(100.0, 100.0 - rem_pct)), 1)
            reset_time = b.get("reset_time") or None
            buckets_map[bid] = {
                "id": bid,
                "group": gname,
                "name": b.get("name", ""),
                "window": b.get("window", ""),
                "remaining_pct": rem_pct,
                "used_pct": used_pct,
                "reset_time": reset_time,
                "reset_in": format_reset_in(reset_time),
            }
    return {
        "fetched_at": now_iso(),
        "ok": True,
        "gemini_5h": buckets_map.get("gemini-5h"),
        "gemini_weekly": buckets_map.get("gemini-weekly"),
        "third_party_5h": buckets_map.get("3p-5h"),
        "third_party_weekly": buckets_map.get("3p-weekly"),
        "buckets": list(buckets_map.values()),
    }


def fetch_quota(cfg: Dict[str, Any], force: bool = False) -> Dict[str, Any]:
    ttl = int(cfg.get("usage", {}).get("quota_cache_seconds", 60))
    cached = load_json_state(QUOTA_CACHE_FILE, None, cfg)
    if not force and isinstance(cached, dict) and cached.get("fetched_at"):
        dt = parse_iso(cached["fetched_at"])
        if dt and (now_utc() - dt).total_seconds() < ttl:
            # Refresh dynamic reset_in countdowns from cached reset_time
            for key in ("gemini_5h", "gemini_weekly", "third_party_5h", "third_party_weekly"):
                if isinstance(cached.get(key), dict):
                    cached[key]["reset_in"] = format_reset_in(cached[key].get("reset_time"))
            cached["from_cache"] = True
            return cached

    agy_bin = shutil.which("agy") or str(Path.home() / ".local" / "bin" / "agy")
    if not Path(agy_bin).exists() and not shutil.which("agy"):
        return {"ok": False, "error": "agy CLI tidak ditemukan", "fetched_at": now_iso()}

    try:
        out = subprocess.check_output(
            [agy_bin, "usage", "--json"],
            stderr=subprocess.PIPE,
            text=True,
            timeout=15,
        )
        parsed = parse_quota_response(json.loads(out))
        parsed["from_cache"] = False
        save_json_state(QUOTA_CACHE_FILE, parsed, cfg)
        return parsed
    except Exception as exc:
        if isinstance(cached, dict) and cached.get("ok"):
            cached["from_cache"] = True
            cached["warning"] = str(exc)
            return cached
        return {"ok": False, "error": str(exc), "fetched_at": now_iso()}


def main() -> int:
    cfg = load_config()
    parser = argparse.ArgumentParser(description="Antigravity token usage & live quota monitor")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_sum = sub.add_parser("summary", help="Show token usage summary + live quota")
    p_sum.add_argument("--days", type=int, default=7)
    p_sum.add_argument("--refresh-quota", action="store_true")
    p_sum.add_argument("--no-quota", action="store_true")
    p_sum.add_argument("--json", action="store_true")

    p_wk = sub.add_parser("worker", help="Show token & context stats for a specific worker")
    p_wk.add_argument("id")
    p_wk.add_argument("--json", action="store_true")

    p_q = sub.add_parser("quota", help="Show live Antigravity account quota")
    p_q.add_argument("--refresh", action="store_true")
    p_q.add_argument("--json", action="store_true")

    args = parser.parse_args()

    if args.cmd == "quota":
        q = fetch_quota(cfg, force=args.refresh)
        if args.json:
            print(json.dumps(q, indent=2, ensure_ascii=False))
            return 0
        if not q.get("ok"):
            print(f"Gagal ambil kuota: {q.get('error')}", file=sys.stderr)
            return 1
        print("=== KUOTA ANTIGRAVITY ===")
        for key, label in [
            ("gemini_5h", "Gemini (5 jam)"),
            ("gemini_weekly", "Gemini (7 hari)"),
            ("third_party_5h", "Claude/GPT (5 jam)"),
            ("third_party_weekly", "Claude/GPT (7 hari)"),
        ]:
            b = q.get(key)
            if b:
                print(f"  {label:20s}: sisa {b['remaining_pct']:5.1f}% (terpakai {b['used_pct']:5.1f}%) | reset {b['reset_in']}")
        return 0

    if args.cmd == "worker":
        tokens = scan_transcripts(days=30, cfg=cfg)
        info = tokens["by_worker"].get(args.id)
        if args.json:
            print(json.dumps({"worker_id": args.id, "usage": info}, indent=2, ensure_ascii=False))
            return 0
        if not info:
            print(f"Belum ada log token terdeteksi untuk worker '{args.id}'.")
            return 0
        print(f"=== TOKEN WORKER: {args.id} ===")
        print(f"Model    : {info['model_label']} ({info['model']})")
        print(f"Panggilan: {info['turns']}x")
        print(f"Konteks  : {info['context_pct']}% ({format_tokens(info['context_tokens'])} / {format_tokens(info['context_window'])})")
        print(f"Input    : {format_tokens(info['input_tokens'])} | Cache: {format_tokens(info['cache_read_tokens'])} | Output: {format_tokens(info['output_tokens'])}")
        print(f"Est. API : ~${info['est_cost_usd']:.2f} (hari ini ~${info['today_cost_usd']:.2f})")
        return 0

    if args.cmd == "summary":
        tokens = scan_transcripts(days=args.days, cfg=cfg)
        quota = None if args.no_quota else fetch_quota(cfg, force=args.refresh_quota)
        payload = {
            "generated_at": now_iso(),
            **tokens,
            "quota": quota,
        }
        if args.json:
            print(json.dumps(payload, indent=2, ensure_ascii=False))
            return 0
        td = tokens["today"]
        pr = tokens["period"]
        print(f"=== PENGGUNAAN TOKEN ({args.days} HARI TERAKHIR · {tokens['sessions_scanned']} SESI) ===")
        print(
            f"Hari ini   : {format_tokens(td['total_tokens'])} "
            f"(in {format_tokens(td['input_tokens'])} · cache {format_tokens(td['cache_read_tokens'])} · out {format_tokens(td['output_tokens'])}) "
            f"| ~${td['est_cost_usd']:.2f} ({td['turns']}x)"
        )
        print(
            f"{args.days} hari     : {format_tokens(pr['total_tokens'])} "
            f"(in {format_tokens(pr['input_tokens'])} · cache {format_tokens(pr['cache_read_tokens'])} · out {format_tokens(pr['output_tokens'])}) "
            f"| ~${pr['est_cost_usd']:.2f} ({pr['turns']}x)"
        )
        if tokens["models_period"]:
            print("\nPer Model:")
            rows = [
                [
                    m["label"],
                    str(m["turns"]),
                    format_tokens(m["input_tokens"]),
                    format_tokens(m["cache_read_tokens"]),
                    format_tokens(m["output_tokens"]),
                    f"~${m['est_cost_usd']:.2f}",
                ]
                for m in tokens["models_period"]
            ]
            print(format_table(["Model", "Turns", "Input", "Cache", "Output", "Est. API"], rows))
        if quota and quota.get("ok"):
            print("\nKuota Live:")
            for key, label in [("gemini_5h", "Gemini 5 jam"), ("gemini_weekly", "Gemini 7 hari")]:
                b = quota.get(key)
                if b:
                    print(f"  {label:14s}: sisa {b['remaining_pct']}% (reset {b['reset_in']})")
        return 0

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
