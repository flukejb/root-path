"""Checks that everything an exercise needs is taught before it.

Reads the commands and options in each exercise's solution, tools and hints, and
looks for them in the lessons up to and including the exercise's own: in their
command list, demo and text. Needs no practice machine. Usage:

    python3 -m tests.coverage
"""
import re
import sys

from server import course

SPAN = re.compile(r"`([^`]+)`")
HEREDOC = re.compile(r"<<-?\s*'?(\w+)'?.*?\n.*?\n\1\b", re.S)
QUOTED = re.compile(r"'[^']*'|\"(?:[^\"\\]|\\.)*\"")
WORDS = {"for", "do", "done", "if", "then", "else", "elif", "fi", "while", "in", "time", "wait", "true", "sleep", "exit", "echo", "printf",
         "command", "redirect"}  # a placeholder, and part of a firewall rule
WHOLE = {"find", "openssl", "nft", "ip", "systemd-run"}  # their options are words, not letters
# Options that only make a solution run without a person, or that a hint explains on the spot.
EXTRA = {
    ("systemctl", "--no-pager"), ("journalctl", "--no-pager"), ("apt", "-y"), ("vi", "-es"), ("vi", "-c"),
    ("ssh", "-o"), ("tcpdump", "-Z"), ("ps", "-e"), ("sudo", "-i"),
    ("ls", "-S"), ("ls", "-h"), ("ls", "-r"),  # looking these up in `ls --help` is the exercise
}


def commands(code):
    """Yield (command, options) for each command in a piece of shell."""
    code = HEREDOC.sub("", code)
    for inner in re.findall(r"\$\(([^()]*)\)", code):
        yield from commands(inner)
    inner_scripts = [m.group(0)[1:-1] for m in re.finditer(r"(?<=-c )'[^']*'", code)]
    for inner in inner_scripts:
        yield from commands(inner)
    code = QUOTED.sub(" Q ", re.sub(r"\$\([^()]*\)", " Q ", code))
    for part in re.split(r"\|\||&&|\||;|\n|&(?!\d)|(?<=\s)do\s|(?<=\s)then\s", code):
        words = [w for w in re.sub(r"\d?>>?(&\d|\s*\S+)?|<\s*\S+", " ", part).split() if w]
        while words and (words[0] in {"sudo", "outside", "nohup", "do", "then", "else", "!"} or re.match(r"^\w+=", words[0])):
            first = words.pop(0)
            if first == "sudo" and words[:1] == ["-u"]:
                words = words[2:]
        if words and words[0] == "nice":
            yield "nice", {w for w in words[1:2] if w.startswith("-")}
            words = words[3:]
        if not words or not re.match(r"^[a-z][a-z0-9_.-]*$", words[0]) or words[0] in WORDS:
            continue
        name, options = words[0], set()
        for word in words[1:]:
            if word == "--":
                break
            if re.match(r"^-\w{2,}", word) and name not in WHOLE and not re.search(r"\d", word):
                options |= {f"-{letter}" for letter in word[1:].split("=")[0].split(".")[0]}
            elif re.match(r"^-\w", word) and name not in WHOLE:
                options.add(word[:2] if not word[1:].isdigit() else "-9" if name in {"kill", "pkill"} else "-n")
            elif re.match(r"^(--?[a-zA-Z]|\+L)", word):
                options.add(word.split("=")[0])
        yield name, options


def taught(learn):
    pieces = [c["use"] for c in learn["commands"]] + [s["run"] for s in learn["demo"]] + SPAN.findall(learn["text"])
    found, loose = {}, set()
    for piece in pieces:
        if piece.startswith("-"):
            loose |= {piece.split()[0], piece[:2]}
        for name, options in commands(piece):
            found.setdefault(name, set()).update(options)
    return {name: options | loose for name, options in found.items()}


def main():
    known, problems, count = {}, [], 0
    for level in course.load():
        for lesson in level["lessons"]:
            if "learn" not in lesson:
                problems.append(f"{lesson['id']}: has no lesson")
                continue
            for name, options in taught(lesson["learn"]).items():
                known.setdefault(name, set()).update(options)
            for ex in lesson["exercises"]:
                count += 1
                for source, pieces in {
                    "solution": [ex["solution"]], "tools": ex.get("tools", []),
                    "hints": [s for hint in ex.get("hints", []) for s in SPAN.findall(hint) if " " in s],
                }.items():
                    for name, options in (found for piece in pieces for found in commands(piece)):
                        missing = {o for o in options - known.get(name, set()) if (name, o) not in EXTRA and o != "--help"}
                        if name not in known:
                            problems.append(f"{level['id']}/{ex['id']}: `{name}` in its {source} isn't taught yet")
                        elif missing:
                            problems.append(f"{level['id']}/{ex['id']}: `{name} {' '.join(sorted(missing))}` in its {source} isn't taught yet")
    print("\n".join(dict.fromkeys(problems)))
    print(f"{count} exercises checked, {len(dict.fromkeys(problems))} gaps")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
