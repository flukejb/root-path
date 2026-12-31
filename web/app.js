import { Terminal } from "./vendor/xterm.mjs";
import { FitAddon } from "./vendor/addon-fit.mjs";

const $ = (id) => document.getElementById(id);

/** Build an element. Strings become text, so nothing here can inject markup. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key === "class") node.className = value;
    else if (key in node && key !== "style") node[key] = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

/** The small part of Markdown the course uses. */
function inline(text) {
  const out = [];
  const token = /`([^`]+)`|\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*/g;
  let last = 0;
  for (const m of text.matchAll(token)) {
    out.push(text.slice(last, m.index));
    if (m[1] !== undefined) out.push(el("code", { class: m[1].length < 24 && "short" }, m[1]));
    else if (m[2] !== undefined) out.push(el("strong", {}, ...inline(m[2])));
    else out.push(el("em", {}, m[3]));
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}
function markdown(text) {
  const out = [];
  text.split(/```\w*\n?/).forEach((part, i) => {
    if (i % 2) return out.push(el("pre", {}, el("code", {}, part.replace(/\n$/, ""))));
    for (const block of part.split(/\n\s*\n/)) {
      const lines = block.trim().split("\n");
      if (!lines[0]) continue;
      if (lines.every((l) => l.startsWith("- "))) out.push(el("ul", {}, lines.map((l) => el("li", {}, inline(l.slice(2))))));
      else if (lines.every((l) => /^\d+\. /.test(l))) out.push(el("ol", {}, lines.map((l) => el("li", {}, inline(l.replace(/^\d+\. /, ""))))));
      else out.push(el("p", {}, inline(lines.join(" "))));
    }
  });
  return out;
}

async function api(path, body) {
  const res = await fetch(`/api/${path}`, body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { error: text }; }
  if (!res.ok) throw new Error(data.error || `The server answered ${res.status}.`);
  return data;
}

function ask(title, text, yes) {
  const box = $("ask");
  box.querySelector("h2").textContent = title;
  box.querySelector("p").textContent = text;
  box.querySelector(".primary").textContent = yes;
  box.returnValue = "no";
  box.showModal();
  return new Promise((done) => box.addEventListener("close", () => done(box.returnValue === "yes"), { once: true }));
}

/* ---- Course and progress ---- */

let course, order, progress;
let current = null; // the exercise on screen

const record = (id) => (progress.exercises[id] ??= { completed_at: null, hints: 0, draft: "" });
const isDone = (ex) => Boolean(progress.exercises[ex.id]?.completed_at);
const doneIn = (list) => list.filter(isDone).length;

async function loadCourse() {
  course = await api("course");
  progress = course.progress;
  order = [];
  course.levels.forEach((level, n) => {
    level.n = n + 1;
    level.all = [];
    level.lessons.forEach((lesson) => lesson.exercises.forEach((ex) => {
      Object.assign(ex, { level, lesson });
      level.all.push(ex);
      order.push(ex);
    }));
  });
}

/** Where "Continue" goes: the next unfinished exercise from the last one opened. Optional lessons are never suggested. */
function nextUp() {
  let last = order.find((ex) => ex.id === progress.position);
  if (last?.lesson.optional) last = last.level.all[0];
  const at = Math.max(0, order.indexOf(last));
  const open = (ex) => !isDone(ex) && !ex.lesson.optional;
  return order.slice(at).find(open) || order.find(open) || null;
}
/** The exercise after this one, skipping optional lessons unless you are in one. */
function after(ex) {
  return order.slice(order.indexOf(ex) + 1).find((e) => !e.lesson.optional || e.lesson === ex.lesson) || null;
}
const before = (ex) => order.slice(0, order.indexOf(ex)).findLast((e) => !e.lesson.optional || e.lesson === ex.lesson) || null;

const percent = (list) => Math.round((100 * doneIn(list)) / list.length);
const meter = (list) => el("div", { class: "meter", "aria-hidden": "true" }, el("i", { style: `width:${percent(list)}%` }));

function drawTotal() {
  $("total").replaceChildren(el("span", {}, `${doneIn(order)} of ${order.length} done`), meter(order));
}

/* ---- Course page ---- */

const kind = (ex) => (ex.goals.length ? `${ex.goals.length} objectives` : ex.answer ? "Question" : "Task");

