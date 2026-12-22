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
 * Probe trials (type "probe") show their outcome after the answer, or, with
 * "outcomes": "atEnd" on the block (Exp 2c, 2026-12-17), one by one after the last
 * prediction. With debug.showProbeSummary, the end screen lists each probe response next to the
 * join/refine model's prediction (for piloting only — turn it off for real
 * participants).
 *
 * Flow: cover story and instructions (Exp 1's alien machines) → practice →
 * main-task pages → blocks, each with its feedback question → done.
 *
 * Real participants (config "participants", Exp 2c; user 2026-12-22): Exp 1's paid consent
 * form comes first, with the config's bonus rule; on "I Agree" the session starts on the
 * server (exp2-server.js) and every logged entry is saved with the Workbench layout. At the
 * end: the session is saved, Exp 1's debriefing page for everyone, then Prolific's
 * completion link (participants.prolificCompletionCode; while it is unset the last page
 * says so). Test mode has none of this.
 *
 * ?test=1 (2026-12-17) is the engine's test mode (testMode in experiment2.js): it opens
 * on the first block with nothing drawn at random and only the same-behaviour checks.
 * The header shows a tag and the session file says testMode.
 *
 * Separate parts (the first Exp 2c): when every block has its own elements,
 * randomization.shuffleBlocks puts them in random order, and each is a part: the
 * History, the Workbench and the element list start empty, the part ends with its
 * own feedback question, and the Workbench at its end is kept (blocks[].workbenchAtEnd).
 * Every session is kept in localStorage and, with debug.showProbeSummary, the
 * last page shows a report and offers the session file (exp2-report.js,
 * exp2-viewer.html).
 *
 * With config.practice, the main block is preceded by a practice (Exp 2c, user
 * 2026-12-10): practice observations with Exp 1's tooltips; the types page and the
 * Workbench tour; the prediction page, the practice types shown on the Workbench, and
 * prediction practice on a third machine with tooltips; the "types can combine" page;
 * the attention-check page (outcome checks and same-behaviour checks) and three
 * practice checks (one only lets the wrong answer be picked). Practice trials carry
 * their stage as their segment ("watch", "predict", "attention"). With
 * practice.sortTask the tour is followed by a sort and the actual types
 * (exp2-guide.js, exp2-practice.js). Skip the practice with debug.skipPractice or
 * ?skipPractice in the URL (piloting).
 */

(async function runHierarchyExperiment() {

  const resolved = await BlockConfig.resolve();
  const { debug, randomization = {} } = resolved;

  const skipIntro       = debug.skipIntro       ?? false;
  // Real participants: consent, saving to the server, debrief, Prolific (testMode drops it).
  const participants = debug.testMode ? null : resolved.participants;
  const skipTransitions = debug.skipTransitions ?? false;
  const { practice } = resolved;
  const nextBtn = document.getElementById("next-trial-btn");
  const practiceFirst = Boolean(practice) && !debug.skipPractice
    && !new URLSearchParams(location.search).has("skipPractice");

  // Attention checks: a number n ends the session at wrong answer n + 1 (retries
  // count); none means a wrong answer is only recorded and tried again.
  const failLimit = Number.isFinite(debug.attentionFailLimit) ? debug.attentionFailLimit : Infinity;
  TrialRunner.attentionFailLimit = failLimit;
  const isAttention = (t) => t._trialType === "attention_check";
  // The practice comes in stages (Exp 2c), each trial tagged with its stage as its
  // segment: "watch", "attention", "predict". Untagged trials (Exp 2b) are all "watch".
  const stageOf = (t) => t._meta?.segment ?? (isAttention(t) ? "attention" : "watch");
  const practiceStage = (stage) => (practice ? practice.trials.filter((t) => stageOf(t) === stage) : []);
  const practiceAttention = practiceFirst && practiceStage("attention").length > 0;
  const practicePredict = practiceFirst && practiceStage("predict").length > 0;
  const hasAttention = practiceAttention || resolved.blocks.some((b) => b.some(isAttention));
  const practiceSort = Boolean(practice?.sortTask);
  // "outcomes": "atEnd": the instructions say when the outcomes come.
  // ... or, with "screens": "list" (Exp 2c, 2026-12-17), a whole History cell per screen,
  // as a list to scroll.
  const asList = Boolean(resolved.screensAsList);
  const outcomesLater = resolved.blocks.some((b) => b.some((t) => t._trialType === "outcome"));
  // The bonus (Exp 2c, 2026-12-17): enough right predictions in the main task.
  const { bonus } = resolved;
  const nPredictions = resolved.blocks.flat().filter((t) => t._trialType === "probe").length;
  // Which kinds of attention check there are: about one result, about a pair (Exp 2c has
  // only pairs since 2026-12-17).
  const allChecks = [...resolved.blocks.flat(), ...(practice?.trials ?? [])].filter(isAttention);
  const pairsOnly = allChecks.length > 0 && allChecks.every((t) => t._checkKind === "same");
  const nChecks = Math.max(0, ...resolved.blocks.map((b) => b.filter(isAttention).length));
  // Exp 2b shows several results of one machine per screen; Exp 2c one result per screen.
  const multiScreens = [...resolved.blocks.flat(), ...(practice?.trials ?? [])]
    .some((t) => t._trialType === "observation" && (t.specs?.length ?? 0) > 1);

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
  let order = phases.map((p, i) => (p === "test" ? shuffledTest[k++] : i));
  // randomization.shuffleBlocks (Exp 2c): every block in random order (counterbalancing).
  if (randomization.shuffleBlocks) {
    order = [...order];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
  }
  if (debug.testMode) {
    const tag = Object.assign(document.createElement("div"), { id: "test-mode-tag", textContent: "Test mode" });
    document.getElementById("trial-header").append(tag);
  }
  console.log("[exp2] block order:", order.map((i) => resolved.blockConditions[i] ?? i).join(" → "));

  // Blocks with their own elements (Exp 2c) are separate parts: each starts with an
  // empty Workbench and ends with its own feedback question.
  const elemSet = (idx) => new Set(Object.values(resolved.roleToElementIdPerBlock[idx] ?? {}).map(String));
  const sharesWithLast = (pos) => pos > 0 && [...elemSet(order[pos])].some((id) => elemSet(order[pos - 1]).has(id));
  // A block that draws its own elements is a part of its own even when it shares a few with
  // the last (Exp 2c, user 2026-12-17: parts may share elements, never machines).
  const newElements = (pos) => pos > 0 && (resolved.partsOwnElements || !sharesWithLast(pos));
  const separateParts = order.length > 1 && order.every((_, pos) => pos === 0 || newElements(pos));
  const nParts = order.length;
  // One part (Exp 2c since 2026-12-22, "machinesPage"): it still opens on the page with its
  // machines and elements, with no part number.
  const machinesPage = Boolean(resolved.machinesPage) && nParts === 1;
  const partPages = separateParts || machinesPage;
  const workbenchAtEnd = [];  // per position: the Workbench when that block ended

  /* ── Logging ─────────────────────────────────────────────────────────────── */

  const log = [];
  let currentBlock = null;

  /* ── Saving to the server (real participants only; Exp2Server.active after consent) ── */

  const SCALE_CODE = [2, 1, -1, -2];  // scale 1 "definitely active" = +2 ... 4 = -2, as in Exp 1
  const rowsPerBlock = {};
  const labelsOf = (block) => (block?.phase === "practice" ? practice?.labels
    : resolved.labelsPerBlock?.[block?.configIndex]) ?? {};

  /** One row of exp2_trials, in the form of Exp 1's trials table, plus Exp 2's columns. */
  function trialRow(entry) {
    const meta = entry._meta ?? {};
    const block = entry._block ?? {};
    const labels = labelsOf(block);
    const label = (id) => (id == null ? null : labels[String(id).toUpperCase()] ?? null);
    const roles = String(meta.role ?? "").split(",").filter(Boolean);
    // Several elements: an observation screen's list, or the two of a pair check.
    const elements = meta.items
      ? meta.items.map((it) => ({ role: it.role, elemId: it.elemId, label: label(it.elemId), state: it.state }))
      : meta.elemId2 ? [meta.elemId, meta.elemId2].map((id, i) => ({ role: roles[i] ?? null, elemId: id, label: label(id) }))
      : null;
    const isScale = entry.trialType === "probe" || entry.trialType === "prediction";
    const correct = isScale ? entry.predictionCorrect ?? null
      : entry.trialType === "attention_check" ? entry.attentionPassed ?? null : null;
    const key = block.position ?? "none";
    rowsPerBlock[key] = (rowsPerBlock[key] ?? 0) + 1;
    const { sortTable, workbench, _block, ...rest } = entry;
    return {
      blockNum: block.position ?? null,  // 0: the practice; then the parts, in the order shown
      blockCondition: block.condition ?? null,
      phase: block.phase ?? null,
      trialNum: rowsPerBlock[key],
      trialType: entry.trialType,
      segment: meta.segment ?? null,
      testType: meta.testType ?? null,
      machineSlot: entry.machine ?? null,
      elementRole: meta.role ?? null,
      elementId: meta.elemId ?? null,
      displayLabel: elements ? elements.map((e) => e.label).join(",") : label(meta.elemId),
      elements,
      correctAnswer: meta.correctAnswer ?? null,
      responseRaw: entry.response != null ? String(entry.response) : null,
      responseCoded: isScale && typeof entry.response === "number" ? SCALE_CODE[entry.response - 1] ?? null
        : entry.trialType === "attention_check" && correct != null ? Number(correct) : null,
      correct,
      critical: Boolean(meta.critical),
      model: meta.model ?? null,
      modelLocalNeg: meta.modelLocalNeg ?? null,
      modelLargerGivesWay: meta.modelLargerGivesWay ?? null,
      rtMs: entry.continueRT ?? entry.nextRT ?? null,
      firstResponseMs: entry.firstScaleTime ?? null,
      hoverLog: entry.hoverLog?.length ? JSON.stringify(entry.hoverLog) : null,
      workbench: workbench ?? SortTable.layout(),
      workbenchOpened: entry.workbenchUse?.opened ?? null,
      workbenchOpenMs: entry.workbenchUse?.openMs ?? null,
      entry: rest,
    };
  }

  /** Log an entry and, for real participants, save it. */
  function record(entry) {
    log.push(entry);
    if (Exp2Server.active) Exp2Server.trial(trialRow(entry));
  }

  /** Every block's role -> element -> letter (Exp 1's element_mappings); the practice is block 0. */
  function saveMappings() {
    const rows = (roleToElem, labels) => Object.entries(roleToElem ?? {}).map(([role, elemId]) => ({
      role,
      elementId: elemId,
      displayLabel: labels?.[String(elemId).toUpperCase()] ?? null,
      majorClass: String(elemId).replace(/\d+$/, ""),
      minorVariant: parseInt(String(elemId).match(/\d+$/)?.[0] ?? "1", 10),
    }));
    if (practiceFirst) Exp2Server.mappings(0, "practice", rows(practice.roleToElem, practice.labels));
    order.forEach((idx, pos) => Exp2Server.mappings(pos + 1, resolved.blockConditions[idx],
      rows(resolved.roleToElementIdPerBlock[idx], resolved.labelsPerBlock?.[idx])));
  }

  TrialRunner.onTrialComplete = (entry) => {
    entry._block = currentBlock;
    // The Workbench right after every screen, so a session can be stepped through; the
    // layout has every box and element with its position (saved with the row).
    entry.sortTable = SortTable.snapshot();
    entry.workbench = SortTable.layout();
    // Whether the participant had the Workbench open on this screen before answering
    // (user, 2026-12-22), measured before the page retracts it below: open when the screen
    // came up, or opened on it; for how long; open at the moment of the answer.
    const now = SortTable.openStats(), start = screenWorkbench ?? now;
    entry.workbenchUse = {
      opened: start.open || now.openings > start.openings,
      openMs: Math.round(now.openMs - start.openMs),
      openings: now.openings - start.openings,
      openAtStart: start.open,
      openAtAnswer: now.open,
    };
    const isPrediction = entry.trialType === "probe" || entry.trialType === "prediction";
    if (isPrediction) showOutcome(entry);
    if (entry.trialType === "attention_check" && entry.attentionPassed) showCheckOutcome(entry);
    // Every submitted prediction or attention check, right or wrong, retracts the
    // workbench, so what comes next shows (user, 2026-12-10 and 2026-12-17). Logged as a
    // slide "by page".
    if ((isPrediction || entry.trialType === "attention_check") && SortTable.isOpen()) SortTable.close();
    record(entry);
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
    const session = buildSession();
    keepSession(session);  // ended early (attention checks): keep what there is
    if (Exp2Server.active) {
      Exp2Server.complete({ terminated: true, bonus: bonusResult(), workbenchEvents: SortTable.getEvents(), session });
    }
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
    if (canvasEl.classList.contains("obs-list")) { fitList(rows); return; }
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

  /**
   * A list of results, scrolled between the banner and the bar with the button. The
   * machines are the same size on every list: small enough for four to fit, big enough to
   * read (user, 2026-12-17), and a longer list shows part of the fifth, so it is plain
   * that it goes on. Until the last row has been on screen the button waits, and a note
   * beside it says how many results are still below.
   */
  function fitList(rows) {
    canvasEl.style.setProperty("--obs-zoom", "1");
    const natural = rows[0].getBoundingClientRect();
    const gap = 10, pad = 24;
    const forRows = (n) => (canvasEl.clientHeight - pad - gap * Math.ceil(n - 1)) / (n * natural.height);
    const [SMALLEST, LARGEST, ROWS] = [0.36, 0.5, 4.4];
    const size = Math.min(LARGEST, (canvasEl.clientWidth - pad) / natural.width, Math.max(SMALLEST, forRows(ROWS)));
    // A list that only just doesn't fit is made to fit.
    const fitAll = forRows(rows.length);
    const fits = fitAll >= size * 0.93;
    const zoom = fits ? Math.min(size, fitAll) : size;
    canvasEl.style.setProperty("--obs-zoom", zoom.toFixed(3));
    // Meant to fit: take off the last few pixels the estimate misses.
    if (fits && canvasEl.scrollHeight > canvasEl.clientHeight) {
      canvasEl.style.setProperty("--obs-zoom", (zoom * (canvasEl.clientHeight - 4) / canvasEl.scrollHeight).toFixed(3));
    }
    watchList();
  }

  const moreBtn = Object.assign(document.createElement("button"), { id: "list-more", type: "button", hidden: true });
  document.getElementById("trial-bottom").append(moreBtn);
  let listSeen = true;  // the whole list has been on screen (or this isn't a list)

  function watchList() {
    if (!canvasEl.classList.contains("obs-list")) return;
    const bottom = canvasEl.getBoundingClientRect().bottom;
    const below = [...canvasEl.querySelectorAll(".machine-row")]
      .filter((row) => row.getBoundingClientRect().bottom > bottom + 12).length;
    if (!below) listSeen = true;
    nextBtn.disabled = !listSeen;
    moreBtn.hidden = listSeen;
    moreBtn.textContent = `Scroll down: ${below} more result${below === 1 ? "" : "s"}`;
  }
  canvasEl.addEventListener("scroll", watchList);
  moreBtn.addEventListener("click", () => {
    if (SortTable.isOpen()) SortTable.close();  // it covers the list
    canvasEl.scrollBy({ top: canvasEl.clientHeight * 0.8, behavior: "smooth" });
  });

  const palette = ElementPalette.create(document.getElementById("sort-palette"), {
    title: "Elements so far",
    onSearch: (query, matches) => SortTable.record("search", { query, matches: matches.length }),
  });

  function addToPalette(trial) {
    [...(trial.specs ?? []).map((spec) => spec.elems?.[0]), trial.question?.elem, trial.question?.elem2]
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

  /** An outcome screen (a prediction's outcome, held back until the last one was answered). */
  function showLaterOutcome(trial) {
    const ok = Boolean(trial._question._predictionCorrect);
    const note = focusNote(ok ? "Your prediction was correct." : "Your prediction was incorrect.");
    note.classList.add("trial-outcome", ok ? "is-correct" : "is-incorrect");
    focusEl.append(note);
    if (SortTable.isOpen()) SortTable.close();  // a result is on screen: the machine should show
  }

  /** A correct attention check, said in the banner as a prediction's outcome is. */
  function showCheckOutcome(entry) {
    const state = entry.specs?.[0]?.states?.[0];
    const note = focusNote(entry._meta?.checkKind === "same" || !state
      ? "Correct."
      : `Correct: it ${state === "a" ? "activated" : "stayed idle"}.`);
    note.classList.add("trial-outcome", "is-correct");
    focusEl.append(note);
    fitCanvas();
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

  // Per-stage guidance (the practice's tooltips): called after each trial is drawn.
  // trialSeq counts trials started, so a delayed tooltip can tell it is still on its trial.
  let trialHook = null;
  // The Workbench at the start of the screen on view (SortTable.openStats()).
  let screenWorkbench = null;
  let trialSeq = 0;

  TrialRunner.onTrialStart = (trial, index) => {
    screenWorkbench = SortTable.openStats();
    if (currentBlock?.phase === "practice" && index === TrialRunner.length - 1) {
      document.getElementById("next-trial-btn").textContent = "Continue";
    }
    addToPalette(trial);
    showFocus(trial);
    if (trial._trialType === "outcome") showLaterOutcome(trial);
    // "Prediction 1 of 3" stands where an open workbench would cover it.
    if (trial._trialType === "cover" && SortTable.isOpen()) SortTable.close();
    canvasEl.classList.add("fit-rows");
    const several = trial.type !== "question" && (trial.specs?.length ?? 0) > 1;
    canvasEl.classList.toggle("multi-obs", several && !asList);
    canvasEl.classList.toggle("obs-list", several && asList);
    listSeen = !(several && asList);
    moreBtn.hidden = true;
    canvasEl.scrollTop = 0;
    fitCanvas();
    markLedger(trial.question?.machine ?? trial.specs?.[0]?.machines?.[0]);
    trialSeq++;
    trialHook?.(trial, index);
  };

  // Labels are the element ids themselves (e.g. "J3"), so a base's two symbols
  // read as two members of one family (J1, J3). With elements.labels = "letters"
  // (Exp 2c) the engine draws a letter per element instead (resolved.labelsPerBlock).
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
    if (newElements(pos)) {
      // New elements: what was on the Workbench is about other elements.
      SortTable.clear();
      SortTable.close();
      palette.clear();
    }
    SortTable.setPhase(nParts > 1 ? `main_${pos + 1}` : "main");
    Experiment.setElementDisplayLabels(resolved.labelsPerBlock?.[idx] ?? buildLabels(resolved.roleToElementIdPerBlock[idx]));
    Experiment.setBlock(resolved.machineNamesPerBlock[idx]);
    Experiment.wipeLeftTable();
    setupLedger(resolved.machineNamesPerBlock[idx], resolved.blocks[idx]);
    PredictionScore.reset();
    TrialRunner.onAllDone = () => {
      workbenchAtEnd[pos] = SortTable.snapshot();
      onDone();
    };
    TrialRunner.load(resolved.blocks[idx], { keepResponses: true });
  }

  /* ── Instruction pages: the Exp 1 cover story (alien machines) ─────────── */

  /*
   * Order (user, 2026-12-10). Exp 1 showed that people can build types from how
   * elements behave, so Exp 2 gives that as a starting point instead of testing it:
   *   cover story, assignment, interface (machine, element, History)
   *   observation trials → practice observations (Exp 1's guided tooltips)
   *   attention checks: what they ask, how many wrong answers end the session
   *     → two practice checks (the second lets only the wrong answer be picked)
   *   types: work them out from the results; the Workbench is where you can review
   *     your type assignments → Workbench tour
   *   types sometimes help predict → prediction trials → practice predictions
   *   the real investigation.
   * Every page of Exp 1's introduction is kept, with "History" for its "Knowledge Table".
   */

  const { ENERGY_ELEM_ID, elemImg, canvasPreview, scalePreview, binaryPreview } = PageHelpers;
  const EI = (size) => elemImg(ENERGY_ELEM_ID, size);
  const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
  const word = (n) => WORDS[n] ?? String(n);
  const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth"];

  // Pilot participants took the Workbench for something they had to get right. It is
  // a tool: said wherever it is introduced (user, 2026-12-10).
  // Kept to a sentence (user, 2026-12-10: less text, explain things in context).
  const TOOL_NOTE =
    `<p>The Workbench is <strong>a tool for you</strong>, like scratch paper: it isn't scored,
     and there is no correct arrangement to build.</p>`;

  // How many wrong answers end the session, from the limit in force.
  // Short (user, 2026-12-17: fewer words in the introduction).
  const failRule = !Number.isFinite(failLimit)
    ? "After a wrong answer you look it up in the History and try again."
    : failLimit === 0
      ? "A wrong answer <strong>ends the session early</strong>."
      : `After a wrong answer you try again; the <strong>${ORDINALS[failLimit] ?? `${failLimit + 1}th`}</strong> wrong
         answer, retries included, <strong>ends the session early</strong>.`;

  // The interface preview uses a machine and an element this session never
  // shows, so the example result can't contradict (or give away) a real one.
  function previewPair() {
    const shown = [...resolved.machineNamesPerBlock.flat(), ...(practice?.machines ?? [])];
    const machine = (resolved.machinePool ?? []).map((id) => `m${id}`).find((m) => !shown.includes(m)) ?? shown[0];
    const ids = new Set([
      ...resolved.roleToElementIdPerBlock.flatMap((map) => Object.values(map)),
      ...Object.values(practice?.roleToElem ?? {}),
    ].map((id) => String(id).toUpperCase()));
    const families = new Set([...ids].map((id) => id.replace(/\d+$/, "")));
    // A symbol from a family the session doesn't use; if it uses all 20, one it doesn't show.
    const all = [..."ABCDEFGHIJKLMNOPQRST"].flatMap((f) => [1, 2, 3, 4].map((v) => `${f}${v}`));
    const elem = all.find((id) => !families.has(id[0])) ?? all.find((id) => !ids.has(id)) ?? "A1";
    return { machine, elem };
  }
  const preview = previewPair();

  /** A practice element as on screen: its symbol and its letter. */
  function practiceElem(id) {
    const label = practice?.labels?.[String(id).toUpperCase()] ?? String(id).toUpperCase();
    return `<span class="intro-elem-inline">${elemImg(id, 22)}<strong>${label}</strong></span>`;
  }
  const list = (ids) => ids.map(practiceElem).join(" and ");

  // The types page's example: the first practice machine's two active and two idle elements.
  function practiceExample() {
    const first = practiceStage("watch")[0]?.specs?.[0]?.machines?.[0];
    if (!first) return "";
    const label = (id) => practice.labels?.[String(id).toUpperCase()] ?? String(id);
    const by = (state) => practiceStage("watch").flatMap((t) => t.specs)
      .filter((s) => s.machines[0] === first && s.states[0] === state)
      .map((s) => s.elems[0]).sort((a, b) => byLabel(label(a), label(b)));
    const [act, idl] = [by("a"), by("r")];
    if (act.length < 2 || idl.length < 2) return "";
    return `<p>For example, in the practice, <strong>${Experiment.machineDisplayName(first)}</strong> activated with
      ${list(act)}, and stayed idle with ${list(idl)}. So ${list(act)} may be one type, and ${list(idl)}
      another.</p>`;
  }

  // Short (user, 2026-12-17: fewer words; what the practice shows in place is left to it).
  const welcomePage =
    `<h2>Welcome, Investigator</h2>
     <p>Your team has found a cache of <strong>alien machines</strong>, and small objects called
     <strong>elements</strong>, each with its own symbol.</p>
     <p>With the right element, a machine <span class="intro-highlight hl-orange">activates</span>
     and makes an ${EI(20)} <strong>Energy element</strong>. With the wrong one, it stays
     <span class="intro-highlight hl-blue">idle</span>. A machine always responds the same way to
     the same element.</p>
     <p>Your mission: <strong>figure out which elements activate each machine</strong>.</p>`;

  const assignmentPage =
    `<h2>Your Assignment</h2>
     <p>You'll watch the team test machines with elements, then <strong>predict</strong> how a
     machine responds to an element it hasn't been tested with.${hasAttention ? ` Along the way,
     <strong>attention checks</strong> ask about what you've seen.` : ""}</p>
     ${practiceFirst ? `<p>A short <strong>practice</strong> shows you how it all works. Its machines and
     elements don't appear again later.</p>` : ""}`;

  const interfacePage =
    `<h2>The Interface</h2>
     <p>The screen has two panels. Here's a quick orientation before your first trial.</p>
     <h3>Right — the Canvas</h3>
     <p>The main area on the right shows the current trial: the machine on the left, the
     element placed on top of it, and the output module on the right (which receives the
     ${EI(18)} Energy element when the machine activates). ${multiScreens
    ? `A screen often shows the same machine with several elements${asList ? ", one below the other: scroll down to see them all" : " at once"}. The line at the top of the screen sums up what happened.`
    : "Each screen shows one test: one machine with one element. A caption beneath, and the line at the top of the screen, describe the outcome."}</p>
     ${canvasPreview(preview.machine, "a", { elem: preview.elem, token: ENERGY_ELEM_ID })}
     <h3>Left — the History</h3>
     <p>The panel on the left is your <strong>History</strong>. It records everything you've
     observed. It has one row per machine and two columns:</p>
     <ul>
       <li><span class="intro-highlight hl-orange">Active</span> — elements that activated
       this machine.</li>
       <li><span class="intro-highlight hl-blue">Idle</span> — elements this machine stayed
       idle for.</li>
     </ul>
     <p>Entries are added automatically as you observe, and every machine keeps its row,
     so you can look back at any of them at any time. You can hover over any element — on
     the canvas, at the top of the screen, or in the History itself — to cross-highlight all
     its appearances.</p>`;

  const observationPage =
    `<h2>Observation Trials</h2>
     <p>Your team's field agents have been running experiments — inserting different
     elements into each machine and recording what happens. The results they've collected
     are what you'll be reviewing in <strong>Observation trials</strong>.</p>
     <p>In each observation trial, you'll see a machine being tested with ${multiScreens ? "a few elements" : "an element"} and
     the outcome${multiScreens ? " for each" : ""}: either the machine
     <span class="intro-highlight hl-orange">activates</span> and produces an Energy
     element, or it stays <span class="intro-highlight hl-blue">idle</span>. The result
     is automatically logged in the History on the left.</p>
     <p>Your job: <strong>pay close attention</strong>. The observations are your only
     source of evidence — the more carefully you track each result, the better prepared
     you'll be for what comes next.</p>
     ${practiceFirst ? `<p>Let's start with a few practice observations. The practice machines and elements
     don't appear again later.</p>` : ""}`;

  // With practice checks, the page is short: the tooltips on the practice checks show
  // each kind in place (user, 2026-12-10: less text, explain things in context).
  const attentionPage = practiceAttention
    ? `<h2>Attention Checks</h2>
     ${pairsOnly
    ? `<p><strong>Attention checks</strong> show you two elements and ask whether they have behaved the
     same way on every machine that has tested both. The answer is always in your History on the left. Let's
     practice with ${word(practiceStage("attention").length)}.</p>`
    : `<p><strong>Attention checks</strong> ask about results you've <em>already seen</em>, so the
     answer is always in your History on the left. There are two kinds: ${word(practiceStage("attention").length)} practice checks
     show you both.</p>`}
     <div class="intro-callout callout-gray">
       In the real experiment there are ${word(nChecks)} attention checks${separateParts ? " in each part" : ""}. ${failRule}
     </div>`
    : `<h2>Attention Checks</h2>
     <p><strong>Attention Checks</strong> verify that you were paying close attention to
     the observations. They ask about what you have <em>already seen</em>, so the answer is in
     your History on the left.</p>
     ${pairsOnly ? "" : `<h3>Did this machine activate?</h3>
     <p>The first kind asks about one result: did this machine activate or stay idle with this
     element? The machine appears <strong>greyed out</strong>. Click
     <span class="intro-highlight hl-orange">Active</span> if the machine activated with that
     element, or <span class="intro-highlight hl-blue">Idle</span> if it stayed idle.</p>
     ${binaryPreview}
     <h3>Did these two elements behave the same way?</h3>`}
     <p>${pairsOnly ? "Each one" : "The second kind"} shows two elements and asks whether they have behaved the same way on
     every machine that has tested both. Click <strong>Yes</strong> if each of those machines did the same
     thing with both of them, or <strong>No</strong> if one of them treated them differently. Hover over
     each element to find its entries in the History.</p>
     <div class="intro-binary-preview is-pair">
       <button class="binary-btn binary-btn--accept" type="button" disabled>Yes</button>
       <button class="binary-btn binary-btn--reject" type="button" disabled>No</button>
     </div>
     <div class="intro-callout callout-gray">
       In the real experiment there are ${word(nChecks)} attention checks${separateParts ? " in each part" : ""}. ${failRule}
     </div>`;

  // Item 1 (user, 2026-12-10): elements of a type behave identically, and types can
  // belong to a bigger type whose elements also behave identically (on some machines).
  // The Workbench is introduced as a way to organize the observations.
  // Short (user, 2026-12-10): the tour then shows the Workbench in place.
  const typesPage =
    `<h2>Types of Elements</h2>
     <p>Elements come in <strong>types</strong>: elements of the same type <strong>behave
     identically</strong>.</p>
     ${practiceFirst ? practiceExample() : ""}
     ${practiceFirst
    ? `<p>Next, a short tour of your <strong>Workbench</strong>, where you can sort elements into types.
       It isn't scored.</p>`
    : `<p>Your <strong>Workbench</strong> is where you can sort elements into types.</p>${TOOL_NOTE}`}`;

  // Without the practice, this page is all the workbench instruction there is.
  const workbenchPage =
    `<h2>The Workbench</h2>
     <p>The tab on the right edge of the screen opens your <strong>Workbench</strong>, a
     place to organize your observations by sorting elements into boxes. Drag the tab to
     slide it out as far as you like, or click it to open and close it.</p>
     ${TOOL_NOTE}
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

  // Item 2 (user, 2026-12-10): before the prediction practice the Workbench shows the
  // practice types directly; participants point at the boxes, and tooltips show how the
  // types answer the two practice predictions.
  // With prediction practice the page is two sentences: the tooltips on the first
  // practice prediction explain the screen and the scale in place.
  const predictionPage = practicePredict
    ? `<h2>Predictions</h2>
     <p>Next, ${word(practiceStage("predict").filter((t) => t._trialType === "prediction").length)} practice
     <strong>predictions</strong>. Your Workbench will show the practice's types to help you.</p>`
    : `<h2>Types and Predictions</h2>
     <p>Knowing the types helps you predict how a machine will respond to an element it
     hasn't been tested with: if a machine activated with one element of a type, it will
     activate with the others of that type too.</p>
     <h3>Prediction Trials</h3>
     <p>You're shown a machine and an element that <em>hasn't been tested with it yet</em>.
     The machine appears <strong>greyed out</strong> — its response is not yet known. Use what
     you've observed to judge how likely it is that this machine will activate with this
     element.</p>
     <p>Respond using the 4-point scale, then press Continue. ${outcomesLater
    ? "The outcomes are shown after your last prediction, and added to the History like any other result."
    : "The outcome is then shown, and added to the History like any other result."}</p>
     ${scalePreview}`;

  // After the prediction practice (user, 2026-12-10): types can interact and combine, so
  // the real task is harder. It doesn't say when the types settle a prediction.
  const combinePage =
    `<h2>Types Can Combine</h2>
     <p>In the practice, each type behaved on its own. In the real investigation, types
     sometimes <strong>combine</strong> into a bigger type: some machines treat them as one,
     others tell them apart. So <strong>think carefully</strong> before you predict.</p>`;
  // With practice checks, their tooltips explain them: one line leads in (user, 2026-12-17).
  const combineAndChecks = practiceAttention
    ? `${combinePage}<p>Next, ${word(practiceStage("attention").length)} practice <strong>attention checks</strong>.</p>`
    : combinePage;

  // The second point is the lesson the main task is about, said on purpose: types can
  // act as one bigger type on a machine. A flat practice doesn't show it, so it is only
  // said here.
  const practiceBeh = practice ? PracticeSort.behaviour(practice.trials) : {};
  const practiceJoins = Boolean(practice)
    && PracticeSort.anyMachineJoins(PracticeSort.groups(practiceBeh), practiceBeh, practice.machines);
  // One page (user, 2026-12-10: less text): what changes, the two points about types,
  // the Workbench as a tool, and the attention rule.
  const nChecksAll = resolved.blocks.reduce((n, b) => n + b.filter(isAttention).length, 0);
  const mainPages = [
    `<h2>The Real Investigation</h2>
     <p>${separateParts
    ? `The investigation has <strong>${word(nParts)} parts</strong>. The History and the Workbench start
       empty in each part.`
    : "The History and the Workbench start empty again."}</p>
     <ul>
       <li>Elements of the same <strong>type</strong> behave identically.</li>
       <li>Types can combine into a <strong>bigger type</strong> on some machines.</li>
     </ul>
     ${bonus ? `<p>${separateParts ? `Each part ends with predictions, <strong>${word(nPredictions)} in all</strong>.`
    : `You'll make <strong>${word(nPredictions)} predictions</strong>.`} Get at least
     <strong>${word(bonus.minCorrect)}</strong> right and you earn a <strong>bonus</strong>.</p>` : ""}
     ${hasAttention ? `<p>There are <strong>${word(nChecksAll)} attention checks</strong>. ${failRule}</p>` : ""}
     <p>The Workbench (the tab on the right) isn't scored: use it however it helps.</p>`,
  ];

  const attentionPages = hasAttention ? [attentionPage] : [];
  // With the practice, its tooltips show the screen, the History and the observations in
  // place, so the pages that described them are left out (user, 2026-12-17).
  const introPages = practiceFirst
    ? [welcomePage, assignmentPage]
    : [welcomePage, assignmentPage, interfacePage, observationPage, typesPage, workbenchPage, predictionPage,
      combinePage, ...attentionPages];

  // A very short page before each part (user, 2026-12-17): the machines, each with its
  // receptacle as on the trial screens (greyed, so none reads as active or idle), and the
  // elements with their letters, in the History's alphabetical order (no types shown). From
  // part 2 on: the parts are unrelated, so what was learned before can be forgotten.
  function partPage(pos) {
    const idx = order[pos];
    const machines = resolved.machineNamesPerBlock[idx];
    const labels = resolved.labelsPerBlock?.[idx] ?? buildLabels(resolved.roleToElementIdPerBlock[idx]);
    const label = (id) => String(labels[id] ?? id);
    const elems = [...new Set(Object.values(resolved.roleToElementIdPerBlock[idx]).map((id) => String(id).toUpperCase()))]
      .sort((a, b) => label(a).localeCompare(label(b)));
    const cols = machines.length <= 4 ? machines.length : Math.ceil(machines.length / 2);
    return `<h2>${nParts > 1 ? `Part ${pos + 1} of ${nParts}` : "The Machines"}</h2>
      <p>${pos > 0 ? `This part is <strong>not related</strong> to ${pos > 1 ? "the earlier parts" : "part 1"}, so you can
        forget what you learned there. ` : ""}The machines and elements in ${nParts > 1 ? "this part" : "this investigation"}:</p>
      <div class="part-machines" style="--cols: ${cols}">${machines.map((m) =>
        `<div class="part-machine" title="${Experiment.machineDisplayName(m)}">
          <img class="pm-machine" src="${Experiment.machineSrc(m, "r")}" alt="${Experiment.machineDisplayName(m)}" draggable="false">
          <img class="pm-res" src="img/res_r.png" alt="" draggable="false">
        </div>`).join("")}</div>
      <div class="part-elements">${elems.map((id) =>
        `<div class="part-element"><img src="${elementSrc(id)}" alt="${label(id)}" draggable="false"><span>${label(id)}</span></div>`).join("")}</div>`;
  }

  function transitionPage(pos) {
    if (partPages) return [partPage(pos)];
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

  /* ── Practice: Exp 1's tutorial stages, the Workbench tour, prediction practice ── */

  const revealEl = document.getElementById("sort-reveal");
  const shortName = (m) => Experiment.machineDisplayName(m).replace(/^Machine\s+/, "M");
  const canvasElems = () => [...document.querySelectorAll("#machine-canvas .machine-element-layer[data-elem-id]")]
    .filter((el) => !/^out/i.test(el.dataset.elemId));  // not the Energy element
  const canvasElem = () => canvasElems()[0] ?? null;
  // As in Exp 1, a moment after the screen is drawn; skipped if the participant has
  // already moved on (it would point at the wrong result).
  const tips = (steps, delay = 350) => {
    const seq = trialSeq;
    setTimeout(() => { if (seq === trialSeq) Tutorial.start(steps); }, delay);
  };
  const highlightShown = {
    onEnter() { canvasElems().forEach((el) => Tutorial.forceHighlight(el.dataset.elemId)); },
    onLeave() { Tutorial.clearForcedHighlights(); },
  };

  // Exp 1's tooltips on the first three observations: an active result, an idle one,
  // and hovering to find an element's entries.
  function watchTips(trial, index) {
    const n = trial.specs?.length ?? 0;
    if (!n || new Set(trial.specs.map((s) => s.states[0])).size > 1) return;  // they describe one outcome
    const several = n > 1;
    const each = n === 2 ? "both elements" : "each of these elements";
    const active = trial.specs[0].states[0] === "a";
    if (index === 0 || index === 1) {
      tips([
        { target: "#machine-canvas", position: "left", padding: 6,
          text: active
            ? `This machine <strong style="color:#e65c00">activated</strong>${several ? ` with ${each}` : ""}! It's
               glowing orange and produced an ${elemImg(ENERGY_ELEM_ID, 18)} Energy element${several ? " each time" : ""}.`
            : `${several ? "Another machine, and it" : "This time the machine"} stays <strong style="color:#0077bb">idle</strong>${
              several ? ` with ${each}` : ""} — no glow, no Energy element produced.` },
        { target: "#element-grid", position: "right", padding: 10, ...highlightShown,
          text: active
            ? `The result${several ? "s are" : " is"} automatically logged in the <strong>History</strong> under the
               <strong style="color:#e65c00">Active</strong> column.`
            : `Idle results are logged too — under the <strong style="color:#0077bb">Idle</strong> column.` },
      ]);
    } else if (index === 2) {
      tips([{ target: canvasElem, position: "left", padding: 20, ...highlightShown,
        text: `Hover over any element — on the canvas, in the caption ${several ? "beside it" : "below"} or at the top of the screen —
               to cross-highlight its entries in the <strong>History</strong>.` }]);
    }
  }

  // Exp 1's tooltips on the practice attention checks: a guided one, and one that lets only
  // the wrong answer be picked.
  function attentionTips(trial) {
    if (trial._checkKind === "same") {
      const ids = [trial._meta?.elemId, trial._meta?.elemId2].filter(Boolean);
      const yesNo = (v) => (v === "accept" ? "Yes" : "No");
      if (trial._lockedAnswer && trial._lockedAnswer !== trial._answer) {
        tips([
          { target: () => document.querySelector("#machine-canvas .pair-cards"), position: "left", padding: 14,
            onEnter() { ids.forEach((id) => Tutorial.forceHighlight(id)); },
            onLeave() { Tutorial.clearForcedHighlights(); },
            text: `Another attention check. In the <strong>History</strong>, these two also behaved the same way,
                   so the right answer is <strong>${yesNo(trial._answer)}</strong>.` },
          { target: "#binary-response-container", position: "top", padding: 12,
            text: `Here you can only pick <strong>${yesNo(trial._lockedAnswer)}</strong>, to show you what a failed
                   attention check looks like. Select it and press Continue to see what happens.` },
        ]);
        return;
      }
      tips([
        { target: () => document.querySelector("#machine-canvas .pair-cards"), position: "left", padding: 14,
          onEnter() { ids.forEach((id) => Tutorial.forceHighlight(id)); },
          onLeave() { Tutorial.clearForcedHighlights(); },
          text: `${pairsOnly ? "An <strong>attention check</strong>" : "The second kind of attention check"}: have these
                 two elements behaved the same way on every machine that has tested both? Both are highlighted in the <strong>History</strong> — compare their entries.` },
        { target: "#binary-response-container", position: "top", padding: 12,
          text: `Every machine that tested them did the same thing with both, so select <strong>Yes</strong>, then press
                 Continue. If even one machine had treated them differently, the answer would be
                 <strong>No</strong>.` },
      ]);
      return;
    }
    const elemId = trial._meta?.elemId;
    const lookUp = {
      target: canvasElem, position: "left", padding: 20,
      onEnter() { if (elemId) Tutorial.forceHighlight(elemId); },
      onLeave() { Tutorial.clearForcedHighlights(); },
    };
    const label = (v) => (v === "accept" ? "Active" : "Idle");
    const correct = trial._meta?.correctAnswer === "a" ? "accept" : "reject";
    if (!trial._lockedAnswer || trial._lockedAnswer === correct) {
      tips([
        { ...lookUp, text: `An <strong>attention check</strong>: did this machine activate or stay idle with this
            element? You've seen it before. It's highlighted in the <strong>History</strong> on the left — check the
            result there.` },
        { target: "#binary-response-container", position: "top", padding: 12,
          text: `Now select <strong>${label(correct)}</strong> to confirm what you observed, then press Continue.` },
      ]);
    } else {
      tips([
        { ...lookUp, text: `Another attention check. Check the <strong>History</strong> — the result for this
            element is highlighted.` },
        { target: "#binary-response-container", position: "top", padding: 12,
          text: `Only <strong>${label(trial._lockedAnswer)}</strong> is selectable here. This is set up to show
                 you what a failed attention check looks like — select it and press Continue to see what
                 happens.` },
      ]);
    }
  }

  /** The Workbench box holding an element, and the type (box) it belongs to. */
  const boxOf = (id) => document.querySelector(`#sort-canvas .sort-box .element-slot-row[data-elem-id="${String(id).toUpperCase()}"]`)
    ?.closest("#sort-canvas > .sort-box");
  const typeOf = (id) => (practice?.groups ?? []).find((g) => g.some((x) => String(x).toUpperCase() === String(id).toUpperCase())) ?? [];

  // Prediction practice: the Workbench (showing the practice types) opens, and the
  // tooltips show how the asked element's box answers the question.
  function predictTips(trial) {
    if (trial._trialType === "outcome") {
      if (practiceStage("predict").find((t) => t._trialType === "outcome") !== trial) return;
      tips([{ target: "#machine-canvas", position: "left", padding: 6, ...highlightShown,
        text: `You've made every prediction, so here are the <strong>outcomes</strong>, one at a time. Each is added
               to the History like any other result.` }]);
      return;
    }
    if (trial._trialType !== "prediction") return;
    const asked = trial._meta?.elemId;
    const machine = trial.question?.machine;
    // Its partner: the element of its type this machine has already shown.
    const shown = practiceStage("predict").filter((t) => t._trialType === "observation" && t.specs[0].machines[0] === machine);
    const partnerTrial = shown.find((t) => typeOf(asked).some((x) => String(x).toUpperCase() === String(t.specs[0].elems[0]).toUpperCase()));
    if (!partnerTrial) return;
    const partner = partnerTrial.specs[0].elems[0];
    const active = partnerTrial.specs[0].states[0] === "a";
    const did = active ? "activated" : "stayed idle";
    const will = active ? "activate" : "stay idle";
    const box = {
      target: () => boxOf(asked), position: "left", padding: 10,
      onEnter() { [asked, partner].forEach((id) => Tutorial.forceHighlight(id)); },
      onLeave() { Tutorial.clearForcedHighlights(); },
    };
    const first = practiceStage("predict").filter((t) => t._trialType === "prediction").indexOf(trial) === 0;
    if (!first) {
      openWorkbenchNow();
      tips([{ ...box, text: `Same idea: this machine ${did} with ${practiceElem(partner)}, and ${practiceElem(asked)}
          is in the same box. Answer on the scale below, then press Continue.` }]);
      return;
    }
    // The first one also explains the screen and the scale (Exp 1's prediction page,
    // said in place: user, 2026-12-10). The machine and History tooltips come first;
    // the workbench (which covers the machine) opens as the box tooltip starts.
    tips([
      { target: "#machine-canvas", position: "left", padding: 6,
        text: `A <strong>prediction</strong>: this machine hasn't been tested with ${practiceElem(asked)} yet, so it
          appears <strong>greyed out</strong>. Will it activate?` },
      { target: "#element-grid", position: "right", padding: 10,
        onEnter() { Tutorial.forceHighlight(partner); },
        onLeave() { Tutorial.clearForcedHighlights(); },
        text: `In the History, this machine ${did} with ${practiceElem(partner)}.` },
      { ...box, target: () => { openWorkbenchNow(); return boxOf(asked); },
        text: `Your Workbench shows the types. ${practiceElem(partner)} and ${practiceElem(asked)} are in the same box:
          they are the same type. So this machine should ${will} with ${practiceElem(asked)} too.` },
      { target: "#response-scale-container", position: "top", padding: 12,
        text: outcomesLater
          ? `Answer on the scale: how likely is it to activate? Then press Continue. You'll see the outcomes
             after your last prediction.`
          : `Answer on the scale: how likely is it to activate? Then press Continue to see the outcome. It's
             added to the History like any other result.` },
    ]);
  }

  /** Open the workbench without its slide, so a tooltip can measure the boxes at once. */
  function openWorkbenchNow() {
    const table = document.getElementById("sort-table");
    table.classList.add("is-sliding");  // the drag style: no transition
    SortTable.openWide();
    table.getBoundingClientRect();      // apply the new width now
    requestAnimationFrame(() => table.classList.remove("is-sliding"));
  }

  /** One stage of the practice: its trials, with its tooltips. */
  function runStage(stage, hook, next) {
    const trials = practiceStage(stage);
    if (!trials.length) { next(); return; }
    SortTable.setPhase(`practice_${stage}`);
    trialHook = hook;
    TrialRunner.onAllDone = () => { trialHook = null; next(); };
    TrialRunner.load(trials, { keepResponses: true });
  }

  const between = (pages, next, finalButton) => Introduction.start(pages, next, { finalButton, canvasMode: true });

  /**
   * Before the prediction practice: the Workbench shows the practice types, one box
   * each (practice.groups), and the participant points at a box to highlight it.
   */
  function showTypes(onDone) {
    beginInterlude();
    SortTable.setPhase("practice_types");
    SortTable.openWide();
    SortTable.load(practice.groups, { src: elementSrc, label: (id) => Experiment.getDisplayLabel(id) });
    SortTable.setLocked(true);  // the team's types: they can be looked at, not changed
    Tour.run([
      { id: "types", target: "#sort-canvas",
        text: "These are the <strong>types</strong> of the practice elements, one box per type. <strong>Point at a box</strong> "
          + "(on an empty part of it) to highlight it: the cells of the History that hold its elements light up.",
        on: (ev) => ev.action === "compare" && ev.box !== undefined },
      { id: "same", target: "#element-grid", button: "Next",
        text: "The elements of each box behaved identically on every machine: they always sit in the same cells of the History." },
      { id: "use", button: "Continue",
        text: "Next, a new machine is tested with two of these elements. Use the boxes to predict how it responds to two others." },
    ], {
      eyebrow: "Types",
      onDone: (tourLog) => {
        record({ trialType: "practice_types", _block: currentBlock, tour: tourLog });
        // The boxes stay for the predictions; the workbench opens again on each one.
        SortTable.close();
        Guide.hide();
        document.body.classList.remove("exp2-interlude");
        onDone();
      },
    });
  }

  function runPractice(onDone) {
    // The workbench waits for the tour; until then nothing can be dragged.
    document.body.classList.add("workbench-off");
    SortTable.setLocked(true);
    currentBlock = {
      position: 0,
      configIndex: null,
      phase: "practice",
      condition: "practice",
      machines: practice.machines,
      machineRoles: practice.machineRoles,
    };
    Experiment.setElementDisplayLabels(practice.labels ?? buildLabels(practice.roleToElem));
    Experiment.setBlock(practice.machines);
    Experiment.wipeLeftTable();
    setupLedger(practice.machines, practice.trials);
    PredictionScore.reset();
    ["watch", "predict", "attention"].forEach((stage) => {
      const trials = practiceStage(stage);
      const name = { watch: "observation", attention: "attention check", predict: "prediction" }[stage];
      const counted = stage === "predict" ? trials.filter((t) => t._trialType === "prediction") : trials;
      const outcomes = trials.filter((t) => t._trialType === "outcome");
      trials.forEach((t) => {
        if (t._trialType === "cover") return;  // it shows its question's title
        const i = counted.indexOf(t);
        t.title = t._trialType === "outcome" ? `Practice outcome ${outcomes.indexOf(t) + 1} of ${outcomes.length}`
          : i < 0 ? "Practice observation" : `Practice ${name} ${i + 1} of ${counted.length}`;
      });
    });

    // Order (user, 2026-12-10): watch → types → Workbench tour → predictions (with the
    // types shown) → types can combine → attention checks (both kinds) → investigation.
    const finish = () => { endPractice(); onDone(); };
    const attention = () => (practiceAttention
      ? between([combineAndChecks], () => runStage("attention", attentionTips, finish), "Start attention checks")
      : between([combinePage], finish, "Continue"));
    const predict = () => runStage("predict", predictTips, () => {
      SortTable.clear();  // the practice types go before the attention checks
      SortTable.close();
      attention();
    });
    // Without prediction practice (Exp 2b) the prediction page still comes here.
    const toPredictions = () => (practicePredict
      ? between([predictionPage], () => showTypes(predict), "Show the types")
      : between([predictionPage], finish, "Continue"));
    runStage("watch", watchTips, () => between([typesPage], () => startTour(toPredictions), "Start the tour"));
  }

  /** Between practice stages: no trial on screen. */
  function beginInterlude() {
    document.body.classList.remove("workbench-off");
    document.body.classList.add("exp2-interlude");
    Experiment.clearCanvas();
    focusEl.replaceChildren();
    gridEl.querySelectorAll(".ledger-current").forEach((el) => el.classList.remove("ledger-current"));
    SortTable.setLocked(false);
  }

  /** Back to trials: the tour's boxes (and any sorting) are cleared. */
  function endInterlude(phase) {
    PracticeSort.hideReveal(revealEl);
    SortTable.clear();
    SortTable.setLocked(false);
    SortTable.close();
    SortTable.setPhase(phase);
    Guide.hide();
    document.body.classList.remove("exp2-interlude");
  }

  const firstCell = () => [...gridEl.querySelectorAll(".element-box")].find((cell) =>
    cell.querySelector(".element-slot-row") && !cell.classList.contains("ledger-hidden") && cell.style.display !== "none");

  // Each step is done by doing it. Nesting is shown as an option only, with no
  // reason given: the main task asks whether people build hierarchies unprompted.
  const tourSteps = () => [
    { id: "open", target: "#sort-handle",
      text: "This is your <strong>workbench</strong>, a way to organize your observations. It's for your own use. Click its tab to open it.",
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
      // User, 2026-12-17: "just say relevant cells light up".
      text: "Point at an empty part of a cell, or at a box, and the relevant cells light up.",
      on: (ev) => ev.action === "compare" },
    practiceSort
      ? { id: "end", button: "Start sorting",
        text: "That’s everything. Next, the workbench is cleared and you’ll sort these elements yourself." }
      : { id: "end", button: "Continue",
        text: "That’s everything. Your practice boxes are cleared now. From here on, use the workbench whenever it helps you organize your observations." },
  ];

  function startTour(onDone) {
    beginInterlude();
    SortTable.setPhase("tour");
    Tour.run(tourSteps(), {
      eyebrow: "Workbench tour",
      onDone: (tourLog) => {
        if (practiceSort) { startSort(tourLog, onDone); return; }
        // No sort-and-reveal (Exp 2c, for now): on to the prediction practice.
        record({ trialType: "practice_tour", _block: currentBlock, tour: tourLog });
        endInterlude("practice_predict");
        onDone();
      },
    });
  }

  function startSort(tourLog, onDone) {
    SortTable.clear();
    SortTable.setPhase("practice_sort");
    SortTable.openWide();
    const beh = PracticeSort.behaviour(practiceStage("watch"));
    const total = Object.keys(beh).length;
    const began = Date.now();
    // How many groups there are is not said: forming them is the task.
    const view = Guide.show({
      eyebrow: "Practice",
      html: "Sort these elements into types. Put elements that behave the same way on every machine in the same box, "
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
      const watched = [...new Set(practiceStage("watch").map((t) => t.specs[0].machines[0]))];
      // Both machines active first, then each machine alone, then neither.
      const order = (g) => watched.map((m) => (beh[g[0]][m] === "a" ? 0 : 1)).join("");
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
      record(entry);
      console.log("[exp2] practice sort:", `score ${entry.score}`,
        `${entry.exactGroups}/${groups.length} groups exact`, snapshot);
      startReveal(entry, beh, watched, onDone);
    }
  }

  function startReveal(entry, beh, watched, onDone) {
    SortTable.setLocked(true);
    SortTable.setPhase("reveal");
    SortTable.openWide();
    PracticeSort.showReveal(revealEl, {
      trueGroups: entry.groups,
      beh,
      machines: watched,
      machineLabel: shortName,
      label: (id) => Experiment.getDisplayLabel(id),
      src: elementSrc,
      foundFlags: entry.found,
    });
    const began = Date.now();
    // The combining is the point (the main task is built on it), so it is said
    // here and again on the main task's first page. A flat practice has none to show.
    const combine = practiceJoins
      ? "Notice how they <strong>combine</strong>: a machine can treat two different types as one larger type, "
        + "while another tells them apart. "
      : "";
    Guide.show({
      eyebrow: "Practice",
      html: `These are the types the team found. ${combine}Point at a type to compare it with your boxes. `
        + "This sorting was only practice: in the investigation, nobody asks you to sort, and the Workbench isn't scored.",
      buttons: [{ label: "Continue", primary: true, onClick: () => {
        entry.revealMs = Date.now() - began;
        endInterlude("practice_predict");
        onDone();
      } }],
    });
  }

  function endPractice() {
    endInterlude("main");
    palette.clear();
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
      testMode: Boolean(debug.testMode),
      pid: Exp2Server.pid,  // the server's id for this session (real participants)
      bonus: bonusResult(),
      historyOrder: "label",  // cells sorted by the letter shown (before 2026-12-17: as they came)
      page: location.pathname + location.search,
      viewport: { width: innerWidth, height: innerHeight },
      userAgent: navigator.userAgent,
      practice: practice && {
        machines: practice.machines,
        roleToElem: practice.roleToElem,
        labels: practice.labels ?? null,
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
        labels: resolved.labelsPerBlock?.[idx] ?? null,
        workbenchAtEnd: workbenchAtEnd[pos] ?? null,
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
    if (participants) {
      if (Exp2Server.active) {
        Exp2Server.complete({ terminated: false, bonus: bonusResult(), workbenchEvents: SortTable.getEvents(), session });
      }
      showDebrief();
      return;
    }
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

  /** Exp 1's debriefing page, for everyone (user, 2026-12-22), then the way back to Prolific. */
  function showDebrief() {
    Introduction.showEndScreen(buildDebriefPage());
    document.querySelector(".debrief-ack-btn").addEventListener("click", () => {
      if (Exp2Server.active) Exp2Server.debriefed();
      showFinish();
    }, { once: true });
  }

  function showFinish() {
    const code = participants?.prolificCompletionCode;
    if (!code) {
      Introduction.showEndScreen(
        `<h2>All Done</h2>
         <p>Thank you for your participation. You may now close this window.</p>
         <p class="placeholder-note">[For the researchers: the Prolific completion code isn't set yet
         (PROLIFIC_COMPLETION_CODE in design/exp2c/build_session.py), so this page can't send
         participants back to Prolific.]</p>`);
      return;
    }
    const url = `https://app.prolific.com/submissions/complete?cc=${encodeURIComponent(code)}`;
    Introduction.showEndScreen(
      `<h2>All Done</h2>
       <p>Thank you for your participation.</p>
       <p>You will be redirected to Prolific in a few seconds. If you are not redirected automatically,
          <a href="${url}">click here</a>.</p>`);
    // As Exp 1 (4 s), but not before everything is saved (at most 15 s more).
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    Promise.all([wait(4000), Promise.race([Exp2Server.flush(), wait(15000)])])
      .then(() => { window.location.href = url; });
  }

  const REFLECTION_QUESTION = "How did you decide on your predictions? Did you notice that two types of "
    + "elements sometimes behaved as one larger type on some machines but not on others? If you used the "
    + "Workbench, how did you organize it?";

  // After a part that another follows: the same, without naming the bigger types.
  const REFLECTION_BETWEEN = "How did you decide on your predictions? If you used the Workbench, how did you organize it?";

  /** Whether the main task's predictions earned the bonus, from the log. */
  function bonusResult() {
    if (!bonus) return null;
    const correct = log.filter((e) => e.trialType === "probe" && e.predictionCorrect).length;
    return { minCorrect: bonus.minCorrect, correct, of: nPredictions, earned: correct >= bonus.minCorrect };
  }

  function bonusText() {
    const result = bonusResult();
    if (!result) return "";
    const total = separateParts ? ` In total, you got <strong>${result.correct} out of ${result.of}</strong>.` : "";
    return total + (result.earned ? " <strong>You earned the bonus!</strong>"
      : ` The bonus needed at least ${word(result.minCorrect)}.`);
  }

  /**
   * The feedback box. With separate parts (Exp 2c) one after each part, about that
   * part (user, 2026-12-10); otherwise one at the end of the session.
   */
  function askReflection(pos, onDone) {
    const part = separateParts ? pos + 1 : null;
    const last = pos === order.length - 1;
    const question = last ? REFLECTION_QUESTION : REFLECTION_BETWEEN;
    const { correct, total } = PredictionScore.getStats();  // reset at the start of every block
    const scoreHtml = total > 0
      ? `<p>You got <strong>${correct} out of ${total}</strong> predictions correct${part ? " in this part" : ""}`
        + ` (${Math.round((correct / total) * 100)}%).${last ? bonusText() : ""}</p>`
      : "";
    const intro = part
      ? `<h2>Part ${part} of ${nParts} complete</h2>
         ${scoreHtml}
         <p>Before ${last ? "finishing" : "moving on"}, please answer this question about
         <strong>this part</strong>:</p>`
      : `<h2>Thank You!</h2>
         <p>You have completed the experiment. Your responses have been recorded.</p>
         ${scoreHtml}
         <p>We greatly appreciate your time and effort. Before finishing, please answer the following question:</p>`;
    Introduction.showEndScreen(
      `${intro}
       <p><strong>${question}</strong></p>
       <textarea id="reflection-text" class="reflection-textarea" rows="6"
         placeholder="Write your answer here (you can be as brief or as detailed as you like)..."></textarea>
       <button type="button" class="debrief-ack-btn">Submit &amp; Continue</button>`,
    );
    document.querySelector(".debrief-ack-btn").addEventListener("click", () => {
      const reflection = {
        trialType: "reflection",
        _block: currentBlock,
        part,
        question,
        text: document.getElementById("reflection-text").value.trim(),
      };
      record(reflection);
      if (Exp2Server.active) Exp2Server.reflection(part ?? 1, reflection.text);
      console.log("[exp2] reflection:", part ? `part ${part}:` : "", reflection.text);
      onDone();
    }, { once: true });
  }

  /* ── Flow ───────────────────────────────────────────────────────────────── */

  function afterBlock(pos) {
    const next = () => runFrom(pos + 1);
    if (separateParts || pos === order.length - 1) askReflection(pos, next);
    else next();
  }

  function runFrom(pos) {
    if (pos >= order.length) {
      console.log("[exp2] full log:", log);
      // No debriefing yet. TODO for paid mode: Exp 2's own Prolific completion link.
      showDone();
      return;
    }
    const start = () => launchBlock(pos, () => afterBlock(pos));
    if (skipTransitions || (pos === 0 && !partPages)) {
      start();
    } else {
      Introduction.start(transitionPage(pos), start,
        { finalButton: separateParts ? `Start part ${pos + 1}` : machinesPage ? "Start" : "Continue" });
    }
  }

  const startMain = () => runFrom(0);
  const afterIntro = practiceFirst
    ? () => runPractice(() => Introduction.start(mainPages, startMain, { finalButton: "Begin the investigation" }))
    : startMain;

  function beginTask() {
    if (skipIntro) {
      document.getElementById("intro-overlay").classList.add("hidden");  // the page starts covered by it
      afterIntro();
    } else {
      Introduction.start(introPages, afterIntro, { finalButton: practiceFirst ? "Start the practice" : "Begin" });
    }
  }

  // Real participants: Exp 1's paid consent form first (user, 2026-12-22), with this
  // config's bonus rule. Nothing is saved before "I Agree".
  if (participants) {
    const mode = participants.consent ?? "paid";
    Introduction.start(
      buildConsentPages(mode, { bonus: bonus && { minCorrect: bonus.minCorrect, of: nPredictions },
        pay: participants.pay, bonusPay: participants.bonusPay, minutes: participants.minutes }),
      () => {
        Exp2Server.start({
          mode,
          config: new URLSearchParams(location.search).get("config"),
          blockOrder: order.map((i) => resolved.blockConditions[i] ?? i).join(","),
        });
        saveMappings();
        beginTask();
      },
      {
        finalButton: "I Agree to Participate",
        exitButton: "Decline & Exit",
        onExit: () => Introduction.showEndScreen(
          `<h2>Thank You</h2>
           <p>You have chosen not to participate in this study. You may close this window.</p>`),
      },
    );
  } else {
    beginTask();
  }

})();
