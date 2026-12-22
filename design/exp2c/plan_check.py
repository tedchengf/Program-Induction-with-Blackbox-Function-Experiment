"""Exp 2c plan: one hierarchy block, after a flat practice (user, 2026-12-22: "we are
entirely doing away with part 2 ... Everything is on part 1"). HIERARCHY2, below, was the
second block; it is kept as a record only, out of the session and unchecked. This script encodes the
plan and checks it with the join/refine learner (design/exp2b/jr_sim.py).
build_session.py builds the config, build_spreadsheet.py a workbook with the balance
calculations as formulas. The conjunctive (overlapping types) design that was once block 2
is saved in design/exp2-conjunctive (2026-12-17).

Decisions (user, 2026-12-17, after testing the first version; commit 59ca316):
  - The test machine rejects elements that no tree machine shows. Before, the machine
    that taught "A-E are one type" (rejects A-E, accepts X Y) was the exact opposite of
    the test machine (accepts A and E, rejects X Y), so flipping it gave the right
    answer without any hierarchy.
  - Pairwise co-occurrence can't answer the critical questions: the asked element has
    behaved like each accepted element on at most 50% of the machines that tested both
    (it was 67% for A and 50% for E), and was never tested together with a rejected one.
    This took one extra machine (M5, the reverse of M3). How A and E go together is
    the hierarchy, and is meant to help.
  - Three predictions, all of them core questions: the type in the middle has three
    elements (C D E) and all three are asked. Two right of three earns a bonus. Their
    outcomes are held back until the last one is answered, then shown one by one, so no
    outcome can change a later answer.
  - User, 2026-12-22: "add some more prediction trials, which round up to a total of 10
    predictions": M6.C M6.E M6.D M6.B M2.J M1.J M4.A (test mode's names). On top of the
    three core questions: B on M6 (easy: A's type), J on M2 (easy: H and I's type, seen
    alike on M4) and two controls, J on M1 and A on M4, whose elements no type of the
    machine holds. Answers by accepts(): a machine accepts one group of the tree, made of
    whole types, and is idle with everything else, as the test machine's truth always was.
    In real sessions M6's four come first in a random order, then the other three in a
    random order (build_session: shuffleGroup); test mode keeps the user's order.
  - User, 2026-12-22, later: "after M6.B and M1.K, I also need M6.G", bonus 8 of 11. G on
    M6 is easy (F's type, and F is shown active). No screen shows M1.K, so "M1.K" was read
    as M1.J (kept); the total of 11 fits that reading. G joins M6's questions: test mode
    asks C E D B G, real sessions shuffle M6's five, then the other three.
  - User, 2026-12-22, after block 2 went: "I'd like to add M1.K M1.H". Both controls on M1
    (it accepts A-E): idle, like J there. Ten questions; the others now come in the order
    M2.J M1.J M4.A M1.K M1.H in test mode, shuffled in real sessions.
  - User, 2026-12-22: "all control trials will always come after the actual 6 trials that
    have a correct answer": M6's five (random order), then M2.J, then the four controls
    (random order). Test mode: C E D B G, M2.J, M1.J M4.A M1.K M1.H.

The tree (letters run A-L, left to right, so every type is a run of letters; test mode
shows these same letters):

          everything
         /     |     \
    ABCDEFG   HIJ    K L
      /   \
  ABCDE    FG
   /  \
  AB  CDE

  M1  accepts A B C D E   rejects F G              ABCDE is one type, FG another
  M2  accepts H I         rejects A B C D E F G    ABCDEFG is one type
  M3  accepts A B         rejects C D E            AB and CDE are different types
  M4  accepts K L         rejects H I J            the elements M6 rejects, seen before
  M5  accepts C D E       rejects A B              the extra machine for co-occurrence
  M6  accepts A F         rejects K L              asks C, D, E

  Why M4: without it M6 would reject elements never seen before, and "accept what is
  familiar, reject what is new" would answer. J: with only H and I on its idle side, M4
  would say "everything but H I", as M2 does, and the learner (jr_sim's own rule) would
  put K L in one type with A-G.

  All three questions have the same answer, active: A and F only meet in ABCDEFG.
  Filling in the small types (A stands for AB, F for FG) says nothing about C D E. What
  three active answers can't rule out (check_shortcuts prints it): calling everything
  active that isn't like a rejected element, and reversing M2. Until 2026-12-17 a
  control (an element outside the tree) and an easy idle question separated those.

Kept from before:
  - One element per symbol family, so types can only be learned from behaviour.
  - Active and idle results come in a mixed order, machines take turns, and the test
    machine shows up once mid-block and again right before the questions.
Screens (user, 2026-12-17): one screen shows a whole History cell (everything a machine
accepts, or everything it rejects), so the elements of a type are introduced together.
The cells of different machines are interleaved: "order" lists them, M1+ being M1's
active cell. check_order() enforces the order's rules. It was picked from the list of all
orders that pass them (attention checks, in build_session.py, included). Machines are
numbered in the order they first appear.
  - The model is run three ways (READINGS): "History", where the learner takes in each
    machine's whole row, as the History shows it, machines in the order they first
    appear; "one at a time", where it updates after every screen (a cell) in the block's order
    and never looks back; and the same tidied once after the last training screen
    (jr_sim's coarsen).
  - The machine asked about shows as many active as idle results; every asked element
    has been active as often as idle before, or leans against the prediction.
  - Every machine, revealed outcomes included, fits the tree (fits()). On M6 only the
    active side is one type.
  - Practice: flat (two machines over separate elements, four groups), then a third
    machine for prediction practice that shows one element of two groups and asks
    about their partners (the groups answer it).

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


def screen_list(block):
    """The block's screens, one cell each: [(machine, [(element, active), ...]), ...].
    "M1+" in block["order"] is M1's active cell, "M1-" its idle cell. The engine lists
    a screen's elements by the letters shown."""
    rows = dict(block["training"]) | {name: seq for name, seq, *_ in block.get("tests", [])}
    return [(c[:-1], [(b, a) for b, a in rows[c[:-1]] if a == (c[-1] == "+")]) for c in block["order"].split()]