function exerciseLink(ex, mark) {
  return el("a", { href: `#/x/${ex.id}`, class: isDone(ex) && "done", "aria-current": mark === "here" && "page",
    "aria-label": `${ex.title}${isDone(ex) ? ", done" : ""}` },
  el("span", { class: "tick", "aria-hidden": "true" }), el("span", { class: "name" }, ex.title),
  mark === "next" && el("span", { class: "tag" }, "Up next"), mark !== "here" && el("span", { class: "kind" }, kind(ex)));
}

function drawMap() {
  const next = nextUp();
  const done = doneIn(order);
  const tracks = [...new Set(course.levels.map((l) => l.track))].map((title, i) => {
    const levels = course.levels.filter((l) => l.track === title);
    return { title, levels, id: `track-${i + 1}`, all: levels.flatMap((l) => l.all) };
  });
  const finished = course.levels.filter((l) => l.all.every((ex) => isDone(ex) || ex.lesson.optional)).length;

  const levelCard = (level) => el("details", { class: "level", open: next?.level === level },
    el("summary", {},
      el("span", { class: "num" }, String(level.n)),
      el("div", { class: "about" }, el("h3", {}, level.title), el("p", {}, level.summary)),
      el("div", { class: "count" }, el("span", {}, `${doneIn(level.all)} of ${level.all.length}`), meter(level.all))),
    el("div", { class: "lessons" }, level.lessons.map((lesson) => el("section", {},
      el("h4", {}, lesson.title, lesson.optional && el("span", { class: "tag" }, "Optional")),
      el("ul", {}, lesson.exercises.map((ex) => el("li", {}, exerciseLink(ex, ex === next && "next"))))))));

  $("map").replaceChildren(
    el("div", { class: "hero" }, el("div", { class: "wrap" },
      el("div", { class: "pitch" },
        el("h1", {}, course.tagline),
        el("p", {}, "Real tasks on a real machine. It's disposable, so you can't break anything that matters."),
        el("dl", {},
          el("div", {}, el("dt", {}, "Exercises done"), el("dd", {}, String(done), el("small", {}, ` of ${order.length}`))),
          el("div", {}, el("dt", {}, "Levels finished"), el("dd", {}, String(finished), el("small", {}, ` of ${course.levels.length}`)))),
        meter(order)),
      next ? el("section", { class: "resume", "aria-label": "Up next" },
        el("p", { class: "where" }, `Level ${next.level.n}: ${next.level.title}`),
        el("h2", {}, next.title),
        el("div", { class: "taste" }, markdown(next.prompt)),
        el("a", { class: "primary", href: `#/x/${next.id}` }, done || progress.position ? "Resume" : "Start the course"),
        el("span", { class: "kind" }, kind(next)))
        : el("section", { class: "resume" }, el("h2", {}, "You have finished every exercise."), el("p", {}, "Open any of them again to practise.")))),
    el("div", { class: "wrap body" },
      el("div", { class: "course" }, tracks.map((track) => el("section", { id: track.id, class: "track" },
        el("h2", {}, track.title), track.levels.map(levelCard)))),
      el("aside", {},
        el("h2", {}, "Your progress"),
        el("ul", {}, tracks.map((track) => el("li", {},
          el("button", { onclick: () => $(track.id).scrollIntoView({ behavior: calm() ? "auto" : "smooth" }) },
            el("span", {}, track.title), el("span", { class: "pct" }, `${percent(track.all)}%`), meter(track.all))))),
        el("p", {}, "Everything saves by itself: finished exercises, answers and notes."),
        (done > 0 || progress.position) && el("button", { class: "link", onclick: clearProgress }, "Clear all progress"))));
}
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---- Outline beside an exercise ---- */

function drawOutline() {
  const { level } = current.ex;
  const at = course.levels.indexOf(level);
  const jump = (other, label) => other && el("a", { class: "jump", href: `#/x/${(other.all.find((ex) => !isDone(ex) && !ex.lesson.optional) || other.all[0]).id}` },
    el("small", {}, label), other.title);
  $("outline").replaceChildren(
    el("div", { class: "outline-head" }, el("p", {}, `Level ${level.n} of ${course.levels.length}`), el("h2", {}, level.title),
      meter(level.all), el("small", {}, `${doneIn(level.all)} of ${level.all.length} done`)),
    ...level.lessons.map((lesson) => el("section", {}, el("h3", {}, lesson.title, lesson.optional && " (optional)"),
      el("ul", {}, lesson.exercises.map((ex) => el("li", {}, exerciseLink(ex, ex === current.ex ? "here" : "")))))),
    el("div", { class: "jumps" }, jump(course.levels[at - 1], "Previous level"), jump(course.levels[at + 1], "Next level")));
  $("outline").querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
}

