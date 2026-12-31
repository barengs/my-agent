import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, focused, openOverlay, panes, run, setShared, shared, theme, window } from "herdr";
import {
  findCoordinatorTerminal,
  findWorkerPane,
  launchCoordinatorTab,
  openHarnessOverlay,
  workerNeedsApproval,
} from "./api.js";
import { PALETTE, badge, phaseColors, relAge, statusColors } from "./ui.js";

export function renderSidebar(self, cx) {
  const t = theme();
  const cfg = self.cfg;
  const coordName = cfg?.coordinator?.name || "Ahmad";
  const coordSlug = (cfg?.coordinator?.slug || "ahmad").toLowerCase();
  const board = self.data.board;
  const rawWorkers = [
    ...(board?.needs_approval || []),
    ...(board?.needs_decision || []),
    ...(board?.working || []),
    ...(board?.queued || []),
  ];
  // Deduplicate and sort: needs_approval (red) first, then needs_decision (lime), then working/idle
  const seenIds = new Set();
  const workers = [];
  for (const w of rawWorkers) {
    if (!seenIds.has(w.id)) {
      seenIds.add(w.id);
      workers.push(w);
    }
  }
  const priorityOf = (w) => {
    if (workerNeedsApproval(w)) return 0;
    if (w.status === "needs_decision") return 1;
    if (w.status === "working") return 2;
    return 3;
  };
  workers.sort((a, b) => priorityOf(a) - priorityOf(b));

  const needsCount = workers.filter((w) => w.status === "needs_decision" && !workerNeedsApproval(w)).length;
  const inboxCount = board?.summary?.open_inbox_count || 0;
  const coordTerm = findCoordinatorTerminal(cfg);
  const foc = focused();
  const selectedWorker = shared("ahmad.selectedWorker") || null;

  const coordPane = coordTerm ? panes().find((p) => p.terminal === coordTerm) : null;
  const coordAgent = coordTerm ? agents().find((a) => a.address === coordTerm) : null;
  const coordFocused = Boolean(coordPane && foc?.terminal === coordPane.terminal);
  const coordStatus = coordAgent?.status || coordPane?.status || (coordTerm ? "idle" : null);
  const coordBlocked = coordStatus === "blocked";

  const blockedAgents = agents().filter((a) => a.status === "blocked");
  const approvalWorkers = workers.filter((w) => workerNeedsApproval(w));
  const izinCount = Math.max(
    blockedAgents.length,
    approvalWorkers.length + (coordBlocked ? 1 : 0)
  );

  const openCoordinator = () => {
    setShared("ahmad.selectedWorker", null);
    run("layout.select", { stack: "panel-body", child: "board" });
    run("layout.show", { id: "panel" });
    if (coordPane) {
      run("tab.select", { id: coordPane.tab });
      run("pane.focus", { pane: coordPane.pane });
    } else {
      launchCoordinatorTab(cfg);
    }
  };

  const openWorker = (w) => {
    setShared("ahmad.selectedWorker", w.id);
    run("layout.select", { stack: "panel-body", child: "worker" });
    run("layout.show", { id: "panel" });
    const match = findWorkerPane(w);
    if (match) {
      run("tab.select", { id: match.tab });
      run("pane.focus", { pane: match.pane });
    }
  };

  const jumpFirstBlocked = () => {
    if (blockedAgents.length > 0) {
      run("agent.focus", { terminal: blockedAgents[0].address });
      return;
    }
    if (approvalWorkers.length > 0) {
      openWorker(approvalWorkers[0]);
      return;
    }
    openCoordinator();
  };

  const totalSessions = 1 + workers.length;
  const workspaceLabel =
    (cfg?.paths?.projects_root || "/Users/rofi/Develop").split("/").filter(Boolean).pop() || "develop";
  const isMac = window()?.platform === "macos";

  return v_flex()
    .id("ahmad-explorer")
    .size_full()
    .bg(t.chrome)
    .text_color(t.foreground)
    // Top drag strip with room for macOS traffic lights
    .child(
      h_flex()
        .h(isMac ? 38 : 10)
        .px(10)
        .items_center()
        .justify_end()
        .flex_none()
        .when(isMac, (el) =>
          el.child(
            div()
              .id("sb-palette")
              .px(6)
              .py(2)
              .rounded(3)
              .text_size(10)
              .text_color(t.dim)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .cursor_pointer()
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_click(() => run("app.palette"))
              .child("⌘P")
          )
        )
    )
    // EXPLORER header bar: EXPLORER | IZIN N · PUTUSAN M +
    .child(
      h_flex()
        .px(10)
        .py(6)
        .items_center()
        .justify_between()
        .border_b_1()
        .border_color(t.border)
        .flex_none()
        .child(div().text_size(10).font_bold().text_color(t.dim).child("EXPLORER"))
        .child(
          h_flex()
            .gap(5)
            .items_center()
            .child(
              h_flex()
                .id("sb-stat-izin")
                .px(izinCount > 0 ? 5 : 0)
                .py(izinCount > 0 ? 1 : 0)
                .rounded(2)
                .bg(izinCount > 0 ? PALETTE.red : "#00000000")
                .items_center()
                .cursor_pointer()
                .tooltip("Agent/worker yang butuh persetujuan (izin)")
                .on_click(jumpFirstBlocked)
                .child(
                  div()
                    .text_size(9.5)
                    .font_bold()
                    .text_color(izinCount > 0 ? PALETTE.redInk : t.dim)
                    .child(`IZIN ${izinCount}`)
                )
            )
            .child(div().text_size(9.5).text_color(t.dim).child("·"))
            .child(
              h_flex()
                .id("sb-stat-dec")
                .gap(4)
                .items_center()
                .cursor_pointer()
                .on_click(() => openHarnessOverlay("kanban"))
                .child(
                  div()
                    .text_size(9.5)
                    .font_bold()
                    .text_color(needsCount > 0 ? PALETTE.orange : t.dim)
                    .child(`PUTUSAN ${needsCount}`)
                )
            )
            .when(inboxCount > 0, (el) =>
              el
                .child(div().text_size(9.5).text_color(t.dim).child("·"))
                .child(
                  h_flex()
                    .id("sb-stat-inbox")
                    .cursor_pointer()
                    .on_click(() => openHarnessOverlay("inbox"))
                    .child(div().text_size(9.5).font_bold().text_color(PALETTE.lime).child(`INB ${inboxCount}`))
                )
            )
            .child(
              div()
                .id("sb-add-tab")
                .px(4)
                .rounded(3)
                .text_size(12)
                .text_color(t.muted)
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .cursor_pointer()
                .tooltip("Tab baru")
                .on_click(() => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 480 }))
                .child("+")
            )
        )
    )
    // Workspace Group Header
    .child(
      h_flex()
        .px(10)
        .py(6)
        .items_center()
        .justify_between()
        .bg("#191917")
        .border_b_1()
        .border_color(t.border)
        .flex_none()
        .child(
          h_flex()
            .gap(6)
            .items_center()
            .child(div().w(6).h(6).rounded(1).bg(PALETTE.lime))
            .child(div().text_size(11.5).font_bold().text_color(PALETTE.lime).child(workspaceLabel.toLowerCase()))
        )
        .child(div().text_size(10.5).font_semibold().text_color(t.dim).child(String(totalSessions)))
    )
    // Scrollable Coordinator + Detailed Worker Cards
    .child(
      v_flex()
        .id("sb-worker-scroll")
        .flex_1()
        .min_h(0)
        .overflow_y_scrollbar()
        .p(6)
        .gap(5)
        // 1. Coordinator Card (always on top — distinct Electric Cyan identity)
        .child(
          v_flex()
            .id("sb-card-coordinator")
            .p(9)
            .gap(5)
            .rounded(4)
            .bg(coordBlocked ? PALETTE.redBg : coordFocused || !selectedWorker ? PALETTE.cyanBg : PALETTE.cyanIdleBg)
            .border_1()
            .border_color(coordBlocked ? PALETTE.red : coordFocused || !selectedWorker ? PALETTE.cyan : "#234a52")
            .cursor_pointer()
            .hover((s) => s.bg(coordBlocked ? PALETTE.redBg : "#18333a"))
            .on_click(openCoordinator)
            .child(
              h_flex()
                .items_center()
                .justify_between()
                .gap(6)
                .child(
                  h_flex()
                    .gap(6)
                    .items_center()
                    .child(div().size(7).rounded(4).bg(coordBlocked ? PALETTE.red : coordTerm ? PALETTE.cyan : t.dim))
                    .child(
                      div()
                        .text_size(12.5)
                        .font_bold()
                        .text_color(coordBlocked ? PALETTE.red : PALETTE.cyan)
                        .child(coordSlug)
                    )
                )
                .child(
                  h_flex()
                    .gap(5)
                    .items_center()
                    .when(coordBlocked, (el) => el.child(badge("PERLU IZIN", PALETTE.red, PALETTE.redInk)))
                    .when(!coordBlocked && (coordFocused || !selectedWorker), (el) =>
                      el.child(badge("DIBUKA", PALETTE.cyan, PALETTE.cyanInk))
                    )
                    .child(div().text_size(10).text_color(t.dim).child(coordTerm ? "live" : "off"))
                )
            )
            .child(
              div()
                .text_size(10.5)
                .text_color(t.muted)
                .truncate()
                .child(`${cfg?.coordinator?.engine || "agy"} · ${cfg?.coordinator?.model || "Gemini Neon"}`)
            )
            .child(
              h_flex()
                .gap(4)
                .items_center()
                .child(
                  coordBlocked
                    ? badge("IZIN", PALETTE.red, PALETTE.redInk)
                    : coordStatus === "working"
                      ? badge("KERJA", PALETTE.violetBg, PALETTE.violet, PALETTE.violet)
                      : coordTerm
                        ? badge("KOORDINATOR", PALETTE.cyanBg, PALETTE.cyan, PALETTE.cyan)
                        : badge("KLIK BUKA", t.raised, PALETTE.cyan, "#234a52")
                )
                .child(
                  div()
                    .text_size(10)
                    .text_color(coordBlocked ? PALETTE.red : "#7cc8d1")
                    .truncate()
                    .child(coordBlocked ? "Menunggu persetujuan di terminal" : coordTerm ? "Siaga · Pusat kendali" : `Koordinator · ${coordName}`)
                )
            )
        )
        // Visual separator between Coordinator and Workers
        .child(
          h_flex()
            .px(4)
            .pt(4)
            .pb(1)
            .items_center()
            .justify_between()
            .child(div().text_size(9.5).font_bold().text_color(t.dim).child(`WORKERS (${workers.length})`))
            .child(div().text_size(9.5).text_color(t.dim).child(`maks ${cfg?.limits?.max_workers || 20}`))
        )
        // 2. Worker Cards (Detailed Pak Eko style + RED approval indicator)
        .when(workers.length === 0, (el) =>
          el.child(
            v_flex()
              .p(10)
              .gap(4)
              .rounded(4)
              .bg(t.surface)
              .border_1()
              .border_color(t.border)
              .child(div().text_size(11).font_semibold().text_color(t.muted).child("Belum ada worker aktif"))
              .child(
                div()
                  .text_size(10.5)
                  .text_color(t.dim)
                  .child(`Minta ${coordName} menjalankan worker untuk proyek di ${workspaceLabel}.`)
              )
          )
        )
        .children(
          workers.map((w) => {
            const ph = phaseColors(w.phase, t);
            const st = statusColors(w.status, t);
            const isSel = selectedWorker === w.id;
            const livePane = findWorkerPane(w);
            const isApproval = workerNeedsApproval(w);
            const isNeed = !isApproval && w.status === "needs_decision";

            const dotColor = isApproval
              ? PALETTE.red
              : isNeed
                ? PALETTE.lime
                : w.status === "working"
                  ? PALETTE.violet
                  : livePane
                    ? PALETTE.green
                    : t.dim;

            const cardBg = isApproval ? PALETTE.redBg : isSel ? "#222518" : t.surface;
            const cardBorder = isApproval ? PALETTE.red : isSel ? PALETTE.lime : isNeed ? PALETTE.orange : t.border;
            const bottomText = isApproval
              ? `→ ! ${w.approval || "Menunggu persetujuan agent di terminal"}`
              : `→ ${w.decision || w.next_step || "-"}`;

            return v_flex()
              .id(`sb-w-${w.id}`)
              .p(9)
              .gap(4)
              .rounded(4)
              .bg(cardBg)
              .border_1()
              .border_color(cardBorder)
              .cursor_pointer()
              .hover((s) => s.bg(isApproval ? "#411920" : t.hover))
              .on_click(() => openWorker(w))
              // Row 1: dot + worker-id + PERLU IZIN/DIBUKA + age
              .child(
                h_flex()
                  .items_center()
                  .justify_between()
                  .gap(5)
                  .child(
                    h_flex()
                      .flex_1()
                      .min_w(0)
                      .gap(6)
                      .items_center()
                      .child(div().size(isApproval ? 8 : 6).rounded(4).flex_none().bg(dotColor))
                      .child(
                        div()
                          .flex_1()
                          .min_w(0)
                          .truncate()
                          .text_size(12)
                          .font_bold()
                          .text_color(isApproval ? "#ffccd1" : t.foreground)
                          .child(w.id)
                      )
                  )
                  .child(
                    h_flex()
                      .gap(4)
                      .items_center()
                      .flex_none()
                      .when(isApproval, (e2) => e2.child(badge("PERLU IZIN", PALETTE.red, PALETTE.redInk)))
                      .when(!isApproval && isSel, (e2) => e2.child(badge("DIBUKA", PALETTE.lime, PALETTE.limeInk)))
                      .child(div().text_size(10).text_color(isApproval ? "#ff9aa2" : t.dim).child(relAge(w.updated_at)))
                  )
              )
              // Row 2: worker title / description
              .child(
                div()
                  .text_size(10.5)
                  .text_color(t.muted)
                  .truncate()
                  .child(w.title || w.repo || "")
              )
              // Row 3: Phase badge + Status/PUTUSAN/IZIN badge + PR #
              .child(
                h_flex()
                  .gap(4)
                  .items_center()
                  .child(badge(ph.label, ph.bg, ph.fg, ph.border))
                  .when(isApproval, (e2) => e2.child(badge("IZIN", PALETTE.red, PALETTE.redInk)))
                  .when(isNeed, (e2) => e2.child(badge("PUTUSAN", PALETTE.lime, PALETTE.limeInk)))
                  .when(!isApproval && !isNeed, (e2) => e2.child(badge(st.label, st.bg, st.fg, st.border)))
                  .when(Boolean(w.pr_number), (e2) =>
                    e2.child(div().text_size(10).text_color(t.dim).child(String(w.pr_number)))
                  )
              )
              // Row 4: -> approval alert or next step
              .child(
                div()
                  .text_size(10)
                  .font_semibold()
                  .text_color(isApproval ? PALETTE.red : isNeed ? PALETTE.lime : t.dim)
                  .truncate()
                  .child(bottomText)
              );
          })
        )
    )
    // Footer strip (This computer + quick buttons)
    .child(
      h_flex()
        .h(30)
        .px(10)
        .items_center()
        .justify_between()
        .border_t_1()
        .border_color(t.border)
        .bg("#11110f")
        .flex_none()
        .child(
          h_flex()
            .gap(6)
            .items_center()
            .child(div().size(6).rounded(3).bg(izinCount > 0 ? PALETTE.red : PALETTE.green))
            .child(div().text_size(10.5).text_color(t.muted).child("This computer"))
        )
        .child(
          h_flex()
            .gap(8)
            .items_center()
            .child(
              div()
                .id("sb-refresh")
                .text_size(11)
                .text_color(t.dim)
                .hover((s) => s.text_color(t.foreground))
                .cursor_pointer()
                .tooltip("Refresh worker list")
                .on_click((_e, cx) => self.reload(cx))
                .child("↻")
            )
            .child(
              div()
                .id("sb-settings")
                .text_size(11.5)
                .text_color(t.dim)
                .hover((s) => s.text_color(t.foreground))
                .cursor_pointer()
                .tooltip("Settings")
                .on_click(() => run("app.settings"))
                .child("⚙")
            )
        )
    );
}