def results(block):
    """Every result in the order shown: [(machine, element, active), ...]."""
    return [(m, b, a) for m, cell in screen_list(block) for b, a in cell]


# The block: elements (one letter each), the tree's groups, training machines, the test
# machine (name, shown, asked, its active elements), and what each question is for.
HIERARCHY = {
    "title": "Hierarchy block",
    "elements": "ABCDEFGHIJKL",
    "groups": ["AB", "CDE", "FG", "ABCDE", "ABCDEFG", "HI", "HIJ", "KL"],
    "training": [("M1", O("A+ B+ C+ D+ E+ F- G-")),
                 ("M2", O("H+ I+ A- B- C- D- E- F- G-")),
                 ("M3", O("A+ B+ C- D- E-")),
                 ("M4", O("K+ L+ H- I- J-")),
                 ("M5", O("C+ D+ E+ A- B-"))],
    # Asked in the user's order (2026-12-22): C E D, then B, then G.
    "tests": [("M6", O("A+ F+ K- L-"), "CEDBG", "ABCDEFG")],
    "kinds": {"C": "critical", "D": "critical", "E": "critical", "B": "easy", "G": "easy"},
    # Questions on training machines, after the test machine's (user, 2026-12-22): (machine,
    # element, kind). The answers come from accepts(): J active on M2 (H I J are one type),
    # J, K and H idle on M1 (it accepts A-E), A idle on M4 (it accepts K L).
    "more": [("M2", "J", "easy"), ("M1", "J", "control"), ("M4", "A", "control"),
             ("M1", "K", "control"), ("M1", "H", "control")],
    # C D E are last seen idle, so the latest result can't favour the tree's answer, and
    # K L are introduced (M4+) before M6 rejects them. The attention checks (build_session
    # CHECKS) need this order too: each compares two elements at a moment when every machine
    # has shown both or neither. D/G only works between M1- and M3- or M5+, J/K only between
    # M4- and M6-.
    "order": "M1+ M2- M3+ M4+ M1- M4- M5+ M3- M6- M2+ M5- M6+",
    "names": {c: c for c in "ABCDEFGHIJKL"},
    # Each base type gets neighbouring letters in a session (user, 2026-12-17); where in the
    # alphabet is random, so the letters don't say which types combine.
    "base_types": ["AB", "CDE", "FG", "HIJ", "KL"],
    "fit": "active",
}
QUESTION_KINDS = ("critical", "control", "easy")


