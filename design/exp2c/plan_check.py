"""Exp 2c plan: a streamlined hierarchy block and an overlap ("and") block in one
session, after a flat practice. This script encodes the plan and checks it with
the join/refine learner (design/exp2b/jr_sim.py). build_session.py builds the configs.

Decisions (2026-12-09, from the design interview):
  - One element per base (no two elements from one symbol family), so groups can
    only be learned from behaviour, never from looks.
  - Hierarchy block (user's (AB)C tree, 2026-12-10): A = a1 a2 and B = b join
    first into AB, then AB and C = c1 c2 join into ABC; X = x1 x2 is outside and
    gives the test machine its idle results. One test (user, 2026-12-10: "if the
    shortcut is just filling the types, then a middle test is enough"): mid shows a1
    and c1 active (they meet only at ABC) and asks b. The tree says active; filling
    in only the small types (A, C) says unknown. The asked element must not share a
    small group with a shown one, or the small group answers it. So A and C need two
    elements each; B can be one. Near (a1 b shown, c2 asked) and far are dropped.
  - Overlap block (user's design, 2026-12-09/10): groups ABCDE and CDEFG sharing
    CDE. Each is the active side of a training machine whose idle side is three
    fillers of its own (U V W, X Y Z). The test machine shows A and G active and C
    and E idle and asks about D; only the overlap CDE holds C and E without A or G,
    so D should be idle. In the model this depends on the clash rule (MODELS): jr_sim
    gives D unknown, local idle results give D active, "larger gives way" gives D idle.
  - One result per screen (user, 2026-12-10: "one observation/prediction/attention
    check at a time ... serialize everything"), in a MIXED order (user, 2026-12-10:
    not machine by machine, not active then idle). Each block's "order" lists the
    screens as runs, the way Exp 1 mixes them (blocks-config-4obj.json): runs of 1-4
    screens, every training machine comes back, active and idle mixed within each
    machine, the test machine shows up once mid-block and its last run ends the block,
    right before the question. check_order() enforces this. The orders were picked
    from a search over such orders (attention checks, below, included).
    The model is run three ways (READINGS): "History", where the learner takes in each
    machine's whole row, as the History shows it, machines in the order they first
    appear; "one at a time", where it updates after every screen in the block's order
    and never looks back; and the same tidied once after the last training screen
    (jr_sim's coarsen). The hierarchy block gives the same answers in all three (in
    the History reading, machine 1 must come before machine 2). With the mixed order,
    the overlap block also gives D idle one at a time under the reference rule, though
    not every design group forms that way.
  - Controls (user, 2026-12-09): only what is asked about must be balanced.
    Every machine that is asked about shows as many active as idle results;
    every element that is asked about has been active as often as idle before
    it is asked, or leans against the prediction.
  - Each test machine is asked about right after its own results, and the question
    is the block's last trial. Block order is fixed: hierarchy, then overlap (user,
    2026-12-10). Attention checks (outcome and pair) are placed in build_session.py.
  - Practice: flat (two machines over separate elements, four groups), then a third
    machine for prediction practice that shows one element of two groups and asks
    about their partners (the groups answer it).
  - Symbol families: 7 (hierarchy) + 13 (overlap) = all 20, so the two blocks
    share no family. The practice's 8 elements reuse families with symbols no
    block uses. Machines: 3 + 4 + 3 = 10 of the 12 images.

Run:  python3 design/exp2c/plan_check.py
"""
import itertools
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "exp2b"))
from jr_sim import Lattice, Learner  # noqa: E402

CODE = {"ACC": "acc", "REJ": "rej", "?": "unk"}


def O(results):
    """One machine's results: "a- e- g+" means a idle, e idle, g active. The order
    on screen is the block's "order" (R), not this."""
    return [(r[:-1], r[-1] == "+") for r in results.split()]


def R(text):
    """A block's screens as runs: "t1: g+ a- | t3: y+ b-" means two screens of t1
    (g active, a idle), then two of t3."""
    runs = []
    for part in text.split("|"):
        machine, results = part.split(":")
        runs.append((machine.strip(), O(results)))
    return runs


def screen_list(order):
    """[(machine, element, active), ...], one per screen."""
    return [(m, b, a) for m, run in order for b, a in run]


