# Fork Session for Herdr

Drag over a passage in a Claude Code or Codex terminal and release. Click
**Side chat** above the highlight, or press **⌘⇧S**. A fork opens immediately to
the right with the saved conversation history. The excerpt is quoted in its
editable input. Type your question below it and press Enter to send.

The shortcut loads the mod in any layout with a terminal pane. The personal
`side-chat-pane` header keeps Main’s branch, status, zoom and split controls
and shows the floating button after a selection. Click elsewhere to dismiss it.

In fullscreen Claude Code, ordinary mouse drags belong to Claude. The shortcut
asks Claude to copy the current highlight. The floating button appears when
Claude copies new text on selection and stays available for six seconds. If
auto-copy is disabled or you highlight the same clipboard text again, use
the shortcut or Shift-drag. Shift-drag selects through Herdr in either agent. Both paths use the system clipboard.
If the new pane needs a trust or sign-in step, or you switch focus before it
is ready, a notification tells you when the quote is on the clipboard for
manual paste. When Codex's terminal title cannot identify a unique session,
choose the source conversation from the list in the pane header.

In layouts using the original `fork-session` header, you can also click the branch icon or right-click the header to copy a fork command:

```sh
cd '/path/to/project' && claude --resume <session-id> --fork-session
cd '/path/to/project' && codex fork <thread-id>
```

![Fork Session](preview.png)

## Install

Ask your agent:

> Add the Herdr mod at https://github.com/glengerbush/herdr-fork-session

1. Copy all three folders in `mods/` into `~/.config/herdr-app/mods/`.
2. Duplicate the current Main layout with
   `herdr-app do layout.clone --name main --as main-side-chat`. In
   `layouts/main-side-chat.json`, change the active tab's
   `pane.header.content.mod` from `sheet-pane` to `side-chat-pane`.
   The duplicate retains your layout options and becomes active immediately.
3. Add `"cmd-shift-s": "mod.open:fork-session"` to the existing `terminal`
   section in `~/.config/herdr-app/keys.json`.
4. Run `herdr-app check ~/.config/herdr-app/mods/side-chat-pane` and
   `herdr-app check ~/.config/herdr-app/mods/fork-session`.

## Notes

Claude Code sessions are matched exactly. Codex sessions are a best guess from
the folder and the terminal title, so check the ID in the toast before running
a Codex command.

It works on macOS and Linux, using `pbcopy`, `wl-copy`, `xclip` or `xsel`, and
in spaces on remote machines.

`fork-session` is based on the `pane` header that ships with Herdr 0.1.12, so it
won't pick up later Herdr changes to that header.

## License

Apache-2.0, like Herdr. `mods/fork-session` is a modified copy of Herdr's `pane`
mod.
