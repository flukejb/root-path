# RootPath

Learn Linux in the browser, with the task on the left and a real shell on the right. 13 levels, 42 lessons and 123 exercises, from the prompt and first files to kernel settings, firewalls and broken servers to repair. Each lesson teaches the commands before its exercises need them.

## Quick start

Needs Ubuntu 24.04 or newer.

```bash
sudo apt install podman python3-aiohttp
./run
```

Open <http://localhost:4600>. The first start builds the practice machine, which takes a few minutes and needs internet. After that it works offline.

To use it from another computer, run it in the background or change its settings, see [Running RootPath](docs/running.md). For AWS, there is a [Terraform module](deploy/aws/README.md).

## How it works

What happens during one exercise:

![Sequence of one exercise between the browser, the web server and the practice machine, repeating until the check passes](docs/exercise-flow.svg)

- The practice machine is one long-lived container. The setup script puts it in the starting state for each exercise.
- A shell hook marks the end of every command with a terminal escape code. The page reacts to it by asking for a check, so nothing polls.
- A check looks at the state of the machine, the commands you ran, or the answer you typed.

| Path | What it is |
|------|------------|
| `content/` | The exercises in TOML, one file per level. The lessons are in `content/learn/` |
| `server/` | Python and aiohttp: the page, API, terminal, checks and progress |
| `web/` | Plain JavaScript, no build step |
| `lab/` | The practice machine: an Ubuntu container with systemd |
| `deploy/` | Background service, SSH tunnel and AWS module |
| `tests/` | Plays every exercise and lesson demo, and checks that commands are taught before they are needed |

## Security

**The web server has no login, and whoever can open the page gets a shell in the container.** It listens on `127.0.0.1` only. Put a login in front before you expose it.

The container is rootless and has no network connection. The network in the exercises is simulated inside it.

## Contributing

[Writing lessons](docs/writing-lessons.md) and [Writing exercises](docs/writing-exercises.md) cover the formats and how to test. To play every exercise on a separate practice machine:

```bash
LAB_CONTAINER=lab-test python3 -m tests.exercises
podman rm -f lab-test
```

## Licence

[MIT](LICENSE). xterm.js (MIT), Figtree and IBM Plex Mono (OFL) are bundled, with their licences beside them.
