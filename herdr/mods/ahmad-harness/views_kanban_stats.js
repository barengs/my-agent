import { div } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { closeOverlay, props, run, setShared, theme } from "herdr";
import { fmtTokens, sendToCoordinator, trackerClose, trackerFormatPrompt, workerNeedsApproval } from "./api.js";
import { PALETTE, badge, kpiCard, overlayHeader, phaseColors, pillButton, sectionTitle, statusColors } from "./ui.js";

export function renderKanban(self, cx) {
  const t = theme();
  const cfg = self.cfg;
  const coordName = cfg?.coordinator?.name || "Ahmad";
  const cols = self.data.kanban?.columns || {
    antre: [],
    dikerjain: [],
    perlu_dijawab: [],
    selesai: [],
  };
  const allWorkers = [...cols.perlu_dijawab, ...cols.dikerjain, ...cols.antre, ...cols.selesai];
  const detailWorker = self.kanbanWorkerId ? allWorkers.find((w) => w.id === self.kanbanWorkerId) || null : null;
  const close = () => closeOverlay(props().overlay);

  const sendWorkerPrompt = (worker, text, cx) => {
    if (!worker || !text.trim()) return;
    cx.spawn(async (cx) => {
      try {
        const prompt = await trackerFormatPrompt(worker.id, text.trim());
        await sendToCoordinator(prompt, cfg);
      } catch {}
      cx.notify();
    });
  };

  const closeWorker = (worker, mode, cx) => {
    cx.spawn(async (cx) => {
      try {
        await trackerClose(worker.id, mode);
        self.kanbanWorkerId = null;
        await self.reloadAsync();
      } catch {}
      cx.notify();
    });
  };

  if (detailWorker) {
    const isApproval = workerNeedsApproval(detailWorker);
    const st = isApproval ? statusColors("needs_approval", t) : statusColors(detailWorker.status, t);
    const ph = phaseColors(detailWorker.phase, t);
    return v_flex()
      .id("ahmad-kanban-detail")
      .size_full()
      .bg(t.background)
      .text_color(t.foreground)
      .child(
        overlayHeader(
          `SESI WORKER · ${detailWorker.id}`,
          detailWorker.title || "",
          t,
          [
            pillButton("kb-back", "← Kembali ke Kanban", {
              t,
              onClick: (_e, cx) => {
                self.kanbanWorkerId = null;
                cx.notify();
              },
            }),
            pillButton("kb-open-side", "Buka di Panel Kanan", {
              primary: true,
              t,
              onClick: () => {
                setShared("ahmad.selectedWorker", detailWorker.id);
                run("layout.select", { stack: "panel-body", child: "worker" });
                run("layout.show", { id: "panel" });
                close();
              },
            }),
          ],
          close
        )
      )
      .child(
        v_flex()
          .id("kb-detail-scroll")
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .p(16)
          .gap(10)
          .child(
            h_flex()
              .gap(6)
              .child(badge(ph.label, ph.bg, ph.fg))
              .child(badge(st.label, st.bg, st.fg))
              .child(badge(detailWorker.engine || "agy", t.raised, t.muted))
          )
          .when(isApproval, (el) =>
            el.child(
              v_flex()
                .p(12)
                .gap(4)
                .rounded(4)
                .bg(PALETTE.red)
                .text_color(PALETTE.redInk)
                .child(div().text_size(10).font_bold().child("PERLU PERSETUJUAN AGENT"))
                .child(div().text_size(13).font_bold().child(detailWorker.approval || "Agent di terminal worker ini sedang menunggu persetujuanmu."))
            )
          )
          .when(!isApproval && Boolean(detailWorker.decision), (el) =>
            el.child(
              v_flex()
                .p(12)
                .gap(4)
                .rounded(8)
                .bg(t.blocked)
                .text_color("#111111")
                .child(div().text_size(10.5).font_bold().child("PERLU DIJAWAB"))
                .child(div().text_size(13.5).font_semibold().child(detailWorker.decision))
            )
          )
          .child(sectionTitle("01 /", "LAPORAN TERAKHIR & LANGKAH BERIKUTNYA", t))
          .child(
            v_flex()
              .p(12)
              .gap(6)
              .rounded(8)
              .bg(t.surface)
              .border_1()
              .border_color(t.border)
              .child(div().text_size(12.5).child(detailWorker.last_report || detailWorker.next_step || "-"))
          )
          .child(sectionTitle("02 /", "SESI WORKER", t))
          .child(
            v_flex()
              .p(12)
              .gap(6)
              .rounded(8)
              .bg(t.surface)
              .border_1()
              .border_color(t.border)
              .text_size(12)
              .children(
                [
                  ["SESSION ID", detailWorker.conversation_id || "-"],
                  ["ENGINE / MODEL", `${detailWorker.engine || "agy"} · ${detailWorker.model || "-"}`],
                  ["BRANCH", `${detailWorker.branch || "-"} ← ${detailWorker.base_branch || "main"}`],
                  ["WORKTREE", detailWorker.worktree_path || "-"],
                  ["REPO", detailWorker.repo_path || detailWorker.repo || "-"],
                ].map(([k, v]) =>
                  h_flex()
                    .gap(10)
                    .child(div().w(120).flex_none().text_color(t.dim).child(k))
                    .child(div().flex_1().min_w(0).child(String(v)))
                )
              )
          )
          .child(sectionTitle("03 /", "RIWAYAT AKTIVITAS", t))
          .children(
            (detailWorker.history || [])
              .slice()
              .reverse()
              .map((h, i) =>
                h_flex()
                  .id(`kbd-h-${i}`)
                  .gap(10)
                  .p(8)
                  .rounded(6)
                  .bg(t.surface)
                  .border_1()
                  .border_color(t.border)
                  .text_size(11.5)
                  .child(div().w(84).flex_none().text_color(t.accent).child(h.local || "-"))
                  .child(div().flex_1().child(h.message || ""))
              )
          )
      )
      .child(
        v_flex()
          .p(12)
          .gap(8)
          .bg(t.chrome)
          .border_t_1()
          .border_color(t.border)
          .flex_none()
          .child(
            h_flex()
              .gap(6)
              .child(
                pillButton("kb-act-sum", "? RINGKAS STATUSNYA", {
                  t,
                  onClick: (_e, cx) => sendWorkerPrompt(detailWorker, "ringkas status terbaru worker ini", cx),
                })
              )
              .child(
                pillButton("kb-act-done", "✓ TUTUP (DONE)", {
                  t,
                  onClick: (_e, cx) => closeWorker(detailWorker, "done", cx),
                })
              )
              .child(
                pillButton("kb-act-drop", "× DROP", {
                  danger: true,
                  t,
                  onClick: (_e, cx) => closeWorker(detailWorker, "drop", cx),
                })
              )
          )
          .child(
            h_flex()
              .gap(8)
              .child(
                Input.new(self.replyInput)
                  .flex_1()
                  .h(34)
                  .px(10)
                  .rounded(7)
                  .border_1()
                  .border_color(t.input)
                  .bg(t.background)
                  .text_size(12.5)
                  .text_color(t.foreground)
              )
              .child(
                pillButton("kb-act-send", `Kirim ke ${coordName}`, {
                  primary: true,
                  t,
                  onClick: (_e, cx) => {
                    const msg = (self.replyText || "").trim();
                    if (!msg) return;
                    self.replyText = "";
                    self.resetInput("replyInput");
                    sendWorkerPrompt(detailWorker, msg, cx);
                  },
                })
              )
          )
      );
  }

  const colDefs = [
    { key: "antre", title: "01 ANTRE", accent: t.dim, items: cols.antre },
    { key: "dikerjain", title: "02 DIKERJAIN", accent: t.accent, items: cols.dikerjain },
    { key: "perlu_dijawab", title: "03 PERLU DIJAWAB", accent: t.blocked, items: cols.perlu_dijawab },
    { key: "selesai", title: "04 SELESAI", accent: t.done, items: cols.selesai },
  ];

  return v_flex()
    .id("ahmad-kanban-overlay")
    .size_full()
    .bg(t.background)
    .text_color(t.foreground)
    .child(
      overlayHeader(
        "KANBAN",
        `${cols.perlu_dijawab.length} perlu dijawab · ${cols.dikerjain.length} dikerjain · klik kartu untuk detail sesi`,
        t,
        [
          pillButton("kb-refresh", "↻", {
            t,
            onClick: (_e, cx) => self.reload(cx),
          }),
        ],
        close
      )
    )
    .child(
      h_flex()
        .flex_1()
        .min_h(0)
        .p(12)
        .gap(10)
        .children(
          colDefs.map((col) =>
            v_flex()
              .id(`kb-col-${col.key}`)
              .flex_1()
              .min_w(0)
              .h_full()
              .rounded(9)
              .bg(t.chrome)
              .border_1()
              .border_color(t.border)
              .child(
                h_flex()
                  .px(10)
                  .py(8)
                  .justify_between()
                  .items_center()
                  .border_b_1()
                  .border_color(col.accent)
                  .flex_none()
                  .child(div().text_size(11.5).font_bold().text_color(col.accent).child(col.title))
                  .child(badge(String(col.items.length), t.raised, t.foreground))
              )
              .child(
                v_flex()
                  .id(`kb-scroll-${col.key}`)
                  .flex_1()
                  .min_h(0)
                  .overflow_y_scrollbar()
                  .p(8)
                  .gap(8)
                  .when(col.items.length === 0, (el) =>
                    el.child(div().p(8).text_size(11.5).text_color(t.dim).child("Belum ada item"))
                  )
                  .children(
                    col.items.map((w) => {
                      const isApproval = workerNeedsApproval(w);
                      const st = isApproval ? statusColors("needs_approval", t) : statusColors(w.status, t);
                      const ph = phaseColors(w.phase, t);
                      return v_flex()
                        .id(`kb-card-${w.id}`)
                        .p(10)
                        .gap(6)
                        .rounded(4)
                        .bg(isApproval ? PALETTE.redBg : t.surface)
                        .border_1()
                        .border_color(isApproval ? PALETTE.red : w.decision ? PALETTE.lime : t.border)
                        .cursor_pointer()
                        .hover((s) => s.bg(isApproval ? "#411920" : t.hover))
                        .on_click((_e, cx) => {
                          self.kanbanWorkerId = w.id;
                          cx.notify();
                        })
                        .child(
                          h_flex()
                            .gap(6)
                            .items_center()
                            .when(isApproval, (e2) => e2.child(div().size(8).rounded(4).bg(PALETTE.red)))
                            .child(div().text_size(13).font_bold().text_color(isApproval ? "#ffccd1" : t.foreground).child(w.id))
                        )
                        .child(div().text_size(11.5).text_color(t.muted).child(w.title || ""))
                        .child(
                          h_flex()
                            .gap(4)
                            .child(badge(ph.label, ph.bg, ph.fg, ph.border))
                            .child(badge(st.label, st.bg, st.fg, st.border))
                            .child(badge(w.engine || "agy", t.raised, t.dim))
                        )
                        .when(isApproval, (e2) =>
                          e2.child(
                            div()
                              .p(6)
                              .rounded(2)
                              .bg(PALETTE.red)
                              .text_color(PALETTE.redInk)
                              .text_size(11)
                              .font_bold()
                              .child(`! ${w.approval || "Menunggu persetujuan agent"}`)
                          )
                        )
                        .when(!isApproval && Boolean(w.decision), (e2) =>
                          e2.child(
                            div()
                              .p(6)
                              .rounded(2)
                              .bg(PALETTE.lime)
                              .text_color(PALETTE.limeInk)
                              .text_size(11)
                              .font_semibold()
                              .child(`? ${w.decision}`)
                          )
                        )
                        .child(div().text_size(11).text_color(t.dim).truncate().child(`→ ${w.next_step || "-"}`));
                    })
                  )
              )
          )
        )
    );
}