/** Wide screens remember your choice. Narrow ones open the outline over the page and close it again. */
const wide = matchMedia("(min-width: 1240px)");
function showOutline(open) {
  $("main").classList.toggle("with-outline", open);
  $("outlineToggle").setAttribute("aria-expanded", open);
}
/** Until you choose, the outline is open only where the terminal keeps plenty of room. */
const outlineDefault = () => showOutline(wide.matches && (localStorage.getItem("outline") ?? (innerWidth >= 1680 ? "open" : "closed")) === "open");
$("outlineToggle").addEventListener("click", () => {
  const open = !$("main").classList.contains("with-outline");
  if (wide.matches) localStorage.setItem("outline", open ? "open" : "closed");
  showOutline(open);
});
wide.addEventListener("change", outlineDefault);
for (const id of ["sheet", "term"]) $(id).addEventListener("pointerdown", () => { if (!wide.matches) showOutline(false); });
$("outline").addEventListener("keydown", (e) => { if (e.key === "Escape" && !wide.matches) { showOutline(false); $("outlineToggle").focus(); } });

async function clearProgress() {
  if (!await ask("Clear all progress?", "This removes every completed exercise, saved answer and note. It can't be undone.", "Clear progress")) return;
  await api("progress/clear", {});
  await loadCourse();
  route();
}

/* ---- Exercise ---- */

function drawExercise() {
  const { ex } = current;
  const { level, lesson } = ex;
  const saved = record(ex.id);

  $("crumb").replaceChildren(el("a", { href: "#/" }, "Course"), el("span", {}, `Level ${level.n}: ${level.title}`), el("span", {}, lesson.title));
  current.feedback = el("div", { role: "status" });
  current.hints = el("ul", { class: "hints" });
  current.input = ex.answer ? el("input", {
    id: "answer", value: saved.draft, placeholder: "Type what you found", autocomplete: "off", spellcheck: false, autocapitalize: "off",
    oninput: (e) => { saved.draft = e.target.value; later(`draft:${ex.id}`, () => api("save", { id: ex.id, draft: saved.draft })); },
    onkeydown: (e) => { if (e.key === "Enter") check(true); },
  }) : null;
  current.goals = ex.goals.map((text) => el("li", {}, el("span", { class: "tick", "aria-hidden": "true" }), el("span", {}, inline(text)), el("span", { class: "sr" })));
  current.hintButton = ex.hints.length ? el("button", { onclick: showHint }) : null;
  current.next = el("div", { class: "go" });
  const note = el("span", { class: "saved", role: "status" });
  const prev = before(ex);

  const task = el("div", { class: "pane", id: "pane-task", role: "tabpanel", "aria-labelledby": "tab-task" },
    el("div", { class: "prompt" }, markdown(ex.prompt)),
    current.goals.length > 0 && el("section", { class: "goals" }, el("h2", {}, "Objectives"), el("ul", {}, current.goals)),
    ex.tools.length > 0 && el("div", { class: "useful" }, el("span", {}, "Useful here"), ex.tools.map((t) => el("code", {}, t))),
    ex.answer && el("div", { class: "answer" }, el("label", { htmlFor: "answer" }, "Your answer"), current.input),
    current.feedback, current.hints,
    el("div", { class: "tools" }, current.hintButton,
      el("button", { onclick: showSolution }, "Show solution"),
      el("button", { onclick: startOver, title: "Put the files and services for this exercise back to how they started" }, "Start over")),
    el("details", { class: "fold", }, el("summary", {}, `Guide: ${lesson.title}`), el("div", {}, markdown(lesson.intro))));
  const notes = el("div", { class: "pane", id: "pane-notes", role: "tabpanel", "aria-labelledby": "tab-notes", hidden: true },
    el("label", { htmlFor: "notes" }, `Notes on "${lesson.title}"`),
    el("textarea", {
      id: "notes", value: progress.notes[lesson.id] || "", placeholder: "Commands to remember, things to look up again",
      oninput: (e) => {
        progress.notes[lesson.id] = e.target.value;
        note.textContent = "Saving";
        later(`note:${lesson.id}`, () => api("save", { lesson: lesson.id, note: progress.notes[lesson.id] })
          .then(() => { note.textContent = "Saved"; }, () => { note.textContent = "Not saved. Is the server running?"; }));
      },
    }), note);

  const panes = { task, notes };
  const tabs = Object.entries({ task: "Task", notes: "Notes" }).map(([name, label]) => el("button", {
    role: "tab", id: `tab-${name}`, "aria-controls": `pane-${name}`, "aria-selected": String(name === "task"), tabIndex: name === "task" ? 0 : -1,
    onclick: () => pick(name),
    onkeydown: (e) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") pick(name === "task" ? "notes" : "task", true); },
  }, label, name === "notes" && progress.notes[lesson.id] && el("i", { class: "dot", title: "You have notes here" })));
  const pick = (name, focus) => {
    for (const [key, pane] of Object.entries(panes)) pane.hidden = key !== name;
    for (const tab of tabs) {
      const on = tab.id === `tab-${name}`;
      tab.setAttribute("aria-selected", on);
      tab.tabIndex = on ? 0 : -1;
      if (on && focus) tab.focus();
    }
  };
  current.showTask = () => pick("task");

  $("sheet").replaceChildren(
    el("div", { class: "sheet-head" }, el("p", {}, `Exercise ${lesson.exercises.indexOf(ex) + 1} of ${lesson.exercises.length} in this lesson`),
      el("h1", {}, ex.title), el("div", { class: "tabs", role: "tablist" }, tabs)),
    el("div", { class: "scroll" }, task, notes),
    el("div", { class: "foot" }, prev ? el("a", { class: "button", href: `#/x/${prev.id}` }, "Previous") : el("span"), current.next));
  drawOutline();
  drawFoot();
  markGoals(isDone(ex) ? ex.goals.map(() => true) : []);
  for (let i = 0; i < saved.hints; i++) addHint(i);
  labelHint();
}

