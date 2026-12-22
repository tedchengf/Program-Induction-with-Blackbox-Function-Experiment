/**
 * BBFL Experiment Framework, Exp 2 engine.
 *
 * Fork of experiment.js, which stays as the Exp 1 engine (index.html, paid.html).
 * Change Exp 2 behavior here, not there.
 *
 * Left: 2×2 cells (Accept | Reject per machine); each cell stacks up to N element rows.
 * Right: machine rows + optional element overlays (one per machine slot: 1 | 2 | 3).
 */

/** @type {readonly string[]} Major element classes; each has minor variants 1-4 (e.g. "A1" … "A4"). */
const ELEMENT_IDS = [
  "A", "B", "C", "D", "E", "F", "G", "H", "I", "J",
  "K", "L", "M", "N", "O", "P", "Q", "R", "S", "T",
];

/** PNG path for an element id, e.g. "A3" -> img/elem_A3.png, "OutT" -> img/elem_OutT.png */
function elementSrc(id) {
  return `img/elem_${id}.png`;
}

/* Shared display-label registry — mutated by Experiment.setElementDisplayLabels */
const _displayLabelMap = {};

/** Alphabetical by the label shown (A, B ... or A1, A2, B1 ...). */
function byLabel(a, b) {
  return String(a).localeCompare(String(b), "en", { numeric: true });
}

function _getDisplayLabel(elemId) {
  if (!elemId) return elemId;
  const upper = String(elemId).trim().toUpperCase();
  if (upper === "OUTT" || upper === "OUTF" || upper === "ENERGY") return "Energy";
  return _displayLabelMap[upper] ?? upper;
}

/* ════════════════════════════════════════════════════════
   Element Grid  (left panel, 3×3)
   ════════════════════════════════════════════════════════ */
const ElementGrid = (() => {
  const boxes = document.querySelectorAll(".element-box");
  const grid = {};

  boxes.forEach((box) => {
    const r = Number(box.dataset.row);
    const c = Number(box.dataset.col);
    grid[`${r},${c}`] = box;
  });

  function getStack(row, col) {
    const box = grid[`${row},${col}`];
    return box?.querySelector(".element-cell-stack") ?? null;
  }

  /**
   * Base thumbnail/label sizes by item count — a starting point that the
   * height-based shrink-to-fit below can shrink further. Column count is a
   * strict rule, not size-tier-dependent: 1 column up to 4 items, 2 columns
   * from the 5th item on, however large the cell grows.
   */
  const SIZE_TIERS = [
    { max: 4,  thumb: 66, label: 1.10, rowGap: 8, innerGap: 14 },
    { max: 8,  thumb: 52, label: 0.95, rowGap: 6, innerGap: 10 },
    { max: 14, thumb: 40, label: 0.82, rowGap: 5, innerGap: 8  },
    { max: Infinity, thumb: 30, label: 0.72, rowGap: 4, innerGap: 6 },
  ];

  const cellCounts = {};

  // Number of machine rows in the grid (3 in Exp 1; the Exp 2b ledger has more).
  const gridRowCount = new Set([...boxes].map((b) => b.dataset.row)).size || 3;

  function computeCellHeightBudget() {
    const el = document.getElementById("element-grid");
    if (!el) return null;
    const h = el.getBoundingClientRect().height;
    if (h < 30) return null;
    return (h - 8 * (gridRowCount - 1)) / gridRowCount; // rows, 8px row-gap
  }

  /** Width available to a single column inside this cell, after box padding
   *  and inter-column gap. Narrow viewports (e.g. a laptop with a browser
   *  sidebar eating width) can make this small even when height is plentiful —
   *  the two budgets are independent and both need to hold. */
  function computeCellWidthBudget(box, cols) {
    const w = box.getBoundingClientRect().width;
    if (w < 20) return null;
    const innerWidth = w - 12; // ~6px box padding each side
    const colGap = 10 * (cols - 1);
    return (innerWidth - colGap) / cols;
  }

  function applyDensity(box, count) {
    const cols = count > 4 ? 2 : 1;
    const rows = count > 0 ? Math.ceil(count / cols) : 0;

    const tier = SIZE_TIERS.find((t) => count <= t.max);
    let thumb    = tier.thumb;
    let label    = tier.label;
    let rowGap   = tier.rowGap;
    let innerGap = tier.innerGap;

    if (rows > 0) {
      // Height constraint: every row must fit the cell's height budget — this
      // is what guarantees the last element is never clipped by scrolling off
      // the bottom. Uses row count (already accounts for the column split),
      // so it applies the same way in 1- or 2-column mode.
      const heightBudget = computeCellHeightBudget();
      if (heightBudget) {
        const available = heightBudget - 42 - 12; // approx title height + box padding
        const needed    = rows * (thumb + rowGap);
        if (needed > available && available > 0) {
          const scale = available / needed;
          thumb  = Math.max(16, Math.floor(thumb  * scale));
          label  = Math.max(0.5, +(label  * scale).toFixed(2));
          rowGap = Math.max(2,   Math.floor(rowGap * scale));
        }
      }

      // Width constraint: the thumbnail is a fixed pixel size (not itself
      // shrinkable by wrapping, unlike the label), so it's what determines
      // whether a column can ever overflow horizontally. Cap it to a share
      // of the column's actual width so thumb + gap always leaves the label
      // real room — the label itself can additionally wrap (see .element-
      // slot-label overflow-wrap) as a last-resort safety net.
      const widthBudget = computeCellWidthBudget(box, cols);
      if (widthBudget) {
        innerGap = Math.min(innerGap, Math.max(4, Math.floor(widthBudget * 0.12)));
        const maxThumbForWidth = Math.floor(widthBudget * 0.55) - innerGap;
        if (maxThumbForWidth > 0 && thumb > maxThumbForWidth) {
          thumb = Math.max(14, maxThumbForWidth);
        }
      }
    }

    box.style.setProperty("--element-thumb-size",    `${thumb}px`);
    box.style.setProperty("--element-label-size",    `${label}rem`);
    box.style.setProperty("--element-cell-row-gap",  `${rowGap}px`);
    box.style.setProperty("--element-row-inner-gap", `${innerGap}px`);
    box.style.setProperty("--element-cols",          `${cols}`);
  }

  function setCellTitle(row, col, text) {
    const box = grid[`${row},${col}`];
    const el = box?.querySelector(".element-cell-title");
    // Titles are controlled by our code; allow markup (e.g., bold machine name).
    if (el) el.innerHTML = String(text);
  }

  /**
   * @param {number} row
   * @param {number} col
   * @param {Array<{ id: string, label?: string, src?: string }>} items
   * @param {{ maxRows?: number }} [options]
   */
  function setCellItems(row, col, items, options = {}) {
    const box = grid[`${row},${col}`];
    const stack = getStack(row, col);
    if (!box || !stack) return;
    stack.innerHTML = "";
    const slice = items;
    slice.forEach((item) => {
      const id = String(item.id).toUpperCase();
      const rowEl = document.createElement("div");
      rowEl.className = "element-slot-row";
      rowEl.dataset.elemId = id;
      const img = document.createElement("img");
      img.src = item.src ?? elementSrc(id);
      img.alt = id;
      img.draggable = false;
      const lab = document.createElement("span");
      lab.className = "element-slot-label";
      lab.textContent = item.label ?? id;
      rowEl.appendChild(img);
      rowEl.appendChild(lab);
      stack.appendChild(rowEl);
    });
    applyDensity(box, slice.length);
    cellCounts[`${row},${col}`] = slice.length;
    box.classList.toggle("has-content", slice.length > 0);
  }

  /** Single image in a cell (legacy helper). */
  function setImage(row, col, src) {
    setCellItems(row, col, [{ id: "X", label: "", src }]);
  }

  function setLabel(row, col, text) {
    const box = grid[`${row},${col}`];
    if (!box) return;
    const stack = getStack(row, col);
    if (stack) stack.innerHTML = "";
    setCellTitle(row, col, text);
    box.classList.remove("has-content");
    applyDensity(box, 0);
  }

  function clearCell(row, col) {
    const box = grid[`${row},${col}`];
    const stack = getStack(row, col);
    if (stack) stack.innerHTML = "";
    box?.classList.remove("has-content");
    if (box) applyDensity(box, 0);
    cellCounts[`${row},${col}`] = 0;
  }

  function clearAll() {
    boxes.forEach((box) => {
      const stack = box.querySelector(".element-cell-stack");
      if (stack) stack.innerHTML = "";
      box.classList.remove("has-content");
      applyDensity(box, 0);
    });
    Object.keys(cellCounts).forEach((k) => { cellCounts[k] = 0; });
  }

  // Reapply density on panel/window resize so items never overflow
  if (typeof ResizeObserver !== "undefined") {
    const _gridEl = document.getElementById("element-grid");
    if (_gridEl) {
      new ResizeObserver(() => {
        Object.entries(grid).forEach(([key, box]) => {
          const count = cellCounts[key] ?? 0;
          if (count > 0) applyDensity(box, count);
        });
      }).observe(_gridEl);
    }
  }

  return {
    setCellItems,
    setCellTitle,
    setImage,
    setLabel,
    clearCell,
    clearAll,
    elementSrc,
    ELEMENT_IDS,
  };
})();

/* ════════════════════════════════════════════════════════
   Machine Canvas  (right panel, one-column row stack)
   ════════════════════════════════════════════════════════ */
const MachineCanvas = (() => {
  const canvas = document.getElementById("machine-canvas");
  const rowWrap =
    document.getElementById("machine-rows-wrapper") || canvas;
  const layers = {};
  const rows = {};
  /** @type {'three' | 'two'} */
  let defaultRowLayout = "three";

  /** @param {number|string} slot */
  function normalizeMachineSlot(slot) {
    const n = Number(slot);
    if (n === 1 || n === 2 || n === 3) return n;
    throw new Error(`Machine slot must be 1, 2, or 3 (got ${slot})`);
  }

  function applyRowLayoutClass(row, layout) {
    const mode = layout === "two" ? "two" : "three";
    row.classList.toggle("machine-row--two-cols", mode === "two");
    row.dataset.machineLayout = mode;
  }

  /**
   * New rows use this layout until changed with setRowLayout.
   * @param {'three' | 'two'} layout — 'two' = slots 1 and 3 only (slot 2 hidden)
   */
  function setDefaultRowLayout(layout) {
    defaultRowLayout = layout === "two" ? "two" : "three";
  }

  /**
   * @param {number} rowIndex
   * @param {'three' | 'two'} layout
   */
  function setRowLayout(rowIndex, layout) {
    ensureRow(rowIndex);
    const entry = rows[rowIndex];
    if (entry) applyRowLayoutClass(entry.row, layout);
  }

  /** @returns {HTMLElement} The inner strip (layers append here; strip is centered in the row). */
  function ensureRow(rowIndex) {
    if (rows[rowIndex]) return rows[rowIndex].strip;
    const row = document.createElement("div");
    row.className = "machine-row";
    row.dataset.row = String(rowIndex);
    const strip = document.createElement("div");
    strip.className = "machine-row-strip";
    const caption = document.createElement("div");
    caption.className = "machine-row-caption hidden";
    caption.setAttribute("role", "note");
    row.appendChild(strip);
    row.appendChild(caption);
    applyRowLayoutClass(row, defaultRowLayout);
    rowWrap.appendChild(row);
    rows[rowIndex] = { row, strip, caption };
    return strip;
  }

  /**
   * Caption under a canvas row. Plain string, or an array of segments for inline element art.
   *
   * Segments:
   *   - string → literal text
   *   - { type: "text", text: "…" }
   *   - { type: "element", id: "A" } — uses `img/elem_A.png` via elementSrc (optional `src` override)
   *   - { type: "machine", text: "M1" } — bold machine label
   *   - { type: "status", tone: "good"|"bad", text: "…" } — colored feedback text
   *
   * @param {number} rowIndex
   * @param {string | Array<string | { type: string, text?: string, id?: string, src?: string }>} [content]
   */
  function setRowCaption(rowIndex, content) {
    ensureRow(rowIndex);
    const entry = rows[rowIndex];
    if (!entry?.caption) return;
    const cap = entry.caption;
    cap.innerHTML = "";

    if (content == null) {
      cap.classList.add("hidden");
      return;
    }

    if (typeof content === "string") {
      const t = content.trim();
      cap.textContent = t;
      cap.classList.toggle("hidden", t === "");
      return;
    }

    if (Array.isArray(content)) {
      if (content.length === 0) {
        cap.classList.add("hidden");
        return;
      }
      for (const part of content) {
        if (typeof part === "string") {
          cap.appendChild(document.createTextNode(part));
        } else if (part && typeof part === "object") {
          if (part.type === "text" && part.text != null) {
            cap.appendChild(document.createTextNode(String(part.text)));
          } else if (part.type === "machine" && part.text != null) {
            const strong = document.createElement("strong");
            strong.className = "caption-machine";
            strong.textContent = String(part.text);
            cap.appendChild(strong);
          } else if (part.type === "status" && part.text != null) {
            const span = document.createElement("span");
            const tone = String(part.tone ?? "").toLowerCase();
            span.className = `caption-status ${tone === "good" ? "caption-status--good" : "caption-status--bad"}`;
            span.textContent = String(part.text);
            cap.appendChild(span);
          } else if (part.type === "element" && (part.id != null || part.src != null)) {
            const eid = String(part.id ?? "").trim().toUpperCase();
            const chip = document.createElement("span");
            chip.className = "caption-elem-chip";
            if (eid) chip.dataset.elemId = eid;
            const img = document.createElement("img");
            img.className = "machine-caption-inline-img";
            img.src = part.src ?? elementSrc(part.id);
            img.alt = part.alt != null ? String(part.alt) : eid;
            img.draggable = false;
            const label = document.createElement("span");
            label.className = "caption-elem-label";
            label.textContent = _getDisplayLabel(eid);
            chip.appendChild(label);
            chip.appendChild(img);
            cap.appendChild(chip);
          }
        }
      }
      cap.classList.remove("hidden");
    }
  }

  /**
   * Machine PNG layer. Prefer `slot: 1 | 2 | 3` (classes `.machine-layer.slot-N`).
   * You can still pass `className` for custom classes.
   * @param {object} [opts]
   * @param {number} [opts.rowIndex]
   * @param {1|2|3} [opts.slot]
   * @param {string} [opts.className]
   */
  function setLayer(id, src, opts = {}) {
    const rowIndex = opts.rowIndex ?? 0;
    const parent = ensureRow(rowIndex);
    let img = layers[id];
    if (!img) {
      img = document.createElement("img");
      img.draggable = false;
      parent.appendChild(img);
      layers[id] = img;
    }

    if (img.parentElement !== parent) {
      parent.appendChild(img);
    }

    img.src = src;
    img.style.zIndex = opts.zIndex ?? "";
    img.style.opacity = opts.opacity ?? "";
    img.classList.remove("hidden");

    if (opts.slot != null) {
      const n = normalizeMachineSlot(opts.slot);
      img.className = `machine-layer slot-${n}`;
    } else if (opts.className) {
      img.className = `machine-layer ${opts.className}`.trim();
    }
  }

  const elemYVar = {
    1: "--elem-slot-1-y",
    2: "--elem-slot-2-y",
    3: "--elem-slot-3-y",
  };

  /**
   * Superimpose an element PNG on a machine slot (1, 2, or 3).
   * Position: CSS vars --elem-slot-N-x / --elem-slot-N-y on .machine-row, or centerX / centerY overrides.
   * @param {number} rowIndex
   * @param {1|2|3|number|string} slot
   * @param {string} src
   * @param {{
   *   id?: string,
   *   centerX?: number|string,
   *   centerY?: string,
   *   centerYOffset?: number,
   *   zIndex?: number,
   * }} [opts]
   */
  function setMachineElement(rowIndex, slot, src, opts = {}) {
    const sn = normalizeMachineSlot(slot);
    const id = opts.id ?? `mel_${rowIndex}_${sn}`;
    const parent = ensureRow(rowIndex);
    let img = layers[id];
    if (!img) {
      img = document.createElement("img");
      img.className = `machine-element-layer slot-${sn}`;
      img.draggable = false;
      parent.appendChild(img);
      layers[id] = img;
    }

    if (img.parentElement !== parent) {
      parent.appendChild(img);
    }

    img.src = src;
    img.className = `machine-element-layer slot-${sn}`;
    img.classList.remove("hidden");
    if (opts.elemId != null) {
      const eid = String(opts.elemId).toUpperCase();
      img.dataset.elemId = eid;
      img.setAttribute("data-elem-id", eid);
    } else {
      img.removeAttribute("data-elem-id");
    }

    if (opts.centerX != null) {
      img.style.left =
        typeof opts.centerX === "number"
          ? `${opts.centerX}px`
          : String(opts.centerX);
    } else {
      img.style.left = "";
    }

    if (opts.centerY != null) {
      img.style.top = String(opts.centerY);
    } else if (opts.centerYOffset != null) {
      const yVar = elemYVar[sn] ?? "--elem-slot-1-y";
      img.style.top = `calc(50% + var(--state-nudge, 0px) + var(${yVar}, 0px) + ${opts.centerYOffset}px)`;
    } else {
      img.style.top = "";
    }

    if (opts.zIndex != null) {
      img.style.zIndex = String(opts.zIndex);
    } else {
      img.style.zIndex = "";
    }

    if (opts.opacity != null) {
      img.style.opacity = String(opts.opacity);
    } else {
      img.style.opacity = "";
    }
  }

  function removeLayer(id) {
    if (!layers[id]) return;
    layers[id].remove();
    delete layers[id];
  }

  function clearAll() {
    Object.keys(layers).forEach(removeLayer);
    Object.values(rows).forEach((entry) => entry.row.remove());
    Object.keys(rows).forEach((key) => delete rows[key]);
  }

  function setColumnHeight(px) {
    canvas.style.minHeight = px != null ? `${px}px` : "";
  }

  function getRowElement(rowIndex) {
    return rows[rowIndex]?.row ?? null;
  }

  return {
    setLayer,
    setMachineElement,
    setRowLayout,
    setDefaultRowLayout,
    setRowCaption,
    normalizeMachineSlot,
    removeLayer,
    clearAll,
    setColumnHeight,
    getRowElement,
  };
})();

/* ════════════════════════════════════════════════════════
   Data helper — post trial data to the server
   ════════════════════════════════════════════════════════ */
/* ════════════════════════════════════════════════════════
   Session state
   ════════════════════════════════════════════════════════ */
let _pid = null;
let _sessionStart = null;

function getProlificParams() {
  const params = new URLSearchParams(window.location.search);
  return {
    PROLIFIC_PID: params.get("PROLIFIC_PID"),
    STUDY_ID:     params.get("STUDY_ID"),
    SESSION_ID:   params.get("SESSION_ID"),
  };
}

