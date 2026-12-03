// A header observes releases over its terminal; terminal input still goes to
// the terminal. Event coordinates and overlay anchors are window-relative.
import { focused, settings, terminals, terminalRows, openOverlay, closeOverlay } from "herdr";

const width = 82;
const height = 28;

export function sourceFocus(pane, terminal) {
  const here = focused();
  return here?.pane === pane && here.terminal === terminal ? here : null;
}

export function selectionOf(here) {
  return here.selection ?? terminals().find(t => t.address === here.terminal)?.selection;
}

export function rangeKey(range) {
  if (!range) return null;
  const { start, end } = range;
  return [start.row, start.col, end.row, end.col].join(",");
}

function containsText(terminal, { start, end }) {
  if (start.row > end.row || (start.row === end.row && start.col > end.col)) {
    [start, end] = [end, start];
  }
  for (let from = start.row; from <= end.row;) {
    const rows = terminalRows(terminal, from, Math.min(128, end.row - from + 1))?.rows;
    if (!rows?.length) return false;
    for (const { cells } of rows) {
      let col = 0;
      for (const cell of cells) {
        if (from === end.row && col > end.col) break;
        const next = col + (cell.wide ? 2 : 1);
        if ((from !== start.row || next > start.col) && cell.text.trim()) return true;
        col = next;
      }
      from++;
    }
  }
  return false;
}

function belowHeader(point, bounds) {
  return bounds && point.x >= bounds.x && point.x < bounds.x + bounds.width
    && point.y >= bounds.y + bounds.height;
}

export function anchor(start, end, bounds, zoom) {
  const upper = start.y < end.y ? start : end;
  const center = Math.abs(start.y - end.y) < 8 * zoom ? (start.x + end.x) / 2 : upper.x;
  const x = Math.min(center - width * zoom / 2, bounds.x + bounds.width - width * zoom);
  const above = upper.y - (height + 9) * zoom;
  return { x: Math.max(bounds.x, x), y: above >= 0 ? above : upper.y + 12 * zoom };
}

export class SelectionGesture {
  press(event, pane, cx) {
    this.cancel();
    if (event.button !== "left" || !belowHeader(event.position, event.bounds)) return;
    // Down-out is a capture handler: a click may be about to focus this pane.
    if (focused()?.tab !== pane.tab) return;
    this.drag = { start: event.position, count: event.click_count };
    if (pane.app === "claude-code" && sourceFocus(pane.pane, pane.terminal)) {
      this.drag.clipboard = cx.read_from_clipboard();
    }
  }

  move(event, pane, cx) {
    if (event.pressed_button !== "left") return;
    if (!this.drag) {
      // A terminal may capture the initial press. The passive move still
      // gives us the start of its drag before copy-on-select runs.
      if (!belowHeader(event.position, event.bounds) || !sourceFocus(pane.pane, pane.terminal)) return;
      this.cancel();
      this.drag = { start: event.position, count: 1 };
    }
    if (!("clipboard" in this.drag) && pane.app === "claude-code" && sourceFocus(pane.pane, pane.terminal)) {
      this.drag.clipboard = cx.read_from_clipboard();
    }
    this.drag.moved = true;
  }

  release(event, pane, cx) {
    const drag = this.drag;
    this.drag = null;
    if (!drag || (!drag.moved && drag.count < 2) || !belowHeader(event.position, event.bounds)) return;
    if (!sourceFocus(pane.pane, pane.terminal)) return;
    const at = anchor(drag.start, event.position, event.bounds, settings().zoom || 1);
    // Native selections settle on release. Claude's copy-on-select can arrive
    // a little later via OSC 52. Reading it here leaves the highlight intact.
    this.pending = cx.spawn(async task => {
      for (let i = 0; i < 6; i++) {
        await task.sleep(i ? 60 : 16);
        const here = sourceFocus(pane.pane, pane.terminal);
        if (!here) return;
        const selection = selectionOf(here);
        if (selection && !containsText(pane.terminal, selection)) return;
        const range = rangeKey(selection);
        if (!range) {
          if (!("clipboard" in drag)) continue;
          const copied = task.read_from_clipboard();
          if (!copied?.trim() || copied === drag.clipboard) continue;
        }
        if (this.overlay) closeOverlay(this.overlay);
        this.overlay = openOverlay({ mod: "side-chat-pane", kind: "window", frame: "none",
          width, height, at, props: { actionPane: pane.pane, terminal: pane.terminal, range } });
        return;
      }
    });
  }

  cancel() {
    this.pending?.cancel();
    this.pending = null;
    this.drag = null;
  }

  close() {
    this.cancel();
    if (this.overlay) closeOverlay(this.overlay);
  }
}