/** The bar under the task: check while you work, move on when it is done. */
function drawFoot() {
  const { ex, passed } = current;
  const next = after(ex);
  const go = (props, label) => (next ? el("a", { ...props, href: `#/x/${next.id}` }, label) : el("a", { ...props, href: "#/" }, "Back to the course"));
  if (passed) return current.next.replaceChildren(go({ class: "primary", title: next?.title }, next?.level === ex.level ? "Next exercise" : "Next level"));
  current.next.replaceChildren(next ? go({ class: "button", title: next.title }, "Skip") : "",
    el("button", { class: "primary", onclick: () => check(true) }, ex.answer ? "Check answer" : "Check my work"));
}

function markGoals(met = []) {
  current.goals.forEach((row, i) => {
    row.className = met[i] ? "done" : "";
    row.lastChild.textContent = met[i] ? "Done" : "Not done yet";
  });
}

function addHint(i) {
  if (current.ex.hints[i]) current.hints.append(el("li", {}, inline(current.ex.hints[i])));
}
function labelHint() {
  if (!current.hintButton) return;
  const shown = current.hints.children.length;
  const total = current.ex.hints.length;
  current.hintButton.disabled = shown >= total;
  current.hintButton.textContent = shown >= total ? "No more hints" : total > 1 ? `Hint ${shown + 1} of ${total}` : "Hint";
}
function showHint() {
  addHint(current.hints.children.length);
  labelHint();
  const { ex } = current;
  record(ex.id).hints = current.hints.children.length;
  api("save", { id: ex.id, hints: record(ex.id).hints }).catch(() => {});
}

async function showSolution(event) {
  const here = current;
  event.target.disabled = true;
  try {
    const { solution } = await api("reveal", { id: here.ex.id });
    if (here !== current) return;
    here.hints.append(el("li", {}, el("p", {}, "One way to do it. Type it yourself, it sticks better:"), el("pre", {}, el("code", {}, solution))));
  } catch (err) { event.target.disabled = false; say("no", err.message); }
}

async function startOver() {
  const here = current;
  here.passed = false;
  here.feedback.replaceChildren();
  markGoals();
  drawFoot();
  await prepare(here, true);
  if (here === current && here.ready) say("info", "Back to the starting state. Commands you ran before this no longer count.");
  term.focus();
}

function say(kind, ...content) {
  current.showTask();
  current.feedback.replaceChildren(el("div", { class: `say ${kind}` }, ...content.map((c) => (typeof c === "string" ? el("p", {}, c) : c))));
}