export function renderStats(self, cx) {
  const t = theme();
  const cfg = self.cfg;
  const days = self.statsDays || 7;
  const st = self.data.stats || {
    kpi: { active_workers: 0, workers_started: 0, items_done: 0, inbox_added: 0, inbox_done: 0, inbox_open: 0 },
    daily: {},
  };
  const usage = self.data.usage || null;
  const uPeriod = usage?.period || { total_tokens: 0, input_tokens: 0, cache_read_tokens: 0, output_tokens: 0, turns: 0, est_cost_usd: 0 };
  const uModels = usage?.models_period || [];
  const uDaily = Object.entries(usage?.daily || {});
  const maxTokDay = Math.max(1, ...uDaily.map(([, d]) => d.total_tokens || 0));
  const maxModelTok = Math.max(1, ...uModels.map((m) => m.total_tokens || 0));
  const q5h = usage?.quota?.gemini_5h;
  const q7d = usage?.quota?.gemini_weekly;
  const qColor = (rem) => (rem <= 20 ? PALETTE.red : rem <= 45 ? PALETTE.orange : PALETTE.green);

  const k = st.kpi;
  const dailyEntries = Object.entries(st.daily || {});
  const maxVal = Math.max(
    1,
    ...dailyEntries.map(([, d]) => Math.max(d.created || 0, d.done || 0, d.inbox_in || 0, d.inbox_out || 0))
  );
  const close = () => closeOverlay(props().overlay);

  const setRange = (d, cx) => {
    self.statsDays = d;
    self.reload(cx);
  };

  return v_flex()
    .id("ahmad-stats-overlay")
    .size_full()
    .bg(t.background)
    .text_color(t.foreground)
    .child(
      overlayHeader(
        "RINGKASAN",
        `${days} hari terakhir · ${usage?.sessions_scanned || 0} sesi dipindai · est. biaya = setara harga API, bukan tagihan`,
        t,
        [
          pillButton("st-7", "7 HARI", { active: days === 7, t, onClick: (_e, cx) => setRange(7, cx) }),
          pillButton("st-14", "14 HARI", { active: days === 14, t, onClick: (_e, cx) => setRange(14, cx) }),
          pillButton("st-30", "30 HARI", { active: days === 30, t, onClick: (_e, cx) => setRange(30, cx) }),
          pillButton("st-ref", "↻", {
            t,
            onClick: (_e, cx) => {
              self.forceQuotaRefresh = true;
              self.reload(cx);
            },
          }),
        ],
        close
      )
    )
    .child(
      v_flex()
        .id("stats-scroll")
        .flex_1()
        .min_h(0)
        .overflow_y_scrollbar()
        .p(16)
        .gap(14)
        // Row 1: Token & Live Quota + Harness KPIs
        .child(
          h_flex()
            .gap(10)
            .child(
              kpiCard(
                "sk-tok",
                `TOKEN (${days} HARI)`,
                fmtTokens(uPeriod.total_tokens),
                `~$${Number(uPeriod.est_cost_usd || 0).toFixed(2)} · ${uPeriod.turns || 0}x`,
                PALETTE.pink,
                t
              )
            )
            .child(
              kpiCard(
                "sk-q5h",
                "KUOTA 5 JAM",
                q5h ? `${Number(q5h.remaining_pct).toFixed(0)}%` : "-",
                q5h ? `sisa · reset ${q5h.reset_in}` : "tidak tersedia",
                q5h ? qColor(Number(q5h.remaining_pct)) : t.border,
                t
              )
            )
            .child(
              kpiCard(
                "sk-q7d",
                "KUOTA 7 HARI",
                q7d ? `${Number(q7d.remaining_pct).toFixed(0)}%` : "-",
                q7d ? `sisa · reset ${q7d.reset_in}` : "tidak tersedia",
                q7d ? qColor(Number(q7d.remaining_pct)) : t.border,
                t
              )
            )
            .child(kpiCard("sk-act", "WORKER AKTIF", `${k.active_workers}/${cfg?.limits?.max_workers || 20}`, `${k.workers_started} dijalankan`, PALETTE.lime, t))
            .child(kpiCard("sk-done", "ITEM SELESAI", k.items_done, `dalam ${days} hari`, PALETTE.green, t))
            .child(kpiCard("sk-inb", "INBOX", `${k.inbox_added} / ${k.inbox_done}`, `${k.inbox_open} buka`, PALETTE.cyan, t))
        )
        // Row 2: Token per Day Chart + Breakdown per Model
        .child(
          h_flex()
            .gap(12)
            .child(
              v_flex()
                .flex_1()
                .min_w(0)
                .p(14)
                .gap(10)
                .rounded(4)
                .bg(t.surface)
                .border_1()
                .border_color(PALETTE.pink)
                .child(
                  h_flex()
                    .justify_between()
                    .items_center()
                    .child(div().text_size(12.5).font_bold().text_color(PALETTE.pink).child("Token per Hari"))
                    .child(
                      div()
                        .text_size(10.5)
                        .text_color(t.muted)
                        .child(`in ${fmtTokens(uPeriod.input_tokens)} · cache ${fmtTokens(uPeriod.cache_read_tokens)} · out ${fmtTokens(uPeriod.output_tokens)}`)
                    )
                )
                .when(uDaily.length === 0, (el) =>
                  el.child(div().p(16).text_size(12).text_color(t.dim).child("Belum ada log token pada rentang waktu ini."))
                )
                .when(uDaily.length > 0, (el) =>
                  el.child(
                    h_flex()
                      .h(160)
                      .gap(8)
                      .items_end()
                      .pt(10)
                      .children(
                        uDaily.map(([day, d]) => {
                          const hPx = Math.max(6, Math.round(((d.total_tokens || 0) / maxTokDay) * 115));
                          return v_flex()
                            .id(`tok-bar-${day}`)
                            .flex_1()
                            .items_center()
                            .gap(4)
                            .child(div().text_size(9).text_color(t.muted).child(fmtTokens(d.total_tokens)))
                            .child(
                              div()
                                .w_full()
                                .max_w(44)
                                .h(hPx)
                                .rounded_t(2)
                                .bg(PALETTE.pink)
                                .tooltip(`${day}: ${fmtTokens(d.total_tokens)} (~$${Number(d.est_cost_usd || 0).toFixed(2)}, ${d.turns}x)`)
                            )
                            .child(div().text_size(10).text_color(t.dim).child(day.slice(5)));
                        })
                      )
                  )
                )
            )
            .child(
              v_flex()
                .w(360)
                .flex_none()
                .p(14)
                .gap(8)
                .rounded(4)
                .bg(t.surface)
                .border_1()
                .border_color(PALETTE.cyan)
                .child(div().text_size(12.5).font_bold().text_color(PALETTE.cyan).child(`Breakdown per Model (${days} Hari)`))
                .when(uModels.length === 0, (el) =>
                  el.child(div().p(12).text_size(11.5).text_color(t.dim).child("Belum ada data model."))
                )
                .children(
                  uModels.map((m, idx) => {
                    const pct = Math.max(4, Math.round((m.total_tokens / maxModelTok) * 100));
                    const barCol = m.label.toLowerCase().includes("neon")
                      ? PALETTE.pink
                      : m.label.toLowerCase().includes("helium")
                        ? PALETTE.cyan
                        : m.label.toLowerCase().includes("carbon")
                          ? PALETTE.violet
                          : PALETTE.lime;
                    return v_flex()
                      .id(`mod-row-${idx}`)
                      .p(8)
                      .gap(4)
                      .rounded(3)
                      .bg(t.chrome)
                      .border_1()
                      .border_color(t.border)
                      .child(
                        h_flex()
                          .justify_between()
                          .items_center()
                          .child(div().text_size(11.5).font_bold().text_color(t.foreground).child(m.label))
                          .child(div().text_size(11).font_bold().text_color(barCol).child(`${fmtTokens(m.total_tokens)} · ~$${Number(m.est_cost_usd || 0).toFixed(2)}`))
                      )
                      .child(
                        h_flex()
                          .w_full()
                          .h(5)
                          .rounded(1)
                          .bg(t.raised)
                          .child(div().w(`${pct}%`).h_full().rounded(1).bg(barCol))
                      )
                      .child(
                        div()
                          .text_size(9.5)
                          .text_color(t.dim)
                          .child(`${m.turns}x · in ${fmtTokens(m.input_tokens)} · cache ${fmtTokens(m.cache_read_tokens)} · out ${fmtTokens(m.output_tokens)}`)
                      );
                  })
                )
            )
        )
        // Row 3: Worker & Inbox Activity Chart
        .child(
          v_flex()
            .p(14)
            .gap(10)
            .rounded(4)
            .bg(t.surface)
            .border_1()
            .border_color(t.border)
            .child(div().text_size(12.5).font_bold().child("Aktivitas Harness Harian (Worker Dibuat vs Selesai & Inbox)"))
            .when(dailyEntries.length === 0, (el) =>
              el.child(div().p(12).text_size(12).text_color(t.dim).child("Belum ada aktivitas tercatat pada rentang waktu ini."))
            )
            .when(dailyEntries.length > 0, (el) =>
              el.child(
                h_flex()
                  .h(140)
                  .gap(12)
                  .items_end()
                  .pt(8)
                  .children(
                    dailyEntries.map(([day, d]) => {
                      const hBar = (n) => Math.max(4, Math.round(((n || 0) / maxVal) * 95));
                      return v_flex()
                        .id(`bar-${day}`)
                        .flex_1()
                        .items_center()
                        .gap(5)
                        .child(
                          h_flex()
                            .gap(4)
                            .items_end()
                            .h(100)
                            .child(div().w(14).h(hBar(d.created)).rounded_t(2).bg(PALETTE.lime).tooltip(`Dibuat: ${d.created}`))
                            .child(div().w(14).h(hBar(d.done)).rounded_t(2).bg(PALETTE.green).tooltip(`Selesai: ${d.done}`))
                            .child(div().w(14).h(hBar(d.inbox_in)).rounded_t(2).bg(PALETTE.cyan).tooltip(`Inbox masuk: ${d.inbox_in}`))
                        )
                        .child(div().text_size(10).text_color(t.dim).child(day.slice(5)));
                    })
                  )
              )
            )
            .child(
              h_flex()
                .gap(14)
                .pt(4)
                .text_size(10.5)
                .text_color(t.muted)
                .child(h_flex().gap(5).items_center().child(div().size(9).rounded(2).bg(PALETTE.lime)).child("Worker dibuat"))
                .child(h_flex().gap(5).items_center().child(div().size(9).rounded(2).bg(PALETTE.green)).child("Item selesai"))
                .child(h_flex().gap(5).items_center().child(div().size(9).rounded(2).bg(PALETTE.cyan)).child("Inbox masuk"))
            )
        )
    );
}
