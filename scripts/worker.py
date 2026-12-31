#!/usr/bin/env python3
"""Multi-engine worker lifecycle manager with git worktree isolation."""
from __future__ import annotations

import argparse
import json
import shlex
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import HARNESS_ROOT, get_state_dir, load_config, now_iso
from device import resolve_project
from tracker import active_items, load_tracker, save_tracker


def detect_default_branch(repo_path: Path) -> str:
    for ref in ("refs/remotes/origin/HEAD",):
        try:
            out = subprocess.check_output(
                ["git", "-C", str(repo_path), "symbolic-ref", ref],
                stderr=subprocess.DEVNULL,
                text=True,
            ).strip()
            return out.rsplit("/", 1)[-1]
        except Exception:
            pass
    for candidate in ("main", "master"):
        rc = subprocess.call(
            ["git", "-C", str(repo_path), "rev-parse", "--verify", candidate],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        if rc == 0:
            return candidate
    try:
        return subprocess.check_output(
            ["git", "-C", str(repo_path), "rev-parse", "--abbrev-ref", "HEAD"],
            stderr=subprocess.DEVNULL,
            text=True,
        ).strip()
    except Exception:
        return "main"


def ensure_worktree(repo_path: Path, worker_id: str, base_branch: str, cfg: Dict[str, Any]) -> Dict[str, str]:
    subdir = cfg["paths"].get("worktree_subdir", ".harness/worktrees")
    wt_root = repo_path / subdir
    wt_path = wt_root / worker_id
    branch = f"feature/{worker_id}"

    if not (repo_path / ".git").exists():
        # Non-git folder: work directly inside repo_path without creating worktree
        return {"worktree_path": str(repo_path), "branch": "-", "base_branch": "-", "isolated": "false"}

    if wt_path.exists():
        return {"worktree_path": str(wt_path), "branch": branch, "base_branch": base_branch, "isolated": "true"}

    wt_root.mkdir(parents=True, exist_ok=True)
    branch_exists = (
        subprocess.call(
            ["git", "-C", str(repo_path), "show-ref", "--verify", "--quiet", f"refs/heads/{branch}"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        == 0
    )

    if branch_exists:
        cmd = ["git", "-C", str(repo_path), "worktree", "add", str(wt_path), branch]
    else:
        cmd = ["git", "-C", str(repo_path), "worktree", "add", "-b", branch, str(wt_path), base_branch]

    subprocess.check_call(cmd)
    return {"worktree_path": str(wt_path), "branch": branch, "base_branch": base_branch, "isolated": "true"}


def render_brief(
    worker_id: str,
    repo_name: str,
    repo_path: str,
    worktree_path: str,
    branch: str,
    base_branch: str,
    task_summary: str,
    cfg: Dict[str, Any],
) -> Path:
    tpl_path = HARNESS_ROOT / "docs" / "worker-brief.md"
    tpl = tpl_path.read_text(encoding="utf-8")

    screen_note = ""
    if cfg.get("guardrails", {}).get("screen_recording_safe"):
        screen_note = (
            f"\n   - **Mode rekam layar aktif:** {cfg['user']['name']} sedang merekam layar; "
            "jangan menampilkan rahasia, data pribadi, atau data pelanggan di tab ini."
        )

    replacements = {
        "{{worker_id}}": worker_id,
        "{{repo_name}}": repo_name,
        "{{repo_path}}": repo_path,
        "{{worktree_path}}": worktree_path,
        "{{branch}}": branch,
        "{{base_branch}}": base_branch,
        "{{task_summary}}": task_summary or f"Siaga menunggu tugas dari {cfg['user']['name']}.",
        "{{user_name}}": cfg["user"]["name"],
        "{{coordinator_name}}": cfg["coordinator"]["name"],
        "{{coordinator_slug}}": cfg["coordinator"]["slug"],
        "{{persona_file}}": cfg["coordinator"]["persona_file"],
        "{{harness_root}}": str(HARNESS_ROOT),
        "{{screen_recording_note}}": screen_note,
    }
    rendered = tpl
    for k, v in replacements.items():
        rendered = rendered.replace(k, v)

    briefs_dir = get_state_dir(cfg) / "briefs"
    briefs_dir.mkdir(parents=True, exist_ok=True)
    out = briefs_dir / f"{worker_id}.md"
    out.write_text(rendered, encoding="utf-8")
    return out


def build_engine_cmd(
    engine_name: str,
    model: Optional[str],
    worktree_path: str,
    brief_path: Optional[Path] = None,
    conversation_id: Optional[str] = None,
    prompt_text: Optional[str] = None,
    headless: bool = False,
    cfg: Optional[Dict[str, Any]] = None,
) -> List[str]:
    cfg = cfg or load_config()
    profiles = cfg["engines"]["profiles"]
    if engine_name not in profiles:
        raise ValueError(f"Engine '{engine_name}' tidak dikenal di config.json")
    prof = profiles[engine_name]
    cmd: List[str] = [prof["bin"]]

    if engine_name == "agy":
        if prof.get("mode_flag") and prof.get("default_mode"):
            cmd += [prof["mode_flag"], prof["default_mode"]]
        if model and prof.get("model_flag"):
            cmd += [prof["model_flag"], model]
        if conversation_id and prof.get("resume_flag"):
            cmd += [prof["resume_flag"], conversation_id]
        if headless:
            text = prompt_text or (f"Baca dan ikuti instruksi worker di {brief_path}" if brief_path else "")
            cmd += [prof["print_flag"], text]
        else:
            text = prompt_text or (f"Baca dan ikuti instruksi worker di {brief_path}" if brief_path else "")
            if text and prof.get("interactive_prompt_flag"):
                cmd += [prof["interactive_prompt_flag"], text]
        return cmd

    if engine_name == "opencode":
        if headless:
            text = prompt_text or (f"Baca dan ikuti instruksi worker di {brief_path}" if brief_path else "")
            cmd += ["run", text]
        if model and prof.get("model_flag"):
            cmd += [prof["model_flag"], model]
        if conversation_id and prof.get("resume_flag"):
            cmd += [prof["resume_flag"], conversation_id]
        return cmd

    if engine_name == "claude":
        if model and prof.get("model_flag"):
            cmd += [prof["model_flag"], model]
        if conversation_id and prof.get("resume_flag"):
            cmd += [prof["resume_flag"], conversation_id]
        if headless:
            text = prompt_text or (f"Baca dan ikuti instruksi worker di {brief_path}" if brief_path else "")
            cmd += ["-p", text]
        return cmd

    return cmd


def cmd_spawn(args: argparse.Namespace, cfg: Dict[str, Any]) -> int:
    data = load_tracker(cfg)
    max_w = int(cfg["limits"]["max_workers"])
    if args.id not in data["items"] and len(active_items(data)) >= max_w:
        print(f"Batas maksimal worker aktif ({max_w}) sudah tercapai.", file=sys.stderr)
        return 1

    projects_root = Path(cfg["paths"]["projects_root"]).expanduser()
    repo_path = resolve_project(args.repo, projects_root)
    if not repo_path:
        print(f"Repo '{args.repo}' tidak ditemukan di {projects_root}.", file=sys.stderr)
        return 1

    base_branch = args.base_branch or detect_default_branch(repo_path)
    engine = args.engine or cfg["engines"]["default"]
    model = args.model or (
        cfg["engines"]["worker_heavy_model"] if args.heavy else cfg["engines"]["worker_default_model"]
    )
    title = args.title or f"Worker siaga {repo_path.name}"

    if args.dry_run:
        wt = {
            "worktree_path": str(repo_path / cfg["paths"]["worktree_subdir"] / args.id),
            "branch": f"feature/{args.id}",
            "base_branch": base_branch,
        }
        brief_path = get_state_dir(cfg) / "briefs" / f"{args.id}.md"
        launch_cmd = build_engine_cmd(engine, model, wt["worktree_path"], brief_path=brief_path, cfg=cfg)
        print(
            json.dumps(
                {
                    "dry_run": True,
                    "worker_id": args.id,
                    "repo_path": str(repo_path),
                    **wt,
                    "engine": engine,
                    "model": model,
                    "launch_cmd": launch_cmd,
                    "shell_cmd": f"cd {shlex.quote(wt['worktree_path'])} && " + " ".join(shlex.quote(c) for c in launch_cmd),
                },
                indent=2,
                ensure_ascii=False,
            )
        )
        return 0

    wt = ensure_worktree(repo_path, args.id, base_branch, cfg)
    brief_path = render_brief(
        worker_id=args.id,
        repo_name=repo_path.name,
        repo_path=str(repo_path),
        worktree_path=wt["worktree_path"],
        branch=wt["branch"],
        base_branch=wt["base_branch"],
        task_summary=args.task or "",
        cfg=cfg,
    )

    # Register/update in tracker.json
    add_cmd = [
        sys.executable,
        "-I",
        str(HARNESS_ROOT / "scripts" / "tracker.py"),
        "add",
        args.id,
        title,
        "--kind",
        args.kind,
        "--repo",
        repo_path.name,
        "--repo-path",
        str(repo_path),
        "--worktree-path",
        wt["worktree_path"],
        "--branch",
        wt["branch"],
        "--base-branch",
        wt["base_branch"],
        "--engine",
        engine,
        "--model",
        model,
        "--status",
        "working" if args.task else "idle",
        "--next",
        args.task or f"Siaga membaca repo, menunggu tugas dari {cfg['user']['name']}",
        "--force",
    ]
    subprocess.check_call(add_cmd, stdout=subprocess.DEVNULL)

    launch_cmd = build_engine_cmd(engine, model, wt["worktree_path"], brief_path=brief_path, cfg=cfg)
    shell_cmd = f"cd {shlex.quote(wt['worktree_path'])} && " + " ".join(shlex.quote(c) for c in launch_cmd)

    result = {
        "worker_id": args.id,
        "title": title,
        "repo": repo_path.name,
        "repo_path": str(repo_path),
        "worktree_path": wt["worktree_path"],
        "branch": wt["branch"],
        "base_branch": wt["base_branch"],
        "engine": engine,
        "model": model,
        "brief_path": str(brief_path),
        "launch_cmd": launch_cmd,
        "shell_cmd": shell_cmd,
    }

    if args.launch:
        subprocess.run(launch_cmd, cwd=wt["worktree_path"])
        return 0

    if args.json:
        print(json.dumps(result, indent=2, ensure_ascii=False))
    else:
        print(f"OK: Worker '{args.id}' siap di {wt['worktree_path']} (branch {wt['branch']})")
        print(f"Brief  : {brief_path}")
        print(f"Perintah jalankan (di tab Herdr / terminal):\n  {shell_cmd}")
    return 0


def cmd_resume_cmd(args: argparse.Namespace, cfg: Dict[str, Any]) -> int:
    data = load_tracker(cfg)
    item = data["items"].get(args.id)
    if not item:
        print(f"Worker '{args.id}' tidak ditemukan.", file=sys.stderr)
        return 1
    wt = item.get("worktree_path") or item.get("repo_path") or str(HARNESS_ROOT)
    brief_path = get_state_dir(cfg) / "briefs" / f"{args.id}.md"
    cmd = build_engine_cmd(
        engine_name=item.get("engine") or cfg["engines"]["default"],
        model=item.get("model"),
        worktree_path=wt,
        brief_path=brief_path if brief_path.exists() else None,
        conversation_id=item.get("conversation_id") or None,
        cfg=cfg,
    )
    shell_cmd = f"cd {shlex.quote(wt)} && " + " ".join(shlex.quote(c) for c in cmd)
    if args.exec:
        subprocess.run(cmd, cwd=wt)
        return 0
    print(shell_cmd)
    return 0


def cmd_send(args: argparse.Namespace, cfg: Dict[str, Any]) -> int:
    data = load_tracker(cfg)
    item = data["items"].get(args.id)
    if not item:
        print(f"Worker '{args.id}' tidak ditemukan.", file=sys.stderr)
        return 1
    wt = item.get("worktree_path") or item.get("repo_path") or str(HARNESS_ROOT)
    cmd = build_engine_cmd(
        engine_name=item.get("engine") or cfg["engines"]["default"],
        model=item.get("model"),
        worktree_path=wt,
        conversation_id=item.get("conversation_id") or None,
        prompt_text=args.message,
        headless=True,
        cfg=cfg,
    )
    if args.dry_run:
        print(f"cd {shlex.quote(wt)} && " + " ".join(shlex.quote(c) for c in cmd))
        return 0
    proc = subprocess.run(cmd, cwd=wt)
    return proc.returncode


def cmd_clean(args: argparse.Namespace, cfg: Dict[str, Any]) -> int:
    data = load_tracker(cfg)
    item = data["items"].get(args.id)
    if not item:
        print(f"Worker '{args.id}' tidak ditemukan.", file=sys.stderr)
        return 1
    repo_path = Path(item.get("repo_path", ""))
    wt_path = Path(item.get("worktree_path", ""))
    if wt_path.exists() and repo_path.exists() and wt_path != repo_path and (repo_path / ".git").exists():
        cmd = ["git", "-C", str(repo_path), "worktree", "remove"]
        if args.force:
            cmd.append("--force")
        cmd.append(str(wt_path))
        subprocess.check_call(cmd)
        if args.delete_branch and item.get("branch"):
            subprocess.call(["git", "-C", str(repo_path), "branch", "-D" if args.force else "-d", item["branch"]])
    item["status"] = "done" if not args.drop else "dropped"
    item["decision"] = ""
    item["updated_at"] = now_iso()
    save_tracker(data, cfg)
    print(f"OK: Worker '{args.id}' dibersihkan dan ditandai {item['status']}.")
    return 0


def main() -> int:
    cfg = load_config()
    parser = argparse.ArgumentParser(description="Multi-engine worker lifecycle manager")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_sp = sub.add_parser("spawn", help="Create isolated git worktree, render brief, and register worker")
    p_sp.add_argument("id", help="Worker ID slug (e.g. api-backend)")
    p_sp.add_argument("--repo", required=True, help="Repo folder name under projects_root or absolute path")
    p_sp.add_argument("--title", default="", help="Human-readable worker title")
    p_sp.add_argument("--kind", default="kode", choices=["kode", "konten", "tugas", "riset"])
    p_sp.add_argument("--task", default="", help="Initial task summary")
    p_sp.add_argument("--base-branch", default="", help="Base git branch (auto-detected if omitted)")
    p_sp.add_argument("--engine", default="", choices=["", "agy", "opencode", "claude"])
    p_sp.add_argument("--model", default="", help="Override model name")
    p_sp.add_argument("--heavy", action="store_true", help="Use worker_heavy_model from config.json")
    p_sp.add_argument("--launch", action="store_true", help="Launch agent interactively in this terminal")
    p_sp.add_argument("--dry-run", action="store_true", help="Show planned worktree and command without creating")
    p_sp.add_argument("--json", action="store_true")

    p_res = sub.add_parser("resume-cmd", help="Print or execute command to resume a worker")
    p_res.add_argument("id")
    p_res.add_argument("--exec", action="store_true", help="Run the resume command now")

    p_send = sub.add_parser("send", help="Send a headless prompt turn to a worker")
    p_send.add_argument("id")
    p_send.add_argument("message")
    p_send.add_argument("--dry-run", action="store_true")

    p_cl = sub.add_parser("clean", help="Remove worker git worktree and close item")
    p_cl.add_argument("id")
    p_cl.add_argument("--delete-branch", action="store_true")
    p_cl.add_argument("--drop", action="store_true")
    p_cl.add_argument("--force", action="store_true")

    args = parser.parse_args()
    if args.cmd == "spawn":
        return cmd_spawn(args, cfg)
    if args.cmd == "resume-cmd":
        return cmd_resume_cmd(args, cfg)
    if args.cmd == "send":
        return cmd_send(args, cfg)
    if args.cmd == "clean":
        return cmd_clean(args, cfg)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
