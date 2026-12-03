// A pane's header, for layouts that frame their panes:
//   { "tab": "active", "pane": { "header": { "content": { "mod": "fork-session" } } } }
// Shows the program's icon (the app's program table), the agent's name or
// the terminal's title, the folder, and the agent's status; buttons split, zoom and close
// this pane. Props from the app: { pane, terminal }. Click: focus the pane.
// Right-click: the fork-session-menu popup; the fork button copies the same command directly
// (copy a command that forks this agent's session, see fork.js).

import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, Popover } from "gpui-base";
import { panes, props, run, theme, home, openOverlay, closeOverlay, focused, nextCommand, notify, checking } from "herdr";
import { lookup, copy } from "./fork.js";
import { selectedText, quoteSelection, launchSideChat } from "./side-chat.js";

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

export default class Pane extends View {
  init(_props, cx) {
    this.hovered = false;
    if (checking()) return;
    this.overlay = props()?.overlay;
    if (this.overlay) {
      const pane = panes().find(p => p.pane === focused()?.pane);
      this.start(pane, cx);
      return;
    }
    cx.spawn(async cx => {
      for (;;) {
        const command = await nextCommand();
        const pane = this.me();
        if (command === "sidechat" && pane && focused()?.pane === pane.pane) this.start(pane, cx);
      }
    });
  }

  start(pane, cx) {
    if (this.busy || this.picker) return;
    if (!["claude-code", "codex"].includes(pane?.app)) {
      notify({ title: "Select text in a Claude Code or Codex pane" });
      if (this.overlay) closeOverlay(this.overlay);
      return;
    }
    this.task(cx, async cx => {
      const draft = quoteSelection(await selectedText(pane, cx));
      const session = await lookup(pane.terminal, pane.pane, true);
      if (session.error) throw new Error(session.error);
      if (session.choices?.length) {
        this.picker = { choices: session.choices, draft, pane };
        return;
      }
      await launchSideChat(pane, session, draft, cx);
    });
  }

  task(cx, action) {
    this.busy = true;
    cx.spawn(async cx => {
      try { await action(cx); }
      catch (e) { notify({ title: "Side chat", body: String(e?.message ?? e), level: "warning" }); }
      finally {
        this.busy = false;
        if (this.overlay && !this.picker) closeOverlay(this.overlay);
        else cx.notify();
      }
    });
  }

  sideChatButton(t, pane) {
    const button = div().id("side-chat-" + pane.pane).flex_none().px(7).py(2).rounded(4)
      .bg(t.selected).text_color(t.foreground).cursor_pointer().tooltip("Side chat (⌘⇧S)")
      .on_click((_e, cx) => { cx.stop_propagation(); this.start(pane, cx); }).child("Side chat");
    if (!this.picker) return button;
    return Popover.new("side-chat-picker").open(true).trigger(button).content(this.sessionChoices(t))
      .on_open_change((open, cx) => { if (!open) { this.picker = null; cx.notify(); } });
  }

  sessionChoices(t) {
    const { draft, choices, pane } = this.picker;
    const list = v_flex().id("side-chat-sessions").w(360).max_h(280).overflow_y_scroll().p(8).bg(t.popover)
      .child(div().px(5).py(4).font_semibold().child("Choose the Codex conversation to fork"));
    for (const row of choices) {
      list.child(div().id(row.id).p(5).rounded(4).cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          this.picker = null;
          this.task(cx, cx => launchSideChat(pane, { app: "codex", id: row.id }, draft, cx));
        }).child(v_flex().child(div().truncate().child(row.name || row.title || "Untitled chat"))
          .child(div().text_size(10).text_color(t.dim).child(row.id))));
    }
    return list;
  }

  me() {
    return panes().find((p) => p.pane === props()?.pane);
  }

  button(t, id, icon, command, args) {
    return div()
      .id(id)
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(svg(`mods/fork-session/${icon}.svg`).size(14));
  }

  find(p) {
    return lookup(p.terminal, p.pane).catch((e) => ({ error: String(e?.message ?? e) }));
  }

  forkButton(t, p) {
    return div()
      .id(`ph-f-${p.pane}`)
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip("Copy fork command")
      .on_click((_e, cx) => {
        cx.stop_propagation();
        cx.spawn(async () => copy(await this.find(p)));
      })
      .child(svg("mods/fork-session/fork.svg").size(14));
  }

  render(cx) {
    const t = theme();
    if (this.overlay) {
      return this.picker ? this.sessionChoices(t)
        : div().px(10).py(6).text_color(t.muted).child("Opening side chat…");
    }
    const p = this.me();
    if (!p) return div();
    const name = ((p.program?.agent || p.program?.shell) && p.program.name) || p.title || p.program?.name || "shell";
    const pic = icon(p.program, 14, t.dim);
    const st = p.status;
    const pane = p.pane;
    const here = focused();
    const agent = p.app === "claude-code" || p.app === "codex";
    // A fullscreen Claude highlight is visible only to Claude. Keep its action
    // reachable by hovering the header even without a Herdr selection range.
    const showSideChat = here?.pane === pane && here.terminal === p.terminal && agent
      && (here.selection || (p.app === "claude-code" && this.hovered));
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .px(10)
      .gap(8)
      .items_center()
      .bg(t.background)
      .border_b(1)
      .border_color(t.border)
      .text_size(12)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        cx.spawn(async () => {
          const result = await this.find(p);
          openOverlay({ mod: "fork-session-menu", kind: "popup", width: 320, height: 58, props: { result } });
        });
      })
      .when(Boolean(pic), (el) => el.child(pic))
      .child(div().flex_none().truncate().max_w(260).font_medium().text_color(t.foreground).child(name))
      .child(div().flex_1().truncate().text_color(t.dim).child(folder(p.cwd)))
      .when(st === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(st === "blocked", el => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(st === "done", el => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(this.hovered, el => el
        .when(p.app === "claude-code" || p.app === "codex", el => el.child(this.forkButton(t, p)))
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane })))
      .when(Boolean(showSideChat || this.picker), el => el.child(this.sideChatButton(t, p)));
  }
}