async function initSession() {
  _sessionStart = Date.now();
  const params = new URLSearchParams(window.location.search);
  const forcedPid = params.get("pid") || null;  // ?pid=test-alice overrides server-generated uuid
  try {
    const res = await fetch("/api/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prolific: getProlificParams(),
        forcedPid,
        mode: window.EXPERIMENT_MODE ?? "credit",
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    _pid = data.pid;
    return { blockOrder: data.blockOrder ?? [0, 1, 2, 3] };
  } catch (err) {
    console.warn("Session init failed (offline?), using default order:", err);
    _pid = forcedPid ?? "local-" + Math.random().toString(36).slice(2, 10);
    return { blockOrder: [0, 1, 2, 3] };
  }
}

async function saveElementMapping(blockNum, blockCondition, roleToElementId, displayLabels) {
  if (!_pid) return;
  const mappings = Object.entries(roleToElementId).map(([role, elemId]) => ({
    role,
    elementId: elemId,
    displayLabel: displayLabels[String(elemId).toUpperCase()] ?? elemId,
    majorClass: String(elemId).replace(/\d+$/, ""),
    minorVariant: parseInt(String(elemId).match(/\d+$/)?.[0] ?? "1", 10),
  }));
  try {
    await fetch("/api/element-mapping", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pid: _pid, blockNum, blockCondition, mappings }),
    });
  } catch (err) {
    console.error("Failed to save element mapping:", err);
  }
}

async function saveReflection(text) {
  if (!_pid) return;
  try {
    await fetch("/api/reflection", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pid: _pid, reflection: text }),
    });
  } catch (err) {
    console.warn("Could not save reflection:", err);
  }
}

async function completeSession(terminated = false) {
  if (!_pid) return;
  try {
    await fetch("/api/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pid: _pid,
        totalTimeMs: _sessionStart ? Date.now() - _sessionStart : null,
        terminated,
      }),
    });
  } catch (err) {
    console.error("Failed to complete session:", err);
  }
}

/* ════════════════════════════════════════════════════════
   Per-trial save
   ════════════════════════════════════════════════════════ */
const SCALE_CODE = [2, 1, -1, -2];  // scale value 1="Definitely Active"=+2

async function saveTrial(entry) {
  if (!_pid) return;

  let responseCoded = null;
  let correct = null;

  if (entry.trialType === "prediction" || entry.trialType === "probe") {
    const raw = entry.response;
    if (typeof raw === "number" && raw >= 1 && raw <= 4) responseCoded = SCALE_CODE[raw - 1];
    correct = entry.predictionCorrect ?? null;
  } else if (entry.trialType === "attention_check") {
    correct = entry.attentionPassed ?? null;
    responseCoded = correct === null ? null : (correct ? 1 : 0);
  }

  const meta = entry._meta ?? {};
  try {
    await fetch("/api/trial", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pid:            _pid,
        blockNum:       meta.blockNum       ?? null,
        blockCondition: meta.blockCondition ?? null,
        trialNum:       meta.trialNum       ?? null,
        trialType:      entry.trialType,
        machineSlot:    entry.machine       ?? null,
        elementRole:    meta.role           ?? null,
        elementId:      meta.elemId         ?? null,
        displayLabel:   meta.displayLabel   ?? null,
        correctAnswer:  meta.correctAnswer  ?? null,
        responseRaw:    entry.response != null ? String(entry.response) : null,
        responseCoded,
        correct,
        critical:       meta.critical       ?? false,
        rtMs:           Math.round(entry.continueRT ?? entry.nextRT ?? 0),
        firstResponseMs: entry.firstScaleTime != null ? Math.round(entry.firstScaleTime) : null,
        hoverLog:        entry.hoverLog?.length ? JSON.stringify(entry.hoverLog) : null,
      }),
    });
  } catch (err) {
    console.error("Failed to save trial:", err);
  }
}

/* ════════════════════════════════════════════════════════
   Experiment  (high-level: mode switching + trial rendering)

   Element chain rules:
     - null in elems → no element given to that machine (neutral slot).
    - Tokens render on the canvas but never appear in the left-hand table.

   Three-machine mode:
     - Long trials wrap to additional canvas rows (up to 3 machines per row).
   Two-machine mode:
     - Up to 2 machines per canvas row (slots 1 and 3). Intended use: one process
       machine (m1..m6) plus `res` only — e.g. machines: ["m4", "res"].

   Left table: 3 rows × 2 columns — Accept and Reject only (no Produce column).

   Grid memory persists across trials. Use Experiment.wipeLeftTable() to reset the table.
   setMode() clears the canvas but preserves the grid unless { clearGrid: true }.

   Usage:
     Experiment.setMode("three", ["m4", "m5", "res"]);
     Experiment.setMode("two", ["m4", "res"]);
     Experiment.renderTrial({ machines: [...], states: [...], elems: [...] });
     Experiment.wipeLeftTable();
   ════════════════════════════════════════════════════════ */
