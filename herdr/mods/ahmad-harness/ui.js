import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";

// Signature neo-brutalist accent palette (inspired by dark terminal command centers)
export const PALETTE = {
  lime: "#d9ff3b",
  limeBg: "#252b14",
  limeInk: "#11110f",
  pink: "#ff4fa3",
  cyan: "#38d9e8",
  cyanBg: "#12262b",
  cyanIdleBg: "#141e21",
  cyanInk: "#0b1416",
  violet: "#9b7bff",
  violetBg: "#26203a",
  green: "#45e06f",
  greenBg: "#172d1e",
  orange: "#ff8a4c",
  orangeBg: "#332117",
  red: "#ff4757",
  redBg: "#331419",
  redInk: "#ffffff",
  mutedBg: "#252522",
};

export function badge(text, bg, fg, borderColor = null) {
  let el = div()
    .px(5)
    .py(1)
    .rounded(2)
    .bg(bg)
    .text_color(fg)
    .text_size(9.5)
    .font_bold()
    .flex_none()
    .child(text);
  if (borderColor) {
    el = el.border_1().border_color(borderColor);
  }
  return el;
}

export function pillButton(id, label, { active = false, primary = false, danger = false, t, onClick }) {
  const bg = primary ? PALETTE.lime : danger ? PALETTE.red : active ? t.selected : t.raised;
  const fg = primary ? PALETTE.limeInk : danger ? "#ffffff" : active ? PALETTE.lime : t.muted;
  const bd = primary ? PALETTE.lime : danger ? PALETTE.red : active ? PALETTE.lime : t.border;
  return h_flex()
    .id(id)
    .h(25)
    .px(9)
    .gap(5)
    .items_center()
    .justify_center()
    .rounded(3)
    .border_1()
    .border_color(bd)
    .bg(bg)
    .text_color(fg)
    .text_size(11)
    .font_semibold()
    .cursor_pointer()
    .flex_none()
    .hover((s) => s.opacity(0.88))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click(onClick)
    .child(label);
}

export function kpiCard(id, title, value, subtitle, accentColor, t, onClick = null, extraChild = null) {
  let card = v_flex()
    .id(id)
    .flex_1()
    .min_w(0)
    .p(10)
    .gap(5)
    .rounded(3)
    .bg(t.surface)
    .border_1()
    .border_color(accentColor || t.border)
    .child(div().text_size(9.5).font_bold().text_color(t.dim).child(title))
    .child(div().text_size(20).font_bold().text_color(accentColor || t.foreground).child(String(value)));
  if (extraChild) {
    card = card.child(extraChild);
  }
  card = card.child(div().text_size(10.5).text_color(t.muted).truncate().child(subtitle || ""));
  if (onClick) {
    card = card.cursor_pointer().hover((s) => s.bg(t.hover)).on_click(onClick);
  }
  return card;
}

export function sectionTitle(indexText, label, t) {
  return h_flex()
    .gap(6)
    .items_center()
    .pt(10)
    .pb(4)
    .child(div().text_size(10).font_bold().text_color(PALETTE.lime).child(indexText))
    .child(div().text_size(10).font_bold().text_color(t.muted).child(label));
}

export function statusColors(status, t) {
  if (status === "needs_approval") return { bg: PALETTE.red, fg: PALETTE.redInk, border: PALETTE.red, label: "PERLU IZIN" };
  if (status === "needs_decision") return { bg: PALETTE.lime, fg: PALETTE.limeInk, border: PALETTE.lime, label: "PUTUSAN" };
  if (status === "working") return { bg: PALETTE.violetBg, fg: PALETTE.violet, border: PALETTE.violet, label: "KERJA" };
  if (status === "done") return { bg: PALETTE.greenBg, fg: PALETTE.green, border: PALETTE.green, label: "SELESAI" };
  if (status === "queued") return { bg: PALETTE.mutedBg, fg: t.muted, border: t.border, label: "ANTRE" };
  if (status === "dropped") return { bg: PALETTE.mutedBg, fg: t.dim, border: t.border, label: "DROP" };
  return { bg: PALETTE.mutedBg, fg: t.muted, border: t.border, label: "IDLE" };
}

export function phaseColors(phase, t) {
  if (phase === "ship") return { bg: PALETTE.orangeBg, fg: PALETTE.orange, border: PALETTE.orange, label: "RILIS" };
  if (phase === "review") return { bg: "#172d33", fg: PALETTE.cyan, border: PALETTE.cyan, label: "REVIEW" };
  return { bg: PALETTE.violetBg, fg: PALETTE.violet, border: PALETTE.violet, label: "BIKIN" };
}

export function relAge(iso) {
  if (!iso) return "-";
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 0) return "<1m";
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return "<1m";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}j`;
  return `${Math.floor(hr / 24)}h`;
}

export function segmentedBar(filled, total, t) {
  const count = Math.min(20, Math.max(1, total || 20));
  const items = [];
  for (let i = 0; i < count; i++) {
    items.push(
      div()
        .flex_1()
        .h(6)
        .rounded(1)
        .bg(i < filled ? PALETTE.lime : t.raised)
    );
  }
  return h_flex().w_full().gap(2).py(2).children(items);
}

export function overlayHeader(title, subtitle, t, rightChildren, onClose) {
  return h_flex()
    .w_full()
    .px(16)
    .py(11)
    .gap(12)
    .items_center()
    .bg(t.chrome)
    .border_b_1()
    .border_color(t.border)
    .flex_none()
    .child(
      h_flex()
        .flex_1()
        .min_w(0)
        .gap(12)
        .items_center()
        .child(div().text_size(15).font_bold().text_color(t.foreground).child(title))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).child(subtitle || ""))
    )
    .child(
      h_flex()
        .gap(7)
        .items_center()
        .flex_none()
        .children(rightChildren)
        .child(
          h_flex()
            .id("overlay-close-btn")
            .h(25)
            .px(9)
            .items_center()
            .rounded(3)
            .bg(t.raised)
            .border_1()
            .border_color(t.border)
            .text_color(t.muted)
            .text_size(11)
            .font_semibold()
            .cursor_pointer()
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .on_click(onClose)
            .child("ESC ×")
        )
    );
}
