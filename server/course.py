"""Loads and validates the course from content/*.toml, and its lessons from content/learn."""
import json
import re
import tomllib

from .config import CONTENT_DIR

SLUG = re.compile(r"^[a-z0-9-]+$")
EXERCISE_KEYS = {
    "id", "title", "prompt", "hints", "setup", "ran", "any_exit", "check",
    "answer", "accept", "replies", "goals", "tools", "solution", "explain", "teach",
}


LEARN_DIR = CONTENT_DIR / "learn"
RECORDINGS = LEARN_DIR / "recordings.json"  # written by tests/lessons.py
LEARN_KEYS = {"title", "commands", "objectives", "text", "setup", "cleanup", "demo", "quiz"}


class CourseError(Exception):
    pass


def load(directory=CONTENT_DIR):
    levels, seen = [], set()
    for path in sorted(directory.glob("*.toml")):
        with open(path, "rb") as fh:
            level = tomllib.load(fh)
        for lesson in level["lessons"]:
            for ex in lesson["exercises"]:
                if "setup" in lesson:  # shared by the whole lesson, runs first
                    ex["setup"] = lesson["setup"] + ex.get("setup", "")
                where = f"{path.name}: {ex.get('id')}"
                if unknown := set(ex) - EXERCISE_KEYS:
                    raise CourseError(f"{where}: unknown keys {sorted(unknown)}")
                if not SLUG.match(ex.get("id", "")) or ex["id"] in seen:
                    raise CourseError(f"{where}: id missing, malformed or reused")
                if not {"ran", "check", "answer", "accept", "goals"} & set(ex):
                    raise CourseError(f"{where}: nothing to check")
                for key in ("title", "teach", "prompt", "solution", "explain"):
                    if not ex.get(key):
                        raise CourseError(f"{where}: missing {key}")
                if "ran" in ex:
                    re.compile(ex["ran"])
                for goal in ex.get("goals", []):
                    if set(goal) != {"text", "check"}:
                        raise CourseError(f"{where}: a goal needs text and check")
                seen.add(ex["id"])
        levels.append(level)
    if not levels:
        raise CourseError(f"no course files in {directory}")
    add_lessons(levels)
    return levels


def add_lessons(levels):
    """Attach the teaching from content/learn to the lessons it belongs to."""
    lessons = {ls["id"]: ls for lv in levels for ls in lv["lessons"]}
    exercises = set(index(levels))
    recordings = json.loads(RECORDINGS.read_text()) if RECORDINGS.exists() else {}
    for path in sorted(LEARN_DIR.glob("*.toml")):
        with open(path, "rb") as fh:
            taught = tomllib.load(fh)
        for lesson_id, learn in taught.items():
            where = f"learn/{path.name}: {lesson_id}"
            if lesson_id not in lessons or "learn" in lessons[lesson_id]:
                raise CourseError(f"{where}: no such lesson, or taught twice")
            if unknown := set(learn) - LEARN_KEYS:
                raise CourseError(f"{where}: unknown keys {sorted(unknown)}")
            for key in ("title", "commands", "objectives", "text", "demo"):
                if not learn.get(key):
                    raise CourseError(f"{where}: missing {key}")
            for goal in learn["objectives"]:
                if set(goal) != {"text", "by"} or not goal["by"] or not set(goal["by"]) <= exercises:
                    raise CourseError(f"{where}: an objective needs text, and by: the exercises that prove it")
            proven = {ex_id for goal in learn["objectives"] for ex_id in goal["by"]}
            if unproven := {ex["id"] for ex in lessons[lesson_id]["exercises"]} - proven:
                raise CourseError(f"{where}: no objective for {sorted(unproven)}")
            for command in learn["commands"]:
                if set(command) != {"use", "does"}:
                    raise CourseError(f"{where}: a command needs use and does")
            for step in learn["demo"]:
                if not {"say", "run"} <= set(step) <= {"say", "run", "note", "fails"}:
                    raise CourseError(f"{where}: a demo step needs say and run")
            for question in learn.get("quiz", []):
                if set(question) != {"ask", "right", "wrong", "why"} or not question["wrong"]:
                    raise CourseError(f"{where}: a question needs ask, right, wrong and why")
            learn["recording"] = recordings.get(lesson_id, [])
            lessons[lesson_id]["learn"] = learn


def recorded(learn):
    """Whether the recording was made from the commands the lesson has now."""
    return [r["run"] for r in learn["recording"]] == [s["run"] for s in learn["demo"]]


def public_learn(learn):
    if not learn:
        return None
    words = len(learn["text"].split()) + sum(len((s["say"] + " " + s.get("note", "")).split()) for s in learn["demo"])
    return {
        "title": learn["title"], "commands": learn["commands"], "objectives": learn["objectives"], "text": learn["text"].strip(), "quiz": learn.get("quiz", []),
        "minutes": max(2, round(words / 170 + len(learn["demo"]) / 12)),
        "demo": [
            {"say": step["say"], "note": step.get("note", ""), "run": step["run"], "prompt": rec["prompt"], "out": rec["out"]}
            for step, rec in zip(learn["demo"], learn["recording"])
        ] if recorded(learn) else [],
    }


def index(levels):
    return {ex["id"]: ex for lv in levels for ls in lv["lessons"] for ex in ls["exercises"]}


def wants_answer(ex):
    return "answer" in ex or "accept" in ex


def public(levels):
    """The course as the browser sees it: no solutions or check scripts."""
    return [
        {
            "id": lv["id"], "title": lv["title"], "summary": lv["summary"],
            "track": lv["track"],
            "lessons": [
                {
                    "id": ls["id"], "title": ls["title"], "intro": ls["intro"].strip(),
                    "optional": ls.get("optional", False), "learn": public_learn(ls.get("learn")),
                    "exercises": [
                        {
                            "id": ex["id"], "title": ex["title"], "prompt": ex["prompt"].strip(),
                            "teach": ex["teach"].strip(),
                            "hints": ex.get("hints", []), "tools": ex.get("tools", []), "answer": wants_answer(ex),
                            "goals": [goal["text"] for goal in ex.get("goals", [])],
                        }
                        for ex in ls["exercises"]
                    ],
                }
                for ls in lv["lessons"]
            ],
        }
        for lv in levels
    ]
