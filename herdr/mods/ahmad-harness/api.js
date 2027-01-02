import { agents, exec, hc, readTextFile, panes, terminals, spaces, run, notify, openOverlay } from "herdr";

export const HARNESS_ROOT = "/Users/rofi/Develop/harness";
export const STATE_DIR = `${HARNESS_ROOT}/state`;
export const CONFIG_PATH = `${HARNESS_ROOT}/config.json`;

export const DEFAULT_CONFIG = {
  coordinator: {
    name: "Ahmad",
    slug: "ahmad",
    workspace: HARNESS_ROOT,
    engine: "agy",
    model: "Gemini Neon (High)",
    mode: "auto",
  },
  user: { name: "Gus" },
  limits: { max_workers: 20, recommended_active_workers: 5 },
};

export async function loadHarnessConfig() {
  try {
    const raw = await readTextFile(CONFIG_PATH);
    if (!raw) return DEFAULT_CONFIG;
    return JSON.parse(raw);
  } catch {
    return DEFAULT_CONFIG;
  }
}

export async function runHarnessScript(script, args = []) {
  const res = await exec("python3", ["-I", `${HARNESS_ROOT}/scripts/${script}`, ...args], {
    cwd: HARNESS_ROOT,
    timeout: 60000,
  });
  return res;
}

export async function runHarnessJson(script, args = []) {
  const res = await runHarnessScript(script, args);
  if (res.code !== 0) {
    throw new Error((res.stderr || res.stdout || `exit ${res.code}`).trim());
  }
  const out = (res.stdout || "").trim();
  return out ? JSON.parse(out) : {};
}

export async function fetchBoard() {
  return runHarnessJson("tracker.py", ["board", "--json"]);
}

export async function fetchKanban() {
  return runHarnessJson("tracker.py", ["kanban", "--json"]);
}

export async function fetchActiveWorkers() {
  return runHarnessJson("tracker.py", ["active-workers", "--json"]);
}

export async function fetchWorker(id) {
  return runHarnessJson("tracker.py", ["show", id, "--json"]);
}

export async function fetchInbox(all = false) {
  const args = ["list", "--json"];
  if (all) args.push("--all");
  return runHarnessJson("inbox.py", args);
}

export async function fetchStats(days = 7) {
  return runHarnessJson("tracker.py", ["stats", "--days", String(days), "--json"]);
}

export async function fetchUsage(days = 7, refreshQuota = false) {
  const args = ["summary", "--days", String(days), "--json"];
  if (refreshQuota) args.push("--refresh-quota");
  return runHarnessJson("usage.py", args);
}

export function fmtTokens(n) {
  const v = Number(n || 0);
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)} jt`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)} rb`;
  return String(Math.round(v));
}

export async function fetchPRs() {
  return runHarnessJson("sync_github.py", ["prs", "--json"]);
}

export async function fetchIssues() {
  return runHarnessJson("sync_github.py", ["issues", "--json"]);
}

export async function syncGithub() {
  return runHarnessJson("sync_github.py", ["sync", "--json"]);
}

export async function inboxAdd(title, { kind = "todo", urgency = "normal", noteOnly = false } = {}) {
  const args = ["add", title, "--kind", kind, "--urgency", urgency, "--source", "herdr", "--json"];
  if (noteOnly) args.push("--note-only");
  return runHarnessJson("inbox.py", args);
}

export async function inboxChoose(id, choiceKey, close = true) {
  const args = ["choose", id, choiceKey];
  if (close) args.push("--close");
  const res = await runHarnessScript("inbox.py", args);
  if (res.code !== 0) throw new Error((res.stderr || res.stdout).trim());
  return res.stdout.trim();
}

export async function inboxReply(id, message) {
  const res = await runHarnessScript("inbox.py", ["reply", id, message]);
  if (res.code !== 0) throw new Error((res.stderr || res.stdout).trim());
  return res.stdout.trim();
}

export async function inboxDone(id) {
  const res = await runHarnessScript("inbox.py", ["done", id]);
  if (res.code !== 0) throw new Error((res.stderr || res.stdout).trim());
  return res.stdout.trim();
}

export async function trackerClose(id, mode = "done", note = "") {
  const args = [mode, id];
  if (note) args.push("--note", note);
  const res = await runHarnessScript("tracker.py", args);
  if (res.code !== 0) throw new Error((res.stderr || res.stdout).trim());
  return res.stdout.trim();
}

export async function trackerFormatPrompt(id, instruction) {
  const res = await runHarnessScript("tracker.py", ["format-prompt", id, instruction]);
  if (res.code !== 0) throw new Error((res.stderr || res.stdout).trim());
  return res.stdout.trim();
}