# Each block: elements (one letter each), the structure's groups, training machines,
# test machines (name, shown, asked, truth), and how to print element names.
#
# The (AB)C tree (user, 2026-12-10):          everything
#                                              /        \
#                                           ABC          X = x1 x2
#                                          /    \
#                                        AB      C = c1 c2
#                                       /  \
#                               A = a1 a2    B = b
# Mid shows a1 and c1 active: two elements from two groups that meet only at ABC.
# Three ways to answer (strategies(), below):
#   hierarchy           b active   (the smallest group holding a1 and c1 is ABC)
#   small groups only   b unknown  (a1 stands for A, c1 for C; b is in neither)
#   exclusion           b active   (b isn't on the idle side; same answer as the tree)
# Training: one machine per split (AB|C, A|b, ABC|X). In the History reading AB
# must exist before b is split from A (t1 before t2): split first, the side opposite b
# grows to "everything but b", which leaves a stray a1 a2 c1 c2 and b becomes unknown.
# b is 1 active / 2 idle before mid asks it (leaning against "active", the user's rule).
HIERARCHY = {
    "title": "Hierarchy block",
    "elements": "abeghxy",
    "groups": ["ab", "abe", "gh", "abegh", "xy"],
    "training": [("t1", O("a- e- b- g+ h+")),          # C active, AB idle
                 ("t2", O("a- b- e+")),                # b active, A idle
                 ("t3", O("a- g- b- h- e- x+ y+"))],   # X active, ABC idle
    "tests": [("mid", O("a+ x- g+ y-"), "e", "abegh")],  # a1 c1 active (meet at ABC), asks b
    # On screen (a1 a2 b c1 c2 x1 x2 = a b e g h x y): t1: c1+ a1- | t3: x2+ a2- |
    # t2: a1- b+ | t1: a2- | t2: a2- | t3: a1- | mid: x1- | t3: b- | t1: c2+ b- |
    # t3: x1+ c1- c2- | mid: a1+ x2- c1+
    "order": R("t1: g+ a- | t3: y+ b- | t2: a- e+ | t1: b- | t2: b- | t3: a- | mid: x- | t3: e- "
               "| t1: h+ e- | t3: x+ g- h- | mid: a+ y- g+"),
    "names": dict(zip("abeghxy", ["a1", "a2", "b", "c1", "c2", "x1", "x2"])),
    "halves": ["ab", "abe", "gh", "abegh", "xy"],
    "strategies": True,
    "sameOneAtATime": True,   # the one-at-a-time reading must give the same answers
}

# Two overlapping groups, ABCDE and CDEFG, sharing CDE (user, 2026-12-09). Each is
# the active side of a training machine whose idle side is three irrelevant fillers
# of its own (U V W for machine 1, X Y Z for machine 2; 2 each also works, 1 doesn't).
# A and B are never tested on machine 2, nor F and G on machine 1, so no machine
# separates AB, CDE and FG as cells: CDE exists only as the overlap of the two groups.
# (With the other group's part on the idle side, AB / CDE / FG show up directly as
# three cells, a flat or tree structure; with fillers shared by both machines, machine
# 2's group swells to ABCDEFG.)
# The test machine shows A and G active and C and E idle and asks about D. The only
# learned group holding C and E but neither A nor G is the overlap CDE, so D should
# be idle. D is active on both training machines (2/0), which leans against that
# (user: if it can't be balanced, make it work against us). Truth: the overlap stays
# idle; the active side is meant to form a new group (fit = "idle").
OVERLAP = {
    "title": "Overlap block",
    "elements": "ABCDEFGUVWXYZ",
    "groups": ["ABCDE", "CDEFG", "CDE", "UVW", "XYZ"],
    "training": [("M1", O("U- V- W- A+ B+ C+ D+ E+")),
                 ("M2", O("X- Y- Z- C+ D+ E+ F+ G+"))],
    "tests": [("overlap", O("A+ C- G+ E-"), "D", "ABFGUVWXYZ")],
    "order": R("M1: W- E+ V- | M2: C+ E+ | M1: B+ U- D+ | M2: D+ | M1: C+ | M2: F+ Z- | overlap: A+ "
               "| M2: Y- G+ X- | M1: A+ | overlap: C- E- G+"),
    "names": {c: c for c in "ABCDEFGUVWXYZ"},
    "halves": ["ABCDE", "CDEFG", "CDE"],
    "fit": "idle",
}

