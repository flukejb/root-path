# Running RootPath

## From another computer

The app listens on `127.0.0.1` only, so reach it through SSH. This opens a session on the server and forwards the port:

```bash
ssh -L 4600:localhost:4600 YOUR-SERVER
```

Start `./run` there, in the repo folder. Then open <http://localhost:4600> on your own computer.

## In the background

This replaces the two terminal windows. Stop `./run` and any open tunnel first (Ctrl+C in each).

On the Linux machine, in the repo folder. RootPath then runs as a systemd user service and starts at boot:

```bash
deploy/service install
```

On a Mac, in its own copy of the repo, with the name you use after `ssh`. A login item then keeps the tunnel open, and reconnects after sleep:

```bash
deploy/mac-tunnel install YOUR-SERVER
```

Both also take `status` and `uninstall`. After a `git pull`, run `deploy/service install` again to restart the app.

## Stopping

Stop `./run` with Ctrl+C. The practice machine keeps running. To stop that too:

```bash
podman stop rootpath
```

## Progress and reset

Finished exercises, answers in progress, hints used, notes and where you left off save automatically to one file, `~/.local/share/rootpath/progress.db`.

**Reset machine** on the page throws the practice machine away and starts a new one. Progress is kept.

## Settings

Environment variables:

| Variable | Default | Meaning |
|----------|---------|---------|
| `LAB_PORT` | `4600` | Web port |
| `LAB_MEMORY` | `1g` | Memory limit for the practice machine. `0` turns it off |
| `LAB_DATA_DIR` | `~/.local/share/rootpath` | Where progress is kept |
| `LAB_BEHIND_PROXY` | off | `1` accepts any host name over HTTPS. Only for use behind a proxy that has its own login, such as [deploy/aws](../deploy/aws/README.md) |
| `APP_NAME` | `RootPath` | Name shown on the page |

## Isolation

- The practice machine is a rootless Podman container. Root inside it is an ordinary user outside it. The app refuses to run as root.
- It starts with `--network none`, so it can't reach your LAN or the services on the host.
