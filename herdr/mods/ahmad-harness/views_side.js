import { div } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { run, setShared, shared, theme } from "herdr";
import {
  findCoordinatorTerminal,
  findWorkerPane,
  fmtTokens,
  launchCoordinatorTab,
  openHarnessOverlay,
  sendToCoordinator,
  syncGithub,
  trackerFormatPrompt,
  workerNeedsApproval,
} from "./api.js";
import {
  PALETTE,
  badge,
  kpiCard,
  phaseColors,
  pillButton,
  relAge,
  sectionTitle,
  segmentedBar,
  statusColors,
} from "./ui.js";

function greetingByHour() {
  const h = new Date().getHours();
  if (h < 11) return "Selamat pagi";
  if (h < 15) return "Selamat siang";
  if (h < 19) return "Selamat sore";
  if (h < 22) return "Selamat malam";
  return "Udah larut";
}

export function renderBoard(self, cx) {
  const t = theme();
  const cfg = self.cfg;
  const coordName = cfg?.coordinator?.name || "Ahmad";
  const userName = cfg?.user?.name || "Gus";
  const board = self.data.board;
  const s = board?.summary || {
    active_workers: 0,
    max_workers: cfg?.limits?.max_workers || 20,
    needs_decision_count: 0,
    open_inbox_count: 0,
    open_prs_count: 0,
    open_issues_count: 0,
  };
  const rawAll = [
    ...(board?.needs_approval || []),
    ...(board?.needs_decision || []),
    ...(board?.working || []),
    ...(board?.queued || []),
  ];
  const seen = new Set();
  const allActive = [];
  for (const w of rawAll) {
    if (!seen.has(w.id)) {
      seen.add(w.id);
      allActive.push(w);
    }
  }
  const approvals = allActive.filter((w) => workerNeedsApproval(w));
  const needs = allActive.filter((w) => !workerNeedsApproval(w) && w.status === "needs_decision");
  const working = allActive.filter((w) => !workerNeedsApproval(w) && (w.status === "working" || w.status === "idle"));
  const coordOnline = Boolean(findCoordinatorTerminal(cfg));

  const openWorkerDetail = (workerId, focusTerminal = false) => {
    setShared("ahmad.selectedWorker", workerId);
    run("layout.select", { stack: "panel-body", child: "worker" });
    run("layout.show", { id: "panel" });
    if (focusTerminal) {
      const target = allActive.find((w) => w.id === workerId);
      const pane = findWorkerPane(target);
      if (pane) {
        run("tab.select", { id: pane.tab });
        run("pane.focus", { pane: pane.pane });
      }
    }
  };

  return v_flex()
    .id("ahmad-board")
    .size_full()
    .bg(t.background)
    .text_color(t.foreground)
    // Header strip
    .child(
      h_flex()
        .px(12)
        .py(8)
        .items_center()
        .justify_between()
        .border_b_1()
        .border_color(t.border)
        .bg(t.chrome)
        .flex_none()
        .child(
          v_flex()
            .gap(1)
            .child(div().text_size(11.5).font_bold().text_color(PALETTE.cyan).child(`BOARD · ${coordName.toUpperCase()}`))
            .child(
              div()
                .text_size(9.5)
                .font_semibold()
                .text_color(coordOnline ? PALETTE.cyan : t.dim)
                .child(coordOnline ? `KOORDINATOR AKTIF · SEMUA WORKER` : `KOORDINATOR OFF · SEMUA WORKER`)
            )
        )
        .child(
          h_flex()
            .gap(6)
            .child(
              pillButton("btn-board-refresh", self.loading ? "..." : "↻", {
                t,
                onClick: (_e, cx) => self.reload(cx),
              })
            )
            .when(!coordOnline, (el) =>
              el.child(
                pillButton("btn-open-coord", `Buka ${coordName}`, {
                  primary: true,
                  t,
                  onClick: () => launchCoordinatorTab(cfg),
                })
              )
            )
        )
    )
    // Scrollable main content
    .child(
      v_flex()
        .id("board-scroll")
        .flex_1()
        .min_h(0)
        .overflow_y_scrollbar()
        .p(12)
        .gap(10)
        // Outer signature hero card (Coordinator Cyan border to distinguish from Worker Lime)
        .child(
          v_flex()
            .p(12)
            .gap(10)
            .rounded(4)
            .bg("#131c1e")
            .border_1()
            .border_color(PALETTE.cyan)
            .child(
              v_flex()
                .gap(3)
                .child(div().text_size(19).font_bold().text_color(t.foreground).child(`${greetingByHour()}, ${userName}`))
                .child(
                  div()
                    .text_size(11.5)
                    .font_semibold()
                    .text_color(needs.length > 0 ? PALETTE.lime : t.muted)
                    .child(
                      needs.length > 0
                        ? `${needs.length} item perlu dijawab ↗`
                        : `Semua terkendali · ${s.active_workers}/${s.max_workers} worker siaga`
                    )
                )
                .child(
                  div()
                    .text_size(10)
                    .text_color(t.dim)
                    .child(`Koordinator: ${coordName} (${cfg?.coordinator?.engine || "agy"}) · Root: ${cfg?.paths?.projects_root || "/Users/rofi/Develop"}`)
                )
            )
            // Bright acid-lime INBOX CTA + quick buttons
            .child(
              h_flex()
                .gap(6)
                .items_center()
                .child(
                  h_flex()
                    .id("btn-quick-inbox")
                    .h(30)
                    .px(12)
                    .gap(6)
                    .items_center()
                    .rounded(3)
                    .bg(PALETTE.lime)
                    .text_color(PALETTE.limeInk)
                    .text_size(11.5)
                    .font_bold()
                    .cursor_pointer()
                    .hover((s2) => s2.opacity(0.9))
                    .on_click(() => openHarnessOverlay("inbox"))
                    .child(`INBOX ${s.open_inbox_count} ▸`)
                )
                .child(
                  pillButton("btn-quick-kanban", "Kanban", {
                    t,
                    onClick: () => openHarnessOverlay("kanban"),
                  })
                )
                .child(
                  pillButton("btn-quick-stats", "Ringkasan", {
                    t,
                    onClick: () => openHarnessOverlay("stats"),
                  })
                )
                .child(
                  pillButton("btn-quick-sync", self.syncing ? "Sync..." : "Sync GH", {
                    t,
                    onClick: (_e, cx) => {
                      if (self.syncing) return;
                      self.syncing = true;
                      cx.notify();
                      cx.spawn(async (cx) => {
                        try {
                          await syncGithub();
                        } catch {}
                        self.syncing = false;
                        await self.reloadAsync();
                        cx.notify();
                      });
                    },
                  })
                )
            )
            // KPI Row 1: WORKER (lime border + 20-segment bar) & TOKEN HARI INI (pink border)
            .child(
              (() => {
                const uToday = self.data.usage?.today;
                const topModels = (self.data.usage?.models_today || [])
                  .slice(0, 2)
                  .map((m) => `${m.label.split(" ")[0]} ${fmtTokens(m.total_tokens)}`)
                  .join(" · ");
                const tokVal = uToday ? fmtTokens(uToday.total_tokens) : "0";
                const tokSub = uToday
                  ? `~$${Number(uToday.est_cost_usd || 0).toFixed(2)} · ${uToday.turns || 0}x${topModels ? ` · ${topModels}` : ""}`
                  : "memuat log token...";
                return h_flex()
                  .gap(8)
                  .child(
                    kpiCard(
                      "kpi-workers",
                      "WORKER",
                      `${s.active_workers}/${s.max_workers}`,
                      `${s.active_workers} item buka`,
                      PALETTE.lime,
                      t,
                      () => openHarnessOverlay("kanban"),
                      segmentedBar(s.active_workers, s.max_workers, t)
                    )
                  )
                  .child(
                    kpiCard(
                      "kpi-tokens-today",
                      "TOKEN HARI INI",
                      tokVal,
                      tokSub,
                      PALETTE.pink,
                      t,
                      () => openHarnessOverlay("stats")
                    )
                  );
              })()
            )
            // KPI Row 2: PR PERLU REVIEW (cyan) & ISSUE (cyan)
            .child(
              h_flex()
                .gap(8)
                .child(
                  kpiCard("kpi-pr", "PR PERLU REVIEW", s.open_prs_count, "lihat PR ▸", PALETTE.cyan, t, () =>
                    openHarnessOverlay("prs")
                  )
                )
                .child(
                  kpiCard("kpi-issue", "ISSUE", s.open_issues_count, "lihat Issue ▸", PALETTE.cyan, t, () =>
                    openHarnessOverlay("issues")
                  )
                )
            )
            // Live Antigravity Quota bar (BENSIN · KUOTA)
            .child(
              (() => {
                const q = self.data.usage?.quota;
                const q5h = q?.gemini_5h;
                const q7d = q?.gemini_weekly;
                const barColor = (rem) => (rem <= 20 ? PALETTE.red : rem <= 45 ? PALETTE.orange : PALETTE.green);
                const quotaRow = (label, bucket) => {
                  const rem = bucket ? Number(bucket.remaining_pct ?? 0) : null;
                  const col = rem === null ? t.dim : barColor(rem);
                  return v_flex()
                    .gap(3)
                    .child(
                      h_flex()
                        .justify_between()
                        .child(div().text_size(9.5).font_bold().text_color(t.muted).child(label))
                        .child(
                          div()
                            .text_size(9.5)
                            .font_bold()
                            .text_color(col)
                            .child(bucket ? `sisa ${rem.toFixed(0)}% · reset ${bucket.reset_in}` : "memuat...")
                        )
                    )
                    .child(
                      h_flex()
                        .w_full()
                        .h(5)
                        .rounded(1)
                        .bg(t.raised)
                        .child(
                          div()
                            .w(`${rem === null ? 0 : Math.max(2, Math.min(100, Math.round(rem)))}%`)
                            .h_full()
                            .rounded(1)
                            .bg(col)
                        )
                    );
                };
                return v_flex()
                  .id("board-quota-box")
                  .p(9)
                  .gap(6)
                  .rounded(3)
                  .bg(t.surface)
                  .border_1()
                  .border_color(t.border)
                  .cursor_pointer()
                  .hover((s2) => s2.border_color(PALETTE.cyan))
                  .on_click((_e, cx) => {
                    self.forceQuotaRefresh = true;
                    self.reload(cx);
                  })
                  .child(
                    h_flex()
                      .justify_between()
                      .child(div().text_size(9.5).font_bold().text_color(t.dim).child("BENSIN · KUOTA ANTIGRAVITY"))
                      .child(div().text_size(9).text_color(t.dim).child("klik refresh ↻"))
                  )
                  .child(quotaRow("GEMINI 5 JAM", q5h))
                  .child(quotaRow("GEMINI 7 HARI", q7d));
              })()
            )
        )
        // Micro status line
        .child(
          div()
            .px(2)
            .text_size(9.5)
            .font_semibold()
            .text_color(approvals.length > 0 ? PALETTE.red : t.dim)
            .child(`IZIN ${approvals.length} · PUTUSAN ${needs.length} · INBOX ${s.open_inbox_count} · WORKER ${s.active_workers}/${s.max_workers} · WATCH LIVE`)
        )
        // 00 / PERLU IZIN (RED — highest priority)
        .when(approvals.length > 0, (el) =>
          el
            .child(
              h_flex()
                .gap(6)
                .items_center()
                .pt(8)
                .pb(4)
                .child(div().text_size(10).font_bold().text_color(PALETTE.red).child("00 /"))
                .child(div().text_size(10).font_bold().text_color(PALETTE.red).child(`PERLU IZIN AGENT (${approvals.length})`))
            )
            .children(
              approvals.map((w) => {
                const ph = phaseColors(w.phase, t);
                return v_flex()
                  .id(`appr-${w.id}`)
                  .p(10)
                  .gap(6)
                  .rounded(3)
                  .bg(PALETTE.redBg)
                  .border_1()
                  .border_color(PALETTE.red)
                  .cursor_pointer()
                  .hover((st) => st.bg("#411920"))
                  .on_click(() => openWorkerDetail(w.id, true))
                  .child(
                    h_flex()
                      .justify_between()
                      .items_center()
                      .child(
                        h_flex()
                          .gap(6)
                          .items_center()
                          .child(div().size(8).rounded(4).bg(PALETTE.red))
                          .child(div().text_size(12.5).font_bold().text_color("#ffccd1").child(w.id))
                      )
                      .child(badge("PERLU IZIN", PALETTE.red, PALETTE.redInk))
                  )
                  .child(div().text_size(11).text_color(t.muted).truncate().child(w.title || ""))
                  .child(
                    div()
                      .p(7)
                      .rounded(2)
                      .bg(PALETTE.red)
                      .text_color(PALETTE.redInk)
                      .text_size(11.5)
                      .font_bold()
                      .child(`! ${w.approval || "Agent menunggu persetujuan — klik untuk buka terminal"}`)
                  )
                  .child(
                    h_flex()
                      .justify_between()
                      .items_center()
                      .child(badge(ph.label, ph.bg, ph.fg, ph.border))
                      .child(div().text_size(10).text_color("#ff9aa2").child(`${w.engine || "agy"} · ${relAge(w.updated_at)}`))
                  );
              })
            )
        )
        // 01 / PERLU DIJAWAB
        .child(sectionTitle("01 /", `PERLU DIJAWAB (${needs.length})`, t))
        .when(needs.length === 0, (el) =>
          el.child(
            div()
              .p(10)
              .rounded(3)
              .bg(t.surface)
              .border_1()
              .border_color(t.border)
              .text_size(11)
              .text_color(t.dim)
              .child(`Belum ada pertanyaan worker yang menunggu ${userName}.`)
          )
        )
        .children(
          needs.map((w) => {
            const ph = phaseColors(w.phase, t);
            return v_flex()
              .id(`need-${w.id}`)
              .p(10)
              .gap(6)
              .rounded(3)
              .bg(t.surface)
              .border_1()
              .border_color(PALETTE.lime)
              .cursor_pointer()
              .hover((st) => st.bg(t.hover))
              .on_click(() => openWorkerDetail(w.id))
              .child(
                h_flex()
                  .justify_between()
                  .items_center()
                  .child(div().text_size(12.5).font_bold().text_color(t.foreground).child(w.id))
                  .child(badge("PUTUSAN", PALETTE.green, PALETTE.limeInk))
              )
              .child(div().text_size(11).text_color(t.muted).truncate().child(w.title || ""))
              .child(
                div()
                  .p(7)
                  .rounded(2)
                  .bg(PALETTE.lime)
                  .text_color(PALETTE.limeInk)
                  .text_size(11.5)
                  .font_bold()
                  .child(`? ${w.decision}`)
              )
              .child(
                h_flex()
                  .justify_between()
                  .items_center()
                  .child(badge(ph.label, ph.bg, ph.fg, ph.border))
                  .child(div().text_size(10).text_color(t.dim).child(`${w.engine || "agy"} · ${relAge(w.updated_at)}`))
              );
          })
        )
        // 02 / DIKERJAIN
        .child(sectionTitle("02 /", `DIKERJAIN & SIAGA (${working.length})`, t))
        .when(working.length === 0, (el) =>
          el.child(
            div()
              .p(10)
              .rounded(3)
              .bg(t.surface)
              .border_1()
              .border_color(t.border)
              .text_size(11)
              .text_color(t.dim)
              .child(`Belum ada worker aktif. Minta ${coordName} jalankan worker untuk proyekmu.`)
          )
        )
        .children(
          working.map((w) => {
            const st = statusColors(w.status, t);
            const ph = phaseColors(w.phase, t);
            return v_flex()
              .id(`work-${w.id}`)
              .p(9)
              .gap(5)
              .rounded(3)
              .bg(t.surface)
              .border_1()
              .border_color(t.border)
              .cursor_pointer()
              .hover((s2) => s2.bg(t.hover))
              .on_click(() => openWorkerDetail(w.id))
              .child(
                h_flex()
                  .justify_between()
                  .items_center()
                  .gap(6)
                  .child(div().flex_1().min_w(0).truncate().text_size(12).font_bold().child(w.id))
                  .child(
                    h_flex()
                      .gap(4)
                      .child(badge(ph.label, ph.bg, ph.fg, ph.border))
                      .child(badge(st.label, st.bg, st.fg, st.border))
                  )
              )
              .child(div().text_size(11).text_color(t.muted).truncate().child(w.title || ""))
              .child(div().text_size(10.5).text_color(t.dim).truncate().child(`→ ${w.next_step || "-"}`));
          })
        )
    );
}

