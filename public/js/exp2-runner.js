/**
 * Hierarchy Learning Experiment — Runner (Exp 2)
 *
 * Loaded after experiment2.js, which is suppressed from running its own
 * runExperiment() via window.__EXP_RUNNER_OVERRIDE__ = true.
 *
 * Runs any number of blocks from the config in order. Blocks marked
 * phase:"test" are shuffled among themselves per subject when
 * randomization.shuffleTestBlocks is set (counterbalances near/mid order in
 * Exp 2b). The first test block is preceded by its own transition page: the
 * training→test break is where the model assumes coarsening can happen.
 *
 * Test machines (trials tagged with a "segment") are each probed right after
 * their own screens; with randomization.shuffleTestMachines they come in a
 * random order per subject (logged as _block.testOrder).
 *
 * Probe trials (type "probe") show their outcome after the answer. With
 * debug.showProbeSummary, the end screen lists each probe response next to the
 * join/refine model's prediction (for piloting only — turn it off for real
 * participants).
 *
 * Flow: cover story and instructions (Exp 1's alien machines) → practice →
 * main-task pages → main block → reflection → done. No consent or debriefing yet.
 * Every session is kept in localStorage and, with debug.showProbeSummary, the
 * last page shows a report and offers the session file (exp2-report.js,
 * exp2-viewer.html).
 *
 * With config.practice, the main block is preceded by a practice: watch two
 * machines, a guided workbench tour, sort those elements, then see the actual
 * groups (exp2-guide.js, exp2-practice.js). Skip it with debug.skipPractice or
 * ?skipPractice in the URL (piloting).
 */

