#!/usr/bin/env python3
"""Sync GitHub PRs and Issues via `gh` CLI into local state JSON for CLI & Herdr mods."""
from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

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
from device import scan_projects

PR_FILE = "github_prs.json"
ISSUE_FILE = "github_issues.json"


def parse_github_slug(remote_url: str) -> Optional[str]:
    if not remote_url or remote_url == "-":
        return None
    m = re.search(r"github\.com[:/]([^/]+/[^/.]+?)(?:\.git)?$", remote_url.strip())
    return m.group(1) if m else None


def collect_repos(cfg: Dict[str, Any], explicit: List[str]) -> List[str]:
    repos: List[str] = []
    seen = set()
    for r in explicit + list(cfg.get("github", {}).get("repos", [])):
        if r and r not in seen:
            seen.add(r)
            repos.append(r)
    if not repos:
        root = Path(cfg["paths"]["projects_root"]).expanduser()
        for p in scan_projects(root):
            slug = parse_github_slug(p.get("remote", ""))
            if slug and slug not in seen:
                seen.add(slug)
                repos.append(slug)
    return repos


def run_gh_json(cmd: List[str]) -> Any:
    out = subprocess.check_output(cmd, stderr=subprocess.PIPE, text=True)
    return json.loads(out)


def age_days(ts: Optional[str]) -> int:
    dt = parse_iso(ts)
    if not dt:
        return 0
    return max(0, int((now_utc() - dt).total_seconds() // 86400))


def sync_all(cfg: Dict[str, Any], explicit_repos: List[str]) -> Dict[str, Any]:
    if not shutil.which("gh"):
        raise RuntimeError("`gh` CLI tidak ditemukan di PATH.")
    repos = collect_repos(cfg, explicit_repos)
    stale_pr_days = int(cfg["limits"]["stale_pr_days"])
    stale_issue_days = int(cfg["limits"]["stale_issue_days"])

    prs: List[Dict[str, Any]] = []
    issues: List[Dict[str, Any]] = []
    errors: List[str] = []

    for repo in repos:
        try:
            raw_prs = run_gh_json(
                [
                    "gh",
                    "pr",
                    "list",
                    "-R",
                    repo,
                    "--state",
                    "open",
                    "--limit",
                    "50",
                    "--json",
                    "number,title,url,author,isDraft,reviewDecision,createdAt,updatedAt,headRefName,labels",
                ]
            )
            for pr in raw_prs:
                days = age_days(pr.get("updatedAt") or pr.get("createdAt"))
                prs.append(
                    {
                        "repo": repo,
                        "number": pr["number"],
                        "title": pr["title"],
                        "url": pr["url"],
                        "author": (pr.get("author") or {}).get("login", "-"),
                        "draft": bool(pr.get("isDraft")),
                        "review_decision": pr.get("reviewDecision") or "",
                        "branch": pr.get("headRefName") or "",
                        "labels": [l.get("name", "") for l in pr.get("labels", [])],
                        "created_at": pr.get("createdAt"),
                        "updated_at": pr.get("updatedAt"),
                        "age_days": days,
                        "stale": days >= stale_pr_days,
                    }
                )
        except Exception as exc:
            errors.append(f"PR {repo}: {exc}")

        try:
            raw_issues = run_gh_json(
                [
                    "gh",
                    "issue",
                    "list",
                    "-R",
                    repo,
                    "--state",
                    "open",
                    "--limit",
                    "50",
                    "--json",
                    "number,title,url,author,assignees,labels,createdAt,updatedAt,body",
                ]
            )
            for iss in raw_issues:
                days = age_days(iss.get("updatedAt") or iss.get("createdAt"))
                issues.append(
                    {
                        "repo": repo,
                        "number": iss["number"],
                        "title": iss["title"],
                        "url": iss["url"],
                        "author": (iss.get("author") or {}).get("login", "-"),
                        "assignees": [a.get("login", "") for a in iss.get("assignees", [])],
                        "labels": [l.get("name", "") for l in iss.get("labels", [])],
                        "created_at": iss.get("createdAt"),
                        "updated_at": iss.get("updatedAt"),
                        "age_days": days,
                        "stale": days >= stale_issue_days,
                        "body_preview": (iss.get("body") or "")[:400],
                    }
                )
        except Exception as exc:
            errors.append(f"Issue {repo}: {exc}")

    ts = now_iso()
    save_json_state(PR_FILE, {"synced_at": ts, "repos": repos, "prs": prs, "errors": errors}, cfg)
    save_json_state(ISSUE_FILE, {"synced_at": ts, "repos": repos, "issues": issues, "errors": errors}, cfg)
    return {"synced_at": ts, "repos": repos, "prs": len(prs), "issues": len(issues), "errors": errors}


def main() -> int:
    cfg = load_config()
    parser = argparse.ArgumentParser(description="Sync and query cached GitHub PRs and Issues")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_sync = sub.add_parser("sync", help="Fetch open PRs and Issues via gh CLI")
    p_sync.add_argument("-R", "--repo", action="append", default=[], help="GitHub repo owner/name (repeatable)")
    p_sync.add_argument("--json", action="store_true")

    p_prs = sub.add_parser("prs", help="Show cached PRs")
    p_prs.add_argument("--stale", action="store_true")
    p_prs.add_argument("--json", action="store_true")

    p_iss = sub.add_parser("issues", help="Show cached Issues")
    p_iss.add_argument("--stale", action="store_true")
    p_iss.add_argument("--json", action="store_true")

    args = parser.parse_args()

    if args.cmd == "sync":
        try:
            res = sync_all(cfg, args.repo)
        except Exception as exc:
            print(f"Gagal sync GitHub: {exc}", file=sys.stderr)
            return 1
        if args.json:
            print(json.dumps(res, indent=2, ensure_ascii=False))
        else:
            print(f"Sync selesai ({res['synced_at']}): {len(res['repos'])} repo, {res['prs']} PR, {res['issues']} issue.")
            for err in res["errors"]:
                print(f"  ! {err}", file=sys.stderr)
        return 0

    if args.cmd == "prs":
        data = load_json_state(PR_FILE, {"synced_at": None, "prs": []}, cfg)
        items = data.get("prs", [])
        if args.stale:
            items = [p for p in items if p.get("stale")]
        if args.json:
            print(json.dumps({**data, "prs": items}, indent=2, ensure_ascii=False))
        else:
            rows = [
                [f"{p['repo']}#{p['number']}", p["author"], f"{p['age_days']}h", "BASI" if p["stale"] else "-", p["title"][:50]]
                for p in items
            ]
            print(format_table(["PR", "Author", "Umur", "Flag", "Judul"], rows))
        return 0

    if args.cmd == "issues":
        data = load_json_state(ISSUE_FILE, {"synced_at": None, "issues": []}, cfg)
        items = data.get("issues", [])
        if args.stale:
            items = [i for i in items if i.get("stale")]
        if args.json:
            print(json.dumps({**data, "issues": items}, indent=2, ensure_ascii=False))
        else:
            rows = [
                [f"{i['repo']}#{i['number']}", ",".join(i.get("assignees", [])) or "-", f"{i['age_days']}h", "BASI" if i["stale"] else "-", i["title"][:50]]
                for i in items
            ]
            print(format_table(["Issue", "Assignee", "Umur", "Flag", "Judul"], rows))
        return 0

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
