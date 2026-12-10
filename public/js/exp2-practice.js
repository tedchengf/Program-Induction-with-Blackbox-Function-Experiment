/**
 * Exp 2 practice sort: scoring, and the reveal of the actual groups.
 *
 * Scoring follows design/exp2b/training_design.py (keep the two in step):
 *   target     for each pair of elements, 0 if they had the same outcome on every
 *              machine that tested both, else 1. Graded distances don't work as a
 *              target: dragging in every (overlapping) history cell would beat a
 *              perfect sort.
 *   placement  how far apart the participant put two elements: 1 − shared box
 *              path / the longer path, over the closest pair of copies; 0 = same
 *              box, 1 = nothing in common or not placed.
 *   score      Pearson r between the two over all pairs. For the researcher only:
 *              merging two groups (.72) scores above one misplaced element (.60),
 *              so read it together with found (exact groups).
 *   found      per true group, whether some box at any depth holds exactly it.
 *
 * Snapshots are SortTable.snapshot(): boxes { name, items }, elements as ids.
 */
const PracticeSort = (() => {
  const isBox = (n) => typeof n === "object" && n !== null;

  /** { elemId: { machine: "a" | "r" } } from resolved observation trials. */
  function behaviour(trials) {
    const out = {};
    trials.forEach((t) => (t.specs ?? []).forEach((s) => {
      (out[String(s.elems[0]).toUpperCase()] ??= {})[s.machines[0]] = s.states[0];
    }));
    return out;
  }

  const patternKey = (b) => JSON.stringify(Object.entries(b).sort());

  /** The true groups: elements with the same outcome on every machine. */
  function groups(beh) {
    const by = new Map();
    Object.keys(beh).sort().forEach((id) => {
      const key = patternKey(beh[id]);
      by.set(key, [...(by.get(key) ?? []), id]);
    });
    return [...by.values()];
  }

  function targetPairs(beh) {
    const ids = Object.keys(beh).sort();
    const pairs = [];
    ids.forEach((x, i) => ids.slice(i + 1).forEach((y) => {
      const both = Object.keys(beh[x]).filter((m) => m in beh[y]);
      if (both.length) pairs.push([x, y, both.some((m) => beh[x][m] !== beh[y][m]) ? 1 : 0]);
    }));
    return pairs;
  }

  /** elemId -> every box path it sits at (a copy in two boxes has two paths). */
  function paths(snapshot) {
    const out = {};
    const walk = (items, path) => items.forEach((item, i) => {
      if (isBox(item)) walk(item.items, [...path, i]);
      else (out[item] ??= []).push(path);
    });
    snapshot.forEach((box, i) => walk(box.items, [i]));
    return out;
  }

  function placement(where, x, y) {
    if (!where[x] || !where[y]) return 1;
    const apart = (a, b) => {
      let shared = 0;
      while (shared < a.length && shared < b.length && a[shared] === b[shared]) shared++;
      return 1 - shared / Math.max(a.length, b.length);
    };
    return Math.min(...where[x].flatMap((a) => where[y].map((b) => apart(a, b))));
  }

  function pearson(xs, ys) {
    const n = xs.length;
    if (new Set(xs).size < 2 || new Set(ys).size < 2) return 0;
    const mx = xs.reduce((s, v) => s + v, 0) / n;
    const my = ys.reduce((s, v) => s + v, 0) / n;
    let sxy = 0, sxx = 0, syy = 0;
    xs.forEach((x, i) => {
      sxy += (x - mx) * (ys[i] - my);
      sxx += (x - mx) ** 2;
      syy += (ys[i] - my) ** 2;
    });
    return sxy / Math.sqrt(sxx * syy);
  }

  function score(snapshot, beh) {
    const where = paths(snapshot);
    const pairs = targetPairs(beh);
    return pearson(pairs.map(([x, y]) => placement(where, x, y)), pairs.map(([, , d]) => d));
  }

  /** Every box at any depth, as the set of elements it holds (nested ones included). */
  function boxSets(snapshot) {
    const out = [];
    const walk = (box) => {
      const held = new Set();
      box.items.forEach((item) => {
        if (isBox(item)) walk(item).forEach((id) => held.add(id));
        else held.add(item);
      });
      out.push(held);
      return held;
    };
    snapshot.forEach(walk);
    return out;
  }

  const sameSet = (a, b) => a.size === b.length && b.every((id) => a.has(id));

  /** Per true group: does some box hold exactly it? */
  function found(snapshot, trueGroups) {
    const held = boxSets(snapshot);
    return trueGroups.map((g) => held.some((s) => sameSet(s, g)));
  }

  /** Element ids placed anywhere on the table. */
  function placed(snapshot) {
    return new Set(Object.keys(paths(snapshot)));
  }

  /* ── The reveal ───────────────────────────────────────────────────────── */

  function token(id, { label, src }) {
    const el = document.createElement("div");
    el.className = "element-slot-row sort-token";
    el.dataset.elemId = id;
    const img = document.createElement("img");
    img.src = src(id);
    img.alt = id;
    img.draggable = false;
    const text = document.createElement("span");
    text.className = "element-slot-label";
    text.textContent = label(id);
    el.append(img, text);
    return el;
  }

  /** A group as a box, so the set highlight compares it with boxes and history cells. */
  function groupBox(g, i, look, className) {
    const box = document.createElement("div");
    box.className = `sort-box ${className}`;
    box.dataset.group = i;
    const items = document.createElement("div");
    items.className = "sort-box-items";
    const tokens = document.createElement("div");
    tokens.className = "sort-box-row";
    tokens.append(...g.map((id) => token(id, look)));
    items.append(tokens);
    box.append(items);
    return box;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  /**
   * One row per machine: the groups it activated with, side by side, and the
   * groups it left idle. Shows that on a machine two groups can act as one
   * larger group, and that which groups join up depends on the machine.
   */
  function combineRows(trueGroups, beh, machines, machineLabel, look) {
    const rows = el("div", "reveal-combine");
    machines.forEach((m) => {
      const row = el("div", "combine-row");
      row.append(el("span", "combine-machine", machineLabel(m)));
      ["a", "r"].forEach((state) => {
        const side = el("div", `combine-side is-${state}`);
        side.append(el("span", "combine-label", state === "a" ? "active" : "idle"));
        trueGroups.forEach((g, i) => {
          if (beh[g[0]][m] !== state) return;
          if (side.querySelector(".reveal-chip")) side.append(el("span", "combine-plus", "+"));
          side.append(groupBox(g, i, look, "reveal-chip"));
        });
        row.append(side);
      });
      rows.append(row);
    });
    return rows;
  }

  /** True if on this machine some outcome is shared by two or more groups. */
  const machineJoins = (trueGroups, beh, m) => ["a", "r"].some((state) =>
    trueGroups.filter((g) => beh[g[0]][m] === state).length > 1);
  const everyMachineJoins = (trueGroups, beh, machines) => machines.every((m) => machineJoins(trueGroups, beh, m));
  /** False for a flat practice (Exp 2c): then the reveal leaves out how groups combine. */
  const anyMachineJoins = (trueGroups, beh, machines) => machines.some((m) => machineJoins(trueGroups, beh, m));

  /**
   * The true groups, as boxes above the participant's own. Each says what its
   * elements did on each machine, and whether one of the participant's boxes
   * holds exactly that group. Below them, how each machine combines the groups
   * (left out when no machine combines any). A machine that never tested a group
   * is left off that group's card.
   * Group boxes are .sort-box[data-group], so the set highlight compares them
   * with the participant's boxes and the history.
   */
  function showReveal(host, { trueGroups, beh, machines, machineLabel, label, src, foundFlags }) {
    const look = { label, src };
    const row = el("div", "reveal-groups");
    trueGroups.forEach((g, i) => {
      const card = el("div", "reveal-card");
      const pattern = el("div", "reveal-pattern");
      machines.forEach((m) => {
        const state = beh[g[0]][m];
        if (!state) return;
        pattern.append(el("span", `reveal-state is-${state}`, `${machineLabel(m)} ${state === "a" ? "active" : "idle"}`));
      });
      card.append(pattern, groupBox(g, i, look, "reveal-group"));
      if (foundFlags[i]) card.append(el("p", "reveal-found", "✓ You found this group"));
      row.append(card);
    });
    const combine = [];
    if (anyMachineJoins(trueGroups, beh, machines)) {
      const note = el("p", "reveal-note");
      note.innerHTML = everyMachineJoins(trueGroups, beh, machines)
        ? "On each machine, two different groups behaved as <strong>one larger group</strong>, "
          + "and which groups joined up depended on the machine."
        : "A machine can treat two different groups as <strong>one larger group</strong>, "
          + "while another machine tells them apart.";
      combine.push(el("p", "reveal-head reveal-head--combine", "How the machines combine them"),
        combineRows(trueGroups, beh, machines, machineLabel, look), note);
    }
    host.replaceChildren(
      el("p", "reveal-head", "The groups the team found"),
      row,
      ...combine,
      el("p", "reveal-mine", "Your boxes"),
    );
    host.hidden = false;
    host.closest("#sort-table")?.classList.add("is-revealing");
  }

  function hideReveal(host) {
    host.replaceChildren();
    host.hidden = true;
    host.closest("#sort-table")?.classList.remove("is-revealing");
  }

  return { behaviour, groups, targetPairs, score, found, placed, showReveal, hideReveal, anyMachineJoins };
})();