# Practice: two flat machines to watch (four groups: ab cd ef gh), then a third that
# shows a and g and asks about their partners b and h, which the groups answer. The
# watched screens are mixed too; the first two (one machine, active then idle) carry
# Exp 1's first tooltips.
PRACTICE = {"machines": [("PM1", O("a+ c- b+ d-")), ("PM2", O("e+ g- f+ h-"))],
            "order": R("PM1: a+ c- | PM2: g- e+ f+ | PM1: d- b+ | PM2: h-"),
            "predict": ("PM3", O("a+ g-"), {"b": True, "h": False})}


def screens(seq):
    """A machine's screens: one result each."""
    return [[r] for r in seq]


def flat(seq):
    return list(seq)


class LargerGivesWay(Learner):
    """The user's clash rule, made symmetric: when a machine's active and idle groups
    overlap, the LARGER group gives way (loses the overlap, including elements this
    machine never showed), and the smaller group keeps them. Each side still loses
    elements shown on the other side. jr_sim instead cuts never-shown elements out of
    both groups. With C, E active and A, G idle the idle group (everything) is larger,
    so it gives way and the active group CDE keeps D; with A, G active and C, E idle
    it is the other way round."""

    def observe_many(self, m, items):
        e = self.ev.setdefault(m, {"acc": set(), "rej": set()})
        for base, accepted in items:
            (e["acc"] if accepted else e["rej"]).add(base)
        while True:
            changed = False
            for mm, ee in self.ev.items():
                tp, tm = self.bounds(mm)
                X = tp & tm
                if not X:
                    continue
                Xp, Xm = X & ee["acc"], X & ee["rej"]
                Xq = X - Xp - Xm
                if len(tp) > len(tm):
                    c = self.L.refine(tp, Xm | Xq) | self.L.refine(tm, Xp)
                elif len(tm) > len(tp):
                    c = self.L.refine(tp, Xm) | self.L.refine(tm, Xp | Xq)
                else:
                    c = self.L.refine(tp, Xm | Xq) | self.L.refine(tm, Xp | Xq)
                if c:
                    changed = True
                    break
            if not changed:
                return


MODELS = [("generalized", Learner, "generalized"), ("local", Learner, "local"),
          ("larger gives way", LargerGivesWay, "generalized")]
REFERENCE = "larger gives way"   # the prediction an unbalanced asked element must work against

# How the learner takes in the results, which come one per screen in a mixed order.
# "History": each machine's whole row together, as the History shows it, machines in
# the order they first appear (the reading the design is checked against). "one at a
# time": it updates after every screen, in the block's order, and never looks back;
# "tidied" also coarsens once after the last training screen.
READINGS = ("History", "one at a time", "one at a time, tidied")


def training_order(block):
    """Training machines in the order they first appear on screen."""
    names = [n for n, _ in block["training"]]
    if "order" not in block:
        return names
    return list(dict.fromkeys(m for m, _ in block["order"] if m in names))


def learner_after_training(block, neg, cls=Learner):
    """History reading: each training machine's whole row, in order of appearance."""
    L = cls(block["elements"], neg)
    rows = dict(block["training"])
    for name in training_order(block):
        L.observe_many(name, flat(rows[name]))
    return L


def predictions(block, order, neg, cls=Learner):
    """History reading: the questions after training, each test machine's row first."""
    L = learner_after_training(block, neg, cls)
    out = {}
    for name, seq, asked, _ in order:
        L.observe_many(name, flat(seq))
        out[name] = {p: CODE[L.predict(name, p)] for p in asked}
    return out


def one_at_a_time(block, neg, cls=Learner, tidied=False):
    """Every screen in the block's order, one result at a time; the questions at the
    end. Returns the predictions and the groups held after the last training screen."""
    L = cls(block["elements"], neg)
    train = {n for n, _ in block["training"]}
    scr = screen_list(block["order"])
    last = max(i for i, (m, _, _) in enumerate(scr) if m in train)
    groups = None
    for i, (m, b, a) in enumerate(scr):
        L.observe_many(m, [(b, a)])
        if i == last:
            if tidied:
                L.coarsen()
            groups = set(L.L.T)
    out = {name: {p: CODE[L.predict(name, p)] for p in asked} for name, _, asked, _ in block["tests"]}
    return out, groups


