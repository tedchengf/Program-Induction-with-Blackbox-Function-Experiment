"""The balance calculations of Exp 2c's two blocks as a workbook with live formulas
(user, 2026-12-17: "present me a spread sheet and show me the calculations").

Writes design/exp2c/exp2c-balance.xlsx:
  Summary          the two rules, and the result for each design
  Block 1          the machines as built, then every calculation step by step
  Block 2          same layout
  Block 2 without M6, M7   a version that wasn't built, same layout
  All pairs        Block 2: how often any two elements behaved the same

The machine tables come from plan_check.py; everything else in the sheets is a formula on
them, so changing a 1 or 0 there updates the rest. Each formula is written with the value
this script works out on its own, so the file also reads right where nothing recalculates.

Run:  python3 design/exp2c/build_spreadsheet.py      (needs: pip install xlsxwriter)
"""
from pathlib import Path

import xlsxwriter
from xlsxwriter.utility import xl_col_to_name as col

import plan_check as pc
from build_session import BONUS_MIN_CORRECT

OUT = Path(__file__).resolve().parent / "exp2c-balance.xlsx"

BLOCK1 = {
    "sheet": "Block 1", "plan": pc.HIERARCHY, "tree": "[[A, B], C]",
    "types": [("A", "AB"), ("B", "CDE"), ("C", "FG"), ("other", "HIJ"), ("other", "KL")],
    "asked_types": ["B"], "shown_types": ["A", "C"],
    "teaches": {"M1": "types A and B go together; C is different", "M2": "types A, B and C go together", "M3": "types A and B differ",
                "M4": "K L seen before the test machine rejects them", "M5": "types A and B differ (the reverse of M3)"},
}
BLOCK2 = {
    "sheet": "Block 2", "plan": pc.HIERARCHY2, "tree": "[[A, B], [C], [D, E]]",
    "types": [("A", "AB"), ("B", "CD"), ("C", "E"), ("D", "FG"), ("E", "HI"), ("other", "MN"), ("part 1", "KL")],
    "asked_types": ["B", "C", "D"], "shown_types": ["A", "E"],
    "teaches": {"M1": "types A and B go together, D and E go together; the two pairs differ", "M2": "types A and B differ",
                "M3": "all five types go together", "M4": "types D and E differ", "M5": "types A and B differ (the reverse of M2)",
                "M6": "type C differs from A", "M7": "type C differs from E", "M8": "types D and E differ (the reverse of M4)"},
}
# Not built: without the two machines that set C against one side. It shows why they're there.
NO_C = {
    **BLOCK2, "sheet": "Block 2 without M6, M7",
    "plan": {**pc.HIERARCHY2, "training": [(m, seq) for m, seq in pc.HIERARCHY2["training"] if m not in ("M6", "M7")]},
}

FAVORS, EVEN, AGAINST, NEVER = "Works in our favor", "Even", "Leans against us", "Never tested together"
FIRST = 3                 # first element column (D)
RIGHT = "$B$3"            # on every design sheet: 1 if the right answer is active, 0 if idle
NOT = "–"                 # a machine that didn't test both, or a share of nothing


def verdict(share, for_us=True):
    """What a share says. `for_us`: a high share would give the right answer away (the share
    of the right answer itself, or of behaving like an element that has it on the test
    machine). Being like one of the test machine's other elements works the other way round."""
    if share is None:
        return NEVER
    lean = (share - 0.5) * (1 if for_us else -1)
    return FAVORS if lean > 1e-9 else AGAINST if lean < -1e-9 else EVEN