const Experiment = (() => {
  const gridEl = document.getElementById("element-grid");

  /** @type {'three'|'two'} */
  let mode = "three";
  // The knowledge table tracks exactly 3 process machines per block.
  let processMachines = ["m1", "m2", "m3"];
  let machineNames = [...processMachines];
  let machineRowMap = {};
  const cellHistory = {};
  let canvasRowCounter = 0;

  function rebuildRowMap() {
    machineRowMap = {};
    processMachines.forEach((name, i) => { machineRowMap[name] = i; });
  }
  rebuildRowMap();

  const COL_LABELS = ["Active", "Idle"];

  function capitalize(s) {
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  /** Machines are numbered 1-12, e.g. "m4" -> "Machine 4". */
  function machineDisplayName(name) {
    const key = String(name).trim().toLowerCase();
    const m = /^m(\d+)$/.exec(key);
    return m ? `Machine ${m[1]}` : capitalize(key);
  }

  function setElementDisplayLabels(map) {
    Object.keys(_displayLabelMap).forEach((k) => delete _displayLabelMap[k]);
    Object.entries(map).forEach(([id, label]) => {
      _displayLabelMap[String(id).trim().toUpperCase()] = label;
    });
  }

  function getDisplayLabel(elemId) {
    return _getDisplayLabel(elemId);
  }

  function isNull(e) {
    return e == null || e === "";
  }

  /** Tokens are canvas-only; they must not appear in the knowledge table. */
  function isTableElement(elemId) {
    if (isNull(elemId)) return false;
    const u = String(elemId).trim().toLowerCase();
    return u !== "outt" && u !== "outf" && u !== "energy";
  }

  /** PNG path for a machine in a given state, e.g. "img/M4_a.png". */
  function machineSrc(name, state) {
    // Machines are stored as capitalized PNGs (M1_a.png ... M12_r.png)
    if (/^m\d+$/i.test(String(name))) {
      const n = String(name).trim().toUpperCase(); // m4 -> M4
      return `img/${n}_${state}.png`;
    }
    return `img/${name}_${state}.png`;
  }

  function slotIndexInChunk(mode, localIndex, chunkLen) {
    if (mode === "three") return localIndex + 1;
    if (chunkLen === 1) return 1;
    return localIndex === 0 ? 1 : 3;
  }

  /**
   * @param {'three'|'two'} newMode
   * @param {string[]} machines — ignored (kept for backward compatibility)
   * @param {{ clearGrid?: boolean }} [options] — default: preserve left table
   */
  function setMode(newMode, machines, options = {}) {
    mode = newMode === "two" ? "two" : "three";
    machineNames = [...processMachines];

    MachineCanvas.setDefaultRowLayout(mode);

    machineNames.forEach((name, row) => {
      COL_LABELS.forEach((label, col) => {
        ElementGrid.setCellTitle(
          row,
          col,
          `<strong>${machineDisplayName(name)}</strong> — ${label}`,
        );
      });
    });

    MachineCanvas.clearAll();
    canvasRowCounter = 0;

    if (options.clearGrid) {
      wipeLeftTable();
    }
  }

  /**
   * Switch the block — sets which process machines are tracked by the left table.
   * Clears both the canvas and the table.
   * @param {string[]} machines — e.g. ["m1", "m2", "m3"]
   */
  function setBlock(machines) {
    processMachines = [...machines];
    machineNames = [...processMachines];
    rebuildRowMap();
    setMode("two", [machines[0], "res"], { clearGrid: true });
  }

  /** Rich caption: text + inline element images for each non-empty elem. */
  function describeCanvasRowChunkSegments(machines, states, elems, start, end) {
    const parts = [];
    for (let i = start; i < end; i++) {
      if (i > start) parts.push({ type: "text", text: "; " });
      const st = states[i];
      const verb = st === "a" ? "activates with" : st === "r" ? "stays idle with" : "idle with";
      parts.push({ type: "text", text: `${machineDisplayName(machines[i])} ${verb} ` });
      if (elems[i] == null || elems[i] === "") {
        parts.push({ type: "text", text: "(no element)" });
      } else {
        parts.push({ type: "element", id: String(elems[i]).trim() });
      }
    }
    return parts;
  }

  function addToCell(row, col, elemId, label) {
    if (!isTableElement(elemId)) return;
    const normElemId = String(elemId).trim().toUpperCase();
    const key = `${row},${col}`;
    if (!cellHistory[key]) cellHistory[key] = [];
    // Prevent duplicates: if this element is already in this cell, don't add again.
    if (cellHistory[key].some((it) => String(it.id).trim().toUpperCase() === normElemId)) {
      return;
    }
    cellHistory[key].push({ id: normElemId, label: label ?? getDisplayLabel(normElemId) });
    cellHistory[key].sort((a, b) => byLabel(a.label, b.label));  // user, 2026-12-17
    ElementGrid.setCellItems(row, col, cellHistory[key]);
  }

  /**
   * Render one trial. Any number of machines; canvas wraps to new rows as needed.
   * Left table accumulates unless you call wipeLeftTable().
   *
   * @param {object} trial
   * @param {string[]} trial.machines
   * @param {string[]} trial.states
   * @param {(string|null)[]} trial.elems
   * @param {number} [trial.canvasRow] — base row for the first chunk only (auto if omitted)
   * @param {string | Array} [trial.caption] — plain string, or segment array (see MachineCanvas.setRowCaption). For multi-chunk trials, applies to the first chunk unless `captions` is set.
   * @param {Array<string | Array>} [trial.captions] — one entry per canvas row: string or segment array
   * @returns {{ firstRow: number, lastRow: number }} canvas row range used
   */
  function renderTrial({ machines, states, elems, canvasRow, caption, captions }) {
    const n = machines.length;
    if (n === 0) {
      throw new Error("renderTrial: at least one machine is required");
    }
    if (states.length !== n || elems.length !== n) {
      throw new Error("machines, states, and elems must have the same length");
    }

    const chunkSize = mode === "two" ? 2 : 3;
    const numChunks = Math.ceil(n / chunkSize);
    let firstRow;
    let lastRow;
    let chunkIdx = 0;

    for (let offset = 0; offset < n; offset += chunkSize) {
      const end = Math.min(offset + chunkSize, n);
      const chunkLen = end - offset;

      let rowIdx;
      if (offset === 0) {
        rowIdx = canvasRow != null ? canvasRow : canvasRowCounter++;
      } else {
        rowIdx = canvasRowCounter++;
      }
      if (offset === 0) firstRow = rowIdx;
      lastRow = rowIdx;

      for (let i = offset; i < end; i++) {
        const local = i - offset;
        const slot = slotIndexInChunk(mode, local, chunkLen);

        MachineCanvas.setLayer(
          `machine_s${slot}_r${rowIdx}_i${i}`,
          machineSrc(machines[i], states[i]),
          { rowIndex: rowIdx, slot, zIndex: slot },
        );

        if (!isNull(elems[i])) {
          MachineCanvas.setMachineElement(rowIdx, slot, elementSrc(elems[i]), {
            id: `mel_r${rowIdx}_s${slot}_i${i}`,
            zIndex: 10,
            elemId: elems[i],
          });
        }
      }

      const autoSegments = () =>
        describeCanvasRowChunkSegments(machines, states, elems, offset, end);

      let captionPayload;

      if (Array.isArray(captions) && captions[chunkIdx] != null) {
        const c = captions[chunkIdx];
        if (Array.isArray(c) && c.length > 0) {
          captionPayload = c;
        } else if (typeof c === "string" && c.trim() !== "") {
          captionPayload = c.trim();
        }
      }

      if (captionPayload == null && caption != null) {
        if (typeof caption === "string" && caption.trim() !== "") {
          if (numChunks === 1 || chunkIdx === 0) {
            captionPayload = caption.trim();
          }
        } else if (Array.isArray(caption) && caption.length > 0) {
          if (numChunks === 1 || chunkIdx === 0) {
            captionPayload = caption;
          }
        }
      }

      if (captionPayload == null) {
        captionPayload = autoSegments();
      }

      MachineCanvas.setRowCaption(rowIdx, captionPayload);
      chunkIdx += 1;
    }

    for (let i = 0; i < n; i++) {
      if (isNull(elems[i])) continue;
      const gridRow = machineRowMap[machines[i]];
      if (gridRow == null) continue;
      const state = states[i];
      if (state === "a") {
        addToCell(gridRow, 0, elems[i]);
      } else if (state === "r") {
        addToCell(gridRow, 1, elems[i]);
      }
    }

    return { firstRow, lastRow };
  }

  function clearCanvas() {
    MachineCanvas.clearAll();
    canvasRowCounter = 0;
  }

  function clearGrid() {
    wipeLeftTable();
  }

  /** Clear the left knowledge table only (canvas unchanged). */
  function wipeLeftTable() {
    Object.keys(cellHistory).forEach((k) => delete cellHistory[k]);
    ElementGrid.clearAll();
    machineNames.forEach((name, row) => {
      COL_LABELS.forEach((label, col) => {
        ElementGrid.setCellTitle(
          row,
          col,
          `<strong>${machineDisplayName(name)}</strong> — ${label}`,
        );
      });
    });
  }

  function clearAll() {
    clearCanvas();
    wipeLeftTable();
  }

  /** Build a segment for `caption` / `captions` rich arrays. */
  function captionTextPart(text) {
    return { type: "text", text: String(text) };
  }

  /** Build an inline element image segment (uses `img/elem_<ID>.png`). */
  function captionElementPart(id, opts = {}) {
    return {
      type: "element",
      id: String(id).trim(),
      ...opts,
    };
  }

  return {
    setMode,
    setBlock,
    renderTrial,
    clearCanvas,
    clearGrid,
    wipeLeftTable,
    clearAll,
    machineSrc,
    isTableElement,
    captionTextPart,
    captionElementPart,
    machineDisplayName,
    setElementDisplayLabels,
    getDisplayLabel,
    machineRow(name) { return machineRowMap[name] ?? -1; },
    get mode() {
      return mode;
    },
    get machineNames() {
      return [...machineNames];
    },
  };
})();

/* ════════════════════════════════════════════════════════
   TrialRunner  (trial-based flow with header, preamble, next button)

   Two trial types:

   1. Display trial (default):
   {
     title:    "Trial 3",
     preamble: "Alpha receives element A …",
     specs: [ { machines, states, elems, caption? } ],
     wipeTable: false,
   }

   2. Question trial (type: "question"):
   {
     type:     "question",
     title:    "Question 1",
     preamble: "Predict the machine's behavior.",
     question: {
      machine: "m4",         // process machine (shown greyed-out)
       elem:    "G",           // element placed on the left machine
      caption: "Will M4 accept G?" | [...segments],   // question text below machines
     },
     specs: [ ... ],           // result phase (rendered after participant responds)
     wipeTable: false,
   }

   Question trials have two phases:
     Phase 1 ("question"): machines greyed out, element visible, 5-point scale shown,
       "Continue" button disabled until a response is selected.
     Phase 2 ("result"): scale hidden, machines + elements rendered normally (same as display),
       grid is updated, button reverts to "Next Trial".

   Usage:
     TrialRunner.load([trial1, trial2, …]);
     TrialRunner.responses;   // array of { trialIndex, response, trial }
   ════════════════════════════════════════════════════════ */
const TrialRunner = (() => {
  const titleEl = document.getElementById("trial-title");
  const preambleEl = document.getElementById("trial-preamble");
  const nextBtn = document.getElementById("next-trial-btn");
  const scaleContainer = document.getElementById("response-scale-container");
  const scaleRadios = Array.from(
    document.querySelectorAll('input[name="scale-response"]'),
  );
  const binaryContainer = document.getElementById("binary-response-container");
  const binaryBtns = Array.from(
    document.querySelectorAll(".binary-btn"),
  );

  const trialBottomEl = document.getElementById("trial-bottom");

  let queue = [];
  let currentIndex = -1;

  /** @type {'question'|'result'|null} */
  let questionPhase = null;
  let currentResponse = null;
  const responses = [];
  let attentionFailCount = 0;
  let attentionFailLimit = 1;

  let trialOnsetTime = 0;
  let firstScaleTime = null;
  let scaleChangeLog = [];

  /** @type {((trial: object, index: number) => void) | null} */
  let onTrialStart = null;
  /** @type {(() => void) | null} */
  let onAllDone = null;
  /** @type {((entry: object) => void) | null} */
  let onTrialComplete = null;
  /** @type {(() => void) | null} */
  let onTerminated = null;

  function now() { return performance.now(); }

  function updateHeader(trial, index) {
    titleEl.textContent = trial.title ?? `Trial ${index + 1}`;
    preambleEl.textContent = trial.preamble ?? "";
  }

  function resetScale() {
    scaleRadios.forEach((r) => (r.checked = false));
    currentResponse = null;
    firstScaleTime = null;
    scaleChangeLog = [];
  }

  function resetBinary() {
    binaryBtns.forEach((b) => { b.classList.remove("selected"); b.disabled = false; });
    currentResponse = null;
    firstScaleTime = null;
    scaleChangeLog = [];  // was missing: a check's log carried earlier screens' answers (fixed 2026-12-22)
  }

  function showScale() {
    resetScale();
    scaleContainer.classList.remove("scale-off");
    binaryContainer.classList.add("scale-off");
  }

  function showBinary() {
    resetBinary();
    binaryContainer.classList.remove("scale-off");
    scaleContainer.classList.add("scale-off");
  }

  function hideAllInputs() {
    scaleContainer.classList.add("scale-off");
    binaryContainer.classList.add("scale-off");
  }

  scaleRadios.forEach((radio) => {
    radio.addEventListener("change", () => {
      const t = now() - trialOnsetTime;
      currentResponse = Number(radio.value);
      if (firstScaleTime == null) firstScaleTime = t;
      scaleChangeLog.push({ value: currentResponse, t });
      if (questionPhase === "question") nextBtn.disabled = false;
    });
  });

  binaryBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const t = now() - trialOnsetTime;
      binaryBtns.forEach((b) => b.classList.remove("selected"));
      btn.classList.add("selected");
      currentResponse = btn.dataset.value;
      if (firstScaleTime == null) firstScaleTime = t;
      scaleChangeLog.push({ value: currentResponse, t });
      if (questionPhase === "question") nextBtn.disabled = false;
    });
  });

  // The answer buttons read Active / Idle, or Yes / No for a same-behaviour check.
  binaryBtns.forEach((b) => { b.dataset.label = b.textContent; });
  function setBinaryKind(pair) {
    binaryContainer.classList.toggle("is-pair", pair);
    binaryBtns.forEach((b) => {
      b.textContent = pair ? (b.dataset.value === "accept" ? "Yes" : "No") : b.dataset.label;
    });
  }

  /** A same-behaviour check: the two elements side by side, no machine. */
  function renderPairPhase(trial) {
    const q = trial.question;
    const wrap = document.createElement("div");
    wrap.className = "pair-question";
    const cards = document.createElement("div");
    cards.className = "pair-cards";
    [q.elem, q.elem2].forEach((id, i) => {
      if (i) cards.append(Object.assign(document.createElement("span"), { className: "pair-and", textContent: "and" }));
      const card = document.createElement("div");
      card.className = "pair-card element-slot-row";
      card.dataset.elemId = String(id).toUpperCase();
      const img = Object.assign(document.createElement("img"), { src: elementSrc(id), alt: id, draggable: false });
      const label = Object.assign(document.createElement("span"), {
        className: "element-slot-label", textContent: Experiment.getDisplayLabel(id),
      });
      card.append(img, label);
      cards.append(card);
    });
    const caption = Object.assign(document.createElement("p"), {
      // Only machines that tested both count (user, 2026-12-22); the plan asks a pair only
      // when every machine so far has tested both or neither (build_session check_same).
      className: "pair-caption", textContent: "Have these two elements behaved the same way on every machine that has tested both?",
    });
    wrap.append(cards, caption);
    document.getElementById("machine-canvas")?.append(wrap);
    showBinary();
    setBinaryKind(true);
    if (trial._lockedAnswer) {
      binaryBtns.forEach((b) => { if (b.dataset.value !== trial._lockedAnswer) b.disabled = true; });
    }
    nextBtn.textContent = "Continue";
    nextBtn.disabled = true;
  }

  function renderQuestionPhase(trial) {
    questionPhase = "question";
    const q = trial.question;
    if (trial._checkKind === "same") { renderPairPhase(trial); return; }
    setBinaryKind(false);

    const rowIdx = 0;
    // Show both machines in their inactive (blue) state — the default before any outcome.
    MachineCanvas.setLayer("q_machine_0", Experiment.machineSrc(q.machine, "r"), {
      rowIndex: rowIdx,
      slot: 1,
      zIndex: 1,
    });
    MachineCanvas.setLayer("q_res_0", Experiment.machineSrc("res", "r"), {
      rowIndex: rowIdx,
      slot: 3,
      zIndex: 3,
    });
    const rowEl = MachineCanvas.getRowElement(rowIdx);
    if (rowEl) rowEl.classList.add("question-phase");

    if (q.elem) {
      MachineCanvas.setMachineElement(rowIdx, 1, elementSrc(q.elem), {
        id: "q_elem_0",
        zIndex: 10,
        elemId: q.elem,
      });
    }

    const caption =
      q.caption ?? "Will this machine accept this element?";
    MachineCanvas.setRowCaption(rowIdx, caption);

    if (trial._trialType === "attention_check") {
      showBinary();
      if (trial._lockedAnswer) {
        const forcedSide = trial._lockedAnswer;
        binaryBtns.forEach((b) => {
          if (b.dataset.value !== forcedSide) b.disabled = true;
        });
      }
    } else {
      showScale();
    }
    nextBtn.textContent = "Continue";
    nextBtn.disabled = true;
  }

  function transitionToResult(trial) {
    const rt = now() - trialOnsetTime;
    const trialType = trial._trialType ?? "question";

    const responseEntry = {
      trialIndex: currentIndex,
      trialType,
      machine: trial.question?.machine ?? null,
      elem: trial.question?.elem ?? null,
      response: currentResponse,
      firstScaleTime,
      continueRT: rt,
      scaleChangeLog: [...scaleChangeLog],
      specs: (trial.specs ?? []).map((s) => ({
        machines: s.machines,
        states: s.states,
        elems: s.elems,
      })),
      hoverLog: _getHoverLog(),
      _meta: trial._meta ?? null,
    };

    if ((trialType === "probe" || trialType === "prediction") && !trial.specs?.length) {
      // No outcome reveal, no score, nothing added to the left table.
      if (trial._outcomeLater) {
        // "outcomes": "atEnd": the outcome has its own screen after the last prediction,
        // which needs this answer (renderOutcome).
        const actual = trial._meta?.correctAnswer;
        trial._response = currentResponse;
        trial._predictionCorrect = (currentResponse <= 2 ? "a" : "r") === actual;
        responseEntry.outcomeLater = true;
        responseEntry.predictionCorrect = trial._predictionCorrect;
      }
      responses.push(responseEntry);
      onTrialComplete?.(responseEntry);
      if (currentIndex >= queue.length - 1) { onAllDone?.(); return; }
      currentIndex++;
      renderCurrentTrial();
      return;
    }

    if (trialType === "attention_check") {
      const correctState = (trial.specs ?? [])[0]?.states?.[0] ?? "a";
      // A same-behaviour check carries its answer (Yes = "accept", No = "reject").
      const expected = trial._answer ?? (correctState === "a" ? "accept" : "reject");
      const passed = currentResponse === expected;
      responseEntry.attentionPassed = passed;

      if (!passed) {
        responses.push(responseEntry);
        onTrialComplete?.(responseEntry);

        if (trial._isTutorial) {
          // Said from the limit in force (Exp 1's fixed "at most two" didn't match its own
          // limit of 1, where the second wrong answer ends the session).
          const n = attentionFailLimit;
          const rule = !Number.isFinite(n)
            ? "In the real experiment, a wrong answer means looking it up in the History and trying again."
            : n === 0 ? "In the real experiment, a wrong answer ends the session early."
            : `In the real experiment, a wrong answer gets a warning and a retry. The `
              + `${["first", "second", "third", "fourth", "fifth"][n] ?? `${n + 1}th`} wrong answer, counting `
              + "retries and every attention check, ends the session early.";
          window.alert(
            "Incorrect attention check — this is what a failure looks like.\n\n" + rule + "\n\n" +
            "(The practice does not count towards this limit.)"
          );
          if (currentIndex >= queue.length - 1) { onAllDone?.(); return; }
          currentIndex++;
          renderCurrentTrial();
          return;
        }

        attentionFailCount++;
        responseEntry.attentionFailCount = attentionFailCount;

        if (attentionFailCount > attentionFailLimit) {
          onTerminated?.();
          Introduction.showEndScreen(
            `<h2>Experiment Ended</h2>
             <p>Unfortunately, the experiment cannot continue because too many
             attention check questions were answered incorrectly.</p>
             <p>Thank you for your time.</p>`
          );
          return;
        }

        // Warn and force a retry (do not reveal the correct answer). With no limit
        // (Exp 2c pilot: attentionFailLimit Infinity) the warning doesn't threaten one.
        window.alert(Number.isFinite(attentionFailLimit)
          ? "Attention check incorrect. Look it up in the History on the left and try again.\n\n"
            + (attentionFailLimit - attentionFailCount === 0
              ? "(One more wrong answer will end the experiment.)"
              // Counted in wrong answers, retries included (a check can be missed twice).
              : `(Wrong answers so far: ${attentionFailCount}. The ${["first", "second", "third", "fourth", "fifth", "sixth"][attentionFailLimit] ?? `${attentionFailLimit + 1}th`} ends the experiment.)`)
          : "Attention check incorrect. Look it up in the History on the left and try again.");
        currentResponse = null;
        resetBinary();
        nextBtn.disabled = true;
        return;
      }

      // Passed: say so (user, 2026-12-10), on a result screen like a prediction's.
      // An outcome check shows the machine's result again (already in the History,
      // which skips duplicates); a pair check keeps its two elements.
      responses.push(responseEntry);
      questionPhase = "result";
      hideAllInputs();
      if (trialBottomEl) trialBottomEl.classList.add("no-divider");
      if (trial._checkKind === "same") {
        const caption = document.querySelector("#machine-canvas .pair-question .pair-caption");
        caption?.replaceChildren(Object.assign(document.createElement("span"), {
          className: "caption-status caption-status--good",
          textContent: `Correct! They ${expected === "accept" ? "have" : "haven't"} behaved the same way on every machine that tested both.`,
        }));
      } else {
        Experiment.clearCanvas();
        let firstRow = 0;
        (trial.specs ?? []).forEach((spec, idx) => {
          const range = Experiment.renderTrial(spec);
          if (idx === 0 && range?.firstRow != null) firstRow = range.firstRow;
        });
        const base = trial.specs?.[0]?.caption;
        if (Array.isArray(base)) {
          MachineCanvas.setRowCaption(firstRow, [...base, { type: "status", tone: "good", text: "Correct!" }]);
        }
      }
      onTrialComplete?.(responseEntry);
      nextBtn.textContent = currentIndex >= queue.length - 1 ? "Finish" : "Next Trial";
      nextBtn.disabled = false;
      return;
    }

    responses.push(responseEntry);

    questionPhase = "result";
    Experiment.clearCanvas();
    hideAllInputs();
    if (trialBottomEl) trialBottomEl.classList.add("no-divider");

    let firstRowUsed = 0;
    (trial.specs ?? []).forEach((spec, idx) => {
      const range = Experiment.renderTrial(spec);
      if (idx === 0 && range?.firstRow != null) firstRowUsed = range.firstRow;
    });

    // Prediction feedback: highlight whether the participant's prediction matched the outcome.
    if (
      (responseEntry.trialType === "prediction" || responseEntry.trialType === "probe")
      && typeof currentResponse === "number"
      && (trial.specs?.[0]?.states?.[0] === "a" || trial.specs?.[0]?.states?.[0] === "r")
    ) {
      const actual = trial.specs[0].states[0];
      const predicted = currentResponse <= 2 ? "a" : "r"; // 4-point forced-choice: 1-2 accept, 3-4 reject
      const ok = predicted === actual;
      responseEntry.predictionCorrect = ok;
      PredictionScore.record(ok);
      const base = trial.specs?.[0]?.caption;
      if (Array.isArray(base)) {
        MachineCanvas.setRowCaption(firstRowUsed, [
          ...base,
          {
            type: "status",
            tone: ok ? "good" : "bad",
            text: ok ? "Your prediction is correct!" : "Your prediction is incorrect.",
          },
        ]);
      }
    }
    onTrialComplete?.(responseEntry);

    const isLast = currentIndex >= queue.length - 1;
    nextBtn.textContent = isLast ? "Finish" : "Next Trial";
    nextBtn.disabled = false;

    const machineCanvas = document.getElementById("machine-canvas");
    if (machineCanvas) machineCanvas.scrollTop = 0;
  }

  /**
   * The outcome of an earlier prediction ("outcomes": "atEnd"): drawn like an
   * observation, with whether the answer was right. The score counts it now, not when
   * it was answered, so the score can't give an outcome away.
   */
  function renderOutcome(trial) {
    const [spec] = trial.specs;
    const range = Experiment.renderTrial(spec);
    const ok = Boolean(trial._question._predictionCorrect);
    PredictionScore.record(ok);
    MachineCanvas.setRowCaption(range?.firstRow ?? 0, [...spec.caption, {
      type: "status",
      tone: ok ? "good" : "bad",
      text: ok ? "Your prediction was correct!" : "Your prediction was incorrect.",
    }]);
  }

  const COVER_LOCK_MS = 800;
  /**
   * The page before a prediction: the machine area, between the two bars, holds nothing but
   * "Prediction 2 of 3". The History and the Workbench stay (user, 2026-12-17). The button
   * waits a moment, so a double click on an answer can't skip the page.
   */
  function renderCover(trial) {
    // The question's own title, read now: the practice renames its questions.
    const note = Object.assign(document.createElement("p"), {
      className: "cover-note", textContent: trial.text ?? trial._question.title,
    });
    document.getElementById("machine-canvas")?.append(note);
    nextBtn.textContent = "Continue";
    nextBtn.disabled = true;
    setTimeout(() => { if (queue[currentIndex] === trial) nextBtn.disabled = false; }, COVER_LOCK_MS);
  }

  function renderCurrentTrial() {
    const trial = queue[currentIndex];
    if (!trial) return;
    document.querySelectorAll("#machine-canvas .cover-note").forEach((el) => el.remove());

    // Clear obs highlight from previous trial
    document.querySelectorAll(".element-slot-row.elem-obs-highlight")
      .forEach((el) => el.classList.remove("elem-obs-highlight"));
    document.querySelectorAll(".element-box.elem-obs-highlight-box")
      .forEach((el) => el.classList.remove("elem-obs-highlight-box"));
    clearTimeout(_obsHighlightTimer);

    trialOnsetTime = now();
    _resetHoverLog();

    if (trial.wipeTable) Experiment.wipeLeftTable();
    Experiment.clearCanvas();
    document.querySelectorAll("#machine-canvas .pair-question").forEach((el) => el.remove());
    updateHeader(trial, currentIndex);

    if (trial.type === "question") {
      if (trialBottomEl) trialBottomEl.classList.remove("no-divider");
      renderQuestionPhase(trial);
    } else {
      questionPhase = null;
      hideAllInputs();
      if (trialBottomEl) trialBottomEl.classList.toggle("no-divider", trial._trialType !== "cover");
      const isLast = currentIndex >= queue.length - 1;
      nextBtn.textContent = isLast ? "Finish" : "Next Trial";
      if (trial._trialType === "outcome") renderOutcome(trial);
      else (trial.specs ?? []).forEach((spec) => Experiment.renderTrial(spec));
      nextBtn.disabled = false;
      if (trial._trialType === "cover") renderCover(trial);

      // Light up each shown element's History entries and the cell(s) it went into.
      // A screen with several elements does the same for all of them (user, 2026-12-17).
      if (trial._trialType === "observation" || trial._trialType === "outcome") {
        const shown = trial._meta?.items
          ?? (trial._meta?.elemId ? [{ elemId: trial._meta.elemId, state: trial._meta.correctAnswer }] : []);
        if (shown.length) {
          const row = Experiment.machineRow(trial.specs?.[0]?.machines?.[0]);
          const cols = [...new Set(shown.map((it) => (it.state === "a" ? 0 : 1)))];
          const boxes = row >= 0
            ? cols.map((col) => document.querySelector(`.element-box[data-row="${row}"][data-col="${col}"]`))
            : [];
          autoHighlightObsElements(shown.map((it) => it.elemId), boxes);
        }
      }
    }

    const machineCanvas = document.getElementById("machine-canvas");
    if (machineCanvas) machineCanvas.scrollTop = 0;

    if (typeof onTrialStart === "function") {
      onTrialStart(trial, currentIndex);
    }
  }

  function next() {
    const trial = queue[currentIndex];

    if (trial && trial.type === "question" && questionPhase === "question") {
      transitionToResult(trial);
      return;
    }

    if (trial && trial.type !== "question" && trial._trialType !== "cover" && trialOnsetTime > 0) {
      const rt = now() - trialOnsetTime;
      const obsEntry = {
        trialIndex: currentIndex,
        trialType: trial._trialType ?? "observation",
        machine: trial.specs?.[0]?.machines?.[0] ?? null,
        specs: (trial.specs ?? []).map((s) => ({
          machines: s.machines,
          states: s.states,
          elems: s.elems,
        })),
        nextRT: rt,
        hoverLog: _getHoverLog(),
        _meta: trial._meta ?? null,
        ...(trial._trialType === "outcome" && {
          elem: trial.specs[0].elems[0],
          response: trial._question._response,
          predictionCorrect: trial._question._predictionCorrect,
        }),
      };
      responses.push(obsEntry);
      onTrialComplete?.(obsEntry);
    }

    if (currentIndex >= queue.length - 1) {
      if (typeof onAllDone === "function") onAllDone();
      return;
    }
    currentIndex++;
    renderCurrentTrial();
  }

  /**
   * Load a sequence of trial specs and display the first one.
   * @param {object[]} trials
   * @param {{ keepResponses?: boolean }} [opts] — if true, existing responses are preserved (for block chaining)
   */
  function load(trials, opts = {}) {
    queue = trials;
    currentIndex = -1;
    if (!opts.keepResponses) responses.length = 0;
    next();
  }

  /** Jump to a specific trial index (0-based). */
  function goTo(index) {
    if (index < 0 || index >= queue.length) return;
    currentIndex = index;
    renderCurrentTrial();
  }

  nextBtn.addEventListener("click", next);

  return {
    load,
    next,
    goTo,
    get currentIndex() {
      return currentIndex;
    },
    get length() {
      return queue.length;
    },
    get responses() {
      return [...responses];
    },
    set onTrialStart(fn) {
      onTrialStart = fn;
    },
    set onAllDone(fn) {
      onAllDone = fn;
    },
    set onTrialComplete(fn) {
      onTrialComplete = fn;
    },
    set onTerminated(fn) {
      onTerminated = fn;
    },
    set attentionFailLimit(n) {
      attentionFailLimit = Number(n);
    },
  };
})();

/* ════════════════════════════════════════════════════════
   Prediction score — cumulative across real blocks.
   Reset after tutorial; shown once the first prediction fires.
   ════════════════════════════════════════════════════════ */
const PredictionScore = (() => {
  const displayEl  = document.getElementById("score-display");
  const correctEl  = document.getElementById("score-correct");
  const totalEl    = document.getElementById("score-total");

  let correct = 0;
  let total   = 0;

  function update() {
    if (correctEl) correctEl.textContent = correct;
    if (totalEl)   totalEl.textContent   = total;
    if (total > 0 && displayEl) displayEl.classList.remove("hidden");
  }

  function record(isCorrect) {
    if (isCorrect) correct++;
    total++;
    update();
  }

  function reset() {
    correct = 0;
    total   = 0;
    update();
    if (displayEl) displayEl.classList.add("hidden");
  }

  function getStats() { return { correct, total }; }

  return { record, reset, getStats };
})();

/* ════════════════════════════════════════════════════════
   Hover log — ordered sequence of element IDs hovered per trial
   ════════════════════════════════════════════════════════ */
let _hoverLog = [];
let _hoverCurrent = null;  // { id, startMs } while a hover is in progress