def tree_active(block):
    """Is the tree's answer active (the test machine accepts its elements) or idle?"""
    return block.get("answer", "active") == "active"


def accepts(block, machine):
    """What a machine accepts: the smallest group of the tree holding the whole types of its
    active elements; it is idle with everything else. The test machine's truth follows this
    rule (check() asserts it), and the questions on training machines ("more") take their
    answers from it."""
    rows = dict(block["training"]) | {n: s for n, s, *_ in block["tests"]}
    active = {b for b, a in rows[machine] if a}
    whole = set().union(*(set(t) for t in block["base_types"] if set(t) & active))
    return set(Lattice(block["elements"], block["groups"]).close(whole))


# Block 2 (user, 2026-12-17): the same principle with another tree. First [[A, B], [C, D]];
# now (user, later the same day) [[A, B], [C], [D, E]]: "we add one more element in". Type C
# is one element on its own, under the top group only. A = AB, B = CD, C = E, D = FG, E = HI.
# The test machine shows one element of A and one of E and asks about B, C and D, one element
# each. (For the first tree the user wrote "present A and D and ask about C and D"; D is on
# screen, so its other element would be answered by its own type. Read as B and C.)
# C is the point of the new tree: only the top group links it to A and E. B and D could
# also be answered from the middle groups AB and DE.
# The elements are named A, B, C... again, as in block 1 (user, 2026-12-17: "we can use the ABC
# again for testing purposes"), and test mode shows these names. Apart from K and L (below),
# they are different elements: the engine draws each block's own, and participants never see
# a letter in both parts except on K and L.
#
# The right answer is idle (user, 2026-12-17): block 1 ends by showing that everything asked
# was active, and with active here too, carrying that over would win block 2. Now neither
# "always active" nor "always idle" gets more than half of the six questions.
#
#   M1  accepts F G H I      rejects A B C D     types A and B go together, D and E too
#   M2  accepts A B          rejects C D         types A and B differ (with M5)
#   M3  accepts A ... I      rejects M N         all five types go together
#   M4  accepts H I          rejects F G         types D and E differ (with M8)
#   M5  accepts C D          rejects A B
#   M6  accepts E            rejects A B         C isn't like A (for the rule on A)
#   M7  accepts E            rejects H I         C isn't like E (for the rule on H)
#   M8  accepts F G          rejects H I
#   M9  accepts K L          rejects A H         asks C, E, F
#
# K and L are part 1's K and L, the same elements (user, 2026-12-17: "We can share elements
# between trials, that's fine -- just not machines"). Part 1 shows them as one type, outside
# its tree; here no machine shows them before M9. Being known as a type is what a machine
# like part 1's M4 did for its test machine; the model needs it to answer ("known" below),
# and it saves a machine: the session needs 6 + 9 + 3 (practice) = 18 machines, from 19
# pictures (user, 2026-12-17: "we can add one more machine too since we are creating new"), so
# no machine appears twice.
#
# Why nine machines. Every machine must fit the tree, and a machine that shows C with
# anything from both sides of it splits the top group: C can only be set against one side at
# a time. On M3 C behaves like A and H; one machine against each (M6, M7) brings both to 50%.
# M1 teaches the middle groups and sets B against H and D against A; with M3 that makes B
# like A, and D like E, twice, so two machines must tell A and B apart (M2, M5) and two D
# and E (M4, M8). E is active on all three machines that show it, and C is active 2 of 4
# times and F 3 of 4: every history leans against "idle".
# The order comes from a search: every rule here, the five checks of build_session.py three
# screens apart, M3's all-together result early (screen 4), and M9 first at screen 13.
# NOT IN THE SESSION since 2026-12-22 (user: "we are entirely doing away with part 2").
HIERARCHY2 = {
    "title": "Hierarchy block 2",
    "elements": "ABCDEFGHIKLMN",
    "groups": ["AB", "CD", "E", "FG", "HI", "ABCD", "FGHI", "ABCDEFGHI", "KL", "MN"],
    "known": ["KL"],   # from part 1 (HIERARCHY's K L, the same elements)
    "training": [("M1", O("F+ G+ H+ I+ A- B- C- D-")),
                 ("M2", O("A+ B+ C- D-")),
                 ("M3", O("A+ B+ C+ D+ E+ F+ G+ H+ I+ M- N-")),
                 ("M4", O("H+ I+ F- G-")),
                 ("M5", O("C+ D+ A- B-")),
                 ("M6", O("E+ A- B-")),
                 ("M7", O("E+ H- I-")),
                 ("M8", O("F+ G+ H- I-"))],
    "tests": [("M9", O("K+ L+ A- H-"), "CEF", "KL")],
    "answer": "idle",
    "kinds": {"C": "critical", "E": "critical", "F": "critical"},
    "order": "M1+ M2- M1- M3+ M4- M3- M2+ M4+ M5- M6+ M7+ M8- M9+ M8+ M7- M6- M5+ M9-",
    "names": {c: c for c in "ABCDEFGHIKLMN"},
    "base_types": ["AB", "CD", "E", "FG", "HI", "KL", "MN"],
    "fit": "idle",
}
BLOCKS = [HIERARCHY]  # the session's blocks (HIERARCHY2 dropped, 2026-12-22)

