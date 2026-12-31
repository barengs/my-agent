#!/usr/bin/env python3
"""Project discovery and path resolution relative to config.json projects_root."""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import HARNESS_ROOT, format_table, load_config


def git_info(repo_path: Path) -> Dict[str, Any]:
    info: Dict[str, Any] = {
        "is_git": (repo_path / ".git").exists(),
        "branch": None,
        "remote": None,
        "dirty": False,
    }
    if not info["is_git"]:
        return info
    try:
        branch = subprocess.check_output(
            ["git", "-C", str(repo_path), "rev-parse", "--abbrev-ref", "HEAD"],
            stderr=subprocess.DEVNULL,
            text=True,
        ).strip()
        info["branch"] = branch
    except Exception:
        pass
    try:
        remote = subprocess.check_output(
            ["git", "-C", str(repo_path), "remote", "get-url", "origin"],
            stderr=subprocess.DEVNULL,
            text=True,
        ).strip()
        info["remote"] = remote
    except Exception:
        pass
    try:
        status = subprocess.check_output(
            ["git", "-C", str(repo_path), "status", "--porcelain"],
            stderr=subprocess.DEVNULL,
            text=True,
        ).strip()
        info["dirty"] = bool(status)
    except Exception:
        pass
    return info


def scan_projects(root: Path, include_non_git: bool = False) -> List[Dict[str, Any]]:
    if not root.exists():
        return []
    results: List[Dict[str, Any]] = []
    try:
        entries = sorted(root.iterdir(), key=lambda p: p.name.lower())
    except PermissionError:
        return []
    for entry in entries:
        if entry.name.startswith(".") or not entry.is_dir():
            continue
        g = git_info(entry)
        if not include_non_git and not g["is_git"]:
            continue
        results.append(
            {
                "name": entry.name,
                "path": str(entry),
                "is_git": g["is_git"],
                "branch": g["branch"] or "-",
                "remote": g["remote"] or "-",
                "dirty": g["dirty"],
            }
        )
    return results


def resolve_project(query: str, root: Path) -> Optional[Path]:
    candidate = Path(query).expanduser()
    if candidate.is_absolute() and candidate.exists():
        return candidate
    direct = root / query
    if direct.exists() and direct.is_dir():
        return direct
    if not root.exists():
        return None
    q_low = query.lower()
    try:
        for entry in sorted(root.iterdir(), key=lambda p: p.name.lower()):
            if entry.is_dir() and q_low in entry.name.lower():
                return entry
    except PermissionError:
        return None
    return None


def main() -> int:
    cfg = load_config()
    root = Path(cfg["paths"]["projects_root"]).expanduser()

    parser = argparse.ArgumentParser(description="Project path helper for AI Agent Harness")
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("projects", help="Print configured projects_root path")
    sub.add_parser("harness-root", help="Print harness root path")

    p_scan = sub.add_parser("scan", help="Scan git repositories inside projects_root")
    p_scan.add_argument("--all", action="store_true", help="Include non-git folders")
    p_scan.add_argument("--json", action="store_true", help="Output JSON")

    p_res = sub.add_parser("resolve", help="Resolve project name or partial match to path")
    p_res.add_argument("query", help="Project name, substring, or absolute path")

    args = parser.parse_args()

    if args.cmd == "projects":
        print(str(root))
        return 0

    if args.cmd == "harness-root":
        print(str(HARNESS_ROOT))
        return 0

    if args.cmd == "scan":
        items = scan_projects(root, include_non_git=args.all)
        if args.json:
            print(json.dumps({"projects_root": str(root), "projects": items}, indent=2))
        else:
            rows = [
                [
                    it["name"],
                    it["branch"],
                    "dirty" if it["dirty"] else "clean",
                    it["remote"],
                ]
                for it in items
            ]
            print(f"Root: {root}\n")
            print(format_table(["Repo", "Branch", "Status", "Origin"], rows))
        return 0

    if args.cmd == "resolve":
        found = resolve_project(args.query, root)
        if not found:
            print(f"Proyek tidak ditemukan untuk '{args.query}' di {root}", file=sys.stderr)
            return 1
        print(str(found))
        return 0

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
