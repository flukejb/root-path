# Writing exercises

Add a block to a file in `content/`. The app loads the course when it starts, so restart it to see the change:

```toml
[[lessons.exercises]]
id = "touch-file"                 # unique, and never changes: progress is stored under it
title = "Make a file"
prompt = "Create `~/a.txt`."
hints = ["`touch ~/a.txt`"]
setup = "rm -f $H/a.txt"          # runs as root first. $H is /home/student
check = "[ -f $H/a.txt ]"         # exit 0 means done. What it echoes is shown on failure
solution = "touch ~/a.txt"
explain = "Shown when it is done."
```

Instead of `check`, or as well as it:

- `ran = 'regex'` needs a matching command that succeeded. `any_exit = true` also accepts failed ones.
- `answer = "command"` compares what you type in the box with each line the command prints.
- `accept = ["a", "b"]` is a fixed list of right answers.
- `tools = ["ls -l FILE"]` lists the commands to reach for, shown under the task.
- `replies = { "wrong answer" = "..." }` answers likely mistakes with something more useful than "no".
- `goals = [{ text = "...", check = "..." }]` is a list of objectives. Each has its own check and ticks off by itself.

List the new exercise under an objective of its lesson too, or the app won't start. Every command it needs must be taught by then. See [Writing lessons](writing-lessons.md).

A lesson can have its own `setup`, which runs before the one of each exercise in it. A level has a `track`, the heading it appears under on the course page. A lesson with `optional = true` is never suggested as the next step.

Then test it on a separate machine, by exercise or level id. With no ids it plays the whole course.

```bash
LAB_CONTAINER=lab-test python3 -m tests.exercises touch-file
podman rm -f lab-test
```
