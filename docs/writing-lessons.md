# Writing lessons

Each topic starts with a lesson: objectives, an explanation, a recorded terminal demo, the commands and a few questions. Lessons are in `content/learn/`, one file per level. A lesson's table is named after the topic's id in `content/`:

```toml
[redirection]
title = "Pipes and redirection"
objectives = [
  { text = "Save output to a file", by = ["save-output"] },   # ticks off when these exercises are done
]
commands = [
  { use = "COMMAND > FILE", does = "writes the output to a file, replacing it" },
]
text = """
The explanation, in Markdown.
"""
setup = "echo hello > $H/demo.txt"   # optional, runs as root before the demo and before "Type along"
cleanup = "rm -f $H/demo.txt"        # optional, runs when you open the next thing
demo = [
  { say = "What the step shows.", run = "cat demo.txt", note = "What to look for in the output." },
]
quiz = [
  { ask = "...", right = "...", wrong = ["...", "..."], why = "..." },
]
```

- Every exercise must be listed under an objective of its lesson. The app doesn't start otherwise.
- Every command and option that an exercise needs must be taught in a lesson before it. The command guide is built from the same `commands` lists.
- Add `fails = true` to a demo step that is meant to fail.
- If you change the order of the course, raise `ORDER` in `server/store.py`. The course then opens at the first unfinished step, and finished exercises stay finished.

## Teaching on the exercise page

Each exercise in `content/` also needs a `teach` text. It is shown above the task and explains what to know before you do it: the idea, an example with its output, and a paragraph that starts with `**At work:**`. Use another example than the one in the task, so that it doesn't give the answer away, and check the output on the practice machine.

## Test

This checks that everything is taught before it is needed. It needs no practice machine:

```bash
python3 -m tests.coverage
```

The demos show real output, saved in `content/learn/recordings.json`. Record a lesson again after you change its demo or setup, then play them all:

```bash
LAB_CONTAINER=lab-test python3 -m tests.lessons --record redirection
LAB_CONTAINER=lab-test python3 -m tests.lessons
podman rm -f lab-test
```
