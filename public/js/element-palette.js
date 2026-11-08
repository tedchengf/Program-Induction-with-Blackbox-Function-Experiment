/**
 * Element palette: a searchable banner of elements, sorted by name.
 *
 * It knows nothing about machines, trials or the workbench, so any screen can
 * mount one. The page decides what goes in and what a pick means:
 *
 *   const palette = ElementPalette.create(hostEl, {
 *     title: "Elements so far",
 *     onPick: (item) => {},            // an element was clicked, or Enter on a single match
 *     onSearch: (query, matches) => {} // a search was finished (Enter or leaving the box)
 *   });
 *   palette.add({ id, label, src });   // ids it already has are ignored
 *   palette.items();                   // everything added, in display order
 *   palette.setQuery("j3");            // same as typing in the search box
 *   palette.clear();                   // remove everything
 *
 * Sorted by name rather than by first appearance, on purpose: appearance order
 * follows the design, so neighbours in the banner would hint at which elements
 * belong together. Family letters are random per subject, so name order doesn't.
 *
 * Items are .element-slot-row[data-elem-id] rows with an img and a label, like
 * the ledger's, so the engine's hover highlight covers them. Styles are in
 * css/element-palette.css.
 */
const ElementPalette = (() => {
  const byName = (a, b) => a.label.localeCompare(b.label, undefined, { numeric: true });

  function itemEl(item) {
    const el = document.createElement("div");
    el.className = "element-slot-row palette-item";
    el.dataset.elemId = String(item.id).toUpperCase();
    const img = document.createElement("img");
    img.src = item.src;
    img.alt = item.label;
    img.draggable = false;
    const label = document.createElement("span");
    label.className = "element-slot-label";
    label.textContent = item.label;
    el.append(img, label);
    return el;
  }

  function create(host, { title = "Elements", onPick = null, onSearch = null } = {}) {
    const items = [];
    const els = new Map();  // item -> its element

    const root = document.createElement("div");
    root.className = "element-palette";
    const head = document.createElement("div");
    head.className = "palette-head";
    const titleEl = document.createElement("span");
    titleEl.className = "palette-title";
    const search = document.createElement("input");
    search.className = "palette-search";
    search.type = "search";
    search.placeholder = "Search by name";
    search.autocomplete = "off";
    search.spellcheck = false;
    search.setAttribute("aria-label", `Search ${title}`);
    const list = document.createElement("div");
    list.className = "palette-items";
    const empty = document.createElement("p");
    empty.className = "palette-empty";
    empty.hidden = true;
    head.append(titleEl, search);
    root.append(head, list, empty);
    host.append(root);

    const query = () => search.value.trim().toLowerCase();
    const matches = () => items.filter((it) => it.label.toLowerCase().includes(query()));

    function refresh() {
      const shown = new Set(matches());
      els.forEach((el, item) => { el.hidden = !shown.has(item); });
      titleEl.textContent = `${title} (${items.length})`;
      empty.hidden = shown.size > 0 || !items.length;
      empty.textContent = `Nothing called "${search.value.trim()}" so far.`;
    }

    function add(item) {
      if (items.some((it) => it.id === item.id)) return;
      items.push(item);
      items.sort(byName);
      const el = itemEl(item);
      els.set(item, el);
      list.insertBefore(el, els.get(items[items.indexOf(item) + 1]) ?? null);
      refresh();
    }

    search.addEventListener("input", refresh);
    search.addEventListener("change", () => onSearch?.(search.value.trim(), matches()));
    search.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      const found = matches();
      if (found.length === 1) onPick?.(found[0]);
    });
    list.addEventListener("click", (e) => {
      const el = e.target.closest(".palette-item");
      const item = el && [...els].find(([, value]) => value === el)?.[0];
      if (item) onPick?.(item);
    });

    refresh();
    return {
      add,
      items: () => [...items],
      /** Empty it and the search box, e.g. between a practice and the real task. */
      clear() {
        items.length = 0;
        els.forEach((el) => el.remove());
        els.clear();
        search.value = "";
        refresh();
      },
      setQuery(text) {
        search.value = text;
        refresh();
      },
    };
  }

  return { create };
})();