function _resetHoverLog() {
  _endHover();
  _hoverLog = [];
}
function _getHoverLog() {
  _endHover();  // close any open hover at submission time
  return [..._hoverLog];
}
function _startHover(elemId) {
  if (!elemId) return;
  const id = String(elemId).toUpperCase();
  if (_hoverCurrent && _hoverCurrent.id === id) return;  // still on same element
  _endHover();
  _hoverCurrent = { id, startMs: Date.now() };
}
function _endHover() {
  if (!_hoverCurrent) return;
  _hoverLog.push({ id: _hoverCurrent.id, durationMs: Date.now() - _hoverCurrent.startMs });
  _hoverCurrent = null;
}

/* ════════════════════════════════════════════════════════
   Cross-highlighting: hovering an element on the canvas
   highlights every matching slot-row in the left table.
   ════════════════════════════════════════════════════════ */
(() => {
  const canvas = document.getElementById("machine-canvas");
  const grid = document.getElementById("element-grid");
  const HIGHLIGHT_ROW_CLASS = "elem-highlight";
  const HIGHLIGHT_BOX_CLASS = "elem-highlight-box";
  const HIGHLIGHT_CANVAS_CLASS = "elem-highlight-canvas";
  const HIGHLIGHT_CAPTION_CLASS = "elem-highlight-chip";

  function clearHighlights() {
    document.querySelectorAll(`.element-slot-row.${HIGHLIGHT_ROW_CLASS}`)
      .forEach((el) => el.classList.remove(HIGHLIGHT_ROW_CLASS));
    document
      .querySelectorAll(`.element-box.${HIGHLIGHT_BOX_CLASS}`)
      .forEach((el) => el.classList.remove(HIGHLIGHT_BOX_CLASS));
    document
      .querySelectorAll(`.caption-elem-chip.${HIGHLIGHT_CAPTION_CLASS}`)
      .forEach((el) => el.classList.remove(HIGHLIGHT_CAPTION_CLASS));
  }

  function highlightElement(elemId) {
    if (!elemId) return;
    const id = elemId.toUpperCase();
    document.querySelectorAll(`.element-slot-row[data-elem-id="${id}"]`)
      .forEach((el) => {
        el.classList.add(HIGHLIGHT_ROW_CLASS);
        const box = el.closest(".element-box");
        if (box) box.classList.add(HIGHLIGHT_BOX_CLASS);
      });
    // Canvas element layers (.machine-element-layer) intentionally NOT highlighted:
    // the element images are circular art in rectangular PNGs so the rect highlight looks odd.
    document.querySelectorAll(`.caption-elem-chip[data-elem-id="${id}"]`)
      .forEach((el) => el.classList.add(HIGHLIGHT_CAPTION_CLASS));
  }

  function findElemTarget(e) {
    return e.target.closest(".machine-element-layer[data-elem-id]")
        || e.target.closest(".caption-elem-chip[data-elem-id]")
        // the two elements of a same-behaviour check (user, 2026-12-10)
        || e.target.closest(".pair-card[data-elem-id]");
  }

  function findGridTarget(e) {
    return e.target.closest(".element-slot-row[data-elem-id]");
  }

  canvas.addEventListener("mouseenter", (e) => {
    const el = findElemTarget(e);
    if (!el) return;
    clearHighlights();
    highlightElement(el.dataset.elemId);
  }, true);

  canvas.addEventListener("mouseleave", (e) => {
    const el = findElemTarget(e);
    if (!el) return;
    const related = e.relatedTarget;
    if (related && related.closest && findElemTarget({ target: related })) return;
    clearHighlights();
  }, true);

  canvas.addEventListener("mouseover", (e) => {
    const el = findElemTarget(e);
    if (el) {
      clearHighlights();
      highlightElement(el.dataset.elemId);
      _startHover(el.dataset.elemId);
    }
  });

  canvas.addEventListener("mouseout", (e) => {
    const el = findElemTarget(e);
    if (!el) return;
    const related = e.relatedTarget;
    if (related && related.closest && findElemTarget({ target: related })) return;
    clearHighlights();
    _endHover();
  });

  // exp2-sorter.js redraws its elements, so one under the pointer can vanish
  // without a mouseout; it calls this when a drag ends.
  window.clearElementHighlights = () => { clearHighlights(); _endHover(); };

  // Reverse highlighting: hovering items in the knowledge table, the sorting
  // table or the question banner highlights every copy, plus the caption.
  [grid, document.getElementById("sort-table"), document.getElementById("trial-focus")]
    .filter(Boolean).forEach((host) => {
    host.addEventListener("mouseover", (e) => {
      const el = findGridTarget(e);
      if (el) {
        clearHighlights();
        highlightElement(el.dataset.elemId);
        _startHover(el.dataset.elemId);
      }
    });
    host.addEventListener("mouseout", (e) => {
      const el = findGridTarget(e);
      if (!el) return;
      const related = e.relatedTarget;
      if (related && related.closest && findGridTarget({ target: related })) return;
      clearHighlights();
      _endHover();
    });
  });
})();

/* ════════════════════════════════════════════════════════
   Observation auto-highlight — briefly pulses the newly-
   observed elements' rows and their cells, fading in 2 s.
   ════════════════════════════════════════════════════════ */
let _obsHighlightTimer = null;

function autoHighlightObsElements(elemIds, targetBoxes = []) {
  const ids = [...new Set(elemIds.filter(Boolean).map((id) => String(id).toUpperCase()))];
  if (!ids.length) return;

  document.querySelectorAll(".element-slot-row.elem-obs-highlight")
    .forEach((el) => el.classList.remove("elem-obs-highlight"));
  document.querySelectorAll(".element-box.elem-obs-highlight-box")
    .forEach((el) => el.classList.remove("elem-obs-highlight-box"));
  clearTimeout(_obsHighlightTimer);

  // rAF so the class removal above has settled before we re-add
  requestAnimationFrame(() => {
    // Highlight element rows globally across all machines
    ids.forEach((id) => document.querySelectorAll(`.element-slot-row[data-elem-id="${id}"]`)
      .forEach((el) => el.classList.add("elem-obs-highlight")));
    // Box highlight goes only to this trial's cells (Active, Idle or both)
    targetBoxes.filter(Boolean).forEach((box) => box.classList.add("elem-obs-highlight-box"));
    _obsHighlightTimer = setTimeout(() => {
      document.querySelectorAll(".element-slot-row.elem-obs-highlight")
        .forEach((el) => el.classList.remove("elem-obs-highlight"));
      document.querySelectorAll(".element-box.elem-obs-highlight-box")
        .forEach((el) => el.classList.remove("elem-obs-highlight-box"));
    }, 2100);
  });
}

/* ═══════════════════════════════════════════════════════════════
   PART 1 — Introduction  (multi-page walkthrough overlay)
   ═══════════════════════════════════════════════════════════════ */
const Introduction = (() => {
  const overlay   = document.getElementById("intro-overlay");
  const content   = document.getElementById("intro-content");
  const indicator = document.getElementById("intro-page-indicator");
  const btn       = document.getElementById("intro-next-btn");
  const exitBtn   = document.getElementById("intro-exit-btn");

  let pages = [];
  let pageIndex = 0;
  let onDone = null;
  let onExit = null;
  let finalBtnText = "Begin Experiment";
  let exitBtnText = null;

  function render() {
    content.innerHTML = pages[pageIndex];
    indicator.textContent = `${pageIndex + 1} / ${pages.length}`;
    btn.textContent = pageIndex < pages.length - 1 ? "Continue" : finalBtnText;
    const isLast = pageIndex === pages.length - 1;
    if (isLast && exitBtnText) {
      exitBtn.textContent = exitBtnText;
      exitBtn.classList.remove("hidden");
    } else {
      exitBtn.classList.add("hidden");
    }
  }

  function advance() {
    if (pageIndex < pages.length - 1) {
      pageIndex++;
      render();
    } else {
      overlay.classList.add("hidden");
      overlay.classList.remove("canvas-mode");
      exitBtn.classList.add("hidden");
      if (typeof onDone === "function") onDone();
    }
  }

  btn.addEventListener("click", advance);

  exitBtn.addEventListener("click", () => {
    overlay.classList.add("hidden");
    overlay.classList.remove("canvas-mode");
    exitBtn.classList.add("hidden");
    if (typeof onExit === "function") onExit();
  });

  /**
   * @param {string[]} pageArray
   * @param {Function} callback
   * @param {{ finalButton?: string, canvasMode?: boolean, exitButton?: string, onExit?: Function }} [opts]
   */
  function start(pageArray, callback, opts = {}) {
    pages = pageArray;
    pageIndex = 0;
    onDone = callback;
    onExit = opts.onExit ?? null;
    finalBtnText = opts.finalButton ?? "Begin Experiment";
    exitBtnText = opts.exitButton ?? null;
    btn.style.display = "";
    overlay.classList.toggle("canvas-mode", !!opts.canvasMode);
    overlay.classList.remove("hidden");
    render();
  }

  function showEndScreen(html) {
    content.innerHTML = html ?? `<h2>Thank You!</h2>
      <p>You have completed the experiment. Your responses have been recorded.</p>
      <p>We greatly appreciate your time and effort. You may now close this window.</p>`;
    indicator.textContent = "";
    btn.style.display = "none";
    exitBtn.classList.add("hidden");
    overlay.classList.remove("hidden");
  }

  return { start, showEndScreen };
})();

/* ═══════════════════════════════════════════════════════════════
   PART 2 — Trial generators
   ═══════════════════════════════════════════════════════════════ */
const TrialGenerators = (() => {
  const t = (s) => Experiment.captionTextPart(s);
  const e = (id) => Experiment.captionElementPart(id);

  function g(name) { return Experiment.machineDisplayName(name); }
  const ENERGY_ELEM_ID = "OutT"; // img/elem_OutT.png — the "Energy element"

  function captionAccept(machine, elem) {
    return [
      { type: "machine", text: g(machine) }, t(` activates with `), e(elem),
      t(` and produces an Energy element `), e(ENERGY_ELEM_ID), t(`.`),
    ];
  }
  function captionReject(machine, elem) {
    return [
      { type: "machine", text: g(machine) }, t(` stays idle with `), e(elem),
      t(`. No Energy element is produced.`),
    ];
  }

  function observation(machine, elem, state, opts = {}) {
    const stateLabel = state === "a" ? "activates" : "stays idle";
    const resState = state === "a" ? "a" : "r";
    const resElem  = state === "a" ? ENERGY_ELEM_ID : null;

    return {
      _trialType: "observation",
      title: opts.title ?? "Observation",
      preamble: opts.preamble ?? `Observe: ${g(machine)} ${stateLabel} with an element.`,
      wipeTable: opts.wipeTable ?? false,
      specs: [{
        machines: [machine, "res"],
        states:   [state, resState],
        elems:    [elem, resElem],
        caption:  state === "a" ? captionAccept(machine, elem) : captionReject(machine, elem),
      }],
    };
  }

  function prediction(machine, elem, actualState, opts = {}) {
    const resState = actualState === "a" ? "a" : "r";
    const resElem  = actualState === "a" ? ENERGY_ELEM_ID : null;

    return {
      _trialType: "prediction",
      type: "question",
      title: opts.title ?? "Prediction",
      preamble: opts.preamble ?? "Will this machine activate with this element?",
      question: {
        machine,
        elem,
        caption: [t(`Will `), { type: "machine", text: g(machine) }, t(` activate with `), e(elem), t("?")],
      },
      specs: [{
        machines: [machine, "res"],
        states:   [actualState, resState],
        elems:    [elem, resElem],
        caption:  actualState === "a" ? captionAccept(machine, elem) : captionReject(machine, elem),
      }],
    };
  }

  /**
   * Several results from one machine on a single screen (Exp 2b). Each item is
   * its own canvas row and its own entry in the left table.
   * @param {Array<{ elem: string, state: "a"|"r" }>} items
   */
  function observationGroup(machine, items, opts = {}) {
    return {
      _trialType: "observation",
      title: opts.title ?? "Observation",
      preamble: opts.preamble ?? `Observe: ${g(machine)} is tested with ${items.length} elements.`,
      wipeTable: opts.wipeTable ?? false,
      specs: items.map(({ elem, state }) => ({
        machines: [machine, "res"],
        states:   [state, state === "a" ? "a" : "r"],
        elems:    [elem, state === "a" ? ENERGY_ELEM_ID : null],
        caption:  state === "a"
          ? [t("Activates with "), e(elem), t(".")]
          : [t("Stays idle with "), e(elem), t(".")],
      })),
    };
  }

  /**
   * A prediction logged as a probe. With a state its outcome is shown and added
   * to the table, as for any prediction; without one, nothing is revealed.
   */
  function probe(machine, elem, state, opts = {}) {
    const trial = prediction(machine, elem, state, opts);
    return { ...trial, _trialType: "probe", specs: state ? trial.specs : [] };
  }

  /** The screen that shows an earlier prediction's outcome (buildBlockTrials, "outcomes": "atEnd"). */
  function outcome(question, specs, opts = {}) {
    return {
      _trialType: "outcome",
      _question: question,   // its _response and _predictionCorrect are set when it is answered
      _meta: question._meta,
      title: opts.title ?? "Outcome",
      preamble: opts.preamble ?? "This is what happened when the machine was tested with this element.",
      specs,
    };
  }

  /** A page that only names what comes next: the question's title, or a text (renderCover). */
  function cover(question, text = null) {
    return { _trialType: "cover", _question: question, _meta: question._meta, title: "", preamble: "", text };
  }

  function attentionCheck(machine, elem, actualState, opts = {}) {
    const resState = actualState === "a" ? "a" : "r";
    const resElem  = actualState === "a" ? ENERGY_ELEM_ID : null;

    return {
      _trialType: "attention_check",
      _lockedAnswer: opts.lockedAnswer ?? null,
      _isTutorial:  opts.isTutorial  ?? false,
      type: "question",
      title: opts.title ?? "Attention Check",
      preamble: opts.preamble ?? "You have seen this before. Did this machine activate or stay idle with this element?",
      question: {
        machine,
        elem,
        caption: [t(`Did ${g(machine)} activate or stay idle with `), e(elem), t("?")],
      },
      specs: [{
        machines: [machine, "res"],
        states:   [actualState, resState],
        elems:    [elem, resElem],
        caption:  actualState === "a" ? captionAccept(machine, elem) : captionReject(machine, elem),
      }],
    };
  }

  /**
   * Exp 2c's second kind of attention check: have two elements behaved the same way
   * on every machine that has tested both? No machine; answered Yes ("accept") or No ("reject").
   */
  function sameCheck(elemA, elemB, same, opts = {}) {
    return {
      _trialType: "attention_check",
      _checkKind: "same",
      _answer: same ? "accept" : "reject",
      _lockedAnswer: opts.lockedAnswer ?? null,
      _isTutorial:  opts.isTutorial  ?? false,
      type: "question",
      title: opts.title ?? "Attention Check",
      preamble: opts.preamble ?? "Have these two elements behaved the same way on every machine that has tested both?",
      question: {
        machine: null,
        elem: elemA,
        elem2: elemB,
        caption: [t("Have "), e(elemA), t(" and "), e(elemB), t(" behaved the same way on every machine that has tested both?")],
      },
      specs: [],
    };
  }

  return { observation, observationGroup, prediction, probe, outcome, cover, attentionCheck, sameCheck };
})();

/* ═══════════════════════════════════════════════════════════════
   Page helpers — shared by intro, block transitions, and end screen
   ═══════════════════════════════════════════════════════════════ */
const PageHelpers = (() => {
  const ENERGY_ELEM_ID = "OutT";

  function elemImg(id, size = 42) {
    return `<img class="intro-icon" src="img/elem_${id}.png" alt="${id}" style="height:${size}px;width:${size}px;">`;
  }

  function machineSrc(machine, state) {
    if (/^m\d+$/i.test(String(machine))) {
      return `img/${String(machine).toUpperCase()}_${state}.png`;
    }
    return `img/${machine}_${state}.png`;
  }

  function canvasPreview(machine, state, opts = {}) {
    const resState = state === "a" ? "a" : "r";
    const greyClass = opts.greyed ? " question-phase" : "";
    let elems = "";
    if (opts.elem)  elems += `<img class="machine-element-layer slot-1" src="img/elem_${opts.elem}.png" draggable="false">`;
    if (opts.token) elems += `<img class="machine-element-layer slot-3" src="img/elem_${opts.token}.png" draggable="false">`;
    const style = opts.style ? ` style="${opts.style}"` : "";
    return `<div class="intro-canvas-preview"${style}>
      <div class="machine-row machine-row--two-cols${greyClass}">
        <div class="machine-row-strip">
          <img class="machine-layer slot-1" src="${machineSrc(machine, state)}" draggable="false">
          <img class="machine-layer slot-3" src="img/res_${resState}.png" draggable="false">
          ${elems}
        </div>
      </div>
    </div>`;
  }

  const scalePreview = `<div class="intro-scale-preview">
    <div id="intro-scale-static" style="display:flex;align-items:center;gap:16px;max-width:780px;width:100%;">
      <span class="scale-label scale-label--left">Definitely Active</span>
      <div class="scale-options">
        <label class="scale-option"><span class="scale-pip"></span></label>
        <label class="scale-option"><span class="scale-pip"></span></label>
        <label class="scale-option"><span class="scale-pip"></span></label>
        <label class="scale-option"><span class="scale-pip"></span></label>
      </div>
      <span class="scale-label scale-label--right">Definitely Idle</span>
    </div>
  </div>`;

  const binaryPreview = `<div class="intro-binary-preview">
    <button class="binary-btn binary-btn--accept" type="button" disabled>Active</button>
    <button class="binary-btn binary-btn--reject" type="button" disabled>Idle</button>
  </div>`;

  /** @param {Record<string,string>} roleToElementId — role alias (e.g. "eA") -> actual element id (e.g. "C3") */
  function buildElemGallery(roleToElementId) {
    return Object.entries(roleToElementId).map(([role, id]) => {
      const label = role.replace(/^e/, ""); // "eA" -> "A" for subject-facing display
      return `<div class="intro-elem-item">${elemImg(id, 52)}<span>${label}</span></div>`;
    }).join("");
  }

  return { ENERGY_ELEM_ID, elemImg, machineSrc, canvasPreview, scalePreview, binaryPreview, buildElemGallery };
})();

/* ═══════════════════════════════════════════════════════════════
   Introduction page content
   ═══════════════════════════════════════════════════════════════ */
/**
 * @param {object} resolved — output of BlockConfig.resolve()
 * @param {Record<string,string>} roleToElementId — e.g. { eA: "D1", eB: "B1", ... }
 * @param {string[][]} resolved.machineNamesPerBlock — e.g. [["m1","m2","m3"], ...]
 */
