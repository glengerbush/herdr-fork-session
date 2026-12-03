"""Run on macOS with a saved fullscreen Claude conversation focused in Herdr.

A disposable tab resumes the conversation and attaches a test PTY. Mouse reports
go to Claude, so this exercises a different path from Herdr's terminal.select.
"""

import fcntl
import json
import os
from pathlib import Path
import pty
import signal
import struct
import subprocess
import termios
import time


def api(*args):
    return json.loads(subprocess.check_output(args))


def wait_for(read, message):
    deadline = time.monotonic() + 12
    while time.monotonic() < deadline:
        result = read()
        if result:
            return result
        time.sleep(0.1)
    raise AssertionError(message)


def screen(terminal):
    return api("hc", "read", terminal, "--json")["text"]


def terminals(tab_id):
    for space in api("herdr-app", "ls")["spaces"]:
        for tab in space["tabs"]:
            if tab["id"] == tab_id:
                return [pane["terminal"] for pane in tab["terminals"]]
    raise AssertionError("Test tab disappeared")


def drag(terminal, marker):
    info = api("hc", "get", terminal, "--json")
    pid, fd = pty.fork()
    if pid == 0:
        size = struct.pack("HHHH", info["rows"], info["cols"], 0, 0)
        fcntl.ioctl(0, termios.TIOCSWINSZ, size)
        os.execlp("hc", "hc", "attach", terminal)
    try:
        time.sleep(0.6)
        lines = screen(terminal).splitlines()
        row = next(i for i, line in enumerate(lines) if marker in line)
        start = lines[row].index(marker) + 1
        end = start + len(marker) - 1
        # SGR mouse press, drag and release. Coordinates are one-based.
        for button, col, event in [(0, start, "M"), (32, end, "M"), (0, end, "m")]:
            os.write(fd, f"\x1b[<{button};{col};{row+1}{event}".encode())
            time.sleep(0.08)
    finally:
        os.kill(pid, signal.SIGTERM)
        os.close(fd)
        os.waitpid(pid, 0)


def main():
    source = api("hc", "get", api("herdr-app", "status")["agent"], "--json")
    assert source["status"]["app"] == "claude-code", "Focus a saved Claude session first"
    fg = source["foreground"]
    record = Path.home() / ".claude/sessions" / f"{fg['pid']}.json"
    session = json.loads(record.read_text())["sessionId"]
    marker = "HERDRSELECTIONTEST"
    argv = ["claude", "--resume", session, "--prefill", marker]
    test = api("herdr-app", "do", "tab.new", "--folder", fg["cwd"], "--argv", json.dumps(argv))
    terminal, tab = test["terminal"], test["tab"]
    previous = subprocess.check_output(["pbpaste"])
    unrelated = b"Unrelated clipboard text"
    try:
        wait_for(lambda: marker in screen(terminal), "Source draft did not appear")
        subprocess.run(["pbcopy"], input=unrelated, check=True)
        api("herdr-app", "do", "mod.open:fork-session")
        time.sleep(1.7)
        assert terminals(tab) == [terminal], "Forked without a selection"
        assert subprocess.check_output(["pbpaste"]) == unrelated

        drag(terminal, marker)
        # Only an explicit copy from the agent can return the marker now.
        time.sleep(0.3)
        subprocess.run(["pbcopy"], input=unrelated, check=True)
        api("herdr-app", "do", "mod.open:fork-session")
        child = wait_for(lambda: next((t for t in terminals(tab) if t != terminal), None),
                         "Shortcut rejected Claude's selection")
        wait_for(lambda: any(line.lstrip("❯  ").startswith("> " + marker)
                             for line in screen(child).splitlines()), "Missing quoted highlight")
        assert api("hc", "get", child, "--json")["turn"] == 0
    finally:
        api("herdr-app", "do", "tab.close", json.dumps({"id": tab, "confirmed": True}))
        subprocess.run(["pbcopy"], input=previous, check=True)


if __name__ == "__main__":
    main()
