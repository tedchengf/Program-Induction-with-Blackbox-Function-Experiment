/**
 * Exp 2 session viewer (exp2-viewer.html). Opens a session file saved from the
 * pilot end screen, or ?session=last for the last session run in this browser
 * (localStorage "exp2:lastSession"). Shows the report, then every screen in
 * order next to the History and the Workbench as they were right after it,
 * then the Workbench action log.
 */
(() => {
  const { h } = SessionReport;
  const app = document.getElementById("app");
  const sourceEl = document.getElementById("source");
  const fileInput = document.getElementById("file");
  const SESSION_KEY = "exp2:lastSession";
  const STEPS = new Set(["observation", "probe", "prediction", "outcome", "attention_check", "practice_sort"]);

  let session = null, steps = [], step = 0, mode = "role", phaseFilter = "all";
  let panels = null;

  function lastSession() {
    try { return JSON.parse(localStorage.getItem(SESSION_KEY) ?? "null"); } catch { return null; }
  }

  function welcome(error) {
    sourceEl.textContent = "";
    const last = lastSession();
    app.replaceChildren(h("div", { class: "card welcome" },
      h("h2", { text: "Open a session" }),
      h("p", { text: "Drop a session file saved from the pilot end screen anywhere on this page, or choose one." }),
      error ? h("p", { class: "error", text: error }) : null,
      h("div", { class: "drop" },
        h("button", { type: "button", class: "btn", text: "Choose a session file…", onclick: () => fileInput.click() }),
        last ? h("button", { type: "button", class: "btn is-ghost", onclick: () => open(last, "last session in this browser") },
          `Last session in this browser (${new Date(last.savedAt).toLocaleString()})`) : null)));
  }

  function open(data, source) {
    if (data?.format !== "bbfl-exp2-session" || !Array.isArray(data.log)) {
      welcome(`${source} is not an Exp 2 session file.`);
      return;
    }
    session = data;
    steps = data.log.filter((e) => STEPS.has(e.trialType));
    step = 0;
    sourceEl.textContent = source;
    render();
  }

  /* ── Page ─────────────────────────────────────────────────────────────── */

  function render() {
    const look = SessionReport.lookFor(session, mode);
    panels = { screen: h("div"), history: h("div"), workbench: h("div"), where: h("span", { class: "where" }), strip: h("div", { class: "strip" }) };
    steps.forEach((e, i) => {
      const kind = e._block?.phase === "practice" ? (e.trialType === "practice_sort" ? "is-sort" : "is-practice")
        : e.trialType === "probe" ? `is-probe${e.predictionCorrect === false ? " is-wrong" : ""}` : "";
      panels.strip.append(h("button", { type: "button", class: `step ${kind}`, title: label(e, i), "aria-label": label(e, i), onclick: () => go(i) }));
    });
    const events = session.workbench?.events ?? [];
    const phases = ["all", ...new Set(events.map((e) => e.phase ?? "—"))];
    const eventsBox = h("div");
    const showEvents = () => eventsBox.replaceChildren(SessionReport.eventsTable(
      phaseFilter === "all" ? events : events.filter((e) => (e.phase ?? "—") === phaseFilter), look));
    app.replaceChildren(
      h("div", { class: "card" }, h("h2", { text: "Summary" }), SessionReport.summary(session, look)),
      h("div", { class: "card" },
        h("h2", { text: "Step through the session" }),
        h("div", { class: "stepper" },
          h("button", { type: "button", class: "btn", text: "◀ Previous", onclick: () => go(step - 1) }),
          h("button", { type: "button", class: "btn", text: "Next ▶", onclick: () => go(step + 1) }),
          panels.where,
          h("span", { class: "hint", text: "← → keys step through" })),
        panels.strip,
        h("div", { class: "legend" },
          h("span", { style: "--c:#e7dcc8", text: "practice screen" }),
          h("span", { style: "--c:#f59e0b", text: "practice sort" }),
          h("span", { style: "--c:#cfd5df", text: "observation" }),
          h("span", { style: "--c:#0b1324", text: "prediction" }),
          h("span", { style: "--c:#7a2a22", text: "prediction, wrong" })),
        h("div", { class: "panels" },
          h("div", { class: "panel" }, h("h3", { text: "Screen" }), panels.screen),
          h("div", { class: "panel" }, h("h3", { text: "History after this screen" }), panels.history),
          h("div", { class: "panel" }, h("h3", { text: "Workbench after this screen" }), panels.workbench))),
      h("div", { class: "card" },
        h("h2", { text: `Workbench actions (${events.length})` }),
        h("label", { class: "filter" }, "Phase",
          h("select", { onchange: (ev) => { phaseFilter = ev.target.value; showEvents(); } },
            phases.map((p) => h("option", { value: p, text: p, ...(p === phaseFilter && { selected: "" }) })))),
        eventsBox),
      h("p", { class: "meta", text: `Saved ${session.savedAt} · config ${session.config} · ${session.page} · `
        + `${session.viewport?.width}×${session.viewport?.height} · ${session.userAgent}` }));
    showEvents();
    go(step);
  }

  function label(e, i) {
    const where = e._block?.phase === "practice" ? "practice " : "";
    const what = { practice_sort: "sort", probe: "prediction", prediction: "practice prediction", attention_check: "attention check", outcome: "outcome" }[e.trialType] ?? "observation";
    return `${i + 1}. ${where}${what}${e.machine ? ` · ${SessionReport.machineLabel(e.machine)}` : ""}`;
  }

  function go(i) {
    if (!steps.length) return;
    step = Math.max(0, Math.min(steps.length - 1, i));
    const look = SessionReport.lookFor(session, mode);
    const e = steps[step];
    panels.where.textContent = `${step + 1} of ${steps.length} · ${label(e, step).replace(/^\d+\. /, "")}`;
    panels.screen.replaceChildren(SessionReport.screenCard(session, e, look));
    panels.history.replaceChildren(SessionReport.history(session, steps, step, look));
    const table = e.trialType === "practice_sort" ? e.snapshot : e.sortTable;
    panels.workbench.replaceChildren(table === undefined
      ? h("p", { class: "rpt-empty", text: "Not recorded for this screen." })
      : SessionReport.arrangement(table, look));
    [...panels.strip.children].forEach((b, k) => b.classList.toggle("is-current", k === step));
  }

  /* ── Loading ──────────────────────────────────────────────────────────── */

  async function readFile(file) {
    try { open(JSON.parse(await file.text()), file.name); } catch { welcome(`${file.name} could not be read as JSON.`); }
  }

  document.getElementById("open").addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => fileInput.files[0] && readFile(fileInput.files[0]));
  document.addEventListener("dragover", (ev) => { ev.preventDefault(); document.body.classList.add("dragging"); });
  document.addEventListener("dragleave", (ev) => { if (!ev.relatedTarget) document.body.classList.remove("dragging"); });
  document.addEventListener("drop", (ev) => {
    ev.preventDefault();
    document.body.classList.remove("dragging");
    if (ev.dataTransfer.files[0]) readFile(ev.dataTransfer.files[0]);
  });
  document.addEventListener("keydown", (ev) => {
    if (!session || ev.target.closest("input, select, textarea")) return;
    if (ev.key === "ArrowRight") go(step + 1);
    if (ev.key === "ArrowLeft") go(step - 1);
  });
  document.getElementById("labels").addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-mode]");
    if (!b) return;
    mode = b.dataset.mode;
    document.querySelectorAll("#labels button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    if (session) render();
  });

  const last = new URLSearchParams(location.search).get("session") === "last" ? lastSession() : null;
  if (last) open(last, "last session in this browser");
  else welcome();
})();
