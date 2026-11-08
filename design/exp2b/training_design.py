"""Workbench training: check the candidate tasks and the sort score before building.

Two distance matrices over element pairs:
    behaviour  how differently two elements responded, over the machines that tested both
    placement  how far apart a subject put them in their boxes (0 = same box, 1 = nothing shared)
Placement handles nested boxes, copies in several boxes and unplaced elements,
which a partition score like ARI cannot.

The training score correlates placement with behaviour THRESHOLDED at zero, i.e.
"did these two behave identically on every machine?". The graded matrix does not
work as a target: a flat sort can never match its middle values, and dragging in
every history cell (which overlap) then outscores a perfect sort.

Run:  python3 design/exp2b/training_design.py
"""
import itertools
import random
import statistics

from jr_sim import Learner


def behaviour_distance(machines, elems):
    """{(x, y): share of machines testing both on which they differed}"""
    out = {}
    for x, y in itertools.combinations(elems, 2):
        diffs = [(x in a) != (y in a) for a, i in machines
                 if (x in a or x in i) and (y in a or y in i)]
        if diffs:
            out[(x, y)] = sum(diffs) / len(diffs)
    return out


def paths(boxes):
    """element -> every box path it sits at (a copy in two boxes has two paths)"""
    out = {}

    def walk(node, path):
        for i, item in enumerate(node):
            if isinstance(item, list):
                walk(item, path + (i,))
            else:
                out.setdefault(item, []).append(path)

    for i, box in enumerate(boxes):
        walk(box, (i,))
    return out


def placement_distance(where, x, y):
    if x not in where or y not in where:
        return 1.0

    def apart(a, b):
        shared = sum(1 for _ in itertools.takewhile(lambda ab: ab[0] == ab[1], zip(a, b)))
        return 1 - shared / max(len(a), len(b))

    return min(apart(a, b) for a in where[x] for b in where[y])


def pearson(xs, ys):
    if len(set(xs)) < 2 or len(set(ys)) < 2:
        return 0.0
    return statistics.correlation(xs, ys)


def sort_score(boxes, target):
    """Agreement between a sort's placement distances and a target distance matrix."""
    where = paths(boxes)
    pairs = list(target)
    return pearson([placement_distance(where, x, y) for x, y in pairs], [target[p] for p in pairs])


def flatten(box):
    return sum(([i] if not isinstance(i, list) else flatten(i) for i in box), [])


def every_box(boxes):
    for box in boxes:
        yield box
        yield from every_box([i for i in box if isinstance(i, list)])


def exact_groups(boxes, groups):
    """True groups that some box, at any depth, holds exactly: nothing missing, nothing extra.
    The same rule as the reveal's "You have this group" (exp2-practice.js)."""
    held = [set(flatten(b)) for b in every_box(boxes)]
    return sum(set(g) in held for g in groups)


def thresholded(behaviour):
    return {pair: 0.0 if d == 0 else 1.0 for pair, d in behaviour.items()}


def boxes_of(*strings):
    return [list(s) for s in strings]


# ── Training candidates ──────────────────────────────────────────────────────

ELEMS = "abcdefghi"  # one element from each of the 9 families the main task never uses

ONE_GROUP_PER_CELL = {  # each machine shows two whole groups, so a cell IS a group
    "groups": ("abc", "def", "ghi"),
    "machines": [("abc", "def"), ("def", "ghi"), ("ghi", "abc")],
    "shortcut": boxes_of("abc", "def", "ghi"),
}
CROSSED = {  # machines cut across the groups, so a group is only ever an overlap of two cells
    "groups": ("abc", "de", "fg", "hi"),
    "machines": [("abcde", "fghi"), ("abcfg", "dehi")],
    "shortcut": boxes_of("abcde", "fghi", "abcfg", "dehi"),
}


def random_sort_scores(groups, target, rng, n=4000):
    sizes = [len(g) for g in groups]
    out = []
    for _ in range(n):
        shuffled = rng.sample(ELEMS, len(ELEMS))
        boxes, at = [], 0
        for size in sizes:
            boxes.append(shuffled[at:at + size])
            at += size
        out.append(sort_score(boxes, target))
    return sorted(out)