class Book:
    def __init__(self, path):
        self.wb = xlsxwriter.Workbook(str(path))
        base = {"font_name": "Arial", "font_size": 10, "valign": "vcenter"}
        f = lambda **k: self.wb.add_format({**base, **k})  # noqa: E731
        line = {"border": 1, "border_color": "#D5DAE1"}
        self.f = {
            "text": f(), "wrap": f(text_wrap=True, valign="top"), "title": f(bold=True, font_size=15), "h2": f(bold=True, font_size=12),
            "note": f(font_color="#5B6472"), "head": f(bold=True, bg_color="#E9EDF3", align="center", text_wrap=True, **line),
            "headl": f(bold=True, bg_color="#E9EDF3", text_wrap=True, **line), "cell": f(align="center", **line), "celll": f(**line),
            "celllw": f(text_wrap=True, **line), "input": f(align="center", font_color="#0000FF", **line), "pct": f(align="center", num_format="0%", **line),
            "b": f(bold=True, align="center", **line), "bl": f(bold=True, **line),
            "active": self.wb.add_format({"bg_color": "#FFD9BF"}), "idle": self.wb.add_format({"bg_color": "#C9ECFB"}),
            "bad": self.wb.add_format({"bg_color": "#F9C9C9", "font_color": "#8A1414"}), "good": self.wb.add_format({"bg_color": "#D8F0DC", "font_color": "#14532D"}),
            "none": self.wb.add_format(), "even": self.wb.add_format({"bg_color": "#EEF1F5"}), "same": self.wb.add_format({"font_color": "#14532D"}), "diff": self.wb.add_format({"font_color": "#8A1414"}),
        }

    def mark(self, ws, rng):
        for text, style in ((FAVORS, "bad"), (AGAINST, "good"), (EVEN, "even"), (NEVER, "good")):
            ws.conditional_format(rng, {"type": "cell", "criteria": "==", "value": f'"{text}"', "format": self.f[style]})


def verdict_formula(share, for_us="TRUE"):
    return (f'=IF({share}="{NOT}","{NEVER}",IF({share}=0.5,"{EVEN}",IF(({share}>0.5)=({for_us}),"{FAVORS}","{AGAINST}")))')


