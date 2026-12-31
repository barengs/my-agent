import { div } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { closeOverlay, props, theme } from "herdr";
import { inboxAdd, inboxChoose, inboxDone, inboxReply, sendToCoordinator } from "./api.js";
import { badge, overlayHeader, pillButton, sectionTitle } from "./ui.js";

export function renderInbox(self, cx) {
  const t = theme();
  const cfg = self.cfg;
  const coordName = cfg?.coordinator?.name || "Ahmad";
  const userName = cfg?.user?.name || "Gus";
  const allItems = self.data.inbox?.items || [];
  const filter = self.inboxFilter || "all";

  const filtered = allItems.filter((it) => {
    if (filter === "all") return true;
    return it.kind === filter;
  });

  const selected = filtered.find((it) => it.id === self.selectedInboxId) || filtered[0] || null;
  const close = () => closeOverlay(props().overlay);

  const countBy = (k) => allItems.filter((i) => i.kind === k).length;

  const submitNew = (cx) => {
    const title = (self.newInboxText || "").trim();
    if (!title) return;
    self.newInboxText = "";
    self.resetInput("newInboxInput");
    self.creatingInbox = false;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const created = await inboxAdd(title, {
          kind: self.newInboxKind || "todo",
          urgency: self.newInboxUrgency || "normal",
          noteOnly: Boolean(self.newInboxNoteOnly),
        });
        self.selectedInboxId = created.id;
        await self.reloadAsync();
        if (!self.newInboxNoteOnly) {
          await sendToCoordinator(
            `[Inbox ${created.id}] lengkapi: ${created.title} | konteks: repo ${cfg.coordinator.slug} (${cfg.coordinator.workspace})`,
            cfg
          );
        }
      } catch {}
      cx.notify();
    });
  };

  const pickOption = (item, opt, cx) => {
    cx.spawn(async (cx) => {
      try {
        const prompt = await inboxChoose(item.id, opt.key, true);
        await sendToCoordinator(prompt, cfg);
        await self.reloadAsync();
      } catch {}
      cx.notify();
    });
  };

  const submitReply = (item, cx) => {
    const msg = (self.replyText || "").trim();
    if (!item || !msg) return;
    self.replyText = "";
    self.resetInput("replyInput");
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const prompt = await inboxReply(item.id, msg);
        await sendToCoordinator(prompt, cfg);
        await self.reloadAsync();
      } catch {}
      cx.notify();
    });
  };

  const markDone = (item, cx) => {
    cx.spawn(async (cx) => {
      try {
        await inboxDone(item.id);
        await self.reloadAsync();
      } catch {}
      cx.notify();
    });
  };

  return v_flex()
    .id("ahmad-inbox-overlay")
    .size_full()
    .bg(t.background)
    .text_color(t.foreground)
    .child(
      overlayHeader(
        "INBOX",
        allItems.length > 0
          ? `${allItems.length} item perlu ditanggapi · pilih opsi atau tulis langsung ke ${coordName}`
          : `Inbox bersih · belum ada yang menunggu ${userName}`,
        t,
        [
          pillButton("inb-new-toggle", self.creatingInbox ? "Batal" : "+ BARU", {
            primary: !self.creatingInbox,
            t,
            onClick: (_e, cx) => {
              self.creatingInbox = !self.creatingInbox;
              if (self.creatingInbox) self.newInboxInput?.focus();
              cx.notify();
            },
          }),
          pillButton("inb-refresh", "↻", {
            t,
            onClick: (_e, cx) => self.reload(cx),
          }),
        ],
        close
      )
    )
    .when(Boolean(self.creatingInbox), (el) =>
      el.child(
        v_flex()
          .p(14)
          .gap(8)
          .bg(t.surface)
          .border_b_1()
          .border_color(t.accent)
          .flex_none()
          .child(div().text_size(12.5).font_bold().child(`Catat ide atau tugas baru (otomatis dilengkapi ${coordName}):`))
          .child(
            h_flex()
              .gap(8)
              .child(
                Input.new(self.newInboxInput)
                  .flex_1()
                  .h(34)
                  .px(10)
                  .rounded(7)
                  .border_1()
                  .border_color(t.accent)
                  .bg(t.background)
                  .text_size(12.5)
                  .text_color(t.foreground)
              )
              .child(
                pillButton("inb-submit-new", "Kirim", {
                  primary: true,
                  t,
                  onClick: (_e, cx) => submitNew(cx),
                })
              )
          )
          .child(
            h_flex()
              .gap(6)
              .items_center()
              .child(div().text_size(11).text_color(t.dim).child("Urgensi:"))
              .children(
                ["normal", "today", "urgent"].map((u) =>
                  pillButton(`inb-urg-${u}`, u.toUpperCase(), {
                    active: (self.newInboxUrgency || "normal") === u,
                    t,
                    onClick: (_e, cx) => {
                      self.newInboxUrgency = u;
                      cx.notify();
                    },
                  })
                )
              )
              .child(div().w(12))
              .child(
                pillButton("inb-note-only", self.newInboxNoteOnly ? "✓ Catatan saja (tidak ke Ahmad)" : "Kirim ke Ahmad untuk dilengkapi", {
                  active: Boolean(self.newInboxNoteOnly),
                  t,
                  onClick: (_e, cx) => {
                    self.newInboxNoteOnly = !self.newInboxNoteOnly;
                    cx.notify();
                  },
                })
              )
          )
      )
    )
    .child(
      h_flex()
        .flex_1()
        .min_h(0)
        .child(
          v_flex()
            .w(310)
            .flex_none()
            .h_full()
            .border_r_1()
            .border_color(t.border)
            .bg(t.chrome)
            .child(
              h_flex()
                .p(8)
                .gap(5)
                .border_b_1()
                .border_color(t.border)
                .flex_none()
                .child(
                  pillButton("if-all", `SEMUA ${allItems.length}`, {
                    active: filter === "all",
                    t,
                    onClick: (_e, cx) => {
                      self.inboxFilter = "all";
                      cx.notify();
                    },
                  })
                )
                .child(
                  pillButton("if-dec", `PUTUSAN ${countBy("decision")}`, {
                    active: filter === "decision",
                    t,
                    onClick: (_e, cx) => {
                      self.inboxFilter = "decision";
                      cx.notify();
                    },
                  })
                )
                .child(
                  pillButton("if-todo", `TODO ${countBy("todo")}`, {
                    active: filter === "todo",
                    t,
                    onClick: (_e, cx) => {
                      self.inboxFilter = "todo";
                      cx.notify();
                    },
                  })
                )
            )
            .child(
              v_flex()
                .id("inbox-list-scroll")
                .flex_1()
                .min_h(0)
                .overflow_y_scrollbar()
                .p(8)
                .gap(6)
                .when(filtered.length === 0, (el) =>
                  el.child(div().p(12).text_size(12).text_color(t.dim).child(`Kosong. ${coordName} belum menaruh item di sini.`))
                )
                .children(
                  filtered.map((it) => {
                    const active = selected && selected.id === it.id;
                    return v_flex()
                      .id(`inbox-item-${it.id}`)
                      .p(10)
                      .gap(5)
                      .rounded(8)
                      .bg(active ? t.selected : t.surface)
                      .border_1()
                      .border_color(active ? t.accent : t.border)
                      .cursor_pointer()
                      .hover((s) => s.bg(t.hover))
                      .on_click((_e, cx) => {
                        self.selectedInboxId = it.id;
                        cx.notify();
                      })
                      .child(div().text_size(12.5).font_semibold().child(it.title))
                      .child(
                        h_flex()
                          .gap(5)
                          .items_center()
                          .child(badge(it.id.toUpperCase(), t.raised, t.muted))
                          .child(badge(it.kind.toUpperCase(), it.kind === "decision" ? t.blocked : t.raised, it.kind === "decision" ? "#111111" : t.foreground))
                          .when(it.urgency === "urgent", (e2) => e2.child(badge("URGENT", t.blocked, "#111111")))
                          .when(Boolean(it.needs_enrichment), (e2) => e2.child(badge(`${coordName} melengkapi`, t.working, "#111111")))
                      )
                      .child(div().text_size(11).text_color(t.dim).truncate().child(`${it.origin} · ${it.source}`));
                  })
                )
            )
        )
        .child(
          v_flex()
            .flex_1()
            .min_w(0)
            .h_full()
            .when(!selected, (el) =>
              el.child(
                v_flex()
                  .flex_1()
                  .items_center()
                  .justify_center()
                  .gap(6)
                  .child(div().text_size(15).font_bold().text_color(t.muted).child("Inbox bersih"))
                  .child(div().text_size(12).text_color(t.dim).child("Klik + BARU untuk mencatat ide atau tugas baru."))
              )
            )
            .when(Boolean(selected), (el) =>
              el
                .child(
                  v_flex()
                    .id("inbox-detail-scroll")
                    .flex_1()
                    .min_h(0)
                    .overflow_y_scrollbar()
                    .p(16)
                    .gap(10)
                    .child(
                      h_flex()
                        .gap(6)
                        .items_center()
                        .child(badge(selected.id.toUpperCase(), t.accent, t.accent_foreground))
                        .child(badge(selected.kind.toUpperCase(), t.raised, t.foreground))
                        .child(badge(selected.urgency.toUpperCase(), t.raised, t.muted))
                    )
                    .child(div().text_size(17).font_bold().child(selected.title))
                    .child(
                      v_flex()
                        .p(12)
                        .gap(4)
                        .rounded(8)
                        .bg(t.blocked)
                        .text_color("#111111")
                        .child(div().text_size(10.5).font_bold().child("YANG DIMINTA"))
                        .child(div().text_size(13).font_semibold().child(selected.ask || "-"))
                    )
                    .child(sectionTitle("01 /", "ASAL", t))
                    .child(
                      h_flex()
                        .gap(20)
                        .p(10)
                        .rounded(7)
                        .bg(t.surface)
                        .border_1()
                        .border_color(t.border)
                        .child(v_flex().gap(2).child(div().text_size(10).text_color(t.dim).child("DARI")).child(div().text_size(12.5).font_semibold().child(selected.origin || "-")))
                        .child(v_flex().gap(2).child(div().text_size(10).text_color(t.dim).child("SUMBER")).child(div().text_size(12.5).text_color(t.accent).child(selected.source || "-")))
                    )
                    .when((selected.links || []).length > 0, (e2) =>
                      e2
                        .child(sectionTitle("02 /", `LINK (${selected.links.length})`, t))
                        .children(
                          selected.links.map((lk, idx) =>
                            v_flex()
                              .id(`inb-lk-${idx}`)
                              .p(9)
                              .gap(2)
                              .rounded(7)
                              .bg(t.surface)
                              .border_1()
                              .border_color(t.border)
                              .child(div().text_size(12).font_semibold().child(lk.label))
                              .child(div().text_size(11).text_color(t.accent).truncate().child(lk.url))
                          )
                        )
                    )
                    .child(sectionTitle("03 /", `KONTEKS DARI ${coordName.toUpperCase()}`, t))
                    .child(
                      div()
                        .p(10)
                        .rounded(7)
                        .bg(t.surface)
                        .border_1()
                        .border_color(t.border)
                        .text_size(12.5)
                        .text_color(selected.context ? t.foreground : t.dim)
                        .child(selected.context || `Belum dilengkapi oleh ${coordName}.`)
                    )
                    .when((selected.options || []).length > 0, (e2) =>
                      e2
                        .child(sectionTitle("04 /", `PILIHAN · KLIK UNTUK KIRIM KE ${coordName.toUpperCase()}`, t))
                        .children(
                          selected.options.map((opt) =>
                            h_flex()
                              .id(`inb-opt-${selected.id}-${opt.key}`)
                              .p(11)
                              .gap(8)
                              .items_center()
                              .rounded(7)
                              .bg(t.surface)
                              .border_1()
                              .border_color(t.border)
                              .cursor_pointer()
                              .hover((s) => s.bg(t.hover).border_color(t.accent))
                              .on_click((_e, cx) => pickOption(selected, opt, cx))
                              .child(badge(opt.key.toUpperCase(), t.accent, t.accent_foreground))
                              .child(div().flex_1().text_size(12.5).font_medium().child(opt.label))
                              .child(div().text_size(11).text_color(t.dim).child("PILIH →"))
                          )
                        )
                    )
                    .when(Boolean(selected.related_worker), (e2) =>
                      e2
                        .child(sectionTitle("05 /", "TERKAIT", t))
                        .child(h_flex().gap(6).child(badge(`WORKER: ${selected.related_worker}`, t.selected, t.foreground)))
                    )
                    .child(sectionTitle("06 /", "RIWAYAT", t))
                    .children(
                      (selected.history || []).map((h, idx) =>
                        h_flex()
                          .id(`inb-h-${idx}`)
                          .gap(10)
                          .text_size(11.5)
                          .child(div().w(84).flex_none().text_color(t.dim).child(h.local || "-"))
                          .child(div().flex_1().text_color(t.muted).child(h.message || ""))
                      )
                    )
                )
                .child(
                  h_flex()
                    .p(12)
                    .gap(8)
                    .bg(t.chrome)
                    .border_t_1()
                    .border_color(t.border)
                    .flex_none()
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
                      pillButton("inb-send-reply", `Kirim ke ${coordName}`, {
                        primary: true,
                        t,
                        onClick: (_e, cx) => submitReply(selected, cx),
                      })
                    )
                    .child(
                      pillButton("inb-mark-done", "✓ DONE", {
                        t,
                        onClick: (_e, cx) => markDone(selected, cx),
                      })
                    )
                )
            )
        )
    );
}