# Practice: two flat machines to watch (four groups: ab cd ef gh), one cell per screen,
# then a third that shows a and g and asks about their partners b and h, which the
# groups answer. The first screen is an active cell and the second an idle one, for
# Exp 1's first tooltips.
PRACTICE = {"training": [("PM1", O("a+ b+ c- d-")), ("PM2", O("e+ f+ g- h-"))],
            "order": "PM1+ PM2- PM1- PM2+",
            "predict": ("PM3", O("a+ g-"), {"b": True, "h": False})}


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

# How the learner takes in the results, which come one cell per screen in a mixed order.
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
    return list(dict.fromkeys(m for m, _ in screen_list(block) if m in names))


def new_learner(block, neg, cls=Learner):
    """A learner at the start of the block. block["known"]: types of elements the
    participant met in an earlier block (user, 2026-12-17: blocks may share elements, not
    machines), held as groups from the start."""
    L = cls(block["elements"], neg)
    for t in block.get("known", ()):
        L.L.T = L.L._with(frozenset(t))
    return L


def learner_after_training(block, neg, cls=Learner):
    """History reading: each training machine's whole row, in order of appearance."""
    L = new_learner(block, neg, cls)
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
    for m, e, _ in block.get("more", ()):  # asked after the test machine's
        out.setdefault(m, {})[e] = CODE[L.predict(m, e)]
    return out


def one_at_a_time(block, neg, cls=Learner, tidied=False):
    """Every screen in the block's order, one cell at a time; the questions at the end.
    Returns the predictions and the groups held after the last training screen."""
    L = new_learner(block, neg, cls)
    train = {n for n, _ in block["training"]}
    scr = screen_list(block)
    last = max(i for i, (m, _) in enumerate(scr) if m in train)
    groups = None
    for i, (m, cell) in enumerate(scr):
        L.observe_many(m, cell)
        if i == last:
            if tidied:
                L.coarsen()
            groups = set(L.L.T)
    out = {name: {p: CODE[L.predict(name, p)] for p in asked} for name, _, asked, _ in block["tests"]}
    return out, groups


