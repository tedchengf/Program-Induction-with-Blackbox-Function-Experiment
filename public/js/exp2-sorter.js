/**
 * Exp 2 sorting table, shown to participants as the "Workbench": a glass drawer
 * on the right edge where they organize elements to help them keep track.
 *
 *  - Drag the handle to slide it. Fully open it covers the machines but never
 *    the ledger, which is where elements come from. A click opens or closes it.
 *  - Drag an element from the ledger or the palette onto a box to add a copy;
 *    the source keeps it, so one element can sit in several boxes.
 *  - Drag a history cell by its blank part to bring it in as a box: on empty
 *    space a new box, on a box a box inside it. The history keeps the cell.
 *  - Drag a box or element onto a box to put it inside (boxes nest), onto empty
 *    table space to move it there, or onto the delete zone to remove it. An
 *    element dropped on empty space gets a new box around it. A box that loses
 *    its last item goes too, so only a brand new box is ever empty.
 *  - A box's Copy button makes a deep copy on the table, below the box (or,
 *    for a box inside a box, below the outermost one).
 *  - Box names are built but off for now: set BOX_NAMES to turn on a name field
 *    along the top of each box (and add it to the intro text in exp2-runner.js).
 *  - Elements are .element-slot-row, so the engine's hover highlight covers them.
 *  - For the practice (exp2-runner.js): subscribe() to every change, clear(),
 *    setLocked() for the reveal, openWide()/close(), and setPhase() to tag events.
 *
 * Pointer events, not HTML5 drag-and-drop: the ghost has to look like the piece
 * and follow the pointer across panels, on touch screens too.
 *
 * The tree is the state and the DOM is redrawn from it after every change, so
 * snapshot() is always what the participant sees.
 */