def design_sheet(book, d):
    """One design: the machines, then the calculations. Returns where the summary finds things."""
    f, plan = book.f, d["plan"]
    ws = book.wb.add_worksheet(d["sheet"])
    ws.hide_gridlines(2)
    els = "".join(t for _, t in d["types"])
    test, seq, asked, _ = plan["tests"][0]
    right = pc.tree_active(plan)
    rows = {name: dict(r) for name, r in plan["training"]} | {test: dict(seq)}
    train = [name for name, _ in plan["training"]]
    ncol = FIRST + max(len(els), len(train) + 5)
    ws.set_column(0, 0, 13); ws.set_column(1, 1, 13); ws.set_column(2, 2, 56); ws.set_column(FIRST, ncol, 9.5)
    ws.write(0, 0, f"{d['sheet']}: {d['tree']}", f["title"])
    ws.write(1, 0, f"The test machine ({test}) shows {', '.join(b for b, a in seq if a)} active and {', '.join(b for b, a in seq if not a)} idle, "
             f"then asks about {', '.join(asked)}. The right answer, from the tree, is {'active' if right else 'idle'}.", f["note"])
    ws.write(2, 0, "Right answer", f["bl"]); ws.write(2, 1, int(right), f["input"]); ws.write(2, 2, "1 = active, 0 = idle", f["note"])

    ws.write(4, 0, "1. What each machine does", f["h2"])
    ws.write(5, 0, "1 = active, 0 = idle, blank = not tested. Blue cells can be changed; everything below is calculated from them.", f["note"])
    r = 6
    ws.merge_range(r, 0, r, 2, "Type", f["headl"])
    c = FIRST
    for name, t in d["types"]:
        label = {"other": "Other", "part 1": "From part 1"}.get(name, f"Type {name}")
        if len(t) > 1:
            ws.merge_range(r, c, r, c + len(t) - 1, label, f["head"])
        else:
            ws.write(r, c, label, f["head"])
        c += len(t)
    r += 1
    for i, h in enumerate(("Machine", "Role", "What it teaches")):
        ws.write(r, i, h, f["headl"])
    where = {}
    for i, e in enumerate(els):
        ws.write(r, FIRST + i, e, f["head"]); where[e] = FIRST + i
    top = r + 1
    line = {}
    for name in [*train, test]:
        r += 1
        line[name] = r
        ws.write(r, 0, name, f["bl"])
        ws.write(r, 1, "training" if name != test else "test", f["celll"])
        ws.write(r, 2, d["teaches"].get(name, f"asks about {' '.join(asked)}"), f["celll"])
        for e in els:
            v = rows[name].get(e)
            ws.write(r, where[e], "" if v is None else int(v), f["input"]) if v is not None else ws.write_blank(r, where[e], None, f["input"])
    grid = f"{col(FIRST)}{top + 1}:{col(FIRST + len(els) - 1)}{r + 1}"
    ws.conditional_format(grid, {"type": "blanks", "format": f["none"], "stop_if_true": True})
    ws.conditional_format(grid, {"type": "cell", "criteria": "==", "value": 1, "format": f["active"]})
    ws.conditional_format(grid, {"type": "cell", "criteria": "==", "value": 0, "format": f["idle"]})
    cell = lambda m, e: f"{col(where[e])}{line[m] + 1}"  # noqa: E731
    colrange = lambda e: f"{col(where[e])}${line[train[0]] + 1}:{col(where[e])}${line[train[-1]] + 1}"  # noqa: E731

    # 2. history of each asked element
    r += 2
    ws.write(r, 0, "2. How often did each asked element give the right answer before the test machine?", f["h2"])
    ws.write(r + 1, 0, "Above 50% would let someone get it right just by answering what the element usually did.", f["note"])
    r += 2
    for i, h in enumerate(("Asked", "Type", "Verdict", "Machines that tested it", "Times active", "Share active", "Share with the right answer")):
        ws.write(r, i, h, f["headl" if i < 3 else "head"])
    ws.set_row(r, 40)
    first, shares = r + 1, []
    for e in asked:
        r += 1
        past = [rows[m][e] for m in train if e in rows[m]]
        active = sum(past) / len(past)
        share = active if right else 1 - active
        shares.append(share)
        x = r + 1
        ws.write(r, 0, e, f["bl"]); ws.write(r, 1, next(n for n, t in d["types"] if e in t), f["celll"])
        ws.write_formula(r, 3, f"=COUNT({colrange(e)})", f["cell"], len(past))
        ws.write_formula(r, 4, f"=SUM({colrange(e)})", f["cell"], sum(past))
        ws.write_formula(r, 5, f"=E{x}/D{x}", f["pct"], active)
        ws.write_formula(r, 6, f"=IF({RIGHT}=1,F{x},1-F{x})", f["pct"], share)
        ws.write_formula(r, 2, verdict_formula(f"G{x}"), f["celll"], verdict(share))
    book.mark(ws, f"C{first + 1}:C{r + 1}")
    history = f"G{first + 1}:G{r + 1}", max(shares)

    def pairs(r, title, note, heads, items, compare, formula):
        """One row per pair: same or different on every training machine, then the share."""
        ws.write(r, 0, title, f["h2"]); ws.write(r + 1, 0, note, f["note"])
        r += 2
        for i, h in enumerate((*heads, "Verdict", *train, "Tested both", "Same", "Share same")):
            ws.write(r, i, h, f["headl" if i < 3 else "head"])
        ws.set_row(r, 28)
        first, n, best = r + 1, len(train), 0
        a, b = col(FIRST), col(FIRST + n - 1)
        for left, other, state, for_us, formula_for_us in items:
            r += 1
            x = r + 1
            ws.write(r, 0, left, f["bl"]); ws.write(r, 1, f"{other} ({'active' if state else 'idle'})", f["celll"])
            cmp = [compare(m, left, other) for m in train]
            for i, m in enumerate(train):
                ws.write_formula(r, FIRST + i, formula(m, left, other), f["cell"], cmp[i])
            both, same = sum(v != NOT for v in cmp), cmp.count("same")
            share = same / both if both else None
            B, S, P = (col(FIRST + n + k) for k in range(3))
            ws.write_formula(r, FIRST + n, f'=COUNTIF({a}{x}:{b}{x},"same")+COUNTIF({a}{x}:{b}{x},"different")', f["cell"], both)
            ws.write_formula(r, FIRST + n + 1, f'=COUNTIF({a}{x}:{b}{x},"same")', f["cell"], same)
            ws.write_formula(r, FIRST + n + 2, f'=IF({B}{x}=0,"{NOT}",{S}{x}/{B}{x})', f["pct"], NOT if share is None else share)
            ws.write_formula(r, 2, verdict_formula(f"{P}{x}", formula_for_us), f["celll"], verdict(share, for_us))
            if for_us and share is not None:
                best = max(best, share)
        book.mark(ws, f"C{first + 1}:C{r + 1}")
        rng = f"{a}{first + 1}:{b}{r + 1}"
        ws.conditional_format(rng, {"type": "cell", "criteria": "==", "value": '"same"', "format": f["same"]})
        ws.conditional_format(rng, {"type": "cell", "criteria": "==", "value": '"different"', "format": f["diff"]})
        n_tree = sum(item[3] for item in items)  # the tree's elements come first
        return r, (f"{P}{first + 1}:{P}{first + n_tree}", best)

    def cmp_el(m, x, y):
        return NOT if x not in rows[m] or y not in rows[m] else "same" if rows[m][x] == rows[m][y] else "different"

    items = [(e, b, a, a == right, f"${col(where[b])}${line[test] + 1}={RIGHT}") for b, a in sorted(seq, key=lambda t: t[1] != right) for e in asked]
    r, element = pairs(r + 2, "3. Did each asked element behave like the elements the test machine shows?",
                       "One object against the target. Above 50% the same as one that has the right answer would let someone answer from that element alone. The others work the other way round.",
                       ("Asked", "Shown"), items, cmp_el,
                       lambda m, x, y: f'=IF(OR({cell(m, x)}="",{cell(m, y)}=""),"{NOT}",IF({cell(m, x)}={cell(m, y)},"same","different"))')

    members = {n: t for n, t in d["types"] if len(n) == 1}

    def of_type(m, n):
        v = {rows[m][e] for e in members[n] if e in rows[m]}
        return None if not v else max(v)

    def cmp_type(m, x, y):
        a, b = of_type(m, x[-1]), of_type(m, y[-1])
        return NOT if a is None or b is None else "same" if a == b else "different"

    def span(m, n):
        return f"{cell(m, members[n][0])}:{cell(m, members[n][-1])}"

    r, types = pairs(r + 2, "4. The same, one type against another",
                     "For someone who already knows the types: any element of a type stands for all of it.",
                     ("Asked", "Shown"), [(f"Type {x}", f"Type {y}", right, True, "TRUE") for y in d["shown_types"] for x in d["asked_types"]], cmp_type,
                     lambda m, x, y: f'=IF(OR(COUNT({span(m, x[-1])})=0,COUNT({span(m, y[-1])})=0),"{NOT}",IF(MAX({span(m, x[-1])})=MAX({span(m, y[-1])}),"same","different"))')
    ws.freeze_panes(3, 0)
    ws.set_landscape(); ws.fit_to_pages(1, 0)
    return {"d": d, "machines": (f"A{top + 1}:A{line[test] + 1}", len(rows)), "elements": (f"{col(FIRST)}{top}:{col(FIRST + len(els) - 1)}{top}", len(els)),
            "results": (grid, sum(map(len, rows.values()))), "questions": len(asked), "right": right, "history": history, "element": element, "types": types}