def check_order(block):
    """The block's screens: exactly the machines' results, mixed the way Exp 1 mixes
    them (see the module docstring)."""
    order = block["order"]
    train = [n for n, _ in block["training"]]
    tests = [n for n, *_ in block["tests"]]
    assert len(tests) == 1, "one test machine per block (its last run ends the block)"
    defined = {n: sorted(s) for n, s in block["training"]} | {n: sorted(s) for n, s, *_ in block["tests"]}
    shown = {}
    for m, run in order:
        shown.setdefault(m, []).extend(run)
    assert {m: sorted(s) for m, s in shown.items()} == defined, "the order doesn't show exactly the machines' results"
    assert all(a[0] != b[0] for a, b in zip(order, order[1:])), "two runs of one machine in a row"
    assert all(1 <= len(run) <= 4 for _, run in order), "runs are 1-4 screens"
    runs = {m: sum(mm == m for mm, _ in order) for m in shown}
    assert all(runs[m] >= 2 for m in train), "every training machine comes back"
    assert order[-1][0] == tests[0] and runs[tests[0]] == 2, "the test machine: once mid-block, then the last run"
    assert order[0][0] in train and len(order[0][1]) >= 2, "the block opens with 2+ screens of a training machine"
    for m, seq in shown.items():
        s = [a for _, a in seq]
        if any(s) and not all(s):
            assert s != sorted(s) and s != sorted(s, reverse=True), f"{m}: active and idle results aren't mixed"
    print("  order: " + " | ".join(f"{m}: " + " ".join(f"{block['names'][b]}{'+' if a else '-'}" for b, a in run)
                                   for m, run in order))
    print(f"  {sum(map(len, (r for _, r in order)))} screens in {len(order)} runs; every training machine comes "
          "back; active and idle mixed on every machine; the test machine once mid-block, then last")


def fits(lattice, active, idle, mode="both"):
    """mode "both": the smallest groups holding each side don't overlap.
    mode "active": only the active side must stay clear of the idle elements (the
    idle side may become a new group, as in the overlap test)."""
    if not active or not idle:
        return True
    if mode == "active":
        return not (lattice.close(active) & set(idle))
    if mode == "idle":
        return not (lattice.close(idle) & set(active))
    return not (lattice.close(active) & lattice.close(idle))


def strategies(block):
    """Three ways to answer a test question from the design's groups:
    hierarchy: the smallest group holding the shown active elements (and idle ones);
    small groups only: each shown element stands for the smallest group of 2+ holding it;
    exclusion: everything not covered by the idle side is active."""
    lat = Lattice(block["elements"], block["groups"])
    multi = sorted((g for g in block["groups"] if len(g) > 1), key=len)
    own = lambda x: set(next((g for g in multi if x in g), x))  # noqa: E731
    out = {}
    for name, seq, asked, _ in block["tests"]:
        act = {b for b, a in flat(seq) if a}
        idl = {b for b, a in flat(seq) if not a}
        sa, si = set().union(*map(own, act)), set().union(*map(own, idl))
        for e in asked:
            out[(name, e)] = {
                "hierarchy": "acc" if e in lat.close(act) else "rej" if e in lat.close(idl) else "unk",
                "small groups only": "acc" if e in sa else "rej" if e in si else "unk",
                "exclusion": "rej" if e in si else "acc",
            }
    return out