/** Exp 1's debriefing page, with its "I Acknowledge" button (.debrief-ack-btn). */
function buildDebriefPage() {
  return `<h2>Debriefing</h2>
           <p style="font-size:0.85rem;color:rgba(11,19,36,0.5);margin-bottom:14px;">Program Induction with Black-Box Functions &nbsp;·&nbsp; IRB-FY2026-11540</p>
           <p>In this study, we investigated how humans learn to create hierarchical organization of concepts purely from the causal information of the objects. Hierarchical organization of concepts is important for efficient encoding of our experiences and provides important structure for generalizing observations and planning future actions. However, few studies in the literature investigate the formation of such hierarchies. In this study, we hypothesized that humans demonstrate a simplicity bias in this hierarchical organization, reusing existing concepts in the hierarchy until the observation conflicts with the prediction of the hierarchy. This conflict drives the learner to refine the existing structure, often creating new sub-concepts that will grow the hierarchy. In this experiment, you have encountered many instances where we ask you to predict a machine's behavior on some object, and we will use your prediction to analyze the extent to which you are reusing existing categories.</p>
           <p style="margin-top:12px;"><em>For advanced students:</em> This experiment provides critical data to fit our formal program induction model. Specifically, we approach this learning problem from the angle of a hard generalization task: although the system usually comes with a set of known functions, their actual intensions — and hence domains and ranges — are unknown and have to be inferred from their behavior with respect to the objects they transform. However, the amount of objects these functions interact with can be very large or even unbounded, so learners need to find a structured way to organize the scarce observations and generalize them to other objects/functions. Our proposed model is based on the Language of Thought (LoT) framework: we treat learning as a program induction process that induces programs (formal, rule-based descriptions) of various causal functions from observations. Being computational level models, their execution relies on enumerating a mind-numbing amount of possible hypotheses that is intractable to the conscious mind. Our attempt here is to give an algorithmic program induction model that utilizes some level of external semantics to render the inference problem tractable. Here's our core intuition: our analysis finds the common ground between two categorical representations of objects: the first set comes from domain-general features of objects (e.g., categories and taxonomies); the second set comes from domain-specific affordances of objects (i.e., whether two objects have the same behavior under some causal functions). We generalize observations of objects aggressively along their features, but refine our category representation when the function's behavior contradicts our predictions. If the two categorical representations overlap, we can converge to their optimal middle ground with this iterative refinement process.</p>
           <div class="consent-agreement" style="margin-top:20px;">
             <em>I feel that I have been adequately debriefed about the nature of the study. The investigator has explained the purposes of the research to me, and I feel that any questions I have asked were satisfactorily answered.</em>
           </div>
           <button type="button" class="debrief-ack-btn">I Acknowledge</button>`;
}

/**
 * Exp 1's consent form. opts.bonus (Exp 2c, user 2026-12-22: "Same as Exp 1"): the bonus
 * rule, { minCorrect, of }, put into the paid form's compensation text in place of Exp 1's
 * "at least three correct predictions".
 */
function buildConsentPages(mode, opts = {}) {
  const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
  const bonusRule = opts.bonus
    ? `make at least ${WORDS[opts.bonus.minCorrect] ?? opts.bonus.minCorrect} correct predictions (out of ${WORDS[opts.bonus.of] ?? opts.bonus.of})`
    : "make at least three correct predictions";
  // Pay in dollars (Exp 2c sets its own, user 2026-12-22: $3 and a $2 bonus); Exp 1's by default.
  const pay = opts.pay ?? 4, bonusPay = opts.bonusPay ?? 2;
  const minutes = opts.minutes ?? 20;  // Exp 2c: 15 (user, 2026-12-22)
  if (mode === "paid") {
    return [
      /* ── Page 1 ─────────────────────────────────────────────── */
      `<h2>Research Informed Consent Form</h2>
       <p style="font-size:0.85rem;color:rgba(11,19,36,0.5);margin-bottom:18px;">Program Induction with Black-Box Functions</p>


       <div class="consent-section">
         <h3>Invitation to Participate</h3>
         <p>You are invited to participate in a research study. This form has information to help you decide whether or not you wish to participate — please review it carefully. Your participation is voluntary. Please ask any questions you have about the study or about this form before deciding to participate.</p>
       </div>

       <div class="consent-section">
         <h3>Purpose of the Study</h3>
         <p>The purpose of this study is to learn more about how people utilize causal knowledge to infer abstract (non-perceptual) categories.</p>
       </div>

       <div class="consent-section">
         <h3>Description of Study Procedures</h3>
         <p>If you agree to participate, you will use a computer to complete a learning task. In this study, you will be given some observations of the machines' behavior, and in some trials you will be asked to submit your prediction about whether a machine will take/give some elements. You will be encouraged to make your prediction as accurate as possible, and several attention checks are implemented to ensure you understand your task accurately. This experiment takes around ${minutes} minutes to complete.</p>
       </div>

       <div class="consent-section">
         <h3>Risks or Discomforts</h3>
         <p>While there are measures put in place by the researcher to secure data, there is always a risk of a potential breach of confidentiality.</p>
       </div>`,

      /* ── Page 2 ─────────────────────────────────────────────── */
      `<div class="consent-section">
         <h3>Benefits</h3>
         <p>It is hoped that this study will contribute to your understanding of how knowledge is discovered in psychology and help the investigator better understand the process through which people learn abstract concepts through causal inference.</p>
         <p>You are not expected to directly benefit from participation in the study.</p>
       </div>

       <div class="consent-section">
         <h3>Compensation</h3>
         <p>You will receive $${pay} for completing the study. However, if you perform well and ${bonusRule}, we will offer a bonus of $${bonusPay}. If you withdraw early or fail too many attention checks, no compensation will be provided.</p>
       </div>

       <div class="consent-section">
         <h3>Voluntary Participation</h3>
         <p>Participating in this study is completely voluntary. You may choose not to take part in the study or to stop participating at any time, for any reason, without penalty or negative consequences.</p>
         <p>We may end your participation in the study if you fail too many attention checks.</p>
         <p>If you withdraw or are withdrawn from the study early, then we will not keep information about you that is already collected. If you withdraw from the study or have your participation ended by us, no compensation will be provided.</p>
       </div>

       <div class="consent-section">
         <h3>Privacy &amp; Data Confidentiality</h3>
         <p>In this study, you may be asked to provide information that could be used to identify you personally. This information will be kept confidential. Only researchers and others that will keep the information confidential (e.g., regulatory agencies or oversight groups) may access information that could personally identify you.</p>
         <p><em>Future use of Data:</em> Information about you collected for this study may be shared with other researchers, used for other research studies, or placed in a data repository. These studies may be similar to this study or completely different. All information that could identify you will be removed before sharing the data or using it for other research studies. We will not ask you for additional permission before sharing the information.</p>
       </div>

       <div class="consent-section">
         <h3>Access to Your Study Information</h3>
         <p>We will not give you access to the information that is collected about you in this study.</p>
       </div>`,

      /* ── Page 3 (final) ─────────────────────────────────────── */
      `<div class="consent-section">

       <div class="consent-agreement">
         <p><strong>Agreement to Participate</strong></p>
         <p>By clicking <em>I Agree</em> below, you are agreeing to participate in this study. Make sure you understand what the study involves before you agree. You may keep a copy of this form.</p>
         <p><em>I agree to participate in this research study.</em></p>
       </div>`,
    ];
  }

  /* ── Credit version (IRB-FY2026-11540) ─────────────────────────────── */
  return [
    /* ── Page 1 ─────────────────────────────────────────────── */
    `<h2>Research Informed Consent Form</h2>
     <p style="font-size:0.85rem;color:rgba(11,19,36,0.5);margin-bottom:4px;">For Department Pool Participants Earning Credit &nbsp;·&nbsp; IRB-FY2026-11540</p>
     <p style="font-size:0.85rem;color:rgba(11,19,36,0.5);margin-bottom:18px;">Program Induction with Black-Box Functions</p>

     <div class="consent-section">
       <h3>Investigators</h3>
       <p>Feng Cheng, Bob Rehder</p>
     </div>

     <div class="consent-section">
       <h3>Invitation to Be a Part of a Research Study</h3>
       <p>You are invited to participate in a research study. This form has information to help you decide whether or not you wish to participate — please review it carefully. Your participation is voluntary. Please ask any questions you have about the study or about this form before deciding to participate.</p>
     </div>

     <div class="consent-section">
       <h3>Purpose of the Study</h3>
       <p>The purpose of this study is to learn more about how people utilize causal knowledge to infer abstract (non-perceptual) categories.</p>
     </div>

     <div class="consent-section">
       <h3>Description of Study Procedures</h3>
       <p>If you agree to participate, you will use a computer to complete a learning task. In this study, you will be given some observations of the machines' behavior, and in some trials you will be asked to submit your prediction about whether a machine will take/give some elements. You will be encouraged to make your prediction as accurate as possible, and several attention checks are implemented to ensure you understand your task accurately. This study should take 10 to 120 minutes to complete.</p>
     </div>`,

    /* ── Page 2 ─────────────────────────────────────────────── */
    `<div class="consent-section">
       <h3>Risks or Discomforts</h3>
       <p>While there are measures put in place by the researcher to secure data, there is always a risk of a potential breach of confidentiality. Please tell the researchers if you believe you are harmed from your participation in the study.</p>
     </div>

     <div class="consent-section">
       <h3>Benefits</h3>
       <p>It is hoped that this study will contribute to your understanding of how knowledge is discovered in psychology and help the investigator better understand the process through which people learn abstract concepts through causal inference.</p>
     </div>

     <div class="consent-section">
       <h3>Compensation</h3>
       <p>You will receive 1 credit. If you withdraw before the end of the study, you will receive credit for the time you have completed. If you choose not to participate, you can fulfill the course requirement in other ways besides participating in this study.</p>
     </div>

     <div class="consent-section">
       <h3>Voluntary Participation</h3>
       <p>Participating in this study is completely voluntary. You may choose not to take part in the study or to stop participating at any time, for any reason, without penalty or negative consequences. Not taking part or withdrawing from the study will not affect your grade or academic standing in any way. You have the right to skip or not answer any questions you prefer not to answer. When you complete the study, a thorough explanation of it will be provided.</p>
       <p>If you withdraw from the study early, you will receive credit for the time you have completed. You can withdraw by simply notifying the experimenter.</p>
       <p>We may end your participation in the study if you fail many attention checks.</p>
       <p>If you withdraw or are withdrawn from the study early, then we will not keep information about you that is already collected.</p>
     </div>`,

    /* ── Page 3 ─────────────────────────────────────────────── */
    `<div class="consent-section">
       <h3>Privacy &amp; Data Confidentiality</h3>
       <p>In this study, you may be asked to provide information that could be used to identify you personally. This information will be kept confidential. Only researchers and others that will keep the information confidential (e.g., regulatory agencies or oversight groups) may access information that could personally identify you.</p>
       <p><em>Future use of Data:</em> Information about you collected for this study may be shared with other researchers, used for other research studies, or placed in a data repository. These studies may be similar to this study or completely different. All information that could identify you will be removed before sharing the data or using it for other research studies. We will not ask you for additional permission before sharing the information.</p>
     </div>

     <div class="consent-section">
       <h3>Access to Your Study Information</h3>
       <p>We will not give you access to the information that is collected about you in this study.</p>
     </div>`,

    /* ── Page 4 (final) ─────────────────────────────────────── */
    `<div class="consent-section">
       <h3>Contact Information</h3>
       <p>You are encouraged to ask questions at any time during this study. For information about the study, contact Prof. Robert Rehder at bob.rehder@nyu.edu, 6 Washington Place, Room 586, Meyer Building, New York, NY 10003.</p>
       <p>If you have questions about your rights as a research participant or if you believe you have been harmed from the research, please contact the NYU Human Research Protection Program at (212) 998-4808 or ask.humansubjects@nyu.edu.</p>
     </div>

     <div class="consent-section">
       <p>As a part of your participation in the study, if the researchers learn that you may be having thoughts about suicide or harming yourself, we may reach out to you privately to offer mental health resources. You will have the option to decide whether you would like us to connect you to NYU's Wellness Exchange or other professional services. We will not contact anyone on your behalf without your explicit permission, unless there is an immediate risk of serious harm.</p>
       <p>I understand the procedures and potential risks, and I consent to participate in this study, including being contacted by the research team if my responses raise concern about my emotional well-being.</p>
     </div>

     <div class="consent-agreement">
       <p><strong>Agreement to Participate</strong></p>
       <p>By clicking <em>I Agree</em> below, you are agreeing to participate in this study. Make sure you understand what the study involves before you agree. If you have questions about the study after you agree to participate, you can contact the research team using the information provided above. You may keep a copy of this form.</p>
       <p><em>I agree to participate in this research study.</em></p>
     </div>`,
  ];
}

function buildIntroPages(resolved) {
  const { ENERGY_ELEM_ID, elemImg, canvasPreview } = PageHelpers;
  const EI = (sz) => elemImg(ENERGY_ELEM_ID, sz);

  const ids = Object.values(resolved.roleToElementIdPerBlock[0]);
  const [exA] = ids;
  const [m1] = resolved.machineNamesPerBlock[0];

  return [
    // Page 1: Background story
    `<h2>Welcome, Investigator</h2>
     <p>Your team has recently uncovered a cache of <strong>alien artifacts</strong> at a
     remote excavation site. Among them are <strong>twelve machines</strong> of unknown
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
     and which don't.</p>`,

    // Page 2: Role and assignment
    `<h2>Your Assignment</h2>
     <p>The team has identified a fresh batch of <strong>previously untested
     elements</strong>. You've been brought in as a specialist investigator to run
     systematic experiments.</p>
     <p>The investigation is organized into <strong>blocks</strong>. In each block you
     work with a new set of <strong>3 machines</strong> and a fresh collection of labeled
     elements. Your job in each block:</p>
     <ul>
       <li><strong>Observe</strong> how the machines respond to different elements, and
       build up a record of what you've learned.</li>
       <li><strong>Recall</strong> past results accurately when asked — the team needs
       reliable records.</li>
       <li><strong>Predict</strong> — based on what you've observed — how each machine
       will behave with elements not yet tested. The true outcome is always revealed
       after you respond.</li>
     </ul>
     <p>You'll start with a short <strong>practice block</strong> to learn the interface
     before the real investigation begins.</p>`,

    // Page 3: Interface layout
    `<h2>The Interface</h2>
     <p>The interface has two panels. Here's a quick orientation before your first trial.</p>
     <h3>Right — the Canvas</h3>
     <p>The main area on the right shows the current trial: the machine on the left, the
     element placed on top of it, and the output module on the right (which receives the
     ${EI(18)} Energy element when the machine activates). A caption beneath describes
     the outcome.</p>
     ${canvasPreview(m1, "a", { elem: exA, token: ENERGY_ELEM_ID })}
     <h3>Left — the Knowledge Table</h3>
     <p>The panel on the left records everything you've observed in the current block.
     It has <strong>3 rows</strong> (one per machine) and <strong>2 columns</strong>:</p>
     <ul>
       <li><span class="intro-highlight hl-orange">Active</span> — elements that activated
       this machine.</li>
       <li><span class="intro-highlight hl-blue">Idle</span> — elements this machine
       stayed idle for.</li>
     </ul>
     <p>Entries are added automatically as you observe. You can hover over any element —
     on the canvas, in the caption, or in the Knowledge Table itself — to cross-highlight
     all its appearances.</p>`,
  ];
}

/* ═══════════════════════════════════════════════════════════════
   Block transition pages
   ═══════════════════════════════════════════════════════════════ */
/**
 * @param {number}   blockNum
 * @param {string[]} machines  — e.g. ["m4","m5","m6"]
 * @param {string[]} elemIds   — resolved element ids appearing in this block's trials
 */
