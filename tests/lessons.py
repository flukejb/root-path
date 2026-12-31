"""Plays the demo of every lesson on a real practice machine.

It fails when a command does something else than the lesson says: an error where
none is expected, or the other way round. With --record it also saves what the
terminal showed, which is what the page plays back. Usage:

    LAB_CONTAINER=lab-test python3 -m tests.lessons [--record] [LESSON or level id ...]
"""
import asyncio
import fcntl
import json
import re
import sys

from server import checker, course
from server.lab import Lab, LabError

COLS, ROWS = 92, 40
MARK = re.compile(rb"\x1b\]7777;[^\x07]*\x07")
NOISE = re.compile(r"\x1b\[\?2004[hl]\r?")
QUIET = " export SYSTEMD_PAGERSECURE=0 SYSTEMD_PAGER=cat PAGER=cat MANPAGER=cat SYSTEMD_COLORS=16 SYSTEMD_URLIFY=0 MANWIDTH=88; cd; clear\n"
# sudo drops those settings otherwise, and a pager would wait for a key.
KEEP = "echo 'Defaults env_keep += \"SYSTEMD_PAGER PAGER SYSTEMD_COLORS SYSTEMD_URLIFY SYSTEMD_PAGERSECURE\"' > /etc/sudoers.d/record\n"


async def finished(term, count):
    for _ in range(300):
        await asyncio.sleep(0.05)
        if len(MARK.findall(term.buffer)) > count and term.buffer.rstrip().endswith((b"$", b"#")):
            return
    raise LabError(f"stuck: {bytes(term.buffer[-300:])!r}")


async def play(lab, learn):
    """Return the recording, and what went wrong."""
    if lab.terminal:
        lab.terminal.close()
    noise = await checker.prepare(lab, {"setup": KEEP + learn.get("setup", "")})
    problems = [f"setup complains: {noise.strip()}"] if noise else []
    term = lab.get_terminal(COLS, ROWS)
    await finished(term, 0)
    term.write(QUIET.encode())
    await finished(term, 1)
    await asyncio.sleep(0.1)
    recording = []
    prompt = NOISE.sub("", MARK.split(term.buffer)[-1].decode())
    for step in learn["demo"]:
        start, count = len(term.buffer), len(MARK.findall(term.buffer))
        term.write(step["run"].encode() + b"\n")
        await finished(term, count)
        await asyncio.sleep(0.1)
        shown = bytes(term.buffer[start:])
        output, after = MARK.split(shown)[0], MARK.split(shown)[-1]
        # The first part is the echo of the typed command. Long ones wrap, so match loosely.
        text = output.decode(errors="replace")
        text = NOISE.sub("", text[text.find("\n") + 1:] if "\n" in text else "")
        _, code, _ = await lab.script("tail -n 1 /var/lib/lab/history | cut -f1")
        if (code.strip() != "0") != step.get("fails", False):
            problems.append(f"`{step['run']}` ended with {code.strip()}: {text[-300:]}")
        recording.append({"run": step["run"], "prompt": prompt, "out": text})
        prompt = NOISE.sub("", after.decode(errors="replace"))
    if learn.get("cleanup"):
        await lab.script(learn["cleanup"])
    return recording, problems


def save(fresh):
    """Merge into the file, so several runs with their own machines can record at once."""
    with open(course.RECORDINGS, "a+") as fh:
        fcntl.flock(fh, fcntl.LOCK_EX)
        fh.seek(0)
        saved = json.loads(fh.read() or "{}") | fresh
        fh.truncate(0)
        fh.write(json.dumps(dict(sorted(saved.items())), indent=1, ensure_ascii=False) + "\n")


async def main(wanted, record):
    lab = Lab()
    await lab.ensure()
    fresh, failures, count = {}, 0, 0
    for level in course.load():
        for lesson in level["lessons"]:
            if "learn" not in lesson:
                continue
            if wanted and not wanted & {lesson["id"], level["id"]}:
                continue
            count += 1
            try:
                recording, problems = await play(lab, lesson["learn"])
            except LabError as err:
                recording, problems = [], [str(err)]
            if record:
                fresh[lesson["id"]] = recording
            elif not course.recorded(lesson["learn"]):
                problems.append("the commands changed since the recording. Run with --record.")
            if problems:
                failures += 1
                print(f"FAIL {lesson['id']}: " + "\n  ".join(problems), flush=True)
            if "-v" in sys.argv:
                print("\n".join(f"$ {r['run']}\n{r['out']}" for r in recording), flush=True)
    if record:
        save(fresh)
    print(f"{count - failures} of {count} lessons play as written")
    lab.terminal and lab.terminal.close()
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main({a for a in sys.argv[1:] if not a.startswith("-")}, "--record" in sys.argv)))