def report_training(name, design, rng):
    graded = behaviour_distance(design["machines"], ELEMS)
    target = thresholded(graded)
    print(f"\n{name}: groups {design['groups']}, {len(design['machines'])} machines, "
          f"{sum(len(a) + len(i) for a, i in design['machines'])} results")
    groups = design["groups"]
    strategies = {"perfect sort": [list(g) for g in groups],
                  "drag every history cell in": design["shortcut"]}
    if design is CROSSED:
        strategies.update({
            "one element wrong by one machine": boxes_of("bc", "ade", "fg", "hi"),
            "one element wrong on both machines": boxes_of("bc", "de", "fg", "ahi"),
            "one machine only (2 boxes)": boxes_of("abcde", "fghi"),
            "the other machine only": boxes_of("abcfg", "dehi"),
            "by tally of activations": boxes_of("abc", "defg", "hi"),
        })
    strategies.update({"everything in one box": boxes_of(ELEMS),
                       "nothing sorted": []})
    print(f"  {'how they sorted':<38} {'score':>6}  {'graded':>6}  exact groups")
    for label, boxes in strategies.items():
        print(f"  {label:<38} {sort_score(boxes, target):>6.2f}  {sort_score(boxes, graded):>6.2f}  "
              f"{exact_groups(boxes, groups)}/{len(groups)}")
    scores = random_sort_scores(groups, target, rng)
    print(f"  {'random boxes of the right sizes':<38} {statistics.mean(scores):>6.2f}  "
          f"(95th percentile {scores[int(.95 * len(scores))]:.2f}, best {scores[-1]:.2f})")


def model_check(design):
    L = Learner(ELEMS, "generalized")
    for n, (active, idle) in enumerate(design["machines"]):
        for state, side in (("a", active), ("r", idle)):
            for i in range(0, len(side), 4):
                L.observe_many(f"m{n}", [(b, state == "a") for b in side[i:i + 4]])
    L.coarsen()
    types = {"".join(sorted(t)) for t in L.L.T if 1 < len(t) < len(ELEMS)}
    missing = [g for g in design["groups"] if g not in types]
    print(f"  model, after coarsening: {sorted(types, key=lambda t: (len(t), t))}")
    print(f"  every true group is a learned type: {not missing} {missing or ''}")


# ── The same score on the main task ──────────────────────────────────────────

def main_tiers():
    symbols = [b + k for b in "ABCDEFGH" for k in "12"]
    tier = {}
    for x, y in itertools.combinations(symbols, 2):
        a, b = x[0], y[0]
        group = lambda c: "ABCD".index(c) // 4 if c in "ABCD" else 1
        pair = "ABCDEFGH".index(a) // 2 == "ABCDEFGH".index(b) // 2
        tier[(x, y)] = ("base" if a == b else "pair" if pair
                        else "group" if group(a) == group(b) else "apart")
    return symbols, tier


def report_main(rng):
    symbols, tier = main_tiers()
    target = {p: {"base": 0, "pair": 1 / 3, "group": 2 / 3, "apart": 1}[t] for p, t in tier.items()}
    sym = lambda bases: [b + k for b in bases for k in "12"]
    strategies = {
        "nested: groups holding pairs": [[sym("AB"), sym("CD")], [sym("EF"), sym("GH")]],
        "flat: four pairs": [sym("AB"), sym("CD"), sym("EF"), sym("GH")],
        "flat: two groups": [sym("ABCD"), sym("EFGH")],
        "flat: eight bases": [sym(b) for b in "ABCDEFGH"],
        "wrong halves: AC, BD, EG, FH": [sym("AC"), sym("BD"), sym("EG"), sym("FH")],
    }
    print("\nMain task: same score, against the design's hierarchy")
    print(f"  {'how they sorted':<32} {'score':>6}  {'pair step':>9}  {'group step':>10}")

    def steps(boxes):
        where = paths(boxes)
        mean = lambda t: statistics.mean(placement_distance(where, x, y)
                                         for (x, y), v in tier.items() if v == t)
        return mean("group") - mean("pair"), mean("apart") - mean("group")

    for label, boxes in strategies.items():
        pair_step, group_step = steps(boxes)
        print(f"  {label:<32} {sort_score(boxes, target):>6.2f}  {pair_step:>9.2f}  {group_step:>10.2f}")
    shuffled = rng.sample(symbols, len(symbols))
    boxes = [shuffled[i:i + 4] for i in range(0, 16, 4)]
    pair_step, group_step = steps(boxes)
    print(f"  {'random, four boxes (one draw)':<32} {sort_score(boxes, target):>6.2f}  "
          f"{pair_step:>9.2f}  {group_step:>10.2f}")


if __name__ == "__main__":
    rng = random.Random(0)
    report_training("A. One group per cell", ONE_GROUP_PER_CELL, rng)
    report_training("B. Crossed machines", CROSSED, rng)
    print("\nDoes the join model recover the groups from training B?")
    model_check(CROSSED)
    report_main(rng)