function blockTransitionPages(blockNum, machines, elemIds, displayLabels = {}) {
  const { elemImg, ENERGY_ELEM_ID, canvasPreview } = PageHelpers;

  const isFirst = blockNum === 1;
  const opener = isFirst
    ? "Let's get started."
    : "Excellent work. The team is now moving on to the next group of machines.";

  const sortedElemIds = [...elemIds].sort((a, b) => {
    const la = displayLabels[a.toUpperCase()] ?? a;
    const lb = displayLabels[b.toUpperCase()] ?? b;
    return la.localeCompare(lb);
  });
  const cols = Math.min(sortedElemIds.length, 6);
  const elemGallery = sortedElemIds.map((id) => {
    const label = displayLabels[id.toUpperCase()] ?? id;
    return `<div class="intro-elem-item">${elemImg(id, 52)}<span>${label}</span></div>`;
  }).join("");

  // Page 1 — elements
  const elemPage =
    `<h2>Block ${blockNum} — Elements</h2>
     <p>${opener} In this block you will be working with the following
     <strong>${elemIds.length} elements</strong>:</p>
     <div class="intro-elem-gallery" style="grid-template-columns:repeat(${cols},1fr);">
       ${elemGallery}
     </div>
     <div class="intro-callout callout-gray">
       The element labels are <strong>arbitrary identifiers</strong> — they carry no inherent meaning.
       The Knowledge Table has been reset and will track each machine's
       active / idle history for these elements throughout the block.
     </div>`;

  // One page per machine — machine + res in idle state
  const machinePages = machines.map((m, i) => {
    const mName = Experiment.machineDisplayName(m);
    const isLast = i === machines.length - 1;
    return `<h2>Block ${blockNum} — ${mName}</h2>
     <p><strong>${mName}</strong> is one of the machines you will
     investigate in this block. Here it is in its default
     <span class="intro-highlight hl-blue">idle state</span>:</p>
     ${canvasPreview(m, "r", {})}
     ${isLast
       ? `<p>Now you know all the machines for this block. The trials will
          begin on the next screen — good luck!</p>`
       : `<p>On the next page you'll see the next machine for this block.</p>`
     }`;
  });

  return [elemPage, ...machinePages];
}

/* ═══════════════════════════════════════════════════════════════
   Tutorial  —  game-style guided walkthrough on the first trial
   ═══════════════════════════════════════════════════════════════ */
const Tutorial = (() => {
  const spotlight = document.getElementById("tutorial-spotlight");
  const tooltip   = document.getElementById("tutorial-tooltip");
  const ttText    = document.getElementById("tutorial-text");
  const ttBtn     = document.getElementById("tutorial-btn");
  const ttArrow   = document.getElementById("tutorial-arrow");

  // Full-screen backdrop that blocks all page interaction while a step is shown.
  const backdrop = document.createElement("div");
  backdrop.style.cssText = "position:fixed;inset:0;z-index:9999;display:none;";
  document.body.appendChild(backdrop);

  let steps = [];
  let stepIdx = -1;
  let active = false;
  let onDone = null;

  function show() {
    backdrop.style.display = "block";
    spotlight.classList.remove("hidden");
    tooltip.classList.remove("hidden");
  }

  function hide() {
    backdrop.style.display = "none";
    spotlight.classList.add("hidden");
    tooltip.classList.add("hidden");
    active = false;
    if (typeof onDone === "function") onDone();
  }

  function positionSpotlight(el, pad) {
    const r = el.getBoundingClientRect();
    spotlight.style.left   = (r.left   - pad) + "px";
    spotlight.style.top    = (r.top    - pad) + "px";
    spotlight.style.width  = (r.width  + pad * 2) + "px";
    spotlight.style.height = (r.height + pad * 2) + "px";
  }

  function positionTooltip(el, pos) {
    const r = el.getBoundingClientRect();
    ttArrow.className = "tutorial-arrow";
    tooltip.style.left = "";
    tooltip.style.right = "";
    tooltip.style.top = "";
    tooltip.style.bottom = "";
    tooltip.style.transform = "";

    const gap = 18;
    const ttW = 370;

    if (pos === "left") {
      tooltip.style.right = (window.innerWidth - r.left + gap) + "px";
      tooltip.style.top = (r.top + r.height / 2) + "px";
      tooltip.style.transform = "translateY(-50%)";
      ttArrow.classList.add("arrow-right");
    } else if (pos === "right") {
      tooltip.style.left = (r.right + gap) + "px";
      tooltip.style.top = (r.top + r.height / 2) + "px";
      tooltip.style.transform = "translateY(-50%)";
      ttArrow.classList.add("arrow-left");
    } else if (pos === "top") {
      tooltip.style.left = (r.left + r.width / 2 - ttW / 2) + "px";
      tooltip.style.bottom = (window.innerHeight - r.top + gap) + "px";
      ttArrow.classList.add("arrow-down");
    } else {
      tooltip.style.left = (r.left + r.width / 2 - ttW / 2) + "px";
      tooltip.style.top = (r.bottom + gap) + "px";
      ttArrow.classList.add("arrow-up");
    }

    const rect = tooltip.getBoundingClientRect();
    if (rect.left < 8) tooltip.style.left = "8px";
    if (rect.right > window.innerWidth - 8) {
      tooltip.style.left = "";
      tooltip.style.right = "8px";
    }
    if (rect.top < 8) tooltip.style.top = "8px";
  }

  function forceHighlight(elemId) {
    if (!elemId) return;
    const id = elemId.toUpperCase();
    document.querySelectorAll(`.element-slot-row[data-elem-id="${id}"]`)
      .forEach((el) => {
        el.classList.add("elem-highlight");
        const box = el.closest(".element-box");
        if (box) box.classList.add("elem-highlight-box");
      });
  }

  function clearForcedHighlights() {
    document.querySelectorAll(".elem-highlight")
      .forEach((el) => el.classList.remove("elem-highlight"));
    document.querySelectorAll(".elem-highlight-box")
      .forEach((el) => el.classList.remove("elem-highlight-box"));
  }

  function runStep(idx) {
    if (idx >= steps.length) { hide(); return; }
    stepIdx = idx;
    const step = steps[idx];

    const target = typeof step.target === "function"
      ? step.target()
      : document.querySelector(step.target);

    if (!target) { runStep(idx + 1); return; }

    const pad = step.padding ?? 12;
    positionSpotlight(target, pad);
    positionTooltip(target, step.position ?? "bottom");
    ttText.innerHTML = step.text;
    ttBtn.textContent = step.buttonText ?? "Got it";

    if (step.onEnter) step.onEnter();
  }

  function advance() {
    const prev = steps[stepIdx];
    if (prev && prev.onLeave) prev.onLeave();
    runStep(stepIdx + 1);
  }

  ttBtn.addEventListener("click", advance);

  function start(stepArray, callback) {
    steps = stepArray;
    stepIdx = -1;
    active = true;
    onDone = callback ?? null;
    show();
    runStep(0);
  }

  return { start, forceHighlight, clearForcedHighlights, get active() { return active; } };
})();

/* ═══════════════════════════════════════════════════════════════
   BlockConfig — loads block layout from public/data/blocks-config.json
   and resolves the random (or fixed) machine-group / element-role
   assignment for this session into concrete trial arrays.
   ═══════════════════════════════════════════════════════════════ */
const BlockConfig = (() => {
  async function load() {
    const res = await fetch(window.CONFIG_PATH ?? "data/blocks-config.json");
    const config = await res.json();
    return new URLSearchParams(location.search).get("test") === "1" ? testMode(config) : config;
  }

  /**
   * ?test=1 (user, 2026-12-17): the same blocks, for checking a design quickly. The real
   * session differs from it only by the introduction (with the practice) and attention
   * checks that count, plus its random draws (user, 2026-12-17).
   *   - no introduction and no practice: it opens on part 1's page
   *   - nothing is drawn at random. Elements are A, B, C... in the order of the design's
   *     names (with symbolsPerBase, A1 A2 B1 ...), each shown with its own letter; two
   *     blocks may both start at A, with different elements;
   *     machines are 1, 2, 3... in the order they appear; questions and blocks keep the
   *     config's order
   *   - attention checks: only the ones that ask whether two elements behave the same;
   *     a wrong answer asks again but never ends the session (user, 2026-12-17)
   */
  function testMode(config) {
    const randomization = Object.fromEntries(Object.entries(config.randomization ?? {})
      .map(([key, value]) => [key, key === "sameElementsAcrossBlocks" ? value : false]));
    // No consent, no saving to the server, no debrief (user, 2026-12-22: "The test version
    // we use to test it don't need to get hooked up to the backend"), and the pilot report.
    const { practice, participants, ...rest } = config;
    return {
      ...rest,
      randomization,
      elements: { ...config.elements, randomSymbol: false, ...(config.elements.labels === "letters" && { labels: config.elements.drawPerBlock ? "role" : "family" }) },
      debug: { ...config.debug, testMode: true, skipIntro: true, skipPractice: true, skipTutorial: true, attentionFailLimit: Infinity,
        showProbeSummary: true },
      blocks: config.blocks.map((b) => ({ ...b, trials: b.trials.filter((t) => t.type !== "attentionCheck") })),
    };
  }

  function shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /** Machine aliases referenced within a block, e.g. ["m1", "m2", "m3"] (sorted, deduped). */
  function collectMachineAliases(blockDef) {
    const set = new Set();
    blockDef.trials.forEach((t) => { if (t.machineSlot != null) set.add(t.machineSlot); });
    return [...set].sort();
  }

  /** Element role aliases referenced anywhere in the config, e.g. ["eA", "eB", ...] (sorted, deduped). */
  function collectElementRoles(config) {
    const set = new Set();
    config.blocks.forEach((b) => b.trials.forEach((t) => {
      if (t.elementRole != null) set.add(t.elementRole);
      (t.items ?? []).forEach((it) => set.add(it.elementRole));
      (t.elementRoles ?? []).forEach((role) => set.add(role));
    }));
    return [...set].sort();
  }

  /**
   * @returns {Record<string, number>[]} one { aliasm1: machineId, ... } map per block
   */
  function resolveMachinesPerBlock(config) {
    const { groups } = config.machines;
    const rnd = config.randomization;
    const numBlocks = config.blocks.length;

    // machines.drawPerBlock (Exp 2c): one shuffled pool of every machine; each block
    // takes the next ones it needs, so no machine appears in two blocks.
    if (config.machines.drawPerBlock) {
      const pool = config.debug?.testMode ? groups.flat() : shuffle(groups.flat());
      let next = 0;
      return config.blocks.map((blockDef, blockIdx) => {
        const aliases = collectMachineAliases(blockDef);
        if (next + aliases.length > pool.length) {
          throw new Error(`Block ${blockIdx + 1} needs ${aliases.length} machines; only ${pool.length - next} are left`);
        }
        const mine = pool.slice(next, next += aliases.length);
        return Object.fromEntries(aliases.map((alias, i) => [alias, mine[i]]));
      });
    }

    const groupIndexForBlock = rnd.randomizeGroupSelection
      ? shuffle(groups.map((_, i) => i)).slice(0, numBlocks)
      : groups.map((_, i) => i).slice(0, numBlocks);

    return config.blocks.map((blockDef, blockIdx) => {
      const group = groups[groupIndexForBlock[blockIdx]];
      const aliases = collectMachineAliases(blockDef);
      if (aliases.length > group.length) {
        throw new Error(
          `Block ${blockIdx + 1} uses ${aliases.length} machine aliases (${aliases.join(", ")}) ` +
          `but its machine group only has ${group.length} machines`,
        );
      }
      const order = rnd.randomizeSlotOrderWithinGroup ? shuffle(group) : [...group];

      const aliasToMachineId = {};
      aliases.forEach((alias, i) => { aliasToMachineId[alias] = order[i]; });
      return aliasToMachineId;
    });
  }

  /**
   * Resolves each element role alias to a major class letter (no variant yet).
   * Shuffled once so all blocks share the same major-class assignment.
   * @returns {Record<string,string>} e.g. { eA: "D", eB: "B", eC: "I", ... }
   */
  function resolveRolesToMajorClasses(config) {
    const { majorClasses } = config.elements;
    const rnd = config.randomization;
    const roles = collectElementRoles(config);

    if (roles.length > majorClasses.length) {
      throw new Error(
        `Element alias capacity exceeded: ${roles.length} aliases used (${roles.join(", ")}) ` +
        `but only ${majorClasses.length} major element classes are available`,
      );
    }

    const classesForRoles = rnd.randomizeElementMapping
      ? shuffle([...majorClasses]).slice(0, roles.length)
      : majorClasses.slice(0, roles.length);

    return Object.fromEntries(roles.map((role, i) => [role, classesForRoles[i]]));
  }

  /**
   * Applies a minor variant number to a major-class map, producing full element ids.
   * @param {Record<string,string>} rolesToMajorClasses e.g. { eA: "D", eB: "B" }
   * @param {number} variant 1–4
   * @returns {Record<string,string>} e.g. { eA: "D2", eB: "B2" }
   */
  function applyVariant(rolesToMajorClasses, variant) {
    return Object.fromEntries(
      Object.entries(rolesToMajorClasses).map(([role, cls]) => [role, `${cls}${variant}`])
    );
  }

  /**
   * Returns the minor variant to use for a given block.
   * Priority: blockDef.minorVariant > randomizeMinorVariant > default 1.
   */
  function getVariantForBlock(rnd, blockDef) {
    if (blockDef.minorVariant != null) return blockDef.minorVariant;
    if (rnd.randomizeMinorVariant) return 1 + Math.floor(Math.random() * 4);
    return 1;
  }

  function buildBlockTrials(blockDef, aliasToMachineId, roleToElementId) {
    const generators = {
      observation: TrialGenerators.observation,
      prediction: TrialGenerators.prediction,
      probe: TrialGenerators.probe,
      attentionCheck: TrialGenerators.attentionCheck,
    };

    // Probes have no outcome, so they are numbered together with predictions.
    const typeTitles = { observation: "Observation", attentionCheck: "Attention Check", prediction: "Prediction", probe: "Prediction" };
    const counters = {};

    // With elements.symbolsPerBase > 1 a trial picks one of its role's symbols ("symbol": 1, 2, ...).
    const lookupElem = (role, symbol) => {
      const elem = roleToElementId[symbol != null ? `${role}#${symbol}` : role];
      if (elem == null) throw new Error(`Unknown element role alias "${role}"${symbol != null ? ` (symbol ${symbol})` : ""}`);
      return elem;
    };

    const built = blockDef.trials.map((t) => {
      // Have two elements behaved the same way on every machine that has tested both? (no machine)
      if (t.type === "sameCheck") {
        const [a, b] = t.elementRoles.map((role) => lookupElem(role));
        counters["Attention Check"] = (counters["Attention Check"] ?? 0) + 1;
        const trial = TrialGenerators.sameCheck(a, b, Boolean(t.same), {
          title: `Attention Check ${counters["Attention Check"]}`,
          preamble: t.preamble,
          lockedAnswer: t.lockedAnswer,
          isTutorial: t.isTutorial,
        });
        trial._meta = {
          role: t.elementRoles.join(","),
          elemId: a,
          elemId2: b,
          checkKind: "same",
          correctAnswer: t.same ? "same" : "different",
          critical: false,
          ...(t.pair != null && { pair: t.pair }),  // what the pair is, e.g. "A and B" (two types)
          ...(t.segment != null && { segment: t.segment }),
        };
        return trial;
      }
      const machineId = aliasToMachineId[t.machineSlot];
      if (machineId == null) throw new Error(`Unknown machine alias "${t.machineSlot}"`);

      if (t.type === "observation" && Array.isArray(t.items)) {
        const items = t.items.map((it) => {
          if (!["a", "r"].includes(it.state)) {
            throw new Error(`Invalid state "${it.state}" in observation items (expected a/r)`);
          }
          return { ...it, elem: lookupElem(it.elementRole, it.symbol) };
        });
        counters.Observation = (counters.Observation ?? 0) + 1;
        const trial = TrialGenerators.observationGroup(`m${machineId}`, items, {
          title: `Observation ${counters.Observation}`,
          preamble: t.preamble,
        });
        trial._meta = {
          role:          items.map((it) => it.elementRole).join(","),
          elemId:        null,
          correctAnswer: null,
          critical:      false,
          items:         items.map(({ elementRole, symbol, elem, state }) => ({ role: elementRole, symbol, elemId: elem, state })),
          ...(t.segment != null && { segment: t.segment }),
        };
        return trial;
      }

      const elem = lookupElem(t.elementRole, t.symbol);
      const generate = generators[t.type];
      if (!generate) throw new Error(`Unknown trial type: ${t.type}`);
      if (t.type !== "probe" && !["a", "r"].includes(t.state)) {
        throw new Error(`Invalid state "${t.state}" for trial type "${t.type}" (expected a/r)`);
      }
      const counterKey = typeTitles[t.type] ?? t.type;
      counters[counterKey] = (counters[counterKey] ?? 0) + 1;
      const autoTitle = typeTitles[t.type] ? `${typeTitles[t.type]} ${counters[counterKey]}` : t.title;
      const trial = generate(`m${machineId}`, elem, t.state ?? null, {
        title:        autoTitle,
        preamble:     t.preamble,
        lockedAnswer: t.lockedAnswer,
        isTutorial:   t.isTutorial,
      });
      trial._meta = {
        role:          t.elementRole,
        elemId:        elem,
        correctAnswer: t.state ?? null,
        critical:      t.critical ?? false,
      };
      // Design annotations (e.g. Exp 2b probes) pass through to the logged entry.
      if (t.testType != null)      trial._meta.testType      = t.testType;
      if (t.model != null)         trial._meta.model         = t.model;
      if (t.modelLocalNeg != null) trial._meta.modelLocalNeg = t.modelLocalNeg;
      if (t.modelLargerGivesWay != null) trial._meta.modelLargerGivesWay = t.modelLargerGivesWay;
      if (t.round != null)         trial._meta.round         = t.round;
      if (t.segment != null)       trial._meta.segment       = t.segment;
      return trial;
    });
    return blockDef.outcomes === "atEnd" ? outcomesAtEnd(built) : built;
  }

  /**
   * "outcomes": "atEnd" (Exp 2c, user 2026-12-17): no prediction shows its outcome when it
   * is answered, so no outcome can change a later answer. Right after the last
   * prediction, one screen per prediction shows them, in the order they were asked.
   * A page that only says "Prediction 2 of 3" comes before every prediction, and one like
   * it before the outcomes; the participant clicks through it. Without it the next
   * question, which looks the same but for the element, could pass for the same page
   * (user, 2026-12-17).
   */
  function outcomesAtEnd(trials) {
    const asked = trials.filter((t) => (t._trialType === "probe" || t._trialType === "prediction") && t.specs.length);
    if (!asked.length) return trials;
    const outcomes = asked.map((question, i) => {
      const { specs } = question;
      question.specs = [];
      question._outcomeLater = true;
      question.title = `Prediction ${i + 1} of ${asked.length}`;
      return TrialGenerators.outcome(question, specs, { title: `Outcome ${i + 1} of ${asked.length}` });
    });
    return trials.flatMap((t) => {
      const i = asked.indexOf(t);
      if (i < 0) return [t];
      const question = [TrialGenerators.cover(t), t];
      if (i < asked.length - 1) return question;
      return [...question, TrialGenerators.cover(t, asked.length > 1 ? "The outcomes" : "The outcome"), ...outcomes];
    });
  }

  function resolveTutorial(config) {
    const tut = config.tutorial;
    if (!tut) return null;

    const machAliases = collectMachineAliases(tut);
    const aliasToMachineId = {};
    machAliases.forEach((alias) => {
      const slotN = parseInt(alias.slice(1), 10) - 1;
      aliasToMachineId[alias] = tut.machines[slotN];
    });

    const roles = [...new Set(tut.trials.map((t) => t.elementRole))].sort();
    const classes = tut.majorClasses ?? config.elements.majorClasses;
    const roleToElem = {};
    roles.forEach((role, i) => { roleToElem[role] = `${classes[i]}1`; });

    const trials = buildBlockTrials(tut, aliasToMachineId, roleToElem);
    const machines = machAliases.sort().map((a) => `m${aliasToMachineId[a]}`);
    return { trials, machines, roleToElem };
  }

  /**
   * @returns {{
   *   blocks: object[][],
   *   machineNamesPerBlock: string[][],
   *   roleToElementIdPerBlock: Record<string,string>[],
   *   tutorial: {trials,machines}|null
   * }}
   */
  /**
   * Shuffle probes within each run of consecutive probes on the same machine
   * and in the same "round" (Exp 2b: round 1 asks one symbol of each target,
   * round 2 the other). Probes never move to another machine or round.
   * Consecutive probes with the same "shuffleGroup" form one run whatever their
   * machines (Exp 2c, 2026-12-22: questions on several training machines).
   */
  function shuffleProbes(trials) {
    const out = [...trials];
    const key = (t) => (t?.type === "probe" ? t.shuffleGroup ?? `${t.machineSlot}|${t.round ?? ""}` : null);
    for (let start = 0; start < out.length;) {
      let end = start + 1;
      if (key(out[start]) !== null) while (end < out.length && key(out[end]) === key(out[start])) end++;
      if (end - start > 1) out.splice(start, end - start, ...shuffle(out.slice(start, end)));
      start = end;
    }
    return out;
  }

  /**
   * randomization.shuffleTestMachines (Exp 2b): trials tagged with a "segment"
   * (a test machine's screens and probes) come in runs, one per segment. The
   * runs swap places at random; untagged trials (training) stay put. Machine
   * aliases are then renamed so they still sort in the order machines first
   * appear: the ledger lists rows in alias order. machineRoles follows the rename.
   * @returns {{ blockDef: object, testOrder: string[] }}
   */
  function shuffleTestMachines(blockDef) {
    const runs = [];
    blockDef.trials.forEach((t, i) => {
      if (t.segment == null) return;
      const last = runs.at(-1);
      if (last && last.segment === t.segment && last.end === i) last.end = i + 1;
      else runs.push({ segment: t.segment, start: i, end: i + 1 });
    });
    if (new Set(runs.map((r) => r.segment)).size !== runs.length) {
      throw new Error("shuffleTestMachines: each segment's trials must be consecutive");
    }
    const shuffled = shuffle(runs);
    const trials = [];
    let next = 0;
    runs.forEach((run, i) => {
      trials.push(...blockDef.trials.slice(next, run.start), ...blockDef.trials.slice(shuffled[i].start, shuffled[i].end));
      next = run.end;
    });
    trials.push(...blockDef.trials.slice(next));

    const sorted = collectMachineAliases(blockDef);
    const firstSeen = [...new Set(trials.map((t) => t.machineSlot))];
    const rename = Object.fromEntries(firstSeen.map((alias, i) => [alias, sorted[i]]));
    const machineRoles = blockDef.machineRoles
      && Object.fromEntries(Object.entries(blockDef.machineRoles).map(([alias, roles]) => [rename[alias] ?? alias, roles]));
    return {
      blockDef: { ...blockDef, machineRoles, trials: trials.map((t) => ({ ...t, machineSlot: rename[t.machineSlot] })) },
      testOrder: shuffled.map((r) => r.segment),
    };
  }

  // Another symbol of a family: symbols 1 and 2 of most families look alike, and so do 3 and
  // 4, so one from the other half comes first.
  function otherSymbols(used) {
    const free = [1, 2, 3, 4].filter((v) => !used.includes(v));
    const half = (v) => (v > 2 ? 1 : 0);
    const far = free.filter((v) => !used.some((u) => half(u) === half(v)));
    return far.length ? far : free;
  }

  /**
   * elements.drawPerBlock (Exp 2c, 2026-12-17): each block has its own elements, one family
   * each. With more elements in the session than families, a later block takes families no
   * block has used first, then repeats some with another symbol.
   * A block's sharedElements ({ role: [earlier block, its role] }, user 2026-12-17: blocks may
   * share elements, never machines) are that earlier block's elements, not drawn again.
   * @returns {Record<string,string>[]} role -> element id, per block
   */
  function drawElementsPerBlock(config) {
    const mix = config.debug?.testMode ? (x) => [...x] : shuffle;
    const used = Object.fromEntries(config.elements.majorClasses.map((f) => [f, []]));
    const maps = [];
    config.blocks.forEach((blockDef) => {
      const shared = blockDef.sharedElements ?? {};
      const carried = Object.fromEntries(Object.entries(shared).map(([role, [k, from]]) => {
        const id = maps[k]?.[from];
        if (id == null) throw new Error(`sharedElements: block ${k} has no element ${from}`);
        return [role, id];
      }));
      const roles = collectElementRoles({ blocks: [blockDef] }).filter((role) => !(role in shared));
      // Within a block every element is its own family, carried ones included.
      const taken = new Set(Object.values(carried).map((id) => String(id).replace(/\d+$/, "")));
      const families = mix(Object.keys(used)).filter((f) => !taken.has(f)).sort((a, b) => used[a].length - used[b].length);
      if (roles.length > families.length) throw new Error(`A block has ${roles.length} elements but there are ${families.length} families`);
      maps.push({ ...carried, ...Object.fromEntries(roles.map((role, i) => {
        const [symbol] = mix(otherSymbols(used[families[i]]));
        if (symbol == null) throw new Error(`Family ${families[i]} has no symbol left`);
        used[families[i]].push(symbol);
        return [role, `${families[i]}${symbol}`];
      })) });
    });
    return maps;
  }

  // I reads as 1 or l. O only joins in when there are more than 24 elements to label, and I
  // when there are more than 25 (Exp 2c with a five-type block 2: 26, the whole alphabet).
  const LETTERS = [..."ABCDEFGHJKLMNPQRSTUVWXYZ"];

  /**
   * Letters for the elements, with each type's elements on neighbouring letters (Exp 2c,
   * user 2026-12-17). Where a type's letters fall is random, so they say nothing about
   * which types combine. Without I and O, H J and N P aren't neighbours.
   * Goes through the alphabet, giving each stretch to a random type or leaving a letter out.
   * @param {string[][]} types element ids per type (a type of one is fine)
   * @param {string[]} letters the letters to use
   * @returns {Record<string,string>|null} null if they don't fit
   */
  function drawLetterRuns(types, letters) {
    const ALPHABET = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
    const free = ALPHABET.map((l) => letters.includes(l));
    const dead = new Set();  // tried: these types don't fit from here on
    function fill(pos, left, spare) {
      if (!left.length) return {};
      while (pos < 26 && !free[pos]) pos++;
      const key = `${pos}|${left.map((t) => t.length).sort().join("")}`;
      if (pos >= 26 || dead.has(key)) return null;
      const tries = shuffle([...left, ...Array(spare).fill(null)]);
      const seen = new Set();
      for (const type of tries) {
        const n = type?.length ?? 0;
        if (seen.has(n)) continue;
        seen.add(n);
        if (!type) {
          const rest = fill(pos + 1, left, spare - 1);
          if (rest) return rest;
        } else if (type.every((_, k) => free[pos + k])) {
          const rest = fill(pos + n, left.filter((t) => t !== type), spare);
          if (rest) {
            shuffle(type).forEach((id, k) => { rest[String(id).toUpperCase()] = ALPHABET[pos + k]; });
            return rest;
          }
        }
      }
      dead.add(key);
      return null;
    }
    const spare = letters.length - types.flat().length;
    return spare < 0 ? null : fill(0, types, spare);
  }

  async function resolve() {
    const config = await load();
    const testOrderPerBlock = config.blocks.map((blockDef, i) => {
      const segments = [...new Set(blockDef.trials.map((t) => t.segment).filter((s) => s != null))];
      if (!config.randomization?.shuffleTestMachines || segments.length < 2) return segments;
      const { blockDef: reordered, testOrder } = shuffleTestMachines(blockDef);
      config.blocks[i] = reordered;
      return testOrder;
    });
    const aliasMapsPerBlock = resolveMachinesPerBlock(config);
    const roles = collectElementRoles(config);
    const { majorClasses } = config.elements;
    const rnd = config.randomization;

    // Each block draws independently from the full major-class pool, unless
    // sameElementsAcrossBlocks: then one draw holds for the whole session, so a
    // role is the same family (base) in every block and only the variant changes.
    const ownElements = config.elements.drawPerBlock ? drawElementsPerBlock(config) : null;
    const sessionMapping = rnd.sameElementsAcrossBlocks ? resolveRolesToMajorClasses(config) : null;
    // symbolsPerBase > 1: each role (base) gets that many distinct variants of its
    // family, sampled once per session; trials pick one with "symbol": 1..k.
    const k = config.elements.symbolsPerBase ?? 1;
    const sessionSymbols = k > 1
      ? Object.fromEntries(roles.map((role) => [role, (config.debug?.testMode ? [1, 2, 3, 4] : shuffle([1, 2, 3, 4])).slice(0, k)]))
      : null;
    // elements.randomSymbol (Exp 2c): one element per family, each with its own random
    // symbol, so no two elements look alike and labels don't share a digit.
    const ownSymbol = Boolean(config.elements.randomSymbol) && k === 1;
    // Each block's map holds only the roles that block uses (Exp 2c: the blocks have
    // different elements; the runner and the labels go by what a block shows).
    const ownRoles = (blockDef, map) => {
      const used = new Set(collectElementRoles({ blocks: [blockDef] }));
      return Object.fromEntries(Object.entries(map).filter(([role]) => used.has(role)));
    };
    const roleToElementIdPerBlock = ownElements ?? config.blocks.map((blockDef) => {
      const rolesToMajorClasses = ownRoles(blockDef, sessionMapping ?? resolveRolesToMajorClasses(config));
      if (ownSymbol) {
        return Object.fromEntries(Object.entries(rolesToMajorClasses).map(([role, cls]) =>
          [role, `${cls}${1 + Math.floor(Math.random() * 4)}`]));
      }
      if (!sessionSymbols) return applyVariant(rolesToMajorClasses, getVariantForBlock(rnd, blockDef));
      const map = {};
      Object.entries(rolesToMajorClasses).forEach(([role, cls]) => {
        sessionSymbols[role].forEach((v, j) => { map[`${role}#${j + 1}`] = `${cls}${v}`; });
        map[role] = map[`${role}#1`];
      });
      return map;
    });

    const blocks = config.blocks.map((blockDef, i) =>
      buildBlockTrials(
        rnd.shuffleProbes ? { ...blockDef, trials: shuffleProbes(blockDef.trials) } : blockDef,
        aliasMapsPerBlock[i],
        roleToElementIdPerBlock[i],
      ),
    );
    const machineNamesPerBlock = aliasMapsPerBlock.map((aliasMap) =>
      Object.keys(aliasMap).sort().map((alias) => `m${aliasMap[alias]}`),
    );
    const tutorial = resolveTutorial(config);
    const used = new Set(aliasMapsPerBlock.flatMap((aliasMap) => Object.values(aliasMap)));
    const usedElems = new Set(roleToElementIdPerBlock.flatMap((map) => Object.values(map)).map((id) => String(id).toUpperCase()));
    const practice = resolvePractice(config, used, usedElems, new Set(Object.values(roleToElementIdPerBlock[0] ?? {})));

    // elements.labels = "letters" (Exp 2c): each element is shown with a letter, not its
    // id. Letters are drawn per session and say nothing about the symbol's family (a block
    // with "types" gets neighbouring letters within each type, below); the
    // blocks never share a letter (while there are enough), the practice uses the
    // leftovers first. No I or O (they read as 1 and 0).
    let labelsPerBlock = null;
    if (config.elements.labels === "letters") {
      const pool = shuffle(LETTERS);
      labelsPerBlock = roleToElementIdPerBlock.map((map) => {
        const ids = [...new Set(Object.values(map).map((id) => String(id).toUpperCase()))];
        if (pool.length < ids.length) pool.push(...shuffle(LETTERS.filter((l) => !pool.includes(l))));
        return Object.fromEntries(ids.map((id) => [id, pool.shift()]));
      });
      if (practice) {
        const ids = Object.values(practice.roleToElem).map((id) => String(id).toUpperCase());
        const order = [...pool, ...shuffle(LETTERS.filter((l) => !pool.includes(l)))];
        practice.labels = Object.fromEntries(ids.map((id, i) => [id, order[i]]));
      }
    }

    // Blocks that name their "types" (Exp 2c): neighbouring letters within a type. No two
    // blocks share a letter. The practice shares none either if there are enough; if not, it
    // still shares none with block 1, which comes right after it.
    if (config.elements.labels === "letters" && config.blocks.every((b) => b.types)) {
      const typesPerBlock = config.blocks.map((b, i) => b.types.map((t) => t.map((role) => roleToElementIdPerBlock[i][role])));
      // A type a block shares with an earlier one (sharedElements) gets its letters once.
      const once = (types) => [...new Map(types.map((t) => [[...t].map(String).sort().join("|"), t])).values()];
      const practiceTypes = practice && config.practice.lettersByGroup ? practice.groups : [];
      let letters = drawLetterRuns(once([...typesPerBlock.flat(), ...practiceTypes]), LETTERS);
      const pick = (ids) => Object.fromEntries(ids.map((id) => String(id).toUpperCase()).map((id) => [id, letters[id]]));
      if (!letters) {
        const all = once(typesPerBlock.flat());
        letters = drawLetterRuns(all, LETTERS) ?? drawLetterRuns(all, [...LETTERS, "O"]) ?? drawLetterRuns(all, [...LETTERS, "O", "I"]);
        if (!letters) throw new Error("The types don't fit in the alphabet with neighbouring letters");
        const first = Object.values(pick(typesPerBlock[0].flat()));
        const own = drawLetterRuns(practiceTypes, LETTERS.filter((l) => !first.includes(l)));
        if (!own) throw new Error("The practice's types don't fit in the alphabet with neighbouring letters");
        Object.assign(letters, own);
      }
      labelsPerBlock = typesPerBlock.map((types) => pick(types.flat()));
      if (practiceTypes.length) practice.labels = pick(practiceTypes.flat());
    }
    // Test mode with elements.drawPerBlock: the design's own letter (role eA is "A").
    if (config.elements.labels === "role") {
      labelsPerBlock = roleToElementIdPerBlock.map((map) => Object.fromEntries(
        Object.entries(map).map(([role, id]) => [String(id).toUpperCase(), role.slice(1)])));
    }
    // Test mode: an element's letter is its family's (A1 is "A").
    if (config.elements.labels === "family") {
      labelsPerBlock = roleToElementIdPerBlock.map((map) => Object.fromEntries(
        Object.values(map).map((id) => [String(id).toUpperCase(), String(id).toUpperCase().replace(/\d+$/, "")])));
    }

    // A screen with several results lists them by letter, left to right as in the History.
    const sortScreens = (trials, labels) => trials.filter((t) => t._trialType === "observation" && t.specs.length > 1)
      .forEach((t) => {
        const label = (id) => labels[String(id).toUpperCase()];
        t.specs.sort((a, b) => byLabel(label(a.elems[0]), label(b.elems[0])));
        t._meta.items.sort((a, b) => byLabel(label(a.elemId), label(b.elemId)));
      });
    if (labelsPerBlock) blocks.forEach((trials, i) => sortScreens(trials, labelsPerBlock[i]));
    if (practice?.labels) {
      sortScreens(practice.trials, practice.labels);
      // The practice's types, as the Workbench shows them: each in order, and the boxes
      // in order of their first letter.
      const label = (id) => practice.labels[String(id).toUpperCase()];
      practice.groups.forEach((g) => g.sort((a, b) => byLabel(label(a), label(b))));
      practice.groups.sort((a, b) => byLabel(label(a[0]), label(b[0])));
    }

    const debug = config.debug ?? {};
    const blockConditions = config.blocks.map(b => b.condition ?? null);
    const blockPhases = config.blocks.map(b => b.phase ?? null);
    const blockMachineRoles = config.blocks.map(b => b.machineRoles ?? null);
    return {
      blocks, machineNamesPerBlock, roleToElementIdPerBlock, tutorial, practice, debug, blockConditions,
      blockPhases, blockMachineRoles, testOrderPerBlock, labelsPerBlock, randomization: rnd,
      // "screens": "list" (Exp 2c): several results on one screen are a list to scroll.
      screensAsList: config.screens === "list",
      machinePool: config.machines.groups.flat(),  // every machine the config may draw
      // elements.drawPerBlock: every block draws its own elements (some may be shared), so
      // each is a part of its own.
      partsOwnElements: Boolean(config.elements.drawPerBlock),
      // Exp 2c with one part (2026-12-22): its machines-and-elements page still comes first.
      machinesPage: Boolean(config.machinesPage),
      bonus: config.bonus ?? null,  // { minCorrect }: right predictions that earn the bonus
      // Real participants (Exp 2c, user 2026-12-22): consent form, saving to the server,
      // debrief, Prolific's completion link. Test mode drops it (testMode below).
      participants: config.participants ?? null,
    };
  }

  /**
   * config.practice (Exp 2b): a short task before the main block, with its own
   * elements and machines so nothing it teaches carries over by looks.
   *   - machines: random, from config.machines.groups minus those the blocks use
   *   - elements: one random symbol from each of practice.majorClasses, shuffled
   *     across roles, so name order (the palette sorts by name) can't give the
   *     groups away. A symbol a block uses is never picked (Exp 2c: the practice
   *     shares families with the blocks). Families the blocks don't use come first, then
   *     those block 1 doesn't use: it comes right after the practice.
   * @returns {{ trials, machines, roleToElem, groups: string[][], machineRoles, aliasToMachineId } | null}
   */
  function resolvePractice(config, usedMachineIds, usedElems = new Set(), firstBlock = new Set()) {
    const p = config.practice;
    if (!p) return null;
    const aliases = collectMachineAliases(p);
    const free = shuffle(config.machines.groups.flat().filter((id) => !usedMachineIds.has(id)));
    if (free.length < aliases.length) {
      throw new Error(`Practice needs ${aliases.length} machines the blocks don't use; only ${free.length} left`);
    }
    const aliasToMachineId = Object.fromEntries(aliases.map((alias, i) => [alias, free[i]]));

    const roles = [...new Set(p.trials.flatMap((t) => t.elementRoles ?? (t.items ?? [t]).map((it) => it.elementRole)))].sort();
    if (roles.length > p.majorClasses.length) {
      throw new Error(`Practice uses ${roles.length} elements but has only ${p.majorClasses.length} families`);
    }
    const freeSymbols = (f) => [1, 2, 3, 4].filter((v) => !usedElems.has(`${f}${v}`.toUpperCase()));
    const inFirst = new Set([...firstBlock].map((id) => String(id).toUpperCase().replace(/\d+$/, "")));
    const rank = (f) => (freeSymbols(f).length === 4 ? 0 : inFirst.has(f) ? 2 : 1);
    const families = shuffle(p.majorClasses.filter((f) => freeSymbols(f).length)).sort((a, b) => rank(a) - rank(b));
    if (families.length < roles.length) {
      throw new Error(`Practice uses ${roles.length} elements but only ${families.length} families have a symbol left`);
    }
    const roleToElem = Object.fromEntries(
      roles.map((role, i) => [role, `${families[i]}${shuffle(otherSymbols([1, 2, 3, 4].filter((v) => !freeSymbols(families[i]).includes(v))))[0]}`]));

    return {
      trials: buildBlockTrials(p, aliasToMachineId, roleToElem),
      // practice.sortTask false (Exp 2c, for now): no sort-and-reveal after the tour.
      sortTask: p.sortTask !== false,
      machines: aliases.map((alias) => `m${aliasToMachineId[alias]}`),
      roleToElem,
      groups: (p.groups ?? []).map((g) => g.map((role) => roleToElem[role])),
      machineRoles: p.machineRoles ?? null,
      aliasToMachineId,
    };
  }

  return { resolve };
})();

