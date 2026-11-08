/**
 * Exp 2 set highlight (prototype): hovering a workbench box, or the blank part
 * of a history cell, compares its elements with every other box and cell.
 *
 *   - one contains the other, either way round, or they are equal: solid
 *   - they share some elements but neither contains the other: slashes
 *   - they share nothing: no highlight
 *
 * The shared elements light up too, so it is clear why. Hovering one element
 * still gives the engine's element highlight, which is this rule for a set of one.
 *
 * Reads sets straight from the page, so it needs nothing from the workbench
 * beyond clear() when the workbench redraws. To drop the prototype, remove this
 * script and those calls.
 */
const SetHighlight = (() => {
  // The practice reveal's true groups (#sort-reveal) compare like boxes.
  const SETS = "#sort-canvas .sort-box, #sort-reveal .sort-box, #element-grid .element-box";
  const HOVER_DELAY = 120;   // ms: crossing the gap between two symbols mustn't flash
  const RECORD_AFTER = 300;  // ms: anything shorter is the pointer passing through
  const MARKS = ["set-source", "set-subset", "set-overlap", "set-shared"];

  let source = null;
  let shownAt = 0;
  let waitingFor = null;
  let timer = null;

  const elementsOf = (el) => new Set(
    [...el.querySelectorAll(".element-slot-row")].map((row) => row.dataset.elemId),
  );

  function relation(a, b) {
    const shared = [...a].filter((id) => b.has(id)).length;
    if (!shared) return null;
    return shared === a.size || shared === b.size ? "set-subset" : "set-overlap";
  }

  function show(el) {
    source = el;
    shownAt = Date.now();
    const elems = elementsOf(el);
    el.classList.add("set-source");
    document.querySelectorAll(SETS).forEach((other) => {
      if (other === el) return;
      const kind = relation(elems, elementsOf(other));
      if (!kind) return;
      other.classList.add(kind);
      other.querySelectorAll(".element-slot-row").forEach((row) => {
        if (elems.has(row.dataset.elemId)) row.classList.add("set-shared");
      });
    });
  }

  function clear() {
    clearTimeout(timer);
    waitingFor = null;
    if (!source) return;
    document.querySelectorAll(MARKS.map((m) => `.${m}`).join(", "))
      .forEach((el) => el.classList.remove(...MARKS));
    const ms = Date.now() - shownAt;
    if (ms >= RECORD_AFTER) {
      const { node, group, row, col } = source.dataset;
      SortTable.record("compare", { ms, size: elementsOf(source).size,
        ...(node ? { box: Number(node) }
          : group != null ? { group: Number(group) }
            : { row: Number(row), col: Number(col) }) });
    }
    source = null;
  }

  function setAt(target) {
    if (document.body.classList.contains("sort-active")) return null;
    if (!(target instanceof Element) || target.closest(".element-slot-row")) return null;
    const el = target.closest(SETS);
    return el && elementsOf(el).size ? el : null;
  }

  document.addEventListener("mouseover", (e) => {
    const el = setAt(e.target);
    if (el === (waitingFor ?? source)) return;
    clear();
    if (!el) return;
    waitingFor = el;
    timer = setTimeout(() => {
      waitingFor = null;
      show(el);
    }, HOVER_DELAY);
  });

  document.addEventListener("mouseout", (e) => {
    if (!e.relatedTarget) clear();   // left the window
  });

  return { clear };
})();
