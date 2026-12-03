// Herdr's CLI acknowledges the split with its actual pane and terminal IDs.
// Use the desktop CLI locally even when the source pane is on another machine.
import { exec, focused, hc, notify, run } from "herdr";

export function quoteSelection(text) {
  return text.replace(/\r\n?/g, "\n").split("\n").map(line => "> " + line).join("\n") + "\n\n";
}

export async function selectedText(source, cx) {
  const before = focused();
  if (before?.pane !== source.pane || before.terminal !== source.terminal || !before.selection) {
    throw new Error("Highlight text in the focused agent pane first.");
  }
  // Copy can be a no-op on blank cells. Never treat an old clipboard as the selection.
  const previous = cx.read_from_clipboard();
  cx.write_to_clipboard("");
  run("terminal.copy");
  // Let the desktop process the copy before reading its clipboard.
  await cx.sleep(40);
  const text = cx.read_from_clipboard();
  if (!text && previous) cx.write_to_clipboard(previous);
  const after = focused();
  if (after?.terminal !== source.terminal ||
      JSON.stringify(after.selection) !== JSON.stringify(before.selection)) {
    throw new Error("The selection changed. Highlight the passage and try again.");
  }
  if (!text?.trim()) throw new Error("The selected passage is empty.");
  return text;
}

function hasComposer(screen, app) {
  const footer = screen.trimEnd().split("\n").slice(-12).join("\n");
  if (app === "claude-code") {
    // An empty Claude input lives between two horizontal rules.
    return /^─{3,}[^\n]*\n❯[^\S\n]*\n─{3,}/m.test(footer);
  }
  // Trust and read-only screens also use › for choices, but have no
  // composer footer. Narrow splits can crop the shortcuts hint.
  return /^\s*›[^\n]*$/m.test(footer) && /(?:\? for shortcuts|← for agents)[^\n]*$/.test(footer);
}

async function fillDraft(target, app, draft, cx) {
  const until = Date.now() + 20000;
  let lastReady = false;
  while (Date.now() < until) {
    const result = await hc(["read", target.terminal, "--json"]);
    const ready = result.code === 0 && hasComposer(JSON.parse(result.stdout).text, app);
    if (ready && lastReady) {
      const here = focused();
      if (here?.pane === target.pane && here.terminal === target.terminal) {
        cx.write_to_clipboard(draft);
        // Native clipboard writes and the terminal paste run on separate event turns.
        await cx.sleep(40);
        if (focused()?.terminal === target.terminal && cx.read_from_clipboard() === draft) {
          run("terminal.paste");
          return;
        }
      }
    }
    lastReady = ready;
    await cx.sleep(180);
  }
  cx.write_to_clipboard(draft);
  notify({ title: "Quote ready to paste", body: "Paste in the new side chat when its prompt is ready." });
}

export async function launchSideChat(source, session, draft, cx) {
  const argv = session.app === "claude-code"
    ? ["claude", "--resume", session.id, "--fork-session"]
    : ["codex", "fork", session.id];
  const split = await exec("herdr-app", ["do", "pane.split", JSON.stringify({
    pane: source.pane, direction: "right", argv,
  })]);
  if (split.code !== 0) throw new Error(split.stderr.trim() || "Herdr could not split the pane.");
  await fillDraft(JSON.parse(split.stdout), session.app, draft, cx);
}