/* ═══════════════════════════════════════════════════════════════
   DEMO EXPERIMENT — 3 blocks, each with 3 machines drawn from a
   randomized (or fixed) machine group; see blocks-config.json
   ═══════════════════════════════════════════════════════════════ */
(async function runExperiment() {
  if (window.__EXP_RUNNER_OVERRIDE__) return;
  const resolved = await BlockConfig.resolve();
  const { tutorial, debug } = resolved;

  // Apply debug overrides
  if (debug.attentionFailLimit != null) TrialRunner.attentionFailLimit = debug.attentionFailLimit;
  const skipIntro            = debug.skipIntro            ?? false;
  const skipTutorial         = debug.skipTutorial         ?? false;
  const skipTransitions      = debug.skipTransitions      ?? false;
  const skipAttentionChecks  = debug.skipAttentionChecks  ?? false;

  // Detect URL mode early so every function in this scope sees it
  const expMode = window.EXPERIMENT_MODE ?? "credit";

  // Session init — gets pid from server and server-assigned block presentation order
  const session = await initSession();
  const blockOrder = session.blockOrder;  // e.g. [1, 2, 3, 0]

  const ordBlocks     = blockOrder.map(i => resolved.blocks[i]);
  const ordMachines   = blockOrder.map(i => resolved.machineNamesPerBlock[i]);
  const ordRoleToElem = blockOrder.map(i => resolved.roleToElementIdPerBlock[i]);
  const ordConditions = blockOrder.map(i => resolved.blockConditions[i]);

  function buildBlockDisplayLabels(roleToElementId, blockNum) {
    const labels = {};
    Object.entries(roleToElementId).forEach(([role, elemId]) => {
      const majorClass = String(elemId).replace(/\d+$/, '');
      labels[String(elemId).toUpperCase()] = `${majorClass}${blockNum}`;
    });
    return labels;
  }

  const ordLabels = ordRoleToElem.map((rte, i) => buildBlockDisplayLabels(rte, i + 1));

  // Stamp each trial with its block/trial metadata so saveTrial has everything it needs
  function annotateBlockTrials(block, blockNum, blockCondition, displayLabels) {
    block.forEach((trial, i) => {
      if (!trial._meta) trial._meta = {};
      trial._meta.blockNum       = blockNum;
      trial._meta.blockCondition = blockCondition;
      trial._meta.trialNum       = i + 1;
      const key = String(trial._meta.elemId ?? "").toUpperCase();
      trial._meta.displayLabel   = displayLabels[key] ?? trial._meta.elemId;
    });
  }
  ordBlocks.forEach((block, i) => annotateBlockTrials(block, i + 1, ordConditions[i], ordLabels[i]));

  TrialRunner.onTrialComplete = (entry) => saveTrial(entry);
  TrialRunner.onTerminated    = () => completeSession(true);

  /** Unique non-energy element ids that appear in a resolved block's trial array. */
  function blockElemIds(blockTrials) {
    const seen = new Set();
    blockTrials.forEach((trial) => {
      const candidates = [
        trial.question?.elem,
        ...(trial.specs ?? []).map((s) => s.elems?.[0]),
      ];
      candidates.forEach((e) => {
        if (e && !["outt", "outf", "energy"].includes(String(e).toLowerCase())) {
          seen.add(e);
        }
      });
    });
    return [...seen];
  }

  function runTutorialBlock(onDone) {
    if (!tutorial) { onDone(); return; }

    const tutLabels = {};
    Object.entries(tutorial.roleToElem).forEach(([role, elemId]) => {
      tutLabels[String(elemId).toUpperCase()] = role.slice(1);
    });
    Experiment.setElementDisplayLabels(tutLabels);
    Experiment.setBlock(tutorial.machines);
    Experiment.wipeLeftTable();
    PredictionScore.reset();

    const obsTrials  = tutorial.trials.filter(t => t._trialType === "observation");
    const attnTrials = tutorial.trials.filter(t => t._trialType === "attention_check");
    const predTrials = tutorial.trials.filter(t => t._trialType === "prediction");

    const obsIntroPage = [
      `<h2>Observation Trials</h2>
       <p>Your team's field agents have been running experiments — inserting different
       elements into each machine and recording what happens. The results they've collected
       are what you'll be reviewing in <strong>Observation trials</strong>.</p>
       <p>In each observation trial, you'll see a machine being tested with an element and
       the outcome: either the machine
       <span class="intro-highlight hl-orange">activates</span> and produces an Energy
       element, or it stays <span class="intro-highlight hl-blue">idle</span>. The result
       is automatically logged in the Knowledge Table on the left.</p>
       <p>Your job: <strong>pay close attention</strong>. The observations are your only
       source of evidence — the more carefully you track each result, the better prepared
       you'll be for what comes next.</p>`,
    ];

    const attnIntroPage = [
      `<h2>Attention Checks</h2>
       <p><strong>Attention Checks</strong> verify that you were paying close attention to
       the observations. The machine appears <strong>greyed out</strong> — use the
       Knowledge Table on the left to recall what you observed.</p>
       ${PageHelpers.binaryPreview}
       <p>Click <span class="intro-highlight hl-orange">Active</span> if the machine
       activated with that element, or
       <span class="intro-highlight hl-blue">Idle</span> if it stayed idle.</p>
       <p>One of the attention checks here will only let you select the wrong answer — to
       show you what a failure looks like. It won't count against you in practice.</p>
       <div class="intro-callout callout-gray">
         In the real experiment you may fail at most <strong>two</strong> attention checks
         before the session ends early.
       </div>`,
    ];

    const predIntroPage = [
      `<h2>Prediction Trials</h2>
       <div class="intro-callout callout-gray">
         <strong>Reminder:</strong> you may fail at most <strong>two</strong> attention
         checks in the real experiment. Study your observations carefully.
       </div>
       <p>Now for the main task: <strong>Prediction trials</strong>.</p>
       <p>You're shown a machine and an element that <em>hasn't been tested yet</em>.
       The machine appears <strong>greyed out</strong> — its state is not yet known.
       Use what you've observed to judge how likely it is that this machine will activate
       with this element.</p>
       <p>Respond using the 4-point scale — then press Continue to reveal the outcome:</p>
       ${PageHelpers.scalePreview}`,
    ];

    const goalPage = [
      `<h2>The Goal</h2>
       <p>You've now seen all three trial types. Before the real experiment begins, here's
       the key insight your team needs from you.</p>
       <p>Elements don't activate machines at random. Each element belongs to a broad
       <strong>category</strong> — and each machine consistently responds the same way to
       all elements from the same category. Some categories activate a given machine;
       others don't.</p>
       <p>Your goal isn't just to track individual results. It's to figure out
       <strong>which categories of elements each machine responds to</strong>. Once you
       identify the underlying pattern, you can predict outcomes for elements you've never
       seen before — not just guess.</p>
       <p>In each block, the same category rule governs all three machines. Use your
       observations strategically: the more you understand the pattern, the more accurate
       your predictions will be.</p>
       <div class="intro-callout callout-gray">
         Your prediction accuracy is tracked throughout the experiment. Try to do as well
         as you can.
       </div>`,
    ];

    const EI = PageHelpers.elemImg("OutT", 18);

    function runPredictions() {
      TrialRunner.onTrialStart = null;
      TrialRunner.onAllDone = () => {
        Introduction.start(goalPage, () => {
          Experiment.wipeLeftTable();
          PredictionScore.reset();
          onDone();
        }, { finalButton: "Start the Experiment", canvasMode: true });
      };
      TrialRunner.load(predTrials, { keepResponses: true });
    }

    function runAttnChecks() {
      let attnCount = 0;
      TrialRunner.onTrialStart = (trial) => {
        attnCount++;
        const elemId = trial._meta?.elemId;
        const correctLabel = trial._meta?.correctAnswer === "a" ? "Active" : "Idle";

        if (attnCount === 1) {
          setTimeout(() => {
            Tutorial.start([
              {
                target: () => document.querySelector(
                  '#machine-canvas .machine-element-layer[data-elem-id]'),
                position: "left",
                padding: 20,
                text: `You've seen this machine with this element before. Notice it's
                       highlighted in the <strong>Knowledge Table</strong> on the left —
                       check the result there.`,
                onEnter() { if (elemId) Tutorial.forceHighlight(elemId); },
                onLeave() { Tutorial.clearForcedHighlights(); },
              },
              {
                target: "#binary-response-container",
                position: "top",
                padding: 12,
                text: `Now select <strong>${correctLabel}</strong> to confirm what you
                       observed, then press Continue.`,
              },
            ]);
          }, 350);
        } else if (attnCount === 2) {
          setTimeout(() => {
            Tutorial.start([
              {
                target: () => document.querySelector(
                  '#machine-canvas .machine-element-layer[data-elem-id]'),
                position: "left",
                padding: 20,
                text: `Another attention check. Check the <strong>Knowledge Table</strong> —
                       the result for this element is highlighted.`,
                onEnter() { if (elemId) Tutorial.forceHighlight(elemId); },
                onLeave() { Tutorial.clearForcedHighlights(); },
              },
              {
                target: "#binary-response-container",
                position: "top",
                padding: 12,
                text: `Only <strong>Idle</strong> is selectable here. This is set up to
                       show you what a failed attention check looks like — select it and
                       press Continue to see what happens.`,
              },
            ]);
          }, 350);
        }
      };
      TrialRunner.onAllDone = () => {
        Introduction.start(predIntroPage, runPredictions,
          { finalButton: "Start Predictions", canvasMode: true });
      };
      TrialRunner.load(attnTrials, { keepResponses: true });
    }

    function runObservations() {
      TrialRunner.onTrialStart = (trial, index) => {
        if (index === 0) {
          // Trial 1: active machine — highlight canvas then table
          setTimeout(() => {
            Tutorial.start([
              {
                target: "#machine-canvas",
                position: "left",
                padding: 6,
                text: `This machine just <strong style="color:#e65c00">activated</strong>!
                       It's glowing orange and produced an ${EI} Energy element.`,
                buttonText: "Got it",
              },
              {
                target: "#element-grid",
                position: "right",
                padding: 10,
                text: `The result is automatically logged in the
                       <strong>Knowledge Table</strong> under the
                       <strong style="color:#e65c00">Active</strong> column.`,
                buttonText: "Got it",
                onEnter() {
                  const el = document.querySelector(
                    '#machine-canvas .machine-element-layer[data-elem-id]');
                  if (el) Tutorial.forceHighlight(el.dataset.elemId);
                },
                onLeave() { Tutorial.clearForcedHighlights(); },
              },
            ]);
          }, 350);
        } else if (index === 1) {
          // Trial 2: idle machine — highlight canvas then table
          setTimeout(() => {
            Tutorial.start([
              {
                target: "#machine-canvas",
                position: "left",
                padding: 6,
                text: `This time the machine stays
                       <strong style="color:#0077bb">idle</strong> — no glow, no Energy
                       element produced.`,
                buttonText: "Got it",
              },
              {
                target: "#element-grid",
                position: "right",
                padding: 10,
                text: `Idle results are logged too — under the
                       <strong style="color:#0077bb">Idle</strong> column.`,
                buttonText: "Got it",
                onEnter() {
                  const el = document.querySelector(
                    '#machine-canvas .machine-element-layer[data-elem-id]');
                  if (el) Tutorial.forceHighlight(el.dataset.elemId);
                },
                onLeave() { Tutorial.clearForcedHighlights(); },
              },
            ]);
          }, 350);
        } else if (index === 2) {
          // Trial 3: hover cross-highlight tip
          setTimeout(() => {
            Tutorial.start([{
              target: () => document.querySelector(
                '#machine-canvas .machine-element-layer[data-elem-id]'),
              position: "left",
              padding: 20,
              text: `Hover over any element — on the canvas or in the caption below —
                     to cross-highlight its entries in the
                     <strong>Knowledge Table</strong>.`,
              buttonText: "Got it",
              onEnter() {
                const el = document.querySelector(
                  '#machine-canvas .machine-element-layer[data-elem-id]');
                if (el) Tutorial.forceHighlight(el.dataset.elemId);
              },
              onLeave() { Tutorial.clearForcedHighlights(); },
            }]);
          }, 350);
        }
      };
      TrialRunner.onAllDone = () => {
        Introduction.start(attnIntroPage, runAttnChecks,
          { finalButton: "Start Attention Checks", canvasMode: true });
      };
      TrialRunner.load(obsTrials, { keepResponses: false });
    }

    Introduction.start(obsIntroPage, runObservations,
      { finalButton: "Start Observations", canvasMode: true });
  }

  function launchBlock(blockIdx, next) {
    const labels = ordLabels[blockIdx];
    Experiment.setElementDisplayLabels(labels);
    saveElementMapping(blockIdx + 1, ordConditions[blockIdx], ordRoleToElem[blockIdx], labels);
    Experiment.setBlock(ordMachines[blockIdx]);
    TrialRunner.onAllDone = () => {
      console.log(`Block ${blockIdx + 1} done. Responses so far:`, TrialRunner.responses.length);
      next();
    };
    const blockTrials = skipAttentionChecks
      ? ordBlocks[blockIdx].filter(t => t._trialType !== "attention_check")
      : ordBlocks[blockIdx];
    TrialRunner.load(blockTrials, { keepResponses: true });
  }

  function runBlock1() {
    TrialRunner.onTrialStart = null;
    launchBlock(0, startBlock2);
  }

  function startBlock2() {
    if (skipTransitions) {
      launchBlock(1, startBlock3);
    } else {
      Introduction.start(
        blockTransitionPages(2, ordMachines[1], blockElemIds(ordBlocks[1]), ordLabels[1]),
        () => launchBlock(1, startBlock3),
        { finalButton: "Begin Block 2" }
      );
    }
  }

  function startBlock3() {
    const next = ordBlocks[3] ? startBlock4 : endExperiment;
    if (skipTransitions) {
      launchBlock(2, next);
    } else {
      Introduction.start(
        blockTransitionPages(3, ordMachines[2], blockElemIds(ordBlocks[2]), ordLabels[2]),
        () => launchBlock(2, next),
        { finalButton: "Begin Block 3" }
      );
    }
  }

  function startBlock4() {
    if (skipTransitions) {
      launchBlock(3, endExperiment);
    } else {
      Introduction.start(
        blockTransitionPages(4, ordMachines[3], blockElemIds(ordBlocks[3]), ordLabels[3]),
        () => launchBlock(3, endExperiment),
        { finalButton: "Begin Block 4" }
      );
    }
  }

  const PROLIFIC_COMPLETION_URL = "https://app.prolific.com/submissions/complete?cc=C1B7K9L2";

  function endExperiment() {
    console.log("Experiment complete. Responses:", TrialRunner.responses.length);
    completeSession(false);
    const { correct, total } = PredictionScore.getStats();
    const pct = total > 0 ? Math.round((correct / total) * 100) : 0;
    const scoreHtml = total > 0
      ? `<p>You got <strong>${correct} out of ${total}</strong> predictions correct (${pct}%).</p>`
      : "";

    // Step 1: reflection question (both modes)
    Introduction.showEndScreen(
      `<h2>Thank You!</h2>
       <p>You have completed the experiment. Your responses have been recorded.</p>
       ${scoreHtml}
       <p>We greatly appreciate your time and effort. Before finishing, please answer the following question:</p>
       <p><strong>Did you notice that different machines sometimes overlapped in the elements that active them or leave them idle? If so, did you use this in making your predictions? If not, what strategy did you use instead to predict how a machine would respond to a new element?</strong></p>
       <textarea id="reflection-text" class="reflection-textarea" rows="6"
         placeholder="Write your answer here (you can be as brief or as detailed as you like)..."></textarea>
       <button type="button" class="debrief-ack-btn">Submit &amp; Continue</button>`
    );

    document.querySelector(".debrief-ack-btn").addEventListener("click", () => {
      saveReflection(document.getElementById("reflection-text").value.trim());

      if (expMode === "paid") {
        // Step 2 (paid): redirect to Prolific
        Introduction.showEndScreen(
          `<h2>All Done</h2>
           <p>Thank you for your participation.</p>
           <p>You will be redirected to Prolific in a few seconds. If you are not redirected automatically,
              <a href="${PROLIFIC_COMPLETION_URL}">click here</a>.</p>`
        );
        setTimeout(() => { window.location.href = PROLIFIC_COMPLETION_URL; }, 4000);
      } else {
        // Step 2 (credit): debrief
        Introduction.showEndScreen(
          buildDebriefPage()
        );
        // Step 3 (credit): close message
        document.querySelector(".debrief-ack-btn").addEventListener("click", () => {
          Introduction.showEndScreen(
            `<h2>All Done</h2>
             <p>Thank you for your participation. You may now close this window.</p>`
          );
        });
      }
    });
  }

  const numBlocks = resolved.machineNamesPerBlock.length;

  const taskStructurePage = [
    `<h2>The Real Experiment</h2>
     <p>Excellent — you've completed the practice block and know exactly how the task
     works.</p>
     <p>The real experiment consists of <strong>${numBlocks} blocks</strong>. Each block
     introduces a new set of <strong>3 machines</strong> and a fresh collection of labeled
     elements. The Knowledge Table resets at the start of every block — you start fresh
     with each new group of machines.</p>
     <p>The same three trial types apply throughout: <strong>observations</strong>,
     <strong>attention checks</strong>, and <strong>predictions</strong>. Your prediction
     score is tracked in the top-right corner — see how well you do!</p>
     <div class="intro-callout callout-gray">
       Reminder: you may fail at most <strong>two</strong> attention checks in total before
       the experiment ends early.
     </div>
     <p>The first block begins on the next screen. Good luck, Investigator!</p>`,
  ];

  function startBlock1() {
    if (skipTransitions) {
      runBlock1();
    } else {
      Introduction.start(
        blockTransitionPages(1, ordMachines[0], blockElemIds(ordBlocks[0]), ordLabels[0]),
        runBlock1,
        { finalButton: "Begin Block 1" }
      );
    }
  }

  function afterIntro() {
    if (skipTutorial) {
      Introduction.start(taskStructurePage, startBlock1, { finalButton: "Begin Experiment" });
    } else {
      runTutorialBlock(() => {
        Introduction.start(taskStructurePage, startBlock1, { finalButton: "Begin Experiment" });
      });
    }
  }

  function showConsent() {
    Introduction.start(
      buildConsentPages(expMode),
      () => {
        if (skipIntro) {
          afterIntro();
        } else {
          Introduction.start(buildIntroPages(resolved), afterIntro, { finalButton: "Start Practice Trial" });
        }
      },
      {
        finalButton: "I Agree to Participate",
        exitButton: "Decline & Exit",
        onExit: () => {
          Introduction.showEndScreen(
            `<h2>Thank You</h2>
             <p>You have chosen not to participate in this study. You may close this window.</p>`
          );
        },
      }
    );
  }

  showConsent();
})();
