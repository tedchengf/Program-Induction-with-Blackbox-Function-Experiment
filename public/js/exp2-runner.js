/**
 * Hierarchy Learning Experiment — Runner (Exp 2)
 *
 * Loaded after experiment.js, which is suppressed from running its own
 * runExperiment() via window.__EXP_RUNNER_OVERRIDE__ = true.
 *
 * Design:
 *   Block 1 — Training (accept arms)
 *     Machine 1 (m1): A ≡ B — observed accepted; fillers rejected
 *     Machine 2 (m2): C ≡ D — observed accepted; fillers rejected
 *     Machine 3 (m3): A ≡ B — observed rejected; fillers accepted
 *
 *   Block 2 — Training (reject arm) + Test
 *     Machine 4 (m1): C ≡ D — observed rejected; fillers accepted
 *     Machine 5 (m2): Test 1 — A and C accepted → predict B (→accept) and D (→accept)
 *     Machine 6 (m3): Test 2 — D accepted, B rejected → predict A (→reject) and C (→accept)
 *
 * Each machine shows exactly 2 accepts + 2 rejects in observations (50% rate).
 */

(async function runHierarchyExperiment() {

  const resolved = await BlockConfig.resolve();
  const { blocks, machineNamesPerBlock, roleToElementIdPerBlock, debug } = resolved;

  const skipIntro       = debug.skipIntro       ?? false;
  const skipTransitions = debug.skipTransitions ?? false;

  TrialRunner.onTrialComplete = (entry) => {
    // TODO: POST to /api/trial when backend endpoint is ready for Exp 2
    console.log("[exp2] trial:", entry._trialType, entry._meta?.elemId, entry._meta?.correctAnswer, entry.response);
  };
  TrialRunner.onTerminated = () => {
    console.warn("[exp2] Session terminated.");
  };

  function buildLabels(roleToElemId, blockNum) {
    const labels = {};
    Object.entries(roleToElemId).forEach(([, elemId]) => {
      const cls = String(elemId).replace(/\d+$/, "");
      labels[String(elemId).toUpperCase()] = `${cls}${blockNum}`;
    });
    return labels;
  }

  const blockLabels = [
    buildLabels(roleToElementIdPerBlock[0], 1),
    buildLabels(roleToElementIdPerBlock[1], 2),
  ];

  function launchBlock(idx, onDone) {
    Experiment.setElementDisplayLabels(blockLabels[idx]);
    Experiment.setBlock(machineNamesPerBlock[idx]);
    Experiment.wipeLeftTable();
    PredictionScore.reset();
    TrialRunner.onAllDone = onDone;
    TrialRunner.load(blocks[idx], { keepResponses: true });
  }

  /* ── Placeholder intro ──────────────────────────────────────────────────── */

  const introPages = [
    `<h2>Welcome</h2>
     <p><em>[Placeholder — replace with consent / study overview.]</em></p>
     <p>In this study you will observe a series of machines being tested with
     different objects, then predict how new machines will respond to objects
     you haven't seen them tested with yet.</p>`,

    `<h2>Observation Trials</h2>
     <p><em>[Placeholder — replace with full observation instructions.]</em></p>
     <p>In each <strong>Observation</strong> trial you will see a machine
     tested with an object. The machine either <strong>activates</strong>
     (accepts the object) or stays <strong>idle</strong> (rejects it).
     Results are logged in the table on the left.</p>`,

    `<h2>Prediction Trials</h2>
     <p><em>[Placeholder — replace with full prediction instructions.]</em></p>
     <p>In each <strong>Prediction</strong> trial you will see a machine with
     a new object and must predict whether the machine will activate or stay
     idle. Use everything you observed to make your best guess.</p>`,
  ];

  const block2TransitionPage = [
    `<h2>Phase 2</h2>
     <p><em>[Placeholder — replace with phase-2 transition text.]</em></p>
     <p>You have finished observing the first set of machines.
     Now you will observe additional machines and answer some prediction
     questions. Keep using what you've learned!</p>`,
  ];

  /* ── End screen ─────────────────────────────────────────────────────────── */

  function endExperiment() {
    const { correct, total } = PredictionScore.getStats();
    const pct = total > 0 ? Math.round((correct / total) * 100) : 0;
    const scoreHtml = total > 0
      ? `<p>You got <strong>${correct} out of ${total}</strong> predictions correct (${pct}%).</p>`
      : "";

    Introduction.showEndScreen(
      `<h2>Thank You!</h2>
       <p>You have completed the experiment. Your responses have been recorded.</p>
       ${scoreHtml}
       <p><em>[Placeholder — debriefing text goes here.]</em></p>
       <p>You may now close this window.</p>`,
    );
  }

  /* ── Flow ───────────────────────────────────────────────────────────────── */

  function startBlock1() {
    launchBlock(0, () => {
      if (skipTransitions) {
        startBlock2();
      } else {
        Introduction.start(block2TransitionPage, startBlock2, { finalButton: "Begin Phase 2" });
      }
    });
  }

  function startBlock2() {
    launchBlock(1, endExperiment);
  }

  if (skipIntro) {
    startBlock1();
  } else {
    Introduction.start(introPages, startBlock1, { finalButton: "Begin" });
  }

})();
