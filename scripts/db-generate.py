#!/usr/bin/env python3
"""Run `pnpm db:generate` in server/ without a human at the terminal.

drizzle-kit asks "create or rename column?" and needs a TTY. This runs it under a pty and
answers every question with Enter, which is the first option: create. It never renames, so
do a real rename by hand. Generates files only; it does not touch a database.
"""
import os
import pty
import re
import select
import sys
import time

TIMEOUT = 120
server = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "server")

pid, fd = pty.fork()
if pid == 0:
    os.chdir(server)
    os.execvp("pnpm", ["pnpm", "-s", "db:generate", *sys.argv[1:]])

out = b""
answered = 0
start = time.time()
while True:
    if time.time() - start > TIMEOUT:
        os.kill(pid, 9)
        os.waitpid(pid, 0)
        sys.exit("db:generate timed out")
    ready, _, _ = select.select([fd], [], [], 1)
    if ready:
        try:
            chunk = os.read(fd, 65536)
        except OSError:
            break
        if not chunk:
            break
        out += chunk
    elif out[answered:].find("❯".encode()) >= 0:
        # Quiet for a second with a selection on screen: a question is waiting.
        answered = len(out)
        os.write(fd, b"\r")

_, status = os.waitpid(pid, 0)
text = re.sub(r"\x1b\[[0-9;?]*[A-Za-z]", "", out.decode("utf-8", "replace"))
lines = [line.rstrip() for line in text.splitlines() if line.strip()]
print("\n".join(lines[-12:]))
sys.exit(os.waitstatus_to_exitcode(status))