def check(block):
    nm = block["names"]
    names = lambda s: " ".join(nm[c] for c in s)  # noqa: E731
    lat = Lattice(block["elements"], block["groups"])
    print(f"== {block['title']}")
    check_order(block)
    learner = learner_after_training(block, "generalized")
    learned = sorted(("".join(sorted(t)) for t in learner.L.T if 1 < len(t) < len(block["elements"])), key=len)
    wanted = {"".join(sorted(g)) for g in block["groups"]}
    print("  groups learned in training:", " | ".join(names(t) for t in learned if t in wanted))
    stray = [t for t in learned if t not in wanted]
    print("  stray groups (not in the design):", " | ".join(names(t) for t in stray) or "none")
    missing = [g for g in wanted if g not in learned]
    assert not missing, f"training doesn't teach {missing}"

    if block.get("strategies"):
        st = strategies(block)
        for (name, e), d in st.items():
            print(f"  {name} asks {nm[e]}: " + "   ".join(f"{k} {v}" for k, v in d.items()))
        # The test must tell the tree from filling in only the small groups. With mid
        # alone it can't tell the tree from exclusion (a plain lean toward "active").
        assert all(d["hierarchy"] != d["small groups only"] for d in st.values()), \
            "the test can't tell the tree from filling in only the small groups"
        same = [k for k in ("exclusion",) if all(d["hierarchy"] == d[k] for d in st.values())]
        print("  the test tells the tree from filling in only the small groups"
              + (f"; it can't tell it from {', '.join(same)}" if same else ""))

    mode = block.get("fit", "both")
    for label, cls, neg in MODELS:
        seen = {repr(sorted(predictions(block, order, neg, cls).items()))
                for order in itertools.permutations(block["tests"])}
        assert len(seen) == 1, f"{label}: predictions depend on test order"
        p = predictions(block, block["tests"], neg, cls)
        print(f"  model ({label:14}): " + "   ".join(
            f"{n}: " + ", ".join(f"{nm[e]} {v}" for e, v in d.items()) for n, d in p.items()))
    # One result per screen: the same screens taken in one at a time, in the block's order.
    wanted_all = {frozenset(g) for g in block["groups"]}
    for reading in READINGS[1:]:
        for label, cls, neg in MODELS:
            p, held = one_at_a_time(block, neg, cls, tidied=reading.endswith("tidied"))
            ref = predictions(block, block["tests"], neg, cls)
            groups_ok = wanted_all <= held
            print(f"  {reading:21} ({label:16}): " + "   ".join(
                f"{n}: " + ", ".join(f"{nm[e]} {v}" for e, v in d.items()) for n, d in p.items())
                + ("" if p == ref else "   <- differs from the History reading")
                + ("" if groups_ok else "   (the design's groups don't all form)"))
            if block.get("sameOneAtATime"):
                assert p == ref, f"{reading}, {label}: the order of results changes the answer"

    print("  test machines (shown, truth, outcomes revealed after the questions):")
    final = {}
    for name, seq in block["training"]:
        final[name] = {"a": {b for b, a in flat(seq) if a}, "r": {b for b, a in flat(seq) if not a}}
    for name, seq, asked, truth in block["tests"]:
        seq = flat(seq)
        rest = set(block["elements"]) - set(truth)
        assert all(a == (b in truth) for b, a in seq), f"{name}: screens contradict its truth"
        assert fits(lat, set(truth), rest, mode), f"{name}: truth cuts across the structure"
        assert mode != "active" or lat.close(truth) == set(truth), f"{name}: truth's active side isn't a learned group"
        assert mode != "idle" or lat.close(rest) == rest, f"{name}: truth's idle side isn't a learned group"
        outcomes = {e: e in truth for e in asked}
        final[name] = {"a": {b for b, a in seq if a} | {e for e, v in outcomes.items() if v},
                       "r": {b for b, a in seq if not a} | {e for e, v in outcomes.items() if not v}}
        print(f"    {name}: {names(''.join(b for b, a in seq if a))} active, "
              f"{names(''.join(b for b, a in seq if not a))} idle; truth {names(truth)}; "
              + ", ".join(f"{nm[e]} {'active' if v else 'idle'}" for e, v in outcomes.items()))
    bad = [n for n, s in final.items() if not fits(lat, s["a"], s["r"], mode)]
    assert not bad, f"machines that cut across the structure once outcomes are shown: {bad}"
    print("  every machine, outcomes included, fits the structure"
          + {"active": " (active side; the test's idle side is meant to form a new group)",
             "idle": " (idle side; the test's active side is meant to form a new group)"}.get(mode, ""))

    # Controls
    # The 50% rule is for machines that are asked about; training balance is reported.
    for name, seq, _, _ in block["tests"]:
        a = sum(x for _, x in flat(seq))
        assert 2 * a == len(flat(seq)), f"{name}: {a} active of {len(flat(seq))}"
    print("  every test machine's screens: half active, half idle")
    print("  training machines, active/idle:", "  ".join(
        f"{n} {sum(x for _, x in flat(sq))}/{sum(not x for _, x in flat(sq))}" for n, sq in block["training"]))
    history = {e: [0, 0] for e in block["elements"]}
    for _, seq in block["training"]:
        for b, a in flat(seq):
            history[b][0 if a else 1] += 1
    for name, seq, asked, _ in block["tests"]:
        shown = {b for b, _ in flat(seq)}
        assert not shown & set(asked), f"{name} shows an element it asks about"
    asked_all = {e for _, _, asked, _ in block["tests"] for e in asked}
    ref_cls, ref_neg = next((c, n) for label, c, n in MODELS if label == REFERENCE)
    ref = predictions(block, block["tests"], ref_neg, ref_cls)
    for name, _, asked, _ in block["tests"]:
        for e in asked:
            a, r = history[e]
            assert a + r > 0, f"{nm[e]} never seen before it's asked"
            if a != r:  # allowed only if the history leans against the prediction
                assert (a > r and ref[name][e] == "rej") or (r > a and ref[name][e] == "acc"), \
                    f"{nm[e]} history {a}/{r} leans toward the prediction ({ref[name][e]})"
                print(f"  {nm[e]}: history {a} active / {r} idle leans against the prediction ({ref[name][e]}), as intended")
    print("  every asked element: balanced, or leaning against the prediction; never shown on a test machine")
    for _, seq, _, _ in block["tests"]:
        for b, a in flat(seq):
            history[b][0 if a else 1] += 1
    print("  all screens, per element:", "  ".join(f"{nm[e]} {a}/{r}" for e, (a, r) in history.items()))
    print("  all screens, per group:  ", "  ".join(
        f"{names(g)}: {sum(history[e][0] for e in g)}/{sum(history[e][1] for e in g)}" for g in block["halves"]))
    out_tally = {e: [0, 0] for e in asked_all}
    for _, _, asked, truth in block["tests"]:
        for e in asked:
            out_tally[e][0 if e in truth else 1] += 1
    print("  revealed outcomes, per asked element:", "  ".join(f"{nm[e]} {a} active/{r} idle" for e, (a, r) in out_tally.items()))
    print(f"  size: {len(block['elements'])} elements, {len(block['training']) + len(block['tests'])} machines, "
          f"{sum(len(a) for _, _, a, _ in block['tests'])} questions\n")