def summary_sheet(book, ws, found):
    f = book.f
    ws.hide_gridlines(2)
    ws.set_column(0, 0, 30); ws.set_column(1, 5, 11); ws.set_column(6, 8, 19); ws.set_column(9, 9, 24)
    ws.write(0, 0, "Exp 2c: can the predictions be answered without the hierarchy?", f["title"])
    ws.write(1, 0, "Every number is calculated in the other sheets.", f["note"])
    heads = ["Design", "Machines", "Elements", "Results shown", "Questions", "Right answer", "Highest share with the right answer, asked elements",
             "Highest share same as a shown element that has the right answer", "Highest share same, type against type", "Either rule above 50%?"]
    for i, h in enumerate(heads):
        ws.write(3, i, h, f["headl" if not i else "head"])
    ws.set_row(3, 56)
    state = lambda s: "active" if s["right"] else "idle"  # noqa: E731
    for k, s in enumerate(found):
        r, x, q = 4 + k, 5 + k, f"'{s['d']['sheet']}'!"
        ws.write(r, 0, s["label"], f["celllw"]); ws.set_row(r, 30)
        ws.write_formula(r, 1, f"=COUNTA({q}{s['machines'][0]})", f["cell"], s["machines"][1])
        ws.write_formula(r, 2, f"=COUNTA({q}{s['elements'][0]})", f["cell"], s["elements"][1])
        ws.write_formula(r, 3, f"=COUNT({q}{s['results'][0]})", f["cell"], s["results"][1])
        ws.write_formula(r, 4, f"=COUNT({q}{s['history'][0]})", f["cell"], s["questions"])
        ws.write_formula(r, 5, f'=IF({q}{RIGHT}=1,"active","idle")', f["cell"], state(s))
        for c, key in ((6, "history"), (7, "element"), (8, "types")):
            ws.write_formula(r, c, f"=MAX({q}{s[key][0]})", f["pct"], s[key][1])
        worst = max(s[k2][1] for k2 in ("history", "element", "types"))
        only_types = max(s["history"][1], s["element"][1]) <= 0.5 < s["types"][1]
        ws.write_formula(r, 9, f'=IF(MAX(G{x}:H{x})>0.5,"Yes",IF(I{x}>0.5,"Only between types","No"))', f["cell"],
                         "Only between types" if only_types else "Yes" if worst > 0.5 else "No")
    last = 4 + len(found)
    ws.conditional_format(f"G5:I{last}", {"type": "cell", "criteria": ">", "value": 0.5, "format": f["bad"]})
    ws.conditional_format(f"J5:J{last}", {"type": "cell", "criteria": "==", "value": '"No"', "format": f["good"]})
    ws.conditional_format(f"J5:J{last}", {"type": "cell", "criteria": "!=", "value": '"No"', "format": f["bad"]})

    # One answer to every question, over the two blocks in the session.
    r = last + 1
    ws.write(r, 0, "The same answer to every question, both blocks", f["h2"])
    for i, h in enumerate(("Answer", "Correct", "Needed", "Bonus?")):
        ws.write(r + 1, i, h, f["headl" if not i else "head"])
    used = [(5 + k, s) for k, s in enumerate(found) if s["built"]]
    for k, answer in enumerate(("active", "idle")):
        y = r + 2 + k
        n = sum(s["questions"] for _, s in used if state(s) == answer)
        ws.write(y, 0, f"Always {answer}", f["celll"])
        ws.write_formula(y, 1, "=" + "+".join(f'IF(F{x}="{answer}",E{x},0)' for x, _ in used), f["cell"], n)
        ws.write(y, 2, BONUS_MIN_CORRECT, f["input"])
        ws.write_formula(y, 3, f'=IF(B{y + 1}>=C{y + 1},"Yes","No")', f["cell"], "Yes" if n >= BONUS_MIN_CORRECT else "No")
    notes = [
        ("The two rules", None),
        ("Its own history", "An asked element must not have given the right answer on more than half of the machines that tested it."),
        ("One shown element", "An asked element must not have behaved like a shown element that has the right answer on more than half of the machines that tested both."),
        ("Below 50% is fine", "It leans against us. The rules only forbid numbers that work in our favor."),
        ("Why block 2 has nine machines", None),
        ("Fitting the tree", "Every machine must fit the tree. A machine that shows E (type C, on its own) with elements from both sides of it splits the top group, so E can only be set against one side at a time."),
        ("M6 and M7", "On M3, E behaves like A and H. M6 sets it against type A, M7 against type E: 50% each. The sheet \"Block 2 without M6, M7\" shows 100% without them."),
        ("M1", "It teaches the middle groups (types A with B, D with E) and sets type B against H and type D against A. With M3, that makes type B like type A, and type D like type E, twice."),
        ("M2, M5, M4, M8", "So two machines must tell types A and B apart, and two types D and E. Each can show nothing else of the tree without splitting it."),
        ("K and L", "The same elements as in block 1, where they are one type. The test machine accepts them; known from block 1, they need no machine of their own here (the model needs them known to answer)."),
    ]
    r += 4
    for head, text in notes:
        if text is None:
            r += 1
            ws.write(r, 0, head, f["h2"])
        else:
            ws.write(r, 0, head, f["wrap"])
            ws.merge_range(r, 1, r, 9, text, f["wrap"])
            ws.set_row(r, 30 if len(text) > 140 else 16)
        r += 1
    ws.set_landscape(); ws.fit_to_pages(1, 0)