const SortTable = (() => {
  const root = document.getElementById("sort-table");
  const handle = document.getElementById("sort-handle");
  const canvas = document.getElementById("sort-canvas");
  const trash = document.getElementById("sort-trash");
  const hint = document.getElementById("sort-hint");
  const ledgerPanel = document.getElementById("element-panel");
  const ledgerGrid = document.getElementById("element-grid");
  const paletteHost = document.getElementById("sort-palette");

  const HANDLE_W = 30;       // closed width: only the handle shows (keep in sync with exp2.css)
  const CLOSE_BELOW = 160;   // a slide ending narrower than this closes the table
  const DRAG_THRESHOLD = 5;  // px of movement that turns a press into a drag
  const GAP = 12;
  const NEW_BOX = { w: 120, h: 84, step: 18 };
  // Drag out a copy from any of these.
  const SOURCES = "#element-grid .element-slot-row, .palette-item, .trial-chip";
  const BOX_NAMES = false;
  const NAME_MAX = 40;

  /* ── State ──────────────────────────────────────────────────────────────── */

  // A box is { id, name, x, y, items }; x and y matter only at the top level.
  // An element is { id, elem, src, label }.
  const topBoxes = [];
  const events = [];
  const listeners = new Set();
  let nextId = 1;
  let phase = null;     // tags every event, e.g. "tour", "practice_sort", "main"
  let locked = false;   // nothing can be picked up or added (the practice reveal)

  const isBox = (node) => Array.isArray(node.items);
  function record(action, detail = {}) {
    const event = { t: Date.now(), ...(phase && { phase }), action, ...detail };
    events.push(event);
    // After the current handler, which redraws: listeners see the table as shown.
    queueMicrotask(() => listeners.forEach((fn) => fn(event)));
  }
  const plain = (node) => (isBox(node)
    ? { name: node.name.trim(), items: node.items.map(plain) }
    : node.elem);
  const contains = (box, id) => box.id === id || box.items.some((n) => isBox(n) && contains(n, id));
  const holdsElem = (box, elem) => box.items.some((n) => n.elem === elem);
  const makeBox = ({ x, y }) => ({ id: nextId++, name: "", x, y, items: [] });
  const topBoxOf = (id) => topBoxes.find((b) => contains(b, id));

  function makeElement(row) {
    return {
      id: nextId++,
      elem: row.dataset.elemId,
      src: row.querySelector("img").src,
      label: row.querySelector(".element-slot-label").textContent,
    };
  }

  /** A history cell as a new box, holding a copy of each of its elements. */
  function boxFromCell(cell) {
    const box = makeBox({ x: 0, y: 0 });
    box.items = [...cell.querySelectorAll(".element-slot-row")].map(makeElement);
    return box;
  }

  function locate(id, list = topBoxes, parent = null) {
    for (const node of list) {
      if (node.id === id) return { node, parent };
      const inner = isBox(node) ? locate(id, node.items, node) : null;
      if (inner) return inner;
    }
    return null;
  }

  /** @returns the box it was in, if any */
  function detach(id) {
    const { node, parent } = locate(id);
    const list = parent ? parent.items : topBoxes;
    list.splice(list.indexOf(node), 1);
    return parent;
  }

  /**
   * A box that lost its last item goes, and so on up if that empties its parent.
   * Call it after the item has landed: the item may be moving into an ancestor,
   * which must not be seen as empty on the way.
   */
  function prune(box) {
    if (!box || box.items.length) return;
    record("auto_delete_box", { box: box.id });
    prune(detach(box.id));
  }

  /* ── Drawing ────────────────────────────────────────────────────────────── */

  function elementEl(node) {
    const el = document.createElement("div");
    el.className = "element-slot-row sort-token";
    el.dataset.elemId = node.elem;
    el.dataset.node = node.id;
    const img = document.createElement("img");
    img.src = node.src;
    img.alt = node.elem;
    img.draggable = false;
    const label = document.createElement("span");
    label.className = "element-slot-label";
    label.textContent = node.label;
    el.append(img, label);
    return el;
  }

  // A field sized to its text widens the box, so a long name stays readable.
  const fieldSize = (text) => Math.max(1, text.length);

  function nameEl(node) {
    const field = document.createElement("input");
    field.className = "sort-box-name";
    field.type = "text";
    field.maxLength = NAME_MAX;
    field.placeholder = "Name this box";
    field.autocomplete = "off";
    field.spellcheck = false;
    field.setAttribute("aria-label", "Box name");
    field.value = node.name;
    field.size = fieldSize(node.name);
    return field;
  }

  function boxEl(node, depth) {
    const el = document.createElement("div");
    el.className = "sort-box";
    el.dataset.node = node.id;
    el.dataset.depth = depth % 3;  // shading alternates so nesting stays readable
    el.classList.toggle("is-empty", node.items.length === 0);
    const copy = document.createElement("button");
    copy.className = "sort-box-copy";
    copy.type = "button";
    copy.textContent = "Copy";
    copy.title = "Make a copy of this box";
    el.append(copy);
    // Boxes stack vertically; elements run along a row between them.
    const items = document.createElement("div");
    items.className = "sort-box-items";
    let row = null;
    node.items.forEach((n) => {
      if (isBox(n)) {
        items.append(boxEl(n, depth + 1));
        row = null;
        return;
      }
      if (!row) {
        row = document.createElement("div");
        row.className = "sort-box-row";
        items.append(row);
      }
      row.append(elementEl(n));
    });
    if (BOX_NAMES) el.append(nameEl(node));
    el.append(items);
    return el;
  }

  const topEl = (box) => canvas.querySelector(`:scope > [data-node="${box.id}"]`);

  function rectOf(box) {
    const el = topEl(box);
    return { x: box.x, y: box.y, w: el.offsetWidth, h: el.offsetHeight };
  }

  const overlaps = (a, b) =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  /** A box the participant just placed stays fully on view, as far as it fits. */
  function keepInView(box) {
    const { w, h } = rectOf(box);
    box.x = Math.max(0, Math.min(box.x, canvas.scrollLeft + canvas.clientWidth - w));
    box.y = Math.max(0, Math.min(box.y, canvas.scrollTop + canvas.clientHeight - h));
    Object.assign(topEl(box).style, { left: `${box.x}px`, top: `${box.y}px` });
  }

  /**
   * Boxes grow as they fill, so one could end up hidden under another. Push
   * overlapping boxes down; `keepId` is the box the participant just placed,
   * which stays where they put it.
   */
  function separate(keepId) {
    const placed = topBoxes.filter((b) => b.id === keepId).map(rectOf);
    topBoxes
      .filter((b) => b.id !== keepId)
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .forEach((box) => {
        const r = rectOf(box);
        for (let hit = placed.find((p) => overlaps(r, p)); hit; hit = placed.find((p) => overlaps(r, p))) {
          r.y = hit.y + hit.h + GAP;
        }
        box.y = r.y;
        topEl(box).style.top = `${r.y}px`;
        placed.push(r);
      });
  }

  function render(keepId = null) {
    SetHighlight.clear();
    canvas.querySelectorAll(":scope > .sort-box").forEach((el) => el.remove());
    topBoxes.forEach((box) => {
      const el = boxEl(box, 0);
      el.style.left = `${box.x}px`;
      el.style.top = `${box.y}px`;
      canvas.append(el);
    });
    hint.hidden = topBoxes.length > 0;
    const placed = topBoxes.find((b) => b.id === keepId);
    if (placed) keepInView(placed);
    separate(keepId);
  }

  function freeSpot() {
    const rects = topBoxes.map(rectOf);
    const maxX = Math.max(GAP, canvas.clientWidth - NEW_BOX.w - GAP);
    for (let y = GAP; ; y += NEW_BOX.step) {
      for (let x = GAP; x <= maxX; x += NEW_BOX.step) {
        const spot = { x, y, w: NEW_BOX.w, h: NEW_BOX.h };
        if (!rects.some((r) => overlaps(spot, r))) return { x, y };
      }
    }
  }

  document.getElementById("sort-add").addEventListener("click", () => {
    if (locked) return;
    const box = makeBox(freeSpot());
    topBoxes.push(box);
    record("add_box", { box: box.id });
    render(box.id);
    scrollToBox(box);
  });

  // Scroll the table only; scrollIntoView would also move the panels around it.
  function scrollToBox(box) {
    const { x, y, w, h } = rectOf(box);
    const inView = x >= canvas.scrollLeft && x + w <= canvas.scrollLeft + canvas.clientWidth
      && y >= canvas.scrollTop && y + h <= canvas.scrollTop + canvas.clientHeight;
    if (!inView) canvas.scrollTo({ left: 0, top: y - GAP });
  }

  /* ── Copying a box ──────────────────────────────────────────────────────── */

  function cloned(node) {
    const copy = { ...node, id: nextId++ };
    if (isBox(node)) copy.items = node.items.map(cloned);
    return copy;
  }

  /**
   * The copy always lands on the table, below the outermost box it came from:
   * inside the parent it would add a level of nesting the participant never
   * asked for. They can drag it back in.
   */
  function copyBox(id) {
    const { node, parent } = locate(id);
    const copy = cloned(node);
    const top = topBoxOf(id);
    record("copy_box", { box: id, copy: copy.id, contents: plain(node), ...(parent && { from: parent.id }) });
    const { x, y, h } = rectOf(top);
    Object.assign(copy, { x, y: y + h + GAP });
    topBoxes.push(copy);
    render(top.id);
    scrollToBox(copy);
  }

  canvas.addEventListener("click", (e) => {
    const button = e.target.closest(".sort-box-copy");
    if (button && !locked) copyBox(Number(button.closest(".sort-box").dataset.node));
  });

  /* ── Naming boxes ───────────────────────────────────────────────────────── */

  // No redraw here: it would replace the field being typed in.
  canvas.addEventListener("input", (e) => {
    if (!e.target.matches(".sort-box-name")) return;
    const id = Number(e.target.closest(".sort-box").dataset.node);
    locate(id).node.name = e.target.value;
    e.target.size = fieldSize(e.target.value);
    const top = topBoxOf(id);
    keepInView(top);
    separate(top.id);
  });

  canvas.addEventListener("change", (e) => {
    if (!e.target.matches(".sort-box-name")) return;
    record("name_box", { box: Number(e.target.closest(".sort-box").dataset.node), name: e.target.value.trim() });
  });

  canvas.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches(".sort-box-name")) e.target.blur();
  });

  /* ── Sliding the drawer ─────────────────────────────────────────────────── */

  let width = HANDLE_W;
  let lastOpen = 0;
  let skipClick = false;
  // Open time and openings since the page loaded, however it opened (the handle, a click,
  // dragging an element in, the page): the runner reads them per screen (user, 2026-12-22:
  // "record if the participant expanded the workbench when answering these predictions").
  let openedAt = null;
  let openMs = 0;
  let openings = 0;

  // Fully open stops at the ledger, so elements can always be dragged from it.
  const maxWidth = () => window.innerWidth - ledgerPanel.getBoundingClientRect().right;
  const isClosed = () => width <= HANDLE_W;

  function setWidth(w) {
    const wasClosed = isClosed();
    width = Math.max(HANDLE_W, Math.min(w, maxWidth()));
    root.style.setProperty("--sort-width", `${width}px`);
    root.classList.toggle("is-closed", isClosed());
    if (wasClosed && !isClosed()) {
      openedAt = performance.now();
      openings++;
    } else if (!wasClosed && isClosed() && openedAt != null) {
      openMs += performance.now() - openedAt;
      openedAt = null;
    }
  }

  const open = () => setWidth(lastOpen || Math.max(420, maxWidth() * 0.6));

  handle.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const startX = e.clientX;
    const grab = startX - (window.innerWidth - width);
    let slid = false;
    skipClick = false;
    handle.setPointerCapture(e.pointerId);
    root.classList.add("is-sliding");

    const onMove = (ev) => {
      slid ||= Math.abs(ev.clientX - startX) > DRAG_THRESHOLD;
      if (slid) setWidth(window.innerWidth - ev.clientX + grab);
    };
    const onUp = () => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onUp);
      root.classList.remove("is-sliding");
      if (!slid) return;
      skipClick = true;
      if (width < CLOSE_BELOW) setWidth(HANDLE_W);
      else lastOpen = width;
      record("slide", { width: Math.round(width) });
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onUp);
  });

  handle.addEventListener("click", () => {
    if (skipClick) { skipClick = false; return; }
    if (isClosed()) open(); else setWidth(HANDLE_W);
    record("slide", { width: Math.round(width) });
  });

  window.addEventListener("resize", () => setWidth(width));

  /* ── Dragging pieces ────────────────────────────────────────────────────── */

  let press = null;

  function accepts(box) {
    if (press.fromCell) return true;
    if (press.fromSource) return !holdsElem(box, press.piece.dataset.elemId);
    const { node, parent } = locate(press.node.id);
    if (box === parent) return false;
    return isBox(node) ? !contains(node, box.id) : !holdsElem(box, node.elem);
  }

  function hitTest(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el) return null;
    if (el.closest("#sort-trash")) return press.fromSource ? null : { kind: "trash", el: trash };
    const boxEl = el.closest(".sort-box");
    if (boxEl) {
      const box = locate(Number(boxEl.dataset.node)).node;
      return accepts(box) ? { kind: "box", el: boxEl, box } : null;
    }
    return el.closest("#sort-canvas") ? { kind: "table", el: null } : null;
  }

  function setTarget(target) {
    press.target?.el?.classList.remove("sort-drop");
    target?.el?.classList.add("sort-drop");
    press.target = target;
  }

  function beginDrag() {
    const { piece, fromSource, fromCell } = press;
    press.dragging = true;
    SetHighlight.clear();
    if (fromSource && isClosed()) open();
    window.clearElementHighlights?.();
    const rect = piece.getBoundingClientRect();
    // A cell previews as the box it will become.
    const ghost = fromCell ? boxEl(boxFromCell(piece), 0) : piece.cloneNode(true);
    ghost.classList.add("sort-ghost");
    // A top-level box carries its table position inline, which would add to the
    // ghost's own transform and throw it off the pointer.
    ghost.style.left = ghost.style.top = "";
    if (fromCell) press.offY = 8;
    else if (fromSource) ghost.className = "element-slot-row sort-token sort-ghost";
    else ghost.style.width = `${rect.width}px`;
    // cloneNode copies attributes, not what was typed.
    const typed = piece.querySelectorAll(".sort-box-name");
    ghost.querySelectorAll(".sort-box-name").forEach((field, i) => { field.value = typed[i].value; });
    document.body.append(ghost);
    press.ghost = ghost;
    if (fromCell) press.offX = ghost.offsetWidth / 2;  // it's a new size: hold it by the top middle
    if (!fromSource) piece.classList.add("sort-lifted");
    document.body.classList.add("sort-active");
  }

  function drop(target, e) {
    const { node, piece, offX, offY } = press;
    if (target.kind === "trash") {
      const from = detach(node.id);
      record(isBox(node) ? "delete_box" : "delete_elem", { contents: plain(node) });
      prune(from);
      render();
      return;
    }
    const { fromCell } = press;
    const item = node ?? (fromCell ? boxFromCell(piece) : makeElement(piece));
    const from = node ? detach(node.id) : null;
    const added = fromCell ? "add_cell" : "add_elem";
    const what = { elem: item.elem, box: isBox(item) ? item.id : undefined,
      ...(fromCell && { row: Number(piece.dataset.row), col: Number(piece.dataset.col) }) };

    if (target.kind === "box") {
      target.box.items.push(item);
      record(node ? "move_in" : added, { ...what, into: target.box.id });
      prune(from);
      render(topBoxOf(target.box.id).id);  // it may have grown
      return;
    }
    const r = canvas.getBoundingClientRect();
    const spot = {
      x: Math.max(0, Math.round(e.clientX - r.left + canvas.scrollLeft - offX)),
      y: Math.max(0, Math.round(e.clientY - r.top + canvas.scrollTop - offY)),
    };
    const placed = isBox(item) ? Object.assign(item, spot) : makeBox(spot);
    if (!isBox(item)) placed.items.push(item);
    topBoxes.push(placed);
    record(node ? "move_to_table" : added, { ...what, ...spot, into: placed.id });
    prune(from);
    render(placed.id);
  }

  function endPress() {
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", endPress);
    press.ghost?.remove();
    press.piece.classList.remove("sort-lifted");
    setTarget(null);
    document.body.classList.remove("sort-active");
    // Only after a real drag: a plain click leaves the pointer on the element.
    if (press.dragging) window.clearElementHighlights?.();
    press = null;
  }

  function onPointerMove(e) {
    if (!press.dragging) {
      if (Math.hypot(e.clientX - press.startX, e.clientY - press.startY) < DRAG_THRESHOLD) return;
      beginDrag();
    }
    press.ghost.style.transform = `translate(${e.clientX - press.offX}px, ${e.clientY - press.offY}px)`;
    setTarget(hitTest(e.clientX, e.clientY));
  }

  function onPointerUp(e) {
    if (press.dragging && press.target) drop(press.target, e);
    endPress();
  }

  function onPointerDown(e) {
    if (locked || e.button !== 0 || press || e.target.matches(".sort-box-name, .sort-box-copy")) return;
    const sourceRow = e.target.closest(SOURCES);
    const cell = sourceRow ? null : e.target.closest("#element-grid .element-box");
    if (cell && !cell.querySelector(".element-slot-row")) return;  // nothing to bring in
    const piece = sourceRow ?? cell ?? e.target.closest(".sort-token, .sort-box");
    if (!piece) return;
    const rect = piece.getBoundingClientRect();
    press = {
      piece,
      fromSource: Boolean(sourceRow || cell),
      fromCell: Boolean(cell),
      node: sourceRow || cell ? null : locate(Number(piece.dataset.node)).node,
      startX: e.clientX,
      startY: e.clientY,
      offX: e.clientX - rect.left,
      offY: e.clientY - rect.top,
      dragging: false,
      target: null,
      ghost: null,
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", endPress);
  }

  ledgerGrid.addEventListener("pointerdown", onPointerDown);
  paletteHost.addEventListener("pointerdown", onPointerDown);
  document.getElementById("trial-focus").addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointerdown", onPointerDown);

  setWidth(HANDLE_W);

  /** Opened or closed by the page rather than the participant. */
  function slideTo(w) {
    setWidth(w);
    record("slide", { width: Math.round(width), by: "page" });
  }

  return {
    /**
     * One { name, items, x, y, w, h } per top-level box; items are element ids
     * and nested boxes ({ name, items }). x, y, w, h are px on the table, so how
     * close boxes sit can be measured too.
     */
    snapshot: () => topBoxes.map((box) => {
      const el = topEl(box);
      return { ...plain(box), x: box.x, y: box.y, w: el?.offsetWidth ?? null, h: el?.offsetHeight ?? null };
    }),
    /**
     * Where everything on the Workbench is (user, 2026-12-22: "record their actual
     * position so we can calculate the distance between each types' center"): every
     * box, those inside boxes too, and every element, as a rectangle in px from the
     * top left of the Workbench's scrollable area (x, y, w, h) with its centre (cx, cy).
     * A box lists its own elements and the boxes directly inside it. Boxes size to
     * their contents, so the numbers hold whether the Workbench is open or shut.
     */
    layout() {
      const origin = canvas.getBoundingClientRect();
      const r1 = (v) => Math.round(v * 10) / 10;
      const rect = (node) => {
        const el = canvas.querySelector(`[data-node="${node.id}"]`);
        if (!el) return {};
        const r = el.getBoundingClientRect();
        const x = r.left - origin.left + canvas.scrollLeft;
        const y = r.top - origin.top + canvas.scrollTop;
        return { x: r1(x), y: r1(y), w: r1(r.width), h: r1(r.height), cx: r1(x + r.width / 2), cy: r1(y + r.height / 2) };
      };
      const boxes = [], elements = [];
      const walk = (node, parent, depth) => {
        if (!isBox(node)) {
          elements.push({ id: node.id, elem: node.elem, label: node.label, box: parent, ...rect(node) });
          return;
        }
        boxes.push({
          id: node.id, parent, depth, name: node.name.trim(),
          elements: node.items.filter((n) => !isBox(n)).map((n) => n.elem),
          boxes: node.items.filter(isBox).map((n) => n.id),
          ...rect(node),
        });
        node.items.forEach((n) => walk(n, node.id, depth + 1));
      };
      topBoxes.forEach((box) => walk(box, null, 0));
      return { open: !isClosed(), width: Math.round(width), view: { w: canvas.clientWidth, h: canvas.clientHeight }, boxes, elements };
    },
    /** Every change, with timestamps (and the phase, once one is set). */
    getEvents: () => [...events],
    /** Add to that log from outside, e.g. a palette search. */
    record,
    /** fn(event) after every logged change. @returns an unsubscribe function */
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    /** Tag the events that follow, e.g. "practice_sort". */
    setPhase(name) { phase = name; },
    /** Empty the table (between the practice and the real task). */
    clear() {
      topBoxes.length = 0;
      record("clear");
      render();
      canvas.scrollTo(0, 0);
    },
    /** While locked nothing can be picked up, added or copied; sliding still works. */
    setLocked(on) {
      locked = Boolean(on);
      root.classList.toggle("is-locked", locked);
    },
    /**
     * Put boxes on the table from outside, replacing what is there (the practice's
     * types, shown before the prediction practice): one list of element ids per box.
     */
    load(groups, { src, label }) {
      topBoxes.length = 0;
      groups.forEach((ids) => {
        const box = makeBox({ x: GAP, y: GAP });
        box.items = ids.map((id) => ({ id: nextId++, elem: String(id).toUpperCase(), src: src(id), label: label(id) }));
        topBoxes.push(box);
      });
      render();
      // In a row, wrapping at the table's edge (the open table's width: it may still be
      // sliding open).
      const room = Math.max(canvas.clientWidth, maxWidth() - HANDLE_W) - GAP;
      let x = GAP, y = GAP, rowH = 0;
      topBoxes.forEach((box) => {
        const el = topEl(box);
        const w = el?.offsetWidth ?? NEW_BOX.w, h = el?.offsetHeight ?? NEW_BOX.h;
        if (x > GAP && x + w > room) { x = GAP; y += rowH + 2 * GAP; rowH = 0; }
        box.x = x;
        box.y = y;
        x += w + 2 * GAP;
        rowH = Math.max(rowH, h);
      });
      render();
      record("load", { boxes: groups.map((ids) => ids.map((id) => String(id).toUpperCase())) });
    },
    isOpen: () => !isClosed(),
    /** { open, openings, openMs }: now, and in all since the page loaded. */
    openStats: () => ({ open: !isClosed(), openings, openMs: openMs + (openedAt == null ? 0 : performance.now() - openedAt) }),
    openWide: () => slideTo(maxWidth()),
    close: () => slideTo(HANDLE_W),
  };
})();