def check_order(block):
    """Every cell once, machines taking turns, active and idle mixed."""
    order = block["order"].split()
    test = block["tests"][0][0]
    names = [n for n, _ in block["training"]] + [test]
    assert sorted(order) == sorted(n + s for n in names for s in "+-"), "each machine's two cells, once each"
    assert all(a[:-1] != b[:-1] for a, b in zip(order, order[1:])), "one machine twice in a row"
    signs = "".join(c[-1] for c in order)
    assert "+++" not in signs and "---" not in signs, "three active or three idle screens in a row"
    assert "++" in signs and "--" in signs, "active and idle strictly alternate (predictable)"
    first_seen = list(dict.fromkeys(c[:-1] for c in order))
    assert first_seen == names, "machines are numbered in the order they first appear"
    assert order[-1][:-1] == test, "the test machine's last cell comes right before the questions"
    met = {}
    for m, cell in screen_list(block):
        for b, _ in cell:
            met.setdefault(b, m)
    known = set("".join(block.get("known", ())))
    assert not any(met[b] == test and b not in known for b, _ in block["tests"][0][1]), \
        "the test machine shows an element nobody has seen"
    print("  screens: " + " | ".join(f"{m} {'accepts' if cell[0][1] else 'rejects'} {' '.join(b for b, _ in cell)}"
                                     for m, cell in screen_list(block)))
    print(f"  {len(order)} screens, one cell each; machines take turns; {test} once mid-block, then last")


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


def together(block, x, y):
    """Over the training machines that tested both x and y: (how many treated them alike,
    how many tested both). The user's co-occurrence."""
    both = [(dict(seq)[x], dict(seq)[y]) for _, seq in block["training"] if {x, y} <= dict(seq).keys()]
    return sum(a == b for a, b in both), len(both)


def strategies(block):
    """What each way of answering says about every question, from the shown results:
    tree: the smallest group holding the shown active elements (or the idle ones);
    small types: each shown element stands only for the smallest group of 2+ holding it;
    pairs: each shown element votes for its own result if the asked one has mostly been
      like it, against it if mostly unlike (co-occurrence, one pair at a time);
    not rejected: everything that isn't in an idle element's small type is active;
    not accepted: everything that isn't in an active element's small type is idle;
    flip: the opposite of the training machine that most contradicts the shown results;
    base rate: whatever the asked element has done more often."""
    lat = Lattice(block["elements"], block["groups"])
    multi = sorted((g for g in block["groups"] if len(g) > 1), key=len)
    own = lambda x: set(next((g for g in multi if x in g), x))  # noqa: E731
    sign = lambda v: "acc" if v > 0 else "rej" if v < 0 else "unk"  # noqa: E731
    name, seq, asked, _ = block["tests"][0]
    shown = dict(seq)
    act, idl = {b for b, a in seq if a}, {b for b, a in seq if not a}
    sa, si = set().union(*map(own, act)), set().union(*map(own, idl))
    against = lambda row: sum(dict(row).get(b, a) != a for b, a in seq)  # noqa: E731
    flipped = dict(max((row for _, row in block["training"]), key=against))
    out = {}
    for e in asked:
        votes = 0
        for b, a in seq:
            alike, n = together(block, e, b)
            if n:
                votes += (2 * alike / n - 1) * (1 if a else -1)
        past = [a for _, row in block["training"] for b, a in row if b == e]
        out[e] = {
            "tree": "acc" if e in lat.close(act) else "rej" if e in lat.close(idl) else "unk",
            "small types": "acc" if e in sa else "rej" if e in si else "unk",
            "pairs": sign(votes),
            "not rejected": "rej" if e in si else "acc",
            "not accepted": "acc" if e in sa else "rej",
            "flip": "unk" if e not in flipped else "rej" if flipped[e] else "acc",
            "base rate": sign(sum(past) * 2 - len(past)),
        }
    assert not shown.keys() & set(asked), f"{name} shows an element it asks about"
    return out


WORDS = {"acc": "active", "rej": "idle", "unk": "-"}


