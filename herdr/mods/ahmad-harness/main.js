import { View, div } from "gpui-kit";
import { InputState } from "gpui-base";
import { checking, closeOverlay, props, watchFolder, window } from "herdr";
import {
  DEFAULT_CONFIG,
  STATE_DIR,
  fetchBoard,
  fetchInbox,
  fetchIssues,
  fetchKanban,
  fetchPRs,
  fetchStats,
  fetchUsage,
  loadHarnessConfig,
} from "./api.js";
import { renderBoard, renderWorker } from "./views_side.js";
import { renderSidebar } from "./views_sidebar.js";
import { renderInbox } from "./views_inbox.js";
import { renderIssues, renderPRs } from "./views_git.js";
import { renderKanban, renderStats } from "./views_kanban_stats.js";

export default class AhmadHarness extends View {
  init(_props, cx) {
    this.cfg = DEFAULT_CONFIG;
    this.view = props()?.view || "inbox";
    this.loading = false;
    this.syncing = false;
    this.workerTab = "ringkas";
    this.inboxFilter = "all";
    this.prFilter = "all";
    this.issueFilter = "all";
    this.statsDays = 7;
    this.creatingInbox = false;
    this.newInboxUrgency = "normal";
    this.newInboxKind = "todo";
    this.newInboxNoteOnly = false;
    this.selectedInboxId = null;
    this.selectedPrKey = null;
    this.selectedIssueKey = null;
    this.kanbanWorkerId = null;
    this.data = {
      board: null,
      usage: null,
      inbox: { items: [] },
      kanban: null,
      stats: null,
      prs: { prs: [] },
      issues: { issues: [] },
    };

    this.replyText = "";
    this.replyInput = InputState.new({ value: "" });
    this.replyInput.on("change", (_e, cx) => {
      this.replyText = this.replyInput.value();
      cx.notify();
    });

    this.newInboxText = "";
    this.newInboxInput = InputState.new({ value: "" });
    this.newInboxInput.on("change", (_e, cx) => {
      this.newInboxText = this.newInboxInput.value();
      cx.notify();
    });

    this.handle = cx.focus_handle();

    if (checking()) return;

    this.reload(cx);

    // Gentle 60s refresh for token logs & live quota when window is visible
    if (this.view === "board" || this.view === "worker" || this.view === "stats") {
      cx.timer.every(60000, (cx) => {
        if (window()?.visible === false) return;
        this.reload(cx);
      });
    }

    // Watch harness state directory so every panel updates live with zero busy-polling
    this.watch = null;
    cx.spawn(async (cx) => {
      for (;;) {
        try {
          this.watch = watchFolder(STATE_DIR);
          const changed = await this.watch;
          if (!changed || changed.length === 0) break;
          await this.reloadAsync();
          cx.notify();
        } catch {
          break;
        }
      }
    });
  }

  resetInput(fieldName) {
    const next = InputState.new({ value: "" });
    if (fieldName === "replyInput") {
      next.on("change", (_e, cx) => {
        this.replyText = next.value();
        cx.notify();
      });
    } else if (fieldName === "newInboxInput") {
      next.on("change", (_e, cx) => {
        this.newInboxText = next.value();
        cx.notify();
      });
    }
    this[fieldName]?.release?.();
    this[fieldName] = next;
  }

  async close() {
    this.watch?.cancel?.();
    this.replyInput?.release?.();
    this.newInboxInput?.release?.();
  }

  async reloadAsync() {
    this.cfg = await loadHarnessConfig();
    const v = this.view;
    try {
      if (v === "board" || v === "worker") {
        const [board, usage] = await Promise.all([
          fetchBoard(),
          fetchUsage(7, Boolean(this.forceQuotaRefresh)).catch(() => this.data.usage),
        ]);
        this.forceQuotaRefresh = false;
        this.data.board = board;
        this.data.usage = usage;
      } else if (v === "sidebar") {
        this.data.board = await fetchBoard();
      } else if (v === "inbox") {
        this.data.inbox = await fetchInbox(false);
      } else if (v === "prs") {
        this.data.prs = await fetchPRs();
      } else if (v === "issues") {
        this.data.issues = await fetchIssues();
      } else if (v === "kanban") {
        this.data.kanban = await fetchKanban();
      } else if (v === "stats") {
        const [stats, usage, prs, issues] = await Promise.all([
          fetchStats(this.statsDays),
          fetchUsage(this.statsDays, Boolean(this.forceQuotaRefresh)).catch(() => this.data.usage),
          fetchPRs().catch(() => ({ prs: [] })),
          fetchIssues().catch(() => ({ issues: [] })),
        ]);
        this.forceQuotaRefresh = false;
        this.data.stats = stats;
        this.data.usage = usage;
        this.data.prs = prs;
        this.data.issues = issues;
      }
    } catch {}
  }

  reload(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.notify();
    cx.spawn(async (cx) => {
      await this.reloadAsync();
      this.loading = false;
      cx.notify();
    });
  }

  render(cx) {
    const v = props()?.view || this.view || "inbox";
    this.view = v;
    const isOverlay = Boolean(props()?.overlay);
    let content;
    if (v === "board") content = renderBoard(this, cx);
    else if (v === "worker") content = renderWorker(this, cx);
    else if (v === "sidebar") content = renderSidebar(this, cx);
    else if (v === "inbox") content = renderInbox(this, cx);
    else if (v === "prs") content = renderPRs(this, cx);
    else if (v === "issues") content = renderIssues(this, cx);
    else if (v === "kanban") content = renderKanban(this, cx);
    else if (v === "stats") content = renderStats(this, cx);
    else content = renderInbox(this, cx);

    if (!isOverlay) return content;

    return div()
      .id(`overlay-wrap-${v}`)
      .size_full()
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          closeOverlay(props().overlay);
          cx.stop_propagation();
        }
      })
      .child(content);
  }
}