def all_pairs_sheet(book, d):
    f, plan = book.f, d["plan"]
    ws = book.wb.add_worksheet("All pairs")
    ws.hide_gridlines(2)
    els = "".join(t for _, t in d["types"])
    ws.set_column(0, 0, 10); ws.set_column(1, len(els), 8)
    ws.write(0, 0, "Block 2: how often did any two elements behave the same?", f["title"])
    ws.write(1, 0, "Of the training machines that tested both. A dash: never tested together. The asked elements are C, E and F; the shown elements with the right answer (idle) are A and H. K and L come from block 1.", f["note"])
    q, n0, n1 = "'Block 2'!", 9, 8 + len(plan["training"])
    rows = [dict(r) for _, r in plan["training"]]
    ws.write(3, 0, "", f["head"])
    for i, x in enumerate(els):
        ws.write(3, i + 1, x, f["head"]); ws.write(4 + i, 0, x, f["head"])
        for j, y in enumerate(els):
            if i == j:
                ws.write(4 + i, j + 1, "", f["cell"]); continue
            a, b = (f"{q}${col(FIRST + k)}${n0}:${col(FIRST + k)}${n1}" for k in (i, j))
            both = [(w[x], w[y]) for w in rows if x in w and y in w]
            share = sum(p == s for p, s in both) / len(both) if both else NOT
            count = f"SUMPRODUCT(ISNUMBER({a})*ISNUMBER({b}))"
            ws.write_formula(4 + i, j + 1, f'=IF({count}=0,"{NOT}",SUMPRODUCT(ISNUMBER({a})*ISNUMBER({b})*({a}={b}))/{count})', f["pct"], share)
    rng = f"B5:{col(len(els))}{4 + len(els)}"
    ws.conditional_format(rng, {"type": "3_color_scale", "min_type": "num", "mid_type": "num", "max_type": "num", "min_value": 0, "mid_value": 0.5,
                                "max_value": 1, "min_color": "#9CCBEA", "mid_color": "#F4F6F8", "max_color": "#F3B48B"})


if __name__ == "__main__":
    book = Book(OUT)
    first = book.wb.add_worksheet("Summary")
    found = []
    for d, label, built in ((BLOCK1, "Block 1", True), (BLOCK2, "Block 2", True), (NO_C, "Block 2 without M6 and M7 (not built)", False)):
        found.append({**design_sheet(book, d), "label": label, "built": built})
    all_pairs_sheet(book, BLOCK2)
    summary_sheet(book, first, found)
    first.activate()
    book.wb.close()
    print("wrote", OUT.name)
    for s in found:
        print(f"  {s['label']}: {s['machines'][1]} machines, {s['elements'][1]} elements, {s['results'][1]} results; "
              f"right answer {'active' if s['right'] else 'idle'}; own history {s['history'][1]:.0%}, like a shown element {s['element'][1]:.0%}, type against type {s['types'][1]:.0%}")