def check_shortcuts(block):
    """The questions can't be answered without the tree (user, 2026-12-17)."""
    name, seq, asked, _ = block["tests"][0]
    shown = dict(seq)
    kinds = block["kinds"]
    critical = [e for e in asked if kinds[e] == "critical"]
    assert len(critical) >= 3 and set(kinds.values()) <= set(QUESTION_KINDS), "three core questions"

    print(f"  {name} against each training machine (its shown elements they also tested):")
    side = tree_active(block)
    of_tree = {b for b, a in seq if a == side}
    answer, other = ("acc", "rej") if side else ("rej", "acc")
    for m, row in block["training"]:
        row = dict(row)
        shared = [b for b in shown if b in row]
        opposite = [b for b in shared if row[b] != shown[b]]
        print(f"    {m}: {' '.join(shared) or 'none'}" + (f"; opposite on {' '.join(opposite)}" if opposite else ""))
        # No machine may repeat or reverse the test machine: at most half its elements,
        # and never one of the tree and one from outside it together.
        assert 2 * len(shared) <= len(shown), f"{m} tested {shared} of {name}'s elements"
        assert not (set(shared) & of_tree and set(shared) - of_tree), f"{m} tested both sides of {name}"

    print("  co-occurrence (alike / machines that tested both), asked element with each shown one:")
    for e in asked:
        cells = {b: together(block, e, b) for b in shown}
        print(f"    {e} ({kinds[e]}): " + "   ".join(
            f"{b}{'+' if shown[b] else '-'} " + (f"{a}/{n} = {a / n:.0%}" if n else "never together")
            for b, (a, n) in cells.items()))
        if kinds[e] == "critical":
            for b, (a, n) in cells.items():
                if b in of_tree:
                    assert n and 2 * a <= n, f"{e} behaved like {b} on {a} of {n} machines (over 50%)"
                else:
                    assert n == 0, f"{e} was tested together with {b}, from outside the tree"

    st = strategies(block)
    ways = list(next(iter(st.values())))
    print("  what each way of answering says:")
    print("    " + " " * 14 + "".join(f"{w:14}" for w in ways))
    for e in asked:
        print(f"    {e} {'(' + kinds[e] + ')':12}" + "".join(f"{WORDS[st[e][w]]:14}" for w in ways))
    for e in critical:
        assert st[e]["tree"] == answer
        assert st[e]["small types"] == "unk", f"{e} can be answered without the tree"
        # Leaning against the tree's answer is fine (user, 2026-12-17), towards it isn't.
        assert answer not in (st[e]["pairs"], st[e]["base rate"]), f"{e} can be answered without the tree"
    same = [w for w in ways[1:] if all(st[e][w] == st[e]["tree"] for e in asked)]
    assert not {"small types", "pairs", "base rate"} & set(same)
    print("  ruled out: " + ", ".join(w for w in ways[1:] if w not in same)
          + ("; gives the tree's answers too: " + ", ".join(same) if same else ""))


