/** Plays a recorded terminal session step by step, with captions. Nothing in it touches the practice machine. */
import { Terminal } from "./vendor/xterm.mjs";

const COLS = 92; // the width it was recorded at
const voice = "speechSynthesis" in window ? window.speechSynthesis : null;
const plain = (text) => text.replace(/[`*]/g, "");

export function createPlayer({ el, inline, calm, look }) {
  const term = new Terminal({ ...look, disableStdin: true, cursorBlink: false, scrollback: 2000 });
  const screen = el("div", { class: "demo-screen" });
  const said = el("p", { class: "said" });
  const noted = el("p", { class: "noted" });
  const caption = el("div", { class: "caption" }, said, noted);
  const place = el("span", { class: "place" });
  const track = el("div", { class: "steps" });
  const back = el("button", { onclick: () => show(at - 1) }, "Back");
  const play = el("button", { class: "primary", onclick: () => (playing ? pause() : start()) });
  const next = el("button", { onclick: () => show(at + 1) }, "Next");
  const aloud = el("button", { "aria-pressed": "false", hidden: true, onclick: () => {
    reading = !reading;
    aloud.setAttribute("aria-pressed", reading);
    if (!reading) voice.cancel();
  } }, "Read aloud");
  const node = el("div", { class: "demo" }, screen, caption, track, el("div", { class: "controls" }, back, play, next, place, aloud));

  let steps = [], at = -1, playing = false, reading = false;
  let run = 0; // goes up whenever playback is interrupted, which ends whatever was waiting

  const wait = (ms, id) => new Promise((done, stop) => setTimeout(() => (id === run ? done() : stop(run)), ms));
  /** Long enough to read, or until the voice has finished. */
  async function read(text, id) {
    if (!text) return;
    const time = 900 + plain(text).split(/\s+/).length * 290;
    if (!reading) return wait(time, id);
    await new Promise((done) => {
      const speech = new SpeechSynthesisUtterance(plain(text));
      speech.lang = "en-US";
      speech.onend = speech.onerror = done;
      setTimeout(done, time * 2 + 4000); // some browsers never report the end
      voice.speak(speech);
    });
    return wait(250, id);
  }

  const typed = (step) => `${step.prompt}${step.run}\r\n${step.out}`;
  function describe(step, withNote) {
    said.replaceChildren(...inline(step.say));
    noted.replaceChildren(...(withNote ? inline(step.note) : []));
  }
  function mark() {
    [...track.children].forEach((dot, i) => {
      dot.className = i < at ? "past" : i === at ? "now" : "";
      dot.setAttribute("aria-current", i === at ? "step" : "false");
    });
    place.textContent = at < 0 ? `${steps.length} steps` : `Step ${at + 1} of ${steps.length}`;
    back.disabled = at <= 0;
    next.disabled = at >= steps.length - 1;
    play.textContent = playing ? "Pause" : at < 0 ? "Play demo" : at >= steps.length - 1 ? "Play again" : "Play";
  }
  function stop() {
    run++;
    playing = false;
    voice?.cancel();
  }
  /** Everything up to and including one step, at once. */
  function show(index) {
    stop();
    at = Math.max(0, Math.min(index, steps.length - 1));
    term.reset();
    term.write(steps.slice(0, at + 1).map(typed).join("") + (steps[at + 1]?.prompt ?? ""));
    describe(steps[at], true);
    mark();
  }
  const pause = () => show(at);

  async function start() {
    stop();
    const id = run;
    if (at < 0 || at >= steps.length - 1) { at = -1; term.reset(); term.write(steps[0].prompt); }
    playing = true;
    try {
      while (at < steps.length - 1) {
        const step = steps[++at];
        describe(step, false);
        mark();
        await read(step.say, id);
        for (const letter of calm() ? [step.run] : step.run) {
          term.write(letter);
          await wait(calm() ? 0 : 34, id);
        }
        await wait(350, id);
        term.write(`\r\n${step.out}${steps[at + 1]?.prompt ?? ""}`);
        await wait(700, id);
        describe(step, true);
        await read(step.note || "", id);
        if (!step.note) await wait(1300, id);
      }
      playing = false;
      mark();
    } catch (reason) {
      if (typeof reason !== "number") throw reason; // a number means it was interrupted
    }
  }

  /** The recording has a fixed width, so make the letters fit it instead of wrapping lines. */
  function fit() {
    if (!screen.clientWidth || !term.element) return;
    const inner = screen.clientWidth - 40, tall = screen.clientHeight - 24;
    const size = Math.max(8, Math.min(16, Math.floor((inner / COLS / 0.6) * 2) / 2));
    if (term.options.fontSize !== size) term.options.fontSize = size;
    const row = term.element.querySelector(".xterm-screen").offsetHeight / term.rows;
    if (row) term.resize(COLS, Math.max(6, Math.floor(tall / row)));
  }
  new ResizeObserver(fit).observe(screen);

  const voices = () => { aloud.hidden = !voice?.getVoices().length; };
  voice?.addEventListener?.("voiceschanged", voices);
  voices();

  return {
    node, stop,
    load(demo) {
      stop();
      steps = demo;
      at = -1;
      track.replaceChildren(...steps.map((step, i) => el("button", { "aria-label": `Step ${i + 1}: ${step.run}`, title: step.run, onclick: () => show(i) })));
      if (!term.element) term.open(screen);
      fit();
      term.reset();
      term.write(steps[0].prompt);
      said.textContent = "Watch each command run on a practice server, with an explanation. Use Back and Next to go at your own speed.";
      noted.textContent = "";
      mark();
    },
  };
}