def check_practice():
    print("== Practice (flat)")
    order = PRACTICE["order"]
    shown = {}
    for m, run in order:
        shown.setdefault(m, []).extend(run)
    assert {m: sorted(s) for m, s in shown.items()} == {m: sorted(s) for m, s in PRACTICE["machines"]}, \
        "the practice order doesn't show exactly the machines' results"
    assert all(a[0] != b[0] for a, b in zip(order, order[1:])) and len(order) > len(PRACTICE["machines"]), \
        "the practice machines take turns"
    first = order[0][1]
    assert len(first) >= 2 and first[0][1] and not first[1][1], "Exp 1's first tooltips: an active result, then an idle one"
    print("  order: " + " | ".join(f"{m}: " + " ".join(f"{b}{'+' if a else '-'}" for b, a in run) for m, run in order))
    sets = [{b for b, _ in seq} for _, seq in PRACTICE["machines"]]
    assert not sets[0] & sets[1], "practice machines must test separate elements (otherwise they cross or nest)"
    groups = []
    for name, seq in PRACTICE["machines"]:
        assert 2 * sum(a for _, a in seq) == len(seq)
        groups += [{b for b, a in seq if a}, {b for b, a in seq if not a}]
        print(f"  {name}: " + " ".join(f"{b}{'+' if a else '-'}" for b, a in seq))
    print("  four groups (ab cd ef gh); each History cell is exactly one group")
    name, seq, asked = PRACTICE["predict"]
    shown = dict(seq)
    for e, truth in asked.items():
        g = next(g for g in groups if e in g)
        partner = [b for b in g if b in shown]
        assert partner and shown[partner[0]] == truth, f"{name}: {e}'s group doesn't answer it"
    print(f"  {name} (prediction practice): " + " ".join(f"{b}{'+' if a else '-'}" for b, a in seq)
          + "; asks " + ", ".join(f"{e} ({'active' if v else 'idle'}, like its partner)" for e, v in asked.items()) + "\n")


if __name__ == "__main__":
    check(HIERARCHY)
    check(OVERLAP)
    check_practice()
    machines = len(PRACTICE["machines"]) + 1 + sum(len(b["training"]) + len(b["tests"]) for b in (HIERARCHY, OVERLAP))
    families = len(HIERARCHY["elements"]) + len(OVERLAP["elements"])
    assert families <= 20, f"the blocks need {families} symbol families; there are 20"
    print(f"machines in the session: {machines} of 12; symbol families: {len(HIERARCHY['elements'])} (hierarchy) + "
          f"{len(OVERLAP['elements'])} (overlap) = {families} of 20, none in both blocks; "
          "the practice reuses families with other symbols")