function celebrate(explain) {
  say("yes", el("p", {}, el("strong", {}, "Done. "), ...inline(explain)));
  current.feedback.scrollIntoView({ block: "nearest", behavior: calm() ? "auto" : "smooth" });
}

async function prepare(here, restart = false) {
  here.ready = false;
  try {
    await api("open", { id: here.ex.id, restart });
    here.ready = true;
  } catch (err) {
    if (here === current) say("no", `This exercise isn't ready: ${err.message}`);
  }
}

/** Runs after every command, and when you press the button. One at a time. */
async function check(manual) {
  const here = current;
  if (!here || here.passed) return;
  if (!here.ready) {
    if (!manual) return;
    await prepare(here);
    if (!here.ready) return;
  }
  if (here.checking) { here.again = true; return; }
  here.checking = true;
  try {
    const result = await api("check", { id: here.ex.id, answer: here.input?.value, manual });
    if (here === current && result.goals.length) markGoals(result.goals);
    if (result.passed) {
      record(here.ex.id).completed_at = Date.now() / 1000;
      here.passed = true;
      drawTotal();
      if (here === current) {
        drawOutline();
        drawFoot();
        celebrate(result.explain);
      }
    } else if (manual && here === current) say("no", el("p", {}, ...inline(result.message)));
  } catch (err) {
    if (manual && here === current) say("no", err.message);
  } finally {
    here.checking = false;
    if (here.again) { here.again = false; if (here === current) check(false); }
  }
}

const timers = new Map();
function later(key, job) {
  clearTimeout(timers.get(key)?.id);
  timers.set(key, { job, id: setTimeout(() => { timers.delete(key); job(); }, 400) });
}
/** Save anything still waiting before the page goes away. */
addEventListener("pagehide", () => {
  for (const { id, job } of timers.values()) { clearTimeout(id); job(); }
  timers.clear();
});

/* ---- Terminal ---- */

const term = new Terminal({
  fontFamily: '"Plex Mono", ui-monospace, Menlo, Consolas, monospace', fontSize: 15, lineHeight: 1.25,
  cursorBlink: true, scrollback: 5000, allowProposedApi: false, macOptionIsMeta: true,
  theme: {
    background: "#15161c", foreground: "#e4e6ee", cursor: "#9aa0ff", cursorAccent: "#15161c", selectionBackground: "#3d4070",
    black: "#23252e", red: "#ff8b7b", green: "#5fd6ae", yellow: "#f0c36a", blue: "#9aa0ff", magenta: "#e39df0", cyan: "#6fd0e6", white: "#e4e6ee",
    brightBlack: "#7d8294", brightRed: "#ffaa9e", brightGreen: "#8be6c6", brightYellow: "#ffdb94", brightBlue: "#b9bdff", brightMagenta: "#efbff8", brightCyan: "#9be2f2", brightWhite: "#ffffff",
  },
});
const fit = new FitAddon();
term.loadAddon(fit);
let socket = null, replaying = false, retry = 0, wasOpen = false;
const encoder = new TextEncoder();

term.parser.registerOscHandler(7777, () => {
  // The shell finished a command. Exercises that need a typed answer wait for the button.
  if (replaying || !current) return true;
  current.feedback.querySelector(".say.info")?.remove();
  if (!current.input) check(false);
  return true;
});
term.onData((data) => {
  // While old output replays, xterm may answer old queries. Those must not reach the shell.
  if (!replaying && socket?.readyState === WebSocket.OPEN) socket.send(encoder.encode(data));
});
term.onBinary((data) => {
  if (!replaying && socket?.readyState === WebSocket.OPEN) socket.send(Uint8Array.from(data, (c) => c.charCodeAt(0)));
});
const sendSize = () => {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ cols: term.cols, rows: term.rows }));
};
term.onResize(sendSize);
new ResizeObserver(() => { if ($("term").offsetWidth) fit.fit(); }).observe($("term"));

function lamp(kind, text, detail, action) {
  $("lamp").className = `lamp ${kind}`;
  $("lampText").textContent = text;
  const cover = $("cover");
  cover.hidden = !detail;
  if (detail) cover.replaceChildren(el("p", {}, detail), action ? el("button", { onclick: action }, "Try again") : "");
}