def check(block):
    nm = block["names"]
    names = lambda s: " ".join(nm[c] for c in s)  # noqa: E731
    lat = Lattice(block["elements"], block["groups"])
    test, test_seq, asked, truth = block["tests"][0]
    print(f"== {block['title']}")
    for g, h in itertools.combinations(map(set, block["groups"]), 2):
        assert not g & h or g <= h or h <= g, f"groups {g} and {h} cross: not a tree"
    assert sorted("".join(block["base_types"])) == sorted(block["elements"]), "every element in one base type"
    for t in block["base_types"]:
        assert len(t) == 1 or t in block["groups"], f"base type {t} isn't a group of the tree"
        for m, seq in block["training"]:
            assert len({a for b, a in seq if b in t}) <= 1, f"{m} tells the elements of {t} apart"
    check_order(block)
    learner = learner_after_training(block, "generalized")
    learned = sorted(("".join(sorted(t)) for t in learner.L.T if 1 < len(t) < len(block["elements"])), key=len)
    wanted = {"".join(sorted(g)) for g in block["groups"] if len(g) > 1}  # one element: a group anyway
    print("  groups learned in training:", " | ".join(names(t) for t in learned if t in wanted))
    stray = [t for t in learned if t not in wanted]
    print("  stray groups (not in the design):", " | ".join(names(t) for t in stray) or "none")
    missing = [g for g in wanted if g not in learned]
    assert not missing, f"training doesn't teach {missing}"

    check_shortcuts(block)

    # The learner: its own rule and the reference rule must give the tree's answers to
    # every question, in every reading; with idle results kept local, the critical ones.
    tree = {e: d["tree"] for e, d in strategies(block).items()}
    wanted_all = {frozenset(g) for g in block["groups"]}
    for reading in READINGS:
        for label, cls, neg in MODELS:
            if reading == READINGS[0]:
                p, held = predictions(block, block["tests"], neg, cls)[test], set(learner_after_training(block, neg, cls).L.T)
            else:
                p, held = one_at_a_time(block, neg, cls, tidied=reading.endswith("tidied"))
                p = p[test]
            print(f"  model, {reading:21} ({label:16}): " + "  ".join(f"{nm[e]} {WORDS[v]}" for e, v in p.items())
                  + ("" if wanted_all <= held else "   (the design's groups don't all form)"))
            for e in asked:
                # Where idle results stay local, the model can't call an untried element idle
                # at all: it has no answer to hold it to in a block whose answer is idle.
                if neg == "generalized" or (block["kinds"][e] == "critical" and tree_active(block)):
                    assert p[e] == tree[e], f"{reading}, {label}: {e} is {p[e]}, the tree says {tree[e]}"

    # Every machine, outcomes included, fits the tree.
    rest = set(block["elements"]) - set(truth)
    assert all(a == (b in truth) for b, a in test_seq), f"{test}: screens contradict its truth"
    assert lat.close(truth) == set(truth), f"{test}: its active side isn't a group of the tree"
    for name, seq in block["training"]:
        assert fits(lat, {b for b, a in seq if a}, {b for b, a in seq if not a}), f"{name} cuts across the tree"
    outcomes = {e: e in truth for e in asked}
    active = {b for b, a in test_seq if a} | {e for e, v in outcomes.items() if v}
    idle = {b for b, a in test_seq if not a} | {e for e, v in outcomes.items() if not v}
    assert fits(lat, active, idle, block["fit"]) and idle <= rest
    print(f"  {test}: accepts {names(truth)}; outcomes: "
          + ", ".join(f"{nm[e]} {'active' if v else 'idle'}" for e, v in outcomes.items()))
    print(f"  every machine, outcomes included, fits the tree (the test machine by its {block['fit']} side)")
    assert accepts(block, test) == set(truth), f"{test}: its truth doesn't follow accepts()"
    check_more(block, lat)

    # Balance
    assert 2 * sum(a for _, a in test_seq) == len(test_seq)
    print(f"  {test}: half of what it shows before the questions is active; of the outcomes, "
          f"{sum(outcomes.values())} of {len(asked)}")
    done = [a for _, seq in block["training"] for _, a in seq]
    print("  training machines, active/idle:", "  ".join(
        f"{n} {sum(x for _, x in sq)}/{sum(not x for _, x in sq)}" for n, sq in block["training"]),
        f"  (all: {sum(done)}/{len(done) - sum(done)})")
    history = {e: [0, 0] for e in block["elements"]}
    for _, seq in block["training"]:
        for b, a in seq:
            history[b][0 if a else 1] += 1
    for e in asked:
        a, r = history[e]
        assert a + r > 0, f"{nm[e]} never seen before it's asked"
        if a != r:  # allowed only if the history leans against the prediction
            assert (a > r and tree[e] == "rej") or (r > a and tree[e] == "acc"), \
                f"{nm[e]} history {a}/{r} leans toward the prediction ({tree[e]})"
            print(f"  {nm[e]}: history {a} active / {r} idle leans against the prediction ({WORDS[tree[e]]}), as intended")
    print("  every asked element: as often active as idle before, or leaning against the prediction")
    latest = {b: a for _, b, a in results(block)}
    assert not any(latest[e] == tree_active(block) for e in asked if block["kinds"][e] == "critical"), \
        "the latest result of a critical element gives the right answer"
    print("  training, per element (active/idle):", "  ".join(f"{nm[e]} {a}/{r}" for e, (a, r) in history.items()))
    print(f"  size: {len(block['elements'])} elements, {len(block['training']) + 1} machines, "
          f"{len(results(block))} results on {len(screen_list(block))} screens, "
          f"{len(asked) + len(block.get('more', ()))} questions\n")