(async function runHierarchyExperiment() {

  const resolved = await BlockConfig.resolve();
  const { debug, randomization = {} } = resolved;

  const skipIntro       = debug.skipIntro       ?? false;
  const skipTransitions = debug.skipTransitions ?? false;
  const { practice } = resolved;
  const practiceFirst = Boolean(practice) && !debug.skipPractice
    && !new URLSearchParams(location.search).has("skipPractice");

  /* ── Presentation order: training as listed, test blocks optionally shuffled ── */

  const phases = resolved.blockPhases ?? resolved.blocks.map(() => null);
  const testIdx = phases.map((p, i) => (p === "test" ? i : -1)).filter((i) => i >= 0);
  const shuffledTest = [...testIdx];
  if (randomization.shuffleTestBlocks) {
    for (let i = shuffledTest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffledTest[i], shuffledTest[j]] = [shuffledTest[j], shuffledTest[i]];
    }
  }
  let k = 0;
  const order = phases.map((p, i) => (p === "test" ? shuffledTest[k++] : i));
  console.log("[exp2] block order:", order.map((i) => resolved.blockConditions[i] ?? i).join(" → "));

  /* ── Logging ─────────────────────────────────────────────────────────────── */

  const log = [];
  let currentBlock = null;

  TrialRunner.onTrialComplete = (entry) => {
    entry._block = currentBlock;
    // The Workbench right after every screen, so a session can be stepped through.
    entry.sortTable = SortTable.snapshot();
    if (entry.trialType === "probe") showOutcome(entry);
    log.push(entry);
    // TODO: POST to /api/trial when backend endpoint is ready for Exp 2
    const items = entry._meta?.items;
    if (items) {
      console.log("[exp2] trial: observation", entry.machine,
        items.map((it) => `${it.role}:${it.elemId}${it.state === "a" ? "+" : "-"}`).join(" "));
    } else {
      console.log("[exp2] trial:", entry.trialType, entry._meta?.role, entry._meta?.elemId,
        entry._meta?.model ?? entry._meta?.correctAnswer, entry.response);
    }
  };
  TrialRunner.onTerminated = () => {
    console.warn("[exp2] Session terminated.");
  };

  /* ── Ledger (left panel) and multi-observation screens ───────────────────── */

  const canvasEl = document.getElementById("machine-canvas");
  const gridEl = document.getElementById("element-grid");
  const isLedger = gridEl?.classList.contains("ledger");

  function ledgerCells(row) {
    return gridEl.querySelectorAll(`.ledger-name[data-row="${row}"], .element-box[data-row="${row}"]`);
  }

  function setupLedger(machines, trials) {
    if (!isLedger) return;
    // A cell fits 4 symbols per line; a machine with more gets a taller row.
    const cellCounts = {};
    trials.forEach((trial) => (trial.specs ?? []).forEach((s) => {
      const key = `${s.machines[0]},${s.states[0]}`;
      cellCounts[key] = (cellCounts[key] ?? 0) + 1;
    }));
    const lines = machines.map((m) =>
      Math.max(1, Math.ceil(Math.max(cellCounts[`${m},a`] ?? 0, cellCounts[`${m},r`] ?? 0) / 4)));
    gridEl.style.gridTemplateRows =
      `var(--ledger-head-h) ${lines.map((n) => `minmax(0, ${n}fr)`).join(" ")}`;
    gridEl.style.setProperty("--ledger-rows", String(machines.length));
    gridEl.style.setProperty("--ledger-lines", String(lines.reduce((a, b) => a + b, 0)));
    gridEl.querySelectorAll(".ledger-name, .element-box").forEach((el) => {
      el.classList.add("ledger-hidden");
      el.classList.remove("ledger-current");
      el.style.display = Number(el.dataset.row) < machines.length ? "" : "none";
    });
    machines.forEach((m, row) => {
      const name = gridEl.querySelector(`.ledger-name[data-row="${row}"]`);
      // Short here: the row is narrow, and the machine screen spells it out.
      if (name) name.textContent = Experiment.machineDisplayName(m).replace(/^Machine\s+/, "M");
    });
  }

  /** Reveal the current machine's row (first time it appears) and mark it current. */
  function markLedger(machine) {
    if (!isLedger) return;
    gridEl.querySelectorAll(".ledger-current").forEach((el) => el.classList.remove("ledger-current"));
    const row = Experiment.machineRow(machine);
    if (row < 0) return;
    ledgerCells(row).forEach((el) => {
      el.classList.remove("ledger-hidden");
      el.classList.add("ledger-current");
    });
  }

  /**
   * Scale the screen's canvas rows so they fit without scrolling. A 2-4 result
   * screen is a 2-column grid of rows (capped at 0.6); a single row is only
   * ever scaled down, never up.
   */
  function fitCanvas() {
    const rows = canvasEl.querySelectorAll(".machine-row");
    if (!rows.length) return;
    const multi = canvasEl.classList.contains("multi-obs");
    const cols = multi && rows.length > 1 ? 2 : 1;
    const nRows = Math.ceil(rows.length / cols);
    canvasEl.style.setProperty("--obs-cols", String(cols));
    canvasEl.style.setProperty("--obs-zoom", "1");
    const natural = rows[0].getBoundingClientRect();
    const gap = 16, pad = 24;
    const zoom = Math.min(
      multi ? 0.6 : 1,
      (canvasEl.clientWidth - pad - gap * (cols - 1)) / (cols * natural.width),
      (canvasEl.clientHeight - pad - gap * (nRows - 1)) / (nRows * natural.height),
    );
    canvasEl.style.setProperty("--obs-zoom", zoom.toFixed(3));
  }
  window.addEventListener("resize", fitCanvas);

  const palette = ElementPalette.create(document.getElementById("sort-palette"), {
    title: "Elements so far",
    onSearch: (query, matches) => SortTable.record("search", { query, matches: matches.length }),
  });

  function addToPalette(trial) {
    [...(trial.specs ?? []).map((spec) => spec.elems?.[0]), trial.question?.elem]
      .filter(Boolean)
      .forEach((id) => palette.add({ id, label: Experiment.getDisplayLabel(id), src: elementSrc(id) }));
  }

  /*
   * The current question, in the top banner. The workbench stops below that
   * banner, so the question stays in view with the machines covered. Its element
   * chips are element rows, so hover highlight and dragging into boxes just work.
   */
  const focusEl = document.getElementById("trial-focus");

  function focusChip(id) {
    const chip = document.createElement("span");
    chip.className = "element-slot-row trial-chip";
    chip.dataset.elemId = String(id).toUpperCase();
    const img = document.createElement("img");
    img.src = elementSrc(id);
    img.alt = id;
    img.draggable = false;
    const label = document.createElement("span");
    label.className = "element-slot-label";
    label.textContent = Experiment.getDisplayLabel(id);
    chip.append(img, label);
    return chip;
  }

  function focusMachine(machine) {
    const el = document.createElement("span");
    el.className = "trial-machine";
    el.dataset.row = Experiment.machineRow(machine);
    el.textContent = Experiment.machineDisplayName(machine);
    return el;
  }

  function focusNote(text) {
    const el = document.createElement("span");
    el.className = "trial-focus-note";
    el.textContent = text;
    return el;
  }

  function questionParts({ question }) {
    return (question.caption ?? []).map((part) => {
      if (part.type === "element") return focusChip(part.id);
      if (part.type === "machine") return focusMachine(question.machine);
      return document.createTextNode(part.text ?? "");
    });
  }

  /** The canvas shows the outcome too, but the workbench may be covering it. */
  function showOutcome(entry) {
    const state = entry.specs?.[0]?.states?.[0];
    if (!state) return;
    const note = focusNote(`It ${state === "a" ? "activated" : "stayed idle"}. `
      + `${entry.predictionCorrect ? "Correct" : "Incorrect"}.`);
    note.classList.add("trial-outcome", entry.predictionCorrect ? "is-correct" : "is-incorrect");
    focusEl.append(note);
    fitCanvas();  // the reveal's extra caption line makes the row taller
  }

  function observationParts({ specs }) {
    const parts = [focusMachine(specs[0].machines[0])];
    [["a", "activates with"], ["r", "stays idle with"]].forEach(([state, words]) => {
      const elems = specs.filter((spec) => spec.states[0] === state).map((spec) => spec.elems[0]);
      if (!elems.length) return;
      parts.push(document.createTextNode(` ${parts.length > 1 ? "and " : ""}${words} `), ...elems.map(focusChip));
    });
    return parts;
  }

  function showFocus(trial) {
    if (trial.question) focusEl.replaceChildren(...questionParts(trial));
    else if (trial.specs?.length) focusEl.replaceChildren(...observationParts(trial));
    else focusEl.textContent = trial.preamble ?? "";
  }

  // The machine in the banner points at its row in the history.
  function peekRow(e, on) {
    const machine = e.target.closest?.(".trial-machine");
    if (machine) ledgerCells(machine.dataset.row).forEach((el) => el.classList.toggle("ledger-peek", on));
  }
  focusEl.addEventListener("mouseover", (e) => peekRow(e, true));
  focusEl.addEventListener("mouseout", (e) => peekRow(e, false));

  TrialRunner.onTrialStart = (trial, index) => {
    if (currentBlock?.phase === "practice" && index === TrialRunner.length - 1) {
      document.getElementById("next-trial-btn").textContent = "Continue";
    }
    addToPalette(trial);
    showFocus(trial);
    canvasEl.classList.add("fit-rows");
    canvasEl.classList.toggle("multi-obs", trial.type !== "question" && (trial.specs?.length ?? 0) > 1);
    fitCanvas();
    markLedger(trial.question?.machine ?? trial.specs?.[0]?.machines?.[0]);
  };

  // Labels are the element ids themselves (e.g. "J3"), so a base's two symbols
  // read as two members of one family (J1, J3).
  function buildLabels(roleToElemId) {
    const labels = {};
    Object.values(roleToElemId).forEach((elemId) => {
      labels[String(elemId).toUpperCase()] = String(elemId).toUpperCase();
    });
    return labels;
  }

  function launchBlock(pos, onDone) {
    const idx = order[pos];
    currentBlock = {
      position: pos + 1,
      configIndex: idx,
      phase: phases[idx],
      condition: resolved.blockConditions[idx],
      machines: resolved.machineNamesPerBlock[idx],
      machineRoles: resolved.blockMachineRoles?.[idx] ?? null,
      testOrder: resolved.testOrderPerBlock?.[idx] ?? [],
    };
    if (currentBlock.testOrder.length) console.log("[exp2] test machines:", currentBlock.testOrder.join(" → "));
    Experiment.setElementDisplayLabels(buildLabels(resolved.roleToElementIdPerBlock[idx]));
    Experiment.setBlock(resolved.machineNamesPerBlock[idx]);
    Experiment.wipeLeftTable();
    setupLedger(resolved.machineNamesPerBlock[idx], resolved.blocks[idx]);
    PredictionScore.reset();
    TrialRunner.onAllDone = onDone;
    TrialRunner.load(resolved.blocks[idx], { keepResponses: true });
  }

  /* ── Instruction pages: the Exp 1 cover story (alien machines) ─────────── */

  const { ENERGY_ELEM_ID, elemImg, canvasPreview, scalePreview } = PageHelpers;
  const EI = (size) => elemImg(ENERGY_ELEM_ID, size);

  // The interface preview uses a machine and an element this session never
  // shows, so the example result can't contradict (or give away) a real one.
  function previewPair() {
    const shown = [...resolved.machineNamesPerBlock.flat(), ...(practice?.machines ?? [])];
    const machine = Array.from({ length: 12 }, (_, i) => `m${i + 1}`).find((m) => !shown.includes(m)) ?? shown[0];
    const families = new Set([
      ...resolved.roleToElementIdPerBlock.flatMap((map) => Object.values(map)),
      ...Object.values(practice?.roleToElem ?? {}),
    ].map((id) => String(id).replace(/\d+$/, "")));
    const family = [..."ABCDEFGHIJKLMNOPQRST"].find((f) => !families.has(f)) ?? "A";
    return { machine, elem: `${family}1` };
  }
  const preview = previewPair();

  const welcomePage =
    `<h2>Welcome, Investigator</h2>
     <p>Your team has recently uncovered a cache of <strong>alien artifacts</strong> at a
     remote excavation site. Among them are a number of <strong>machines</strong> of unknown
     origin — and a large collection of small objects your team calls
     <strong>elements</strong>, each bearing a unique geometric symbol.</p>
     <p>Early testing revealed something remarkable. When the <em>right</em> element is
     placed inside a machine, it springs to life —
     <span class="intro-highlight hl-orange">glowing orange</span> and producing a powerful
     new artifact your team has dubbed the ${EI(20)} <strong>Energy element</strong>.
     A single Energy element can keep an entire outpost running for days.</p>
     <p>When the <em>wrong</em> element is used, the machine stays
     <span class="intro-highlight hl-blue">cold and idle</span> — no glow, no output,
     nothing produced. The machines behave consistently: once a machine responds a
     particular way to an element, it <em>always</em> will.</p>
     <p>Your mission: <strong>figure out which elements activate each machine</strong> —
     and which don't.</p>`;

  const assignmentPage =
    `<h2>Your Assignment</h2>
     <p>The team has a fresh batch of <strong>previously untested elements</strong> and a
     new set of machines. You've been brought in as a specialist investigator to make
     sense of the results. Your job:</p>
     <ul>
       <li><strong>Observe</strong> how the machines respond to different elements. Every
       result is kept in a record on the left of the screen.</li>
       <li><strong>Organize</strong> what you learn on your <strong>Workbench</strong>, where
       you can sort elements into boxes.</li>
       <li><strong>Predict</strong> — based on what you've observed — how a machine will
       respond to an element it hasn't been tested with. The true outcome is always
       revealed after you respond.</li>
     </ul>
     <p>You'll start with a short <strong>practice</strong> to learn the interface and the
     Workbench before the real investigation begins.</p>`;

  const interfacePage =
    `<h2>The Interface</h2>
     <p>The screen has two panels. Here's a quick orientation before you begin.</p>
     <h3>Right — the Canvas</h3>
     <p>The main area on the right shows the current tests: the machine on the left, the
     element placed on top of it, and the output module on the right (which receives the
     ${EI(18)} Energy element when the machine activates). A screen often shows the same
     machine with several elements at once. The line at the top of the screen sums up
     what happened.</p>
     ${canvasPreview(preview.machine, "a", { elem: preview.elem, token: ENERGY_ELEM_ID })}
     <h3>Left — the History</h3>
     <p>The panel on the left is your <strong>History</strong>. It has one row per machine
     and two columns:</p>
     <ul>
       <li><span class="intro-highlight hl-orange">Active</span> — elements that activated
       this machine.</li>
       <li><span class="intro-highlight hl-blue">Idle</span> — elements this machine stayed
       idle for.</li>
     </ul>
     <p>Results are added automatically as you observe, and every machine keeps its row,
     so you can look back at any of them at any time. Hover over any element — on the
     canvas, at the top of the screen, or in the History — to highlight all its
     appearances.</p>`;

  const observationPage =
    `<h2>Observation Trials</h2>
     <p>Your team's field agents have been running experiments — inserting different
     elements into each machine and recording what happens. The results they've collected
     are what you'll be reviewing in <strong>Observation trials</strong>.</p>
     <p>Each observation trial shows one machine tested with a few elements, and the
     outcome for each: the machine either
     <span class="intro-highlight hl-orange">activates</span> and produces an Energy
     element, or stays <span class="intro-highlight hl-blue">idle</span>. Every result is
     logged in the History on the left.</p>
     <p>Your job: <strong>pay close attention</strong>. The observations are your only
     source of evidence — the more carefully you track each result, the better prepared
     you'll be for what comes next.</p>`;

  // Without the practice, this page is all the workbench instruction there is.
  const workbenchPage =
    `<h2>The Workbench</h2>
     <p>The tab on the right edge of the screen opens your <strong>Workbench</strong>, a
     place to sort elements. Drag the tab to slide it out as far as you like, or click it
     to open and close it.</p>
     <p>The top of the Workbench lists every element you have seen so far. Type in the
     search box to find one by name.</p>
     <p>Create boxes with <strong>+ New box</strong>, then drag elements into them from
     that list or from the History. You can also drag a whole cell of the History, by its
     empty part, to bring it in as a box. You can move boxes around, and drop a box onto
     another box to put it inside. To remove a box or an element, drag it to the delete
     zone. A box is removed once it is empty. <strong>Copy</strong> on a box makes a copy
     of it.</p>
     <p>Point at a box, or at an empty part of a cell in the History, to compare it with
     everything else. A solid highlight means one contains the other. Slashes mean they
     share some elements, but neither contains the other.</p>`;

  const predictionPage =
    `<h2>Prediction Trials</h2>
     <p>After the first few machines, the team will bring in <strong>new machines</strong>.
     For each one you'll see a few of its tests, and then answer <strong>Prediction
     trials</strong> about it before the next machine arrives.</p>
     <p>A prediction trial shows the machine with an element it <em>hasn't been tested
     with yet</em>. The machine appears <strong>greyed out</strong> — its response is not
     yet known. Use what you've observed to judge how likely it is that this machine will
     activate with this element.</p>
     <p>Respond using the 4-point scale, then press Continue to reveal the outcome. The
     result is added to the History like any other.</p>
     ${scalePreview}`;

  const practicePage =
    `<h2>Practice</h2>
     <p>Before the real investigation, you'll practice with <strong>two machines</strong>
     and <strong>nine elements</strong> the team has already studied. None of them appear
     again later. The practice has four parts:</p>
     <ol>
       <li><strong>Watch</strong> six screens of test results.</li>
       <li><strong>Tour</strong> your Workbench. Instructions appear at the top of the
       screen, and each step asks you to try one thing.</li>
       <li><strong>Sort</strong> the nine elements on your Workbench.</li>
       <li><strong>Check</strong> your sorting against the groups the team found.</li>
     </ol>
     <p>Elements don't activate machines at random. They come in <strong>groups</strong>,
     and elements in the same group always behave the same way, on every machine. As you
     watch, try to work out <strong>which elements behave alike</strong>: you'll need it to
     sort them.</p>`;

  // The second point is the practice reveal's lesson, repeated on purpose (it is
  // what the main task is about): groups can act as one larger group on a machine.
  const mainPages = [
    `<h2>The Real Investigation</h2>
     <p>Excellent work — you've completed the practice and know how the task works.</p>
     <p>The team now moves on to <strong>new machines</strong> and <strong>new
     elements</strong>. The History and the Workbench start empty again.</p>
     <p>Keep in mind what the practice showed:</p>
     <ul>
       <li>Elements come in <strong>groups</strong>: elements in the same group always
       behave the same way, on every machine.</li>
       <li>Two different groups can <strong>combine into one larger group</strong> on some
       machines — the machine treats them alike — while other machines tell them
       apart.</li>
     </ul>
     <p>Working out the groups, and how they combine, is the key to predicting how a
     machine will respond to elements it hasn't been tested with.</p>`,
    predictionPage,
    `<h2>Your Workbench</h2>
     <p>Your Workbench is there throughout: open it with its tab on the right. Use it to
     keep track as results come in — as in the practice, try to keep elements that behave
     alike close together. Whatever you put on it stays there for the whole
     investigation.</p>
     <p>The investigation begins on the next screen. Good luck, Investigator!</p>`,
  ];

  const introPages = practiceFirst
    ? [welcomePage, assignmentPage, interfacePage, observationPage, practicePage]
    : [welcomePage, assignmentPage, interfacePage, observationPage, workbenchPage, predictionPage];

  function transitionPage(pos) {
    const phase = phases[order[pos]];
    const firstTest = phase === "test" && phases[order[pos - 1]] !== "test";
    if (firstTest) {
      return [`<h2>New Machines</h2>
        <p>Excellent work. The team has brought in <strong>new machines</strong>. For each
        one you'll see a few tests, then predict how it responds to other elements. The
        true outcome is revealed after each prediction.</p>`];
    }
    return [`<h2>Part ${pos + 1}</h2>
      <p>Excellent work. The team is now moving on to the next group of machines.</p>`];
  }

  /* ── Practice: watch two machines, workbench tour, sort, reveal ─────────── */

  const revealEl = document.getElementById("sort-reveal");
  const shortName = (m) => Experiment.machineDisplayName(m).replace(/^Machine\s+/, "M");

  function runPractice(onDone) {
    // The workbench waits for the tour; until then nothing can be dragged.
    document.body.classList.add("workbench-off");
    SortTable.setLocked(true);
    SortTable.setPhase("practice_watch");
    currentBlock = {
      position: 0,
      configIndex: null,
      phase: "practice",
      condition: "practice",
      machines: practice.machines,
      machineRoles: practice.machineRoles,
    };
    Experiment.setElementDisplayLabels(buildLabels(practice.roleToElem));
    Experiment.setBlock(practice.machines);
    Experiment.wipeLeftTable();
    setupLedger(practice.machines, practice.trials);
    practice.trials.forEach((t, i) => { t.title = `Practice ${i + 1} of ${practice.trials.length}`; });
    TrialRunner.onAllDone = () => startTour(onDone);
    TrialRunner.load(practice.trials, { keepResponses: true });
  }

  /** Between the practice screens and the main block: no trial on screen. */
  function beginInterlude() {
    document.body.classList.remove("workbench-off");
    document.body.classList.add("exp2-interlude");
    Experiment.clearCanvas();
    focusEl.replaceChildren();
    gridEl.querySelectorAll(".ledger-current").forEach((el) => el.classList.remove("ledger-current"));
    SortTable.setLocked(false);
  }

  const firstCell = () => [...gridEl.querySelectorAll(".element-box")].find((cell) =>
    cell.querySelector(".element-slot-row") && !cell.classList.contains("ledger-hidden") && cell.style.display !== "none");

  // Each step is done by doing it. Nesting is shown as an option only, with no
  // reason given: the main task asks whether people build hierarchies unprompted.
  const tourSteps = () => [
    { id: "open", target: "#sort-handle",
      text: "This is your <strong>workbench</strong>, a place to sort elements. Click its tab to open it.",
      until: () => SortTable.isOpen() },
    { id: "list", target: "#sort-palette", button: "Next",
      text: "The top lists every element you have seen so far. You can search for one by name." },
    { id: "box", target: "#sort-add",
      text: "Click <strong>+ New box</strong> to make a box.",
      on: (ev) => ev.action === "add_box" },
    { id: "element", target: "#sort-palette .palette-items",
      text: "Drag an element into your box, from this list or from the history on the left.",
      on: (ev) => ev.action === "add_elem" },
    { id: "cell", target: firstCell,
      text: "You can also bring in a whole cell of the history: grab it by an empty part and drag it into the workbench.",
      on: (ev) => ev.action === "add_cell" },
    { id: "nest", target: "#sort-canvas",
      text: "Boxes can also go inside other boxes, if you find that useful. Drag one box onto another.",
      // a box moved into a box, or a cell dropped onto one (on the table it has x, y)
      on: (ev) => (ev.action === "move_in" && ev.box !== undefined) || (ev.action === "add_cell" && ev.x === undefined) },
    { id: "copy", target: () => document.querySelector("#sort-canvas .sort-box:not(.is-empty) > .sort-box-copy"),
      text: "<strong>Copy</strong> on a box makes a copy of it. Try it.",
      on: (ev) => ev.action === "copy_box" },
    { id: "delete", target: "#sort-trash",
      text: "To remove a box or an element, drag it onto the delete zone. Try it.",
      on: (ev) => ev.action === "delete_box" || ev.action === "delete_elem" },
    { id: "compare", target: firstCell,
      text: "Point at an empty part of a cell, or at a box, to compare it with the others. "
        + "<strong>Solid</strong>: one holds all of the other\u2019s elements. <strong>Slashes</strong>: they share only some.",
      on: (ev) => ev.action === "compare" },
    { id: "end", button: "Start sorting",
      text: "That\u2019s everything. Next, the workbench is cleared and you\u2019ll sort these elements yourself." },
  ];

  function startTour(onDone) {
    beginInterlude();
    SortTable.setPhase("tour");
    Tour.run(tourSteps(), { eyebrow: "Workbench tour", onDone: (tourLog) => startSort(tourLog, onDone) });
  }

  function startSort(tourLog, onDone) {
    SortTable.clear();
    SortTable.setPhase("practice_sort");
    SortTable.openWide();
    const beh = PracticeSort.behaviour(practice.trials);
    const total = Object.keys(beh).length;
    const began = Date.now();
    // How many groups there are is not said: forming them is the task.
    const view = Guide.show({
      eyebrow: "Practice",
      html: "Sort these elements. Put elements that behave the same way on every machine in the same box, "
        + "and keep elements that behave alike close together. Use as many boxes as you need.",
      buttons: [{ label: "Done", primary: true, disabled: true, onClick: finish }],
    });
    const update = () => {
      const n = PracticeSort.placed(SortTable.snapshot()).size;
      view.setStatus(n < total ? `${n} of ${total} elements placed` : "Every element is placed.");
      view.button("Done").disabled = n < total;
    };
    const unsubscribe = SortTable.subscribe(update);
    update();

    function finish() {
      unsubscribe();
      const snapshot = SortTable.snapshot();
      // Both machines active first, then each machine alone, then neither.
      const order = (g) => practice.machines.map((m) => (beh[g[0]][m] === "a" ? 0 : 1)).join("");
      const groups = PracticeSort.groups(beh).sort((a, b) => order(a).localeCompare(order(b)));
      const found = PracticeSort.found(snapshot, groups);
      const entry = {
        trialType: "practice_sort",
        _block: currentBlock,
        snapshot,
        groups,
        found,
        exactGroups: found.filter(Boolean).length,
        score: Number(PracticeSort.score(snapshot, beh).toFixed(3)),
        durationMs: Date.now() - began,
        tour: tourLog,
        events: SortTable.getEvents().filter((e) => e.phase === "practice_sort"),
      };
      log.push(entry);
      console.log("[exp2] practice sort:", `score ${entry.score}`,
        `${entry.exactGroups}/${groups.length} groups exact`, snapshot);
      startReveal(entry, beh, onDone);
    }
  }

  function startReveal(entry, beh, onDone) {
    SortTable.setLocked(true);
    SortTable.setPhase("reveal");
    SortTable.openWide();
    PracticeSort.showReveal(revealEl, {
      trueGroups: entry.groups,
      beh,
      machines: practice.machines,
      machineLabel: shortName,
      label: (id) => Experiment.getDisplayLabel(id),
      src: elementSrc,
      foundFlags: entry.found,
    });
    const began = Date.now();
    // The combining is the point (the main task is built on it), so it is said
    // here and again on the main task's first page.
    Guide.show({
      eyebrow: "Practice",
      html: "These are the groups the team found. Notice how they <strong>combine</strong>: a machine can treat "
        + "two different groups as one larger group, while another tells them apart. Point at a group to compare it "
        + "with your boxes.",
      buttons: [{ label: "Continue", primary: true, onClick: () => {
        entry.revealMs = Date.now() - began;
        endPractice();
        onDone();
      } }],
    });
  }

  function endPractice() {
    PracticeSort.hideReveal(revealEl);
    SortTable.clear();
    SortTable.setLocked(false);
    SortTable.close();
    SortTable.setPhase("main");
    palette.clear();
    Guide.hide();
    document.body.classList.remove("exp2-interlude");
  }

  /* ── The session file ───────────────────────────────────────────────────── */

  const startedAt = new Date().toISOString();
  const SESSION_KEY = "exp2:lastSession";

  /**
   * Everything needed to look at this session again (exp2-viewer.html, or
   * SessionReport): the resolved design, every logged entry (each trial with
   * the Workbench right after it) and every Workbench action.
   */
  function buildSession() {
    return {
      format: "bbfl-exp2-session",
      version: 1,
      startedAt,
      savedAt: new Date().toISOString(),
      config: window.CONFIG_PATH ?? null,
      page: location.pathname + location.search,
      viewport: { width: innerWidth, height: innerHeight },
      userAgent: navigator.userAgent,
      practice: practice && {
        machines: practice.machines,
        roleToElem: practice.roleToElem,
        groups: practice.groups,
        machineRoles: practice.machineRoles,
      },
      blocks: order.map((idx, pos) => ({
        position: pos + 1,
        configIndex: idx,
        condition: resolved.blockConditions[idx],
        phase: phases[idx],
        machines: resolved.machineNamesPerBlock[idx],
        machineRoles: resolved.blockMachineRoles?.[idx] ?? null,
        testOrder: resolved.testOrderPerBlock?.[idx] ?? [],
        roleToElem: resolved.roleToElementIdPerBlock[idx],
      })),
      log,
      workbench: { final: SortTable.snapshot(), events: SortTable.getEvents() },
    };
  }

  // The last session stays in this browser, so the viewer can open it.
  function keepSession(session) {
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch { /* storage off or full */ }
  }

  function downloadSession(session) {
    const stamp = session.savedAt.replace(/[-:]/g, "").replace("T", "-").slice(0, 13);
    const url = URL.createObjectURL(new Blob([JSON.stringify(session, null, 1)], { type: "application/json" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `exp2-session-${stamp}.json` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ── End screens ────────────────────────────────────────────────────────── */

  /**
   * The last page. For piloting (debug.showProbeSummary) it carries the report:
   * the practice sort, every prediction, the final Workbench as laid out, and
   * the session file to download or open in the viewer.
   */
  function showDone() {
    const session = buildSession();
    keepSession(session);
    console.log("[exp2] session:", session);
    Introduction.showEndScreen(
      `<h2>All Done</h2>
       <p>Thank you for your participation. You may now close this window.</p>`);
    if (!debug.showProbeSummary) return;
    const { h } = SessionReport;
    const content = document.getElementById("intro-content");
    content.append(h("div", { class: "pilot-report" },
      h("div", { class: "pilot-report-bar" },
        h("div", {},
          h("p", { class: "pilot-report-eyebrow", text: "Pilot report · debug.showProbeSummary" }),
          h("p", { class: "pilot-report-note", text: "Turn showProbeSummary off before running participants." })),
        h("div", { class: "pilot-report-actions" },
          h("button", { type: "button", class: "pilot-btn", text: "Download session file", onclick: () => downloadSession(session) }),
          h("a", { class: "pilot-btn is-primary", href: "exp2-viewer.html?session=last", target: "_blank", rel: "noopener", text: "Open in viewer" }))),
      SessionReport.summary(session)));
  }

  function endExperiment() {
    const { correct, total } = PredictionScore.getStats();
    const scoreHtml = total > 0
      ? `<p>You got <strong>${correct} out of ${total}</strong> predictions correct (${Math.round((correct / total) * 100)}%).</p>`
      : "";
    console.log("[exp2] full log:", log);  // the reflection is appended to this array
    Introduction.showEndScreen(
      `<h2>Thank You!</h2>
       <p>You have completed the experiment. Your responses have been recorded.</p>
       ${scoreHtml}
       <p>We greatly appreciate your time and effort. Before finishing, please answer the following question:</p>
       <p><strong>How did you decide on your predictions? Did you notice that two groups of elements sometimes behaved as one larger group on some machines but not on others? If you used the Workbench, how did you organize it?</strong></p>
       <textarea id="reflection-text" class="reflection-textarea" rows="6"
         placeholder="Write your answer here (you can be as brief or as detailed as you like)..."></textarea>
       <button type="button" class="debrief-ack-btn">Submit &amp; Continue</button>`,
    );
    document.querySelector(".debrief-ack-btn").addEventListener("click", () => {
      const reflection = { trialType: "reflection", text: document.getElementById("reflection-text").value.trim() };
      log.push(reflection);
      // TODO: POST the session when the Exp 2 backend endpoint exists.
      console.log("[exp2] reflection:", reflection.text);
      // No debriefing yet. TODO for paid mode: Exp 2's own Prolific completion link.
      showDone();
    });
  }

  /* ── Flow ───────────────────────────────────────────────────────────────── */

  function runFrom(pos) {
    if (pos >= order.length) { endExperiment(); return; }
    const start = () => launchBlock(pos, () => runFrom(pos + 1));
    if (pos === 0 || skipTransitions) {
      start();
    } else {
      Introduction.start(transitionPage(pos), start, { finalButton: "Continue" });
    }
  }

  const startMain = () => runFrom(0);
  const afterIntro = practiceFirst
    ? () => runPractice(() => Introduction.start(mainPages, startMain, { finalButton: "Begin the investigation" }))
    : startMain;

  // No consent yet (buildConsentPages in experiment2.js has Exp 1's form).
  if (skipIntro) {
    afterIntro();
  } else {
    Introduction.start(introPages, afterIntro, { finalButton: practiceFirst ? "Start practice" : "Begin" });
  }

})();