export function findCoordinatorTerminal(cfg) {
  const slug = (cfg?.coordinator?.slug || "ahmad").toLowerCase();
  const ws = cfg?.coordinator?.workspace || HARNESS_ROOT;
  const allPanes = panes();
  const allSpaces = spaces();
  const tabNameById = new Map();
  for (const sp of allSpaces) {
    for (const tb of sp.tabs || []) {
      tabNameById.set(tb.id, (tb.name || "").toLowerCase());
    }
  }

  // 1. Prefer an agent pane running inside the harness workspace or named after coordinator
  const candidates = allPanes.filter((p) => p.terminal);
  const score = (p) => {
    let s = 0;
    const tName = tabNameById.get(p.tab) || "";
    const pName = (p.name || p.title || "").toLowerCase();
    const cwd = p.cwd || "";
    if (tName === slug || pName === slug) s += 50;
    else if (tName.includes(slug) || pName.includes(slug)) s += 25;
    if (cwd === ws || cwd.startsWith(`${ws}/`)) s += 40;
    if (p.program?.agent || ["agy", "claude", "opencode"].includes(p.program?.key)) s += 30;
    return s;
  };

  candidates.sort((a, b) => score(b) - score(a));
  if (candidates.length > 0 && score(candidates[0]) >= 40) {
    return candidates[0].terminal;
  }

  // 2. Fallback: scan core terminals directly
  const terms = terminals();
  for (const term of terms) {
    const cwd = term.cwd || "";
    const name = String(term.name || "").toLowerCase();
    if (cwd === ws || name === slug) {
      return term.address;
    }
  }
  return null;
}

export function launchCoordinatorTab(cfg) {
  const coord = cfg?.coordinator || DEFAULT_CONFIG.coordinator;
  const argv = ["agy"];
  if (coord.mode) argv.push("--mode", coord.mode);
  if (coord.model) argv.push("--model", coord.model);
  run("tab.new", {
    name: coord.slug || "ahmad",
    folder: coord.workspace || HARNESS_ROOT,
    argv,
    focus: true,
  });
}

export async function sendToCoordinator(text, cfg) {
  const coordName = cfg?.coordinator?.name || "Ahmad";
  const addr = findCoordinatorTerminal(cfg);
  if (!addr) {
    notify({
      title: `Tab ${coordName} belum terbuka`,
      body: `Klik "Buka ${coordName}" di panel Board terlebih dahulu untuk menjalankan sesi koordinator.`,
      level: "warning",
      timeout: 5000,
    });
    return { sent: false, reason: "no_terminal" };
  }
  const res = await hc(["send", addr, text]);
  if (res.code !== 0) {
    notify({
      title: `Gagal kirim ke ${coordName}`,
      body: (res.stderr || res.stdout || "hc send gagal").trim(),
      level: "error",
      timeout: 5000,
    });
    return { sent: false, reason: res.stderr };
  }
  notify({
    title: `Terkirim ke ${coordName}`,
    body: text.split("\n")[0].slice(0, 90),
    level: "success",
    timeout: 3000,
  });
  return { sent: true, terminal: addr };
}

export function findWorkerPane(worker) {
  if (!worker) return null;
  const allPanes = panes();
  const allSpaces = spaces();
  const tabNameById = new Map();
  for (const sp of allSpaces) {
    for (const tb of sp.tabs || []) {
      tabNameById.set(tb.id, (tb.name || "").toLowerCase());
    }
  }
  const wid = (worker.id || "").toLowerCase();
  const wt = worker.worktree_path || "";
  const repo = worker.repo_path || "";
  return (
    allPanes.find((p) => {
      if (!p.terminal) return false;
      const pName = (p.name || p.title || "").toLowerCase();
      const tName = tabNameById.get(p.tab) || "";
      const cwd = p.cwd || "";
      if (wt && cwd && (cwd === wt || cwd.startsWith(`${wt}/`))) return true;
      if (pName === wid || pName === `w-${wid}` || tName === wid || tName === `w-${wid}`) return true;
      if (repo && cwd && (cwd === repo || cwd.startsWith(`${repo}/`)) && (pName.includes(wid) || tName.includes(wid))) return true;
      return false;
    }) || null
  );
}

export function workerNeedsApproval(worker) {
  if (!worker) return false;
  if (worker.status === "needs_approval" || Boolean(worker.approval)) return true;
  const pane = findWorkerPane(worker);
  if (pane?.status === "blocked") return true;
  if (pane?.terminal) {
    const ag = agents().find((a) => a.address === pane.terminal);
    if (ag?.status === "blocked") return true;
  }
  return false;
}

export function openHarnessOverlay(view, extra = {}) {
  const sizes = {
    inbox: { width: 0.88, height: 0.84 },
    prs: { width: 0.86, height: 0.82 },
    issues: { width: 0.86, height: 0.82 },
    kanban: { width: 0.90, height: 0.86 },
    stats: { width: 0.88, height: 0.84 },
  };
  const dim = sizes[view] || { width: 0.86, height: 0.82 };
  return openOverlay({
    mod: "ahmad-harness",
    kind: "dialog",
    width: dim.width,
    height: dim.height,
    props: { view, ...extra },
  });
}