def check_more(block, lat):
    """The questions on training machines (block["more"]; user, 2026-12-22). Each is about an
    element the machine hasn't shown. Its answer, from accepts(), must fit the tree with the
    machine's results. An easy one is answered by its own type (an element of its type is on
    the machine with that result); a control has no element of its type there, and the
    other answer would cut across the tree."""
    more = block.get("more", ())
    if not more:
        return
    nm = block["names"]
    rows = dict(block["training"])
    models = {label: predictions(block, block["tests"], neg, cls) for label, cls, neg in MODELS}
    for m, e, kind in more:
        assert kind in QUESTION_KINDS and kind != "critical", f"{m} {e}: kind {kind}"
        row = dict(rows[m])
        assert e not in row, f"{m} has already shown {e}"
        answer = e in accepts(block, m)
        act, idl = {b for b, a in row.items() if a}, {b for b, a in row.items() if not a}
        given, other = ((act | {e}, idl), (act, idl | {e})) if answer else ((act, idl | {e}), (act | {e}, idl))
        assert fits(lat, *given, "active"), f"{m}: {e} {'active' if answer else 'idle'} cuts across the tree"
        mates = [b for t in block["base_types"] if e in t for b in t if b in row]
        if kind == "easy":
            assert mates and all(row[b] == answer for b in mates), f"{m} {e}: its type doesn't answer it"
        else:
            assert not mates, f"{m} {e}: an element of its type is on the machine"
            assert not fits(lat, *other, "active"), f"{m} {e}: the tree allows either answer"
        past = [a for _, sq in block["training"] for b, a in sq if b == e]
        lean = ("leaning neither way" if 2 * sum(past) == len(past) else
                "leaning toward the answer" if (2 * sum(past) > len(past)) == answer else "leaning against the answer")
        print(f"  {m} asks {nm[e]} ({kind}): {'active' if answer else 'idle'}"
              + (f", like {' '.join(nm[b] for b in mates)} (its type)" if mates else ", none of its type on the machine")
              + f"; before: {sum(past)} active / {len(past) - sum(past)} idle, {lean}; models: "
              + "  ".join(f"{label} {WORDS[models[label][m][e]]}" for label, *_ in MODELS))


def check_practice():
    print("== Practice (flat)")
    order = PRACTICE["order"].split()
    assert sorted(order) == sorted(n + s for n, _ in PRACTICE["training"] for s in "+-"), "each machine's two cells, once each"
    assert all(a[:-1] != b[:-1] for a, b in zip(order, order[1:])), "the practice machines take turns"
    assert order[0][-1] == "+" and order[1][-1] == "-", "Exp 1's first tooltips: an active screen, then an idle one"
    print("  screens: " + " | ".join(f"{m} {'accepts' if cell[0][1] else 'rejects'} {' '.join(b for b, _ in cell)}"
                                     for m, cell in screen_list(PRACTICE)))
    sets = [{b for b, _ in seq} for _, seq in PRACTICE["training"]]
    assert not sets[0] & sets[1], "practice machines must test separate elements (otherwise they cross or nest)"
    groups = []
    for name, seq in PRACTICE["training"]:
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
    for b in BLOCKS:
        check(b)
    check_practice()
    machines = len(PRACTICE["training"]) + 1 + sum(len(b["training"]) + 1 for b in BLOCKS)
    print(f"machines in the session: {machines}, from 19 pictures; elements: {' + '.join(str(len(b['elements'])) for b in BLOCKS)} + 8 (practice) of 80 symbols")
