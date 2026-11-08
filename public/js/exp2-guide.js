/**
 * Exp 2 guide: instructions in the top banner, a ring that points at things,
 * and a tour whose steps wait for the participant to actually do each thing.
 *
 *   Guide.show({ eyebrow, html, buttons: [{ label, primary, disabled, onClick }] })
 *     Takes over the question banner (the workbench stops below it, so the text
 *     stays in view while they work). Returns { button(label), setStatus(text),
 *     addLink(label, onClick), markDone() }.
 *   Guide.hide()             gives the banner back to the trials
 *   Guide.point(target)      ring around a selector, element or () => element;
 *                            null removes it. It follows the target as it moves.
 *
 *   Tour.run(steps, { eyebrow, onDone(log) })
 *     A step is { id, text, target, button } or { id, text, target, on(event), until() }:
 *       button  the step is reading only; this button moves on
 *       on      moves on when a workbench event matches, e.g. ev.action === "add_box"
 *       until   moves on as soon as this is true, checked after every event
 *     After SKIP_AFTER ms an action step offers "Skip this step", so nobody gets
 *     stuck; skips are logged. log = [{ step, ms, skipped }].
 *
 * Unlike the engine's Tutorial, nothing blocks the page: a step is done by
 * doing it, with the real workbench.
 */
const Guide = (() => {
  const header = document.getElementById("trial-header");
  const box = document.getElementById("trial-guide");
  const eyebrowEl = box.querySelector(".guide-eyebrow");
  const textEl = box.querySelector(".guide-text");
  const statusEl = box.querySelector(".guide-status");
  const actionsEl = box.querySelector(".guide-actions");

  const ring = document.createElement("div");
  ring.className = "guide-ring";
  ring.hidden = true;
  document.body.append(ring);
  const RING_PAD = 5;
  let target = null;
  let frame = 0;

  function show({ eyebrow = "", html = "", buttons = [] }) {
    header.classList.add("is-guided");
    box.hidden = false;
    box.classList.remove("is-done");
    eyebrowEl.textContent = eyebrow;
    textEl.innerHTML = html;
    statusEl.textContent = "";
    statusEl.hidden = true;
    const els = new Map();
    actionsEl.replaceChildren(...buttons.map(({ label, primary = false, disabled = false, onClick }) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `guide-btn${primary ? " is-primary" : ""}`;
      b.textContent = label;
      b.disabled = disabled;
      b.addEventListener("click", () => onClick?.());
      els.set(label, b);
      return b;
    }));
    return {
      button: (label) => els.get(label),
      setStatus(text) {
        statusEl.textContent = text;
        statusEl.hidden = !text;
      },
      addLink(label, onClick) {
        const a = document.createElement("button");
        a.type = "button";
        a.className = "guide-link";
        a.textContent = label;
        a.addEventListener("click", onClick);
        actionsEl.append(a);
      },
      markDone() { box.classList.add("is-done"); },
    };
  }

  function hide() {
    point(null);
    box.hidden = true;
    header.classList.remove("is-guided");
  }

  const resolve = (t) => (typeof t === "function" ? t() : typeof t === "string" ? document.querySelector(t) : t);

  function track() {
    const el = resolve(target);
    const r = el?.getBoundingClientRect();
    const visible = r && r.width > 4 && r.height > 4 && getComputedStyle(el).visibility !== "hidden";
    ring.hidden = !visible;
    if (visible) {
      Object.assign(ring.style, {
        left: `${r.left - RING_PAD}px`, top: `${r.top - RING_PAD}px`,
        width: `${r.width + 2 * RING_PAD}px`, height: `${r.height + 2 * RING_PAD}px`,
      });
    }
    frame = requestAnimationFrame(track);
  }

  function point(t) {
    target = t;
    cancelAnimationFrame(frame);
    ring.hidden = true;
    if (t) track();
  }

  return { show, hide, point };
})();

const Tour = (() => {
  const SKIP_AFTER = 30000;  // ms before an action step offers to skip
  const PAUSE = 700;         // ms to show a step as done before the next one

  function run(steps, { eyebrow = "", onDone }) {
    const log = [];
    let step = null;
    let began = 0;
    let finishing = false;
    let unsubscribe = null;
    let skipTimer = null;

    function begin(i) {
      unsubscribe?.();
      clearTimeout(skipTimer);
      if (i >= steps.length) {
        Guide.point(null);
        onDone?.(log);
        return;
      }
      step = steps[i];
      began = Date.now();
      finishing = false;
      const next = () => complete(i, false);
      const view = Guide.show({
        eyebrow: `${eyebrow} · ${i + 1} of ${steps.length}`,
        html: step.text,
        buttons: step.button ? [{ label: step.button, primary: true, onClick: next }] : [],
      });
      Guide.point(step.target ?? null);
      if (step.button) return;
      if (step.until?.()) { next(); return; }
      unsubscribe = SortTable.subscribe((ev) => {
        if (finishing || ev.action === "tour_step") return;
        if (step.on?.(ev) || step.until?.()) {
          view.markDone();
          next();
        }
      });
      skipTimer = setTimeout(() => view.addLink("Skip this step", () => complete(i, true)), SKIP_AFTER);
    }

    function complete(i, skipped) {
      if (finishing) return;
      finishing = true;
      unsubscribe?.();
      clearTimeout(skipTimer);
      log.push({ step: step.id, ms: Date.now() - began, skipped });
      SortTable.record("tour_step", { step: step.id, skipped });
      if (step.button || skipped) begin(i + 1);
      else setTimeout(() => begin(i + 1), PAUSE);
    }

    begin(0);
  }

  return { run };
})();
