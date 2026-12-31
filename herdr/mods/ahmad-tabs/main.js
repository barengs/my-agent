import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import {
  agents,
  checking,
  focused,
  layout,
  openOverlay,
  panes,
  readTextFile,
  run,
  settings,
  shared,
  spaces,
  theme,
  watchFolder,
  window,
} from "herdr";
import { findNode } from "./sidebar.js";

const HARNESS_STATE_DIR = "/Users/rofi/Develop/harness/state";
const LIME = "#d9ff3b";
const LIME_INK = "#11110f";
const VIOLET = "#9b7bff";
const VIOLET_BG = "#26203a";
const GREEN = "#45e06f";
const RED = "#ff4757";
const RED_INK = "#ffffff";
const CYAN = "#38d9e8";
const CYAN_BG = "#12262b";
const CYAN_INK = "#0b1416";

function shortPath(p) {
  if (!p) return "";
  return p.replace(/^\/Users\/[^/]+/, "~");
}

export default class AhmadTabs extends View {
  init(_props, cx) {
    this.harnessCounts = { inbox: 0, needs: 0, approval: 0 };
    if (checking()) return;
    this.refreshCounts(cx);
    cx.spawn(async (cx) => {
      for (;;) {
        try {
          this.stateWatch = watchFolder(HARNESS_STATE_DIR);
          const changed = await this.stateWatch;
          if (!changed || changed.length === 0) break;
          await this.readCountsAsync();
          cx.notify();
        } catch {
          break;
        }
      }
    });
  }

  async close() {
    this.stateWatch?.cancel?.();
  }

  async readCountsAsync() {
    let inbox = 0;
    let needs = 0;
    let approval = 0;
    try {
      const rawInbox = await readTextFile(`${HARNESS_STATE_DIR}/inbox.json`);
      if (rawInbox) {
        const parsed = JSON.parse(rawInbox);
        inbox = (parsed.items || []).filter((i) => i.status === "open").length;
      }
    } catch {}
    try {
      const rawTracker = await readTextFile(`${HARNESS_STATE_DIR}/tracker.json`);
      if (rawTracker) {
        const parsed = JSON.parse(rawTracker);
        const vals = Object.values(parsed.items || []);
        needs = vals.filter((w) => w.status === "needs_decision").length;
        approval = vals.filter((w) => w.status === "needs_approval" || Boolean(w.approval)).length;
      }
    } catch {}
    this.harnessCounts = { inbox, needs, approval };
  }

  refreshCounts(cx) {
    cx.spawn(async (cx) => {
      await this.readCountsAsync();
      cx.notify();
    });
  }

  toggleRightPanel(childId) {
    const root = layout();
    const panel = findNode(root, "panel");
    const body = findNode(root, "panel-body");
    const isOn = panel && !panel.hidden && body?.active === childId;
    if (isOn) {
      run("layout.hide", { id: "panel" });
    } else {
      run("layout.select", { stack: "panel-body", child: childId });
      run("layout.show", { id: "panel" });
    }
  }