export function renderWorker(self, cx) {
  const t = theme();
  const cfg = self.cfg;
  const coordName = cfg?.coordinator?.name || "Ahmad";
  const workers = [
    ...(self.data.board?.needs_approval || []),
    ...(self.data.board?.needs_decision || []),
    ...(self.data.board?.working || []),
    ...(self.data.board?.queued || []),
  ];
  const selectedId = shared("ahmad.selectedWorker") || workers[0]?.id || null;
  const worker = workers.find((w) => w.id === selectedId) || workers[0] || null;
  const subTab = self.workerTab || "ringkas";

  const backToBoard = () => {
    setShared("ahmad.selectedWorker", null);
    run("layout.select", { stack: "panel-body", child: "board" });
    run("layout.show", { id: "panel" });
  };

  const sendWorkerMsg = (cx) => {
    if (!worker || !self.replyText.trim()) return;
    const msg = self.replyText.trim();
    self.replyText = "";
    self.resetInput("replyInput");
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const prompt = await trackerFormatPrompt(worker.id, msg);
        await sendToCoordinator(prompt, cfg);
      } catch {}
      cx.notify();
    });
  };

  return v_flex()
    .id("ahmad-worker-panel")
    .size_full()
    .bg(t.background)
    .text_color(t.foreground)
    .child(
      h_flex()
        .px(12)
        .py(8)
        .gap(6)
        .items_center()
        .justify_between()
        .border_b_1()
        .border_color(t.border)
        .bg(t.chrome)
        .flex_none()
        .child(div().text_size(11.5).font_bold().child("WORKER"))
        .child(
          h_flex()
            .gap(4)
            .child(
              pillButton("wt-ringkas", "RINGKAS", {
                active: subTab === "ringkas",
                t,
                onClick: (_e, cx) => {
                  self.workerTab = "ringkas";
                  cx.notify();
                },
              })
            )
            .child(
              pillButton("wt-detail", "DETAIL", {
                active: subTab === "detail",
                t,
                onClick: (_e, cx) => {
                  self.workerTab = "detail";
                  cx.notify();
                },
              })
            )
            .child(
              pillButton("wt-riwayat", "RIWAYAT", {
                active: subTab === "riwayat",
                t,
                onClick: (_e, cx) => {
                  self.workerTab = "riwayat";
                  cx.notify();
                },
              })
            )
            .child(pillButton("wt-board", "BOARD ▸", { t, onClick: backToBoard }))
        )
    )
    .when(!worker, (el) =>
      el.child(
        v_flex()
          .flex_1()
          .items_center()
          .justify_center()
          .p(20)
          .gap(8)
          .child(div().text_size(13).font_bold().text_color(t.muted).child("Belum ada worker aktif"))
          .child(
            div()
              .text_size(11)
              .text_color(t.dim)
              .child(`Minta ${coordName} menjalankan worker lewat terminal atau CLI.`)
          )
      )
    )
    .when(Boolean(worker), (el) => {
      const isApproval = workerNeedsApproval(worker);
      const livePane = findWorkerPane(worker);
      const wUsage = self.data.usage?.by_worker?.[worker.id] || null;
      const ctxPct = wUsage ? Number(wUsage.context_pct || 0) : 0;
      const ctxColor = ctxPct >= 80 ? PALETTE.red : ctxPct >= 55 ? PALETTE.orange : PALETTE.green;
      const st = isApproval ? statusColors("needs_approval", t) : statusColors(worker.status, t);
      const ph = phaseColors(worker.phase, t);
      const history = (worker.history || []).slice().reverse();
      return el
        .child(
          v_flex()
            .id("worker-detail-scroll")
            .flex_1()
            .min_h(0)
            .overflow_y_scrollbar()
            .p(12)
            .gap(10)
            // Worker title & phase bar
            .child(
              v_flex()
                .p(10)
                .gap(7)
                .rounded(3)
                .bg(isApproval ? PALETTE.redBg : t.surface)
                .border_1()
                .border_color(isApproval ? PALETTE.red : PALETTE.lime)
                .child(
                  h_flex()
                    .justify_between()
                    .items_center()
                    .child(div().text_size(14).font_bold().text_color(t.foreground).child(worker.id.toUpperCase()))
                    .child(
                      h_flex()
                        .gap(4)
                        .child(badge(ph.label, ph.bg, ph.fg, ph.border))
                        .child(badge(st.label, st.bg, st.fg, st.border))
                    )
                )
                .child(div().text_size(11.5).text_color(t.muted).child(worker.title || ""))
                .child(
                  h_flex()
                    .gap(4)
                    .child(
                      div()
                        .flex_1()
                        .py(3)
                        .px(6)
                        .rounded(2)
                        .bg(worker.phase === "build" ? PALETTE.lime : t.raised)
                        .text_color(worker.phase === "build" ? PALETTE.limeInk : t.dim)
                        .text_size(9.5)
                        .font_bold()
                        .child("BIKIN")
                    )
                    .child(
                      div()
                        .flex_1()
                        .py(3)
                        .px(6)
                        .rounded(2)
                        .bg(worker.phase === "review" ? PALETTE.cyan : t.raised)
                        .text_color(worker.phase === "review" ? PALETTE.limeInk : t.dim)
                        .text_size(9.5)
                        .font_bold()
                        .child("REVIEW")
                    )
                    .child(
                      div()
                        .flex_1()
                        .py(3)
                        .px(6)
                        .rounded(2)
                        .bg(worker.phase === "ship" ? PALETTE.orange : t.raised)
                        .text_color(worker.phase === "ship" ? PALETTE.limeInk : t.dim)
                        .text_size(9.5)
                        .font_bold()
                        .child("RILIS")
                    )
                )
            )
            .when(isApproval, (el2) =>
              el2.child(
                v_flex()
                  .p(10)
                  .gap(6)
                  .rounded(3)
                  .bg(PALETTE.red)
                  .text_color(PALETTE.redInk)
                  .child(
                    h_flex()
                      .justify_between()
                      .items_center()
                      .child(div().text_size(9.5).font_bold().child("PERLU PERSETUJUAN AGENT"))
                      .when(Boolean(livePane), (e3) =>
                        e3.child(
                          div()
                            .id("wk-focus-blocked")
                            .px(7)
                            .py(2)
                            .rounded(2)
                            .bg("#11110f")
                            .text_color("#ffffff")
                            .text_size(9.5)
                            .font_bold()
                            .cursor_pointer()
                            .on_click(() => {
                              run("tab.select", { id: livePane.tab });
                              run("pane.focus", { pane: livePane.pane });
                            })
                            .child("Buka Terminal →")
                        )
                      )
                  )
                  .child(
                    div()
                      .text_size(12.5)
                      .font_bold()
                      .child(worker.approval || "Agent di terminal worker ini sedang menunggu persetujuanmu.")
                  )
              )
            )
            .when(!isApproval && Boolean(worker.decision), (el2) =>
              el2.child(
                v_flex()
                  .p(10)
                  .gap(4)
                  .rounded(3)
                  .bg(PALETTE.lime)
                  .text_color(PALETTE.limeInk)
                  .child(div().text_size(9.5).font_bold().child("PERLU KEPUTUSAN"))
                  .child(div().text_size(12.5).font_bold().child(worker.decision))
              )
            )
            .when(subTab === "ringkas", (el2) =>
              el2
                .child(
                  v_flex()
                    .p(10)
                    .gap(4)
                    .rounded(3)
                    .bg(t.surface)
                    .border_1()
                    .border_color(t.border)
                    .child(div().text_size(9.5).font_bold().text_color(PALETTE.lime).child("LANGKAH BERIKUTNYA"))
                    .child(div().text_size(11.5).child(worker.next_step || "-"))
                )
                .child(
                  h_flex()
                    .gap(8)
                    .child(
                      kpiCard(
                        "wk-tok",
                        "TOKEN SESI",
                        wUsage ? fmtTokens(wUsage.total_tokens) : "-",
                        wUsage ? `~$${Number(wUsage.est_cost_usd || 0).toFixed(2)} · ${wUsage.turns}x · ${wUsage.model_label}` : `${(worker.engine || "agy").toUpperCase()} · ${worker.model || "-"}`,
                        PALETTE.pink,
                        t
                      )
                    )
                    .child(
                      kpiCard(
                        "wk-ctx",
                        "KONTEKS",
                        wUsage ? `${ctxPct.toFixed(1)}%` : "-",
                        wUsage ? `${fmtTokens(wUsage.context_tokens)} / ${fmtTokens(wUsage.context_window)}` : `${worker.branch || "-"}`,
                        wUsage ? ctxColor : PALETTE.cyan,
                        t,
                        null,
                        wUsage
                          ? h_flex()
                              .w_full()
                              .h(5)
                              .rounded(1)
                              .bg(t.raised)
                              .child(div().w(`${Math.max(2, Math.min(100, Math.round(ctxPct)))}%`).h_full().rounded(1).bg(ctxColor))
                          : null
                      )
                    )
                )
                .child(
                  h_flex()
                    .gap(8)
                    .child(kpiCard("wk-eng", "ENGINE", (worker.engine || "agy").toUpperCase(), worker.model || "-", null, t))
                    .child(kpiCard("wk-br", "BRANCH", worker.branch || "-", worker.repo || "-", PALETTE.cyan, t))
                )
                .when(Boolean(worker.last_report), (el3) =>
                  el3.child(
                    v_flex()
                      .p(10)
                      .gap(4)
                      .rounded(3)
                      .bg(t.surface)
                      .border_1()
                      .border_color(t.border)
                      .child(div().text_size(9.5).font_bold().text_color(t.dim).child("LAPORAN TERAKHIR"))
                      .child(div().text_size(11.5).text_color(t.muted).child(worker.last_report))
                  )
                )
            )
            .when(subTab === "detail", (el2) =>
              el2.child(
                v_flex()
                  .p(10)
                  .gap(6)
                  .rounded(3)
                  .bg(t.surface)
                  .border_1()
                  .border_color(t.border)
                  .text_size(11)
                  .children(
                    [
                      ["Repo", worker.repo || "-"],
                      ["Path Repo", worker.repo_path || "-"],
                      ["Worktree", worker.worktree_path || "-"],
                      ["Branch", `${worker.branch || "-"} ← ${worker.base_branch || "main"}`],
                      ["Engine", `${worker.engine || "agy"} (${worker.model || "-"})`],
                      ["Token Sesi", wUsage ? `${fmtTokens(wUsage.total_tokens)} (in ${fmtTokens(wUsage.input_tokens)} · cache ${fmtTokens(wUsage.cache_read_tokens)} · out ${fmtTokens(wUsage.output_tokens)})` : "-"],
                      ["Est. API", wUsage ? `~$${Number(wUsage.est_cost_usd || 0).toFixed(2)} (${wUsage.turns}x panggilan)` : "-"],
                      ["Session ID", worker.conversation_id || wUsage?.conversation_id || "-"],
                      ["PR", worker.pr_number || "-"],
                    ].map(([k, v]) =>
                      h_flex()
                        .gap(8)
                        .child(div().w(80).flex_none().text_color(t.dim).child(k))
                        .child(div().flex_1().min_w(0).text_color(t.foreground).child(String(v)))
                    )
                  )
              )
            )
            .when(subTab === "riwayat", (el2) =>
              el2.child(
                v_flex()
                  .gap(6)
                  .children(
                    history.length
                      ? history.map((h, idx) =>
                          v_flex()
                            .id(`wh-${idx}`)
                            .p(8)
                            .gap(3)
                            .rounded(3)
                            .bg(t.surface)
                            .border_1()
                            .border_color(t.border)
                            .child(
                              h_flex()
                                .justify_between()
                                .child(div().text_size(10).text_color(PALETTE.lime).child(h.local || "-"))
                                .child(div().text_size(10).text_color(t.dim).child(`${h.status}/${h.phase}`))
                            )
                            .child(div().text_size(11).text_color(t.foreground).child(h.message || ""))
                        )
                      : [div().text_size(11).text_color(t.dim).child("Belum ada riwayat.")]
                  )
              )
            )
        )
        .child(
          h_flex()
            .p(10)
            .gap(6)
            .border_t_1()
            .border_color(t.border)
            .bg(t.chrome)
            .flex_none()
            .child(
              Input.new(self.replyInput)
                .flex_1()
                .h(30)
                .px(8)
                .rounded(3)
                .border_1()
                .border_color(t.input)
                .bg(t.background)
                .text_size(11.5)
                .text_color(t.foreground)
            )
            .child(
              pillButton("wk-send", "Kirim", {
                primary: true,
                t,
                onClick: (_e, cx) => sendWorkerMsg(cx),
              })
            )
        );
    });
}