function connect() {
  clearTimeout(connect.timer);
  if (socket && socket.readyState <= WebSocket.OPEN) return;
  const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/term`);
  ws.binaryType = "arraybuffer";
  socket = ws;
  let firstMessage = true;
  ws.onopen = () => {
    retry = 0;
    wasOpen = true;
    lamp("ready", "student@lab");
    sendSize();
  };
  ws.onmessage = (event) => {
    const data = new Uint8Array(event.data);
    if (firstMessage) {
      firstMessage = false;
      term.reset();
      replaying = true;
      term.write(data, () => { replaying = false; });
    } else term.write(data);
  };
  ws.onclose = (event) => {
    if (socket !== ws) return;
    socket = null;
    if (resetting) return;
    if (event.code === 4000) return connect(); // you typed exit: open a new shell
    explainOutage();
  };
}

/** The socket is down. Ask the server why, and keep trying. */
async function explainOutage() {
  let wait = Math.min(8000, 700 * 2 ** retry++);
  try {
    const { status, detail } = await api("lab");
    if (status === "error") return lamp("error", "Not running", detail, () => { lamp("busy", "Starting", "Trying again"); connect(); });
    if (status === "building") { wait = 3000; lamp("busy", "Building", detail); }
    else if (status !== "ready") { wait = 1000; lamp("busy", "Starting", "Starting your practice machine"); }
    else lamp("busy", "Reconnecting");
  } catch {
    lamp("error", "Server not reachable", wasOpen ? null : "The server isn't answering. Start it with ./run and this page will connect by itself.");
  }
  connect.timer = setTimeout(connect, wait);
}

let resetting = false;
$("reset").addEventListener("click", async () => {
  if (!await ask("Reset the practice machine?", "Everything on it is thrown away and a fresh one starts. Your progress, answers and notes are kept.", "Reset machine")) return;
  resetting = true;
  $("reset").disabled = true;
  lamp("busy", "Resetting", "Starting a fresh machine");
  try {
    await api("lab/reset", {});
    resetting = false;
    socket = null;
    connect();
    if (current) await prepare(current);
  } catch (err) {
    lamp("error", "Not running", err.message, connect);
  } finally {
    resetting = false;
    $("reset").disabled = false;
  }
});

/* ---- Pane divider ---- */

const setSplit = (px) => {
  const value = Math.round(Math.max(340, Math.min(px, innerWidth - 420)));
  $("main").style.setProperty("--guide", `${value}px`);
  localStorage.setItem("guide", value);
};
$("grip").addEventListener("pointerdown", (e) => {
  e.preventDefault();
  $("grip").setPointerCapture(e.pointerId);
  const move = (m) => setSplit(m.clientX - $("sheet").getBoundingClientRect().left);
  $("grip").addEventListener("pointermove", move);
  $("grip").addEventListener("lostpointercapture", () => $("grip").removeEventListener("pointermove", move), { once: true });
});
$("grip").addEventListener("keydown", (e) => {
  const step = { ArrowLeft: -24, ArrowRight: 24 }[e.key];
  if (step) setSplit($("sheet").offsetWidth + step);
});

/* ---- Routing ---- */

async function route() {
  const id = location.hash.match(/^#\/x\/([a-z0-9-]+)$/)?.[1];
  const ex = order.find((e) => e.id === id);
  drawTotal();
  if (!ex) {
    current = null;
    $("main").className = "home";
    $("crumb").textContent = "";
    document.title = course.name;
    showOutline(false);
    drawMap();
    return;
  }
  const here = (current = { ex, passed: isDone(ex), ready: false });
  progress.position = ex.id;
  document.title = `${ex.title} · ${course.name}`;
  $("main").className = "work";
  outlineDefault();
  drawExercise();
  if (!term.element) term.open($("term"));
  fit.fit();
  connect();
  term.focus();
  if (here.passed) {
    api("reveal", { id: ex.id, explain_only: true }).then(({ explain }) => { if (here === current && explain) celebrate(explain); }).catch(() => {});
  }
  await prepare(here);
}

if (localStorage.getItem("guide")) setSplit(parseFloat(localStorage.getItem("guide")));
try {
  await Promise.all([loadCourse(), document.fonts.load('15px "Plex Mono"')]);
  addEventListener("hashchange", route);
  route();
} catch (err) {
  $("map").replaceChildren(el("p", {}, `Could not load the course: ${err.message}`));
}