  render() {
    const t = theme();
    const root = layout();
    const panel = findNode(root, "panel");
    const body = findNode(root, "panel-body");
    const activeSpace = spaces().find((s) => s.active);
    const activeTab = activeSpace?.tabs?.find((tb) => tb.active);
    const allPanes = panes();
    const foc = focused();
    const activePane =
      allPanes.find((p) => p.pane === foc?.pane) ||
      allPanes.find((p) => p.tab === activeTab?.id && p.program?.agent) ||
      allPanes.find((p) => p.tab === activeTab?.id) ||
      null;

    const tabTitle = activeTab?.named ? activeTab.name : activePane?.program?.name || "terminal";
    const progName = activePane?.program?.name || "Shell";
    const cwdShort = shortPath(activePane?.cwd || activeSpace?.folder || "");
    const isCoordinator =
      tabTitle.toLowerCase() === "ahmad" ||
      (activePane?.cwd || "") === "/Users/rofi/Develop/harness";
    const status = activePane?.status || activeTab?.status || null;
    const blockedAgents = agents().filter((a) => a.status === "blocked");
    const izinCount = Math.max(blockedAgents.length, this.harnessCounts?.approval || 0);
    const stop = (_e, cx) => cx.stop_propagation();

    const openView = (view, width = 0.88, height = 0.84) =>
      openOverlay({ mod: "ahmad-harness", kind: "dialog", width, height, props: { view } });

    const navBtn = (id, label, view, count = 0, badgeBg = LIME, w = 0.88, h = 0.84) =>
      h_flex()
        .id(`top-${id}`)
        .h(26)
        .px(8)
        .gap(5)
        .items_center()
        .rounded(3)
        .text_size(11.5)
        .text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .cursor_pointer()
        .flex_none()
        .on_mouse_down("left", stop)
        .on_click(() => openView(view, w, h))
        .child(label)
        .when(count > 0, (el) =>
          el.child(
            div()
              .px(5)
              .py(1)
              .rounded(8)
              .bg(badgeBg)
              .text_color(LIME_INK)
              .text_size(9.5)
              .font_bold()
              .child(String(count))
          )
        );

    const panelBtn = (id, label) => {
      const on = panel && !panel.hidden && body?.active === id;
      return h_flex()
        .id(`top-panel-${id}`)
        .h(26)
        .px(8)
        .items_center()
        .rounded(3)
        .border_1()
        .border_color(on ? LIME : "#00000000")
        .bg(on ? t.selected : "#00000000")
        .text_color(on ? LIME : t.muted)
        .text_size(11.5)
        .font_medium()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .cursor_pointer()
        .flex_none()
        .on_mouse_down("left", stop)
        .on_click(() => this.toggleRightPanel(id))
        .child(label);
    };

    const w = window();
    const sidebar = findNode(root, "sidebar");
    const lightsPadding =
      w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
        ? Math.max(0, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
        : 0;

    return h_flex()
      .id("ahmad-top-bar")
      .size_full()
      .pl(Math.max(10, lightsPadding))
      .pr(12)
      .gap(8)
      .items_center()
      .bg(t.chrome)
      .border_b_1()
      .border_color(t.border)
      // Left: Clean single active session indicator (no horizontal tab bar or accidental close ×)
      .child(
        h_flex()
          .gap(7)
          .items_center()
          .flex_none()
          .child(
            h_flex()
              .id("active-session-pill")
              .h(26)
              .px(9)
              .gap(6)
              .items_center()
              .rounded(3)
              .bg(isCoordinator ? CYAN_BG : t.surface)
              .border_1()
              .border_color(status === "blocked" ? RED : isCoordinator ? CYAN : t.border)
              .on_mouse_down("left", stop)
              .child(div().size(6).rounded(3).bg(status === "blocked" ? RED : isCoordinator ? CYAN : status === "working" ? VIOLET : GREEN))
              .child(div().text_size(11.5).font_bold().text_color(isCoordinator ? CYAN : t.foreground).child(tabTitle))
              .when(isCoordinator, (el) =>
                el.child(
                  div()
                    .px(5)
                    .py(1)
                    .rounded(2)
                    .bg(CYAN)
                    .text_color(CYAN_INK)
                    .text_size(8.5)
                    .font_bold()
                    .child("KOORD")
                )
              )
          )
          .when(status === "blocked", (el) =>
            el.child(
              div()
                .px(6)
                .py(2)
                .rounded(2)
                .bg(RED)
                .text_color(RED_INK)
                .text_size(9.5)
                .font_bold()
                .child("PERLU IZIN")
            )
          )
          .child(
            h_flex()
              .id("top-new-tab")
              .size(24)
              .items_center()
              .justify_center()
              .rounded(3)
              .text_color(t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .cursor_pointer()
              .tooltip("Buka sesi / tab baru")
              .on_mouse_down("left", stop)
              .on_click(() => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 480 }))
              .child("+")
          )
          .child(div().text_size(11).text_color(t.dim).child(`${progName}${cwdShort ? ` · ${cwdShort}` : ""}`))
          .when(status === "working", (el) =>
            el.child(
              div()
                .px(6)
                .py(2)
                .rounded(2)
                .bg(VIOLET_BG)
                .border_1()
                .border_color(VIOLET)
                .text_color(VIOLET)
                .text_size(9.5)
                .font_bold()
                .child("KERJA")
            )
          )
          .when(status === "idle" || status === "done", (el) =>
            el.child(
              div()
                .px(6)
                .py(2)
                .rounded(2)
                .bg(t.raised)
                .border_1()
                .border_color(t.border)
                .text_color(t.muted)
                .text_size(9.5)
                .font_bold()
                .child("IDLE")
            )
          )
      )
      .child(div().flex_1())
      // Right: Harness overlay & side-panel navigation (matching Pak Eko's exact order!)
      .child(
        h_flex()
          .gap(2)
          .items_center()
          .flex_none()
          .when(izinCount > 0, (el) =>
            el.child(
              h_flex()
                .id("top-izin-alert")
                .h(26)
                .px(9)
                .gap(5)
                .items_center()
                .rounded(3)
                .bg(RED)
                .text_color(RED_INK)
                .text_size(11)
                .font_bold()
                .cursor_pointer()
                .hover((s) => s.opacity(0.9))
                .on_mouse_down("left", stop)
                .on_click(() => {
                  if (blockedAgents.length > 0) {
                    run("agent.focus", { terminal: blockedAgents[0].address });
                  } else {
                    run("layout.select", { stack: "panel-body", child: "board" });
                    run("layout.show", { id: "panel" });
                  }
                })
                .child(`! IZIN ${izinCount}`)
            )
          )
          .child(navBtn("inbox", "Inbox", "inbox", this.harnessCounts?.inbox || 0, LIME, 0.88, 0.84))
          .child(navBtn("prs", "PR", "prs", 0, LIME, 0.86, 0.82))
          .child(navBtn("issues", "Issue", "issues", 0, LIME, 0.86, 0.82))
          .child(navBtn("kanban", "Kanban", "kanban", this.harnessCounts?.needs || 0, LIME, 0.90, 0.86))
          .child(navBtn("stats", "Ringkasan", "stats", 0, LIME, 0.88, 0.84))
          .child(div().w(1).h(14).mx(4).bg(t.border))
          .child(panelBtn("files", "Files"))
          .child(panelBtn("changes", "Changes"))
          .child(panelBtn("board", "Board"))
          .child(panelBtn("worker", "Worker"))
      );
  }
}
