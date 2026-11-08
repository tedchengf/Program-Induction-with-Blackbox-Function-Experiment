/**
 * Exp 2 session report: renders a saved session (see buildSession() in
 * exp2-runner.js) as tables and Workbench pictures. Used by the pilot end
 * screen and by exp2-viewer.html, so both show the same thing. Needs only the
 * session object and img/: no engine globals.
 *
 * Session (format "bbfl-exp2-session", version 1):
 *   practice  { machines, roleToElem, groups, machineRoles } | null
 *   blocks    [{ position, condition, machines, machineRoles, testOrder, roleToElem }]
 *   log       every logged entry: observation / probe trials, practice_sort, reflection.
 *             Trials carry sortTable, the Workbench right after that screen.
 *   workbench { final, events }
 *
 * Everything the participant could type (box names, the reflection) goes in as
 * text, never as HTML.
 */
const SessionReport = (() => {
  const SCALE = {
    1: { text: "Def. active", kind: "a2" },
    2: { text: "Prob. active", kind: "a1" },
    3: { text: "Prob. idle", kind: "r1" },
    4: { text: "Def. idle", kind: "r2" },
  };
  const CODE = { 1: 2, 2: 1, 3: -1, 4: -2 };
  const MODEL = { acc: { text: "accept", kind: "a2" }, rej: { text: "reject", kind: "r2" }, unk: { text: "unknown", kind: "n" } };
  const isBox = (n) => typeof n === "object" && n !== null;

  /** h("div", { class: "x", text: "y" }, child, ...) */
  function h(tag, props = {}, ...kids) {
    const el = document.createElement(tag);
    Object.entries(props).forEach(([k, v]) => {
      if (v == null || v === false) return;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v);
    });
    kids.flat(9).forEach((kid) => kid != null && kid !== false && el.append(kid instanceof Node ? kid : String(kid)));
    return el;
  }

  const machineLabel = (m) => String(m ?? "").replace(/^m/i, "M");
  const seconds = (ms) => (ms == null ? "—" : `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)} s`);
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const signed = (v) => (v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(2)}`);

  /**
   * How tokens are labelled. "role": the design's names (main: base + symbol,
   * A1 A2 B1 ...; practice: a-i). "shown": the element id the participant saw.
   */
  function lookFor(session, mode = "role") {
    const role = {};
    (session.blocks ?? []).forEach((b) => Object.entries(b.roleToElem ?? {}).forEach(([key, id]) => {
      const m = /^e(.+)#(\d+)$/.exec(key);
      if (m) role[String(id).toUpperCase()] = `${m[1]}${m[2]}`;
      else if (!(String(id).toUpperCase() in role)) role[String(id).toUpperCase()] = key.replace(/^e/, "");
    }));
    Object.entries(session.practice?.roleToElem ?? {}).forEach(([key, id]) => {
      role[String(id).toUpperCase()] = key.replace(/^p/, "").toLowerCase();
    });
    return {
      mode,
      role: (id) => role[String(id).toUpperCase()] ?? String(id),
      label: (id) => (mode === "role" ? role[String(id).toUpperCase()] ?? String(id) : String(id)),
      title: (id) => `${id} (shown) · ${role[String(id).toUpperCase()] ?? "?"} (design)`,
    };
  }

  /* ── Pieces ─────────────────────────────────────────────────────────────── */

  const pill = (text, kind = "n") => h("span", { class: `rpt-pill is-${kind}`, text });
  const mark = (ok) => (ok == null ? h("span", { class: "rpt-null", text: "—" })
    : h("span", { class: ok ? "rpt-yes" : "rpt-no", text: ok ? "✓" : "✗" }));

  function token(id, look) {
    return h("span", { class: "rpt-token", title: look.title(id) },
      h("img", { src: `img/elem_${id}.png`, alt: id, draggable: "false" }),
      h("span", { class: "rpt-token-label", text: look.label(id) }));
  }

  /** A Workbench box as the participant built it: elements in rows, boxes stacked. */
  function box(node, look, depth = 0) {
    const items = h("div", { class: "rpt-box-items" });
    let row = null;
    node.items.forEach((n) => {
      if (isBox(n)) { items.append(box(n, look, depth + 1)); row = null; return; }
      if (!row) { row = h("div", { class: "rpt-box-row" }); items.append(row); }
      row.append(token(n, look));
    });
    return h("div", { class: `rpt-box${node.items.length ? "" : " is-empty"}`, "data-depth": depth % 3 },
      node.name ? h("div", { class: "rpt-box-name", text: node.name }) : null, items);
  }

  /**
   * The Workbench as it was laid out: top-level boxes at their table
   * positions, the whole table scaled down to fit the width available.
   */
  function arrangement(snapshot, look, { empty = "Nothing on the Workbench." } = {}) {
    if (!snapshot?.length) return h("p", { class: "rpt-empty", text: empty });
    const placed = snapshot.every((b) => Number.isFinite(b.x) && Number.isFinite(b.y));
    if (!placed) return h("div", { class: "rpt-flow" }, snapshot.map((b) => box(b, look)));
    const pad = 12;
    const minX = Math.min(...snapshot.map((b) => b.x)), minY = Math.min(...snapshot.map((b) => b.y));
    const stage = h("div", { class: "rpt-stage" });
    snapshot.forEach((b) => {
      const el = box(b, look);
      el.style.left = `${b.x - minX + pad}px`;
      el.style.top = `${b.y - minY + pad}px`;
      stage.append(el);
    });
    const frame = h("div", { class: "rpt-frame" }, stage);
    // Size from what was drawn here (tokens may render a little differently).
    const fit = () => {
      if (!frame.isConnected) return;
      const kids = [...stage.children];
      const w = Math.max(...kids.map((k) => k.offsetLeft + k.offsetWidth)) + pad;
      const hgt = Math.max(...kids.map((k) => k.offsetTop + k.offsetHeight)) + pad;
      const s = Math.min(1, frame.clientWidth / w);
      stage.style.width = `${w}px`;
      stage.style.height = `${hgt}px`;
      stage.style.transform = `scale(${s})`;
      frame.style.height = `${Math.ceil(hgt * s)}px`;
    };
    new ResizeObserver(fit).observe(frame);
    return frame;
  }

  /** columns: [{ label, value(row) -> Node | string, num? }] */
  function table(columns, rows, { empty = "No rows." } = {}) {
    if (!rows.length) return h("p", { class: "rpt-empty", text: empty });
    return h("div", { class: "rpt-table-wrap" },
      h("table", { class: "rpt-table" },
        h("thead", {}, h("tr", {}, columns.map((c) => h("th", { class: c.num ? "is-num" : null, text: c.label })))),
        h("tbody", {}, rows.map((row) => h("tr", {}, columns.map((c) => {
          const v = c.value(row);
          return h("td", { class: c.num ? "is-num" : null }, v == null || v === "" ? h("span", { class: "rpt-null", text: "—" }) : v);
        }))))));
  }

  const chips = (items) => h("div", { class: "rpt-chips" },
    items.filter(Boolean).map(([label, value]) => h("div", { class: "rpt-chip" },
      h("span", { class: "rpt-chip-label", text: label }), h("span", { class: "rpt-chip-value" }, value))));

  const section = (title, ...body) => h("section", { class: "rpt-section" }, h("h3", { class: "rpt-h", text: title }), ...body);

  /* ── Machines, roles, history ───────────────────────────────────────────── */

  /** machine -> its design roles ("+A +B -C -D"), for a block or the practice. */
  function rolesOf(scope) {
    const aliases = Object.keys(scope?.machineRoles ?? {}).sort();
    return Object.fromEntries((scope?.machines ?? []).map((m, i) => [m, scope.machineRoles?.[aliases[i]] ?? ""]));
  }

  const blockOf = (session, entry) => (entry?._block?.phase === "practice" ? session.practice
    : session.blocks?.find((b) => b.position === entry?._block?.position) ?? session.blocks?.[0]);

  /** Every result shown up to and including entries[upTo] in that entry's phase. */
  function historyAt(entries, upTo) {
    const phase = entries[upTo]?._block?.phase;
    const rows = new Map();
    entries.slice(0, upTo + 1).filter((e) => e._block?.phase === phase).forEach((e, i, arr) => {
      const current = i === arr.length - 1;
      (e.specs ?? []).forEach((s) => {
        const m = s.machines?.[0], state = s.states?.[0], id = s.elems?.[0];
        if (!m || !state || !id) return;
        if (!rows.has(m)) rows.set(m, { a: [], r: [] });
        rows.get(m)[state].push({ id, current });
      });
    });
    return rows;
  }

  function history(session, entries, upTo, look) {
    const rows = historyAt(entries, upTo);
    if (!rows.size) return h("p", { class: "rpt-empty", text: "Nothing in the History yet." });
    const roles = rolesOf(blockOf(session, entries[upTo]));
    const cell = (items, state) => h("div", { class: `rpt-cell is-${state}` },
      items.map(({ id, current }) => {
        const t = token(id, look);
        if (current) t.classList.add("is-current");
        return t;
      }));
    return h("div", { class: "rpt-history" },
      h("div", {}), h("div", { class: "rpt-history-head is-a", text: "Active" }), h("div", { class: "rpt-history-head is-r", text: "Idle" }),
      [...rows].map(([m, { a, r }]) => [
        h("div", { class: "rpt-history-name" }, h("strong", { text: machineLabel(m) }), h("span", { text: roles[m] ?? "" })),
        cell(a, "a"), cell(r, "r"),
      ]));
  }

  /* ── Sections ───────────────────────────────────────────────────────────── */

  const probesOf = (session) => (session.log ?? []).filter((e) => e.trialType === "probe");
  const base = (e) => String(e._meta?.role ?? "").replace(/^e/, "");

  function overview(session) {
    const probes = probesOf(session);
    const correct = probes.filter((e) => e.predictionCorrect).length;
    const practice = session.log?.find((e) => e.trialType === "practice_sort");
    const block = session.blocks?.[0];
    return chips([
      ["Saved", new Date(session.savedAt).toLocaleString()],
      session.startedAt && ["Duration", `${Math.round((Date.parse(session.savedAt) - Date.parse(session.startedAt)) / 60000)} min`],
      block?.testOrder?.length && ["Test order", block.testOrder.join(" → ")],
      probes.length && ["Predictions correct", `${correct} / ${probes.length}`],
      practice && ["Practice score", `${practice.score} · ${practice.exactGroups}/${practice.groups.length} groups`],
      ["Workbench actions", String((session.workbench?.events ?? []).length)],
    ]);
  }

  function practiceSection(session, look) {
    const e = session.log?.find((x) => x.trialType === "practice_sort");
    if (!e) return null;
    const machines = session.practice?.machines ?? [];
    const beh = {};
    (session.log ?? []).filter((x) => x._block?.phase === "practice").forEach((x) => (x.specs ?? []).forEach((s) => {
      (beh[s.elems[0]] ??= {})[s.machines[0]] = s.states[0];
    }));
    const groups = h("div", { class: "rpt-groups" }, e.groups.map((g, i) => h("div", { class: "rpt-group" },
      h("div", { class: "rpt-group-pattern" }, machines.map((m) => {
        const st = beh[g[0]]?.[m];
        return pill(`${machineLabel(m)} ${st === "a" ? "active" : "idle"}`, st === "a" ? "a1" : "r1");
      })),
      box({ name: "", items: g }, look),
      e.found[i] ? h("span", { class: "rpt-yes rpt-small", text: "✓ found" }) : h("span", { class: "rpt-no rpt-small", text: "✗ not found" }))));
    const skipped = (e.tour ?? []).filter((s) => s.skipped).map((s) => s.step);
    return section("Practice sort",
      chips([
        ["Score (r)", String(e.score)],
        ["Exact groups", `${e.exactGroups} / ${e.groups.length}`],
        ["Sorting", seconds(e.durationMs)],
        ["Reveal", seconds(e.revealMs)],
        ["Tour", seconds((e.tour ?? []).reduce((t, s) => t + s.ms, 0))],
        ["Tour steps skipped", skipped.join(", ") || "none"],
      ]),
      h("div", { class: "rpt-two" },
        h("div", {}, h("p", { class: "rpt-sub", text: "The actual groups" }), groups),
        h("div", {}, h("p", { class: "rpt-sub", text: "Their boxes" }), arrangement(e.snapshot, look))));
  }

  function predictionSection(session, look) {
    const probes = probesOf(session);
    if (!probes.length) return null;
    const cells = new Map();
    probes.forEach((e) => {
      const key = `${e._meta?.testType}|${base(e)}`;
      if (!cells.has(key)) cells.set(key, { test: e._meta?.testType, base: base(e), model: e._meta?.model, local: e._meta?.modelLocalNeg, all: [], first: [] });
      const c = cells.get(key);
      const v = CODE[e.response];
      if (v == null) return;
      c.all.push(v);
      if (e._meta?.round === 1) c.first.push(v);
    });
    const order = ["near", "mid", "far"];
    const summaryRows = [...cells.values()].sort((a, b) => order.indexOf(a.test) - order.indexOf(b.test) || a.base.localeCompare(b.base));
    const modelPill = (v) => (v ? pill(MODEL[v]?.text ?? v, MODEL[v]?.kind) : null);
    return section("Predictions",
      h("p", { class: "rpt-note", text: "Responses coded +2 (definitely active) to −2 (definitely idle). Round 1 is the first "
        + "symbol of each base on a machine, before either base's outcome on that machine was shown." }),
      table([
        { label: "Test", value: (r) => r.test },
        { label: "Base", value: (r) => r.base },
        { label: "Model", value: (r) => modelPill(r.model) },
        { label: "Model, local rej.", value: (r) => modelPill(r.local) },
        { label: "n", value: (r) => String(r.all.length), num: true },
        { label: "Mean", value: (r) => signed(mean(r.all)), num: true },
        { label: "Round 1", value: (r) => signed(mean(r.first)), num: true },
      ], summaryRows),
      h("p", { class: "rpt-sub", text: "Every prediction, in the order asked" }),
      table([
        { label: "#", value: (e) => String(probes.indexOf(e) + 1), num: true },
        { label: "Machine", value: (e) => h("span", {}, h("strong", { text: machineLabel(e.machine) }), " ", h("span", { class: "rpt-dim", text: rolesOf(blockOf(session, e))[e.machine] ?? "" })) },
        { label: "Test", value: (e) => e._meta?.testType },
        { label: "Round", value: (e) => String(e._meta?.round ?? ""), num: true },
        { label: "Element", value: (e) => token(e.elem ?? e._meta?.elemId, look) },
        { label: "Response", value: (e) => (SCALE[e.response] ? pill(SCALE[e.response].text, SCALE[e.response].kind) : String(e.response ?? "")) },
        { label: "Model", value: (e) => modelPill(e._meta?.model) },
        { label: "Outcome shown", value: (e) => { const s = e.specs?.[0]?.states?.[0]; return s ? pill(s === "a" ? "active" : "idle", s === "a" ? "a1" : "r1") : null; } },
        { label: "Correct", value: (e) => mark(e.predictionCorrect) },
        { label: "RT", value: (e) => seconds(e.continueRT ?? e.firstScaleTime), num: true },
        { label: "Boxes", value: (e) => String(e.sortTable?.length ?? 0), num: true },
      ], probes));
  }

  function reflectionSection(session) {
    const r = session.log?.find((e) => e.trialType === "reflection");
    return r ? section("Reflection", h("blockquote", { class: "rpt-quote", text: r.text || "(left blank)" })) : null;
  }

  /** The end screen and the viewer's top: overview, practice, predictions, final Workbench. */
  function summary(session, look = lookFor(session)) {
    return h("div", { class: "rpt" },
      overview(session),
      practiceSection(session, look),
      predictionSection(session, look),
      section("Final Workbench", arrangement(session.workbench?.final, look)),
      reflectionSection(session));
  }

  /* ── For the viewer: one screen, and the Workbench action log ────────────── */

  function screenCard(session, entry, look) {
    if (!entry) return h("p", { class: "rpt-empty", text: "No screen." });
    const where = entry._block?.phase === "practice" ? "Practice" : `Block ${entry._block?.position ?? ""}`;
    if (entry.trialType === "practice_sort") {
      return h("div", { class: "rpt-screen" },
        h("p", { class: "rpt-eyebrow", text: `${where} · sorting task` }),
        h("p", {}, `Score ${entry.score} · ${entry.exactGroups}/${entry.groups.length} groups exact · ${seconds(entry.durationMs)}`));
    }
    const m = machineLabel(entry.machine);
    const roles = rolesOf(blockOf(session, entry))[entry.machine];
    const head = h("p", { class: "rpt-eyebrow", text: `${where} · ${entry.trialType === "probe" ? "prediction" : "observation"} · ${m}${roles ? `  (${roles})` : ""}` });
    if (entry.trialType === "probe") {
      const s = entry.specs?.[0]?.states?.[0];
      return h("div", { class: "rpt-screen" }, head,
        h("p", { class: "rpt-question" }, `Will ${m} activate with `, token(entry.elem ?? entry._meta?.elemId, look), "?"),
        chips([
          ["Response", SCALE[entry.response] ? pill(SCALE[entry.response].text, SCALE[entry.response].kind) : String(entry.response)],
          ["Outcome shown", s ? pill(s === "a" ? "active" : "idle", s === "a" ? "a1" : "r1") : "—"],
          ["Correct", mark(entry.predictionCorrect)],
          ["Model", entry._meta?.model ? pill(MODEL[entry._meta.model]?.text, MODEL[entry._meta.model]?.kind) : "—"],
          ["Test · round", `${entry._meta?.testType ?? "—"} · ${entry._meta?.round ?? "—"}`],
          ["RT", seconds(entry.continueRT ?? entry.firstScaleTime)],
        ]));
    }
    const by = (state) => (entry.specs ?? []).filter((sp) => sp.states?.[0] === state).map((sp) => sp.elems[0]);
    return h("div", { class: "rpt-screen" }, head,
      by("a").length ? h("p", { class: "rpt-line" }, pill("active", "a1"), by("a").map((id) => token(id, look))) : null,
      by("r").length ? h("p", { class: "rpt-line" }, pill("idle", "r1"), by("r").map((id) => token(id, look))) : null,
      chips([["Time on screen", seconds(entry.nextRT)], ["Hovers", String(entry.hoverLog?.length ?? 0)]]));
  }

  function eventsTable(events, look) {
    const t0 = events[0]?.t ?? 0;
    const detail = (e) => {
      const { t, phase, action, ...rest } = e;
      return Object.entries(rest).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`).join("  ·  ");
    };
    return table([
      { label: "Time", value: (e) => seconds(e.t - t0), num: true },
      { label: "Phase", value: (e) => e.phase ?? "" },
      { label: "Action", value: (e) => h("code", { text: e.action }) },
      { label: "Detail", value: (e) => h("span", { class: "rpt-dim rpt-detail", text: detail(e) }) },
    ], events, { empty: "No Workbench actions." });
  }

  return { h, lookFor, summary, arrangement, history, screenCard, eventsTable, table, chips, pill, machineLabel };
})();
