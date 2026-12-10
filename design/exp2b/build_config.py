"""Build public/data/blocks-config-exp2b.json for design (b) and verify it.

Design (b), "level of join": training induces the hierarchy
    AB  CD  EF  GH        (level 1)
    ABCD    EFGH          (level 2)
and the test asks whether how far a new machine generalizes depends on the
level at which its observed bases join:
    near  +E +F  -A -B    joins = EF, AB      -> D, H unknown
    mid   +E +G  -A -C    joins = EFGH, ABCD  -> D rejected, H accepted
    far   +A +E           join = TOP          -> D, H accepted

Bases: each role (eA..eH) is one symbol family, assigned at random per
subject (disjoint). A family only ever uses 2 of its 4 symbols (sampled per
subject), and whenever a base is tested BOTH symbols are shown, side by side
on one screen. So the two symbols are seen to behave identically on every
machine: the base is observed directly, and the family resemblance only makes
it easier to see. It is not something subjects have to infer from looks.

Layout: one block. Every machine stays in the left-hand ledger for the
whole session, so the training history is on screen at test. A screen shows
2 bases (4 results) from one machine; the model processes a screen as one
batch (jr_sim.observe_many).

Probe schedule: each test machine is probed right after its own screens,
before the next test machine appears, and the three test machines come in a
random order per subject (randomization.shuffleTestMachines; their trials are
tagged with "segment"). The model's predictions are the same under any
schedule and any test order (checked in build()), so the schedule is chosen
for the participant: a machine is predicted while it is fresh, a later
machine's tests can't color an earlier one's predictions, and test type isn't
tied to position (where it would be confounded with the feedback from every
probe before it). Within a machine, round 1 asks one symbol of D and of H in
random order, round 2 the other symbols. A base's second symbol is answered by
its first's outcome, and the second probe of round 1 can lean on the first
(the model too: on near, H shown idle moves D from unknown to rejected), so the
first probe on each machine is the cleanest measure.

Balance: only the target bases, D and H, are balanced exactly (1 accept, 1
reject), and only they are probed. They can be: they are the only bases that
appear an even number of times, because no test machine shows them. So test
machines can never disturb their balance, and every test probes the same two
bases with the same history.

The other bases appear an odd number of times and cannot balance, so the signs
are chosen to keep each within one of even and to balance the two level-2
categories (ABCD and EFGH each 7/6). This matters: if ABCD were mostly
accepted, a learner could lean "accept" on D from the category's base rate,
which mimics the near/mid effect.

Training runs fine-first: AB|CD and EF|GH, then ABCD|EFGH, so the top level is
seen as a grouping of categories subjects already hold. All training orders end
in the same hierarchy and predictions (generalized rejections). Fine-first also
leaves one stray type, ABCDGH, only because the last machine's rejections span
two screens: it is gone if a machine is processed whole, coarsening removes it,
and no prediction uses it.

Outcomes: after each probe the machine's response is shown and added to the
history, so each test machine needs a full truth (TRUTH): what it really takes.
A truth must fit the hierarchy: the smallest learned category holding what the
machine takes and the one holding what it leaves idle must not overlap, or the
machine would cut across the hierarchy (checked in check_truths and again on the
generated trials). That fixes them: near takes EFGH (its screens show EF active
and AB idle, and every other completion crosses the hierarchy), mid takes EFGH,
far takes everything. So D is idle on near and mid and active on far; H is
active on all three. Near and mid share a truth and differ only in the evidence
shown, which is the near/mid manipulation. The model's "unknown" on near is
then answered by the outcome: near reached the whole group.

(An earlier version gave each machine only the smallest category holding what
it accepted, so near took EF alone and showed D and H idle. Near's idle row then
held A B D H, three pairs whose smallest common category is everything, which
cuts across EFGH. That is what TRUTH and check_truths now rule out.)

The cost of showing outcomes is that probes teach: D and H are balanced going
into the probes, not during them, and the second symbol of a base on a machine
is answered by the first.

There are no mirror twins (see build_config_mirrored.py for that version).
Under generalized rejections, the paper's default, they added no types. Under
local rejections they did: only the accepted side then creates a type, so these
3 training machines do NOT teach the full hierarchy. This design relies on
generalized rejections, and mid separates the two (D rejected vs accepted).

Run:  python3 design/exp2b/build_config.py
"""
import itertools
import json
from collections import defaultdict
from pathlib import Path

from jr_sim import Lattice, Learner
from training_design import CROSSED, ELEMS

BASES = "ABCDEFGH"
HERE = Path(__file__).resolve().parent
OUT = HERE.parents[1] / "public" / "data" / "blocks-config-exp2b.json"
# Families whose 4 variants share a clear motif (loose ones like M, B, R, S, C left out).
FAMILIES = list("DEFGHJKLPQT")
SYMBOLS = (1, 2)
BASES_PER_SCREEN = 2
TARGETS = "DH"  # the only bases probed; never shown on a test machine
CATEGORIES = ("ABCD", "EFGH")
HIERARCHY = {"AB", "CD", "EF", "GH", "ABCD", "EFGH"}


def M(acc, rej):
    return [(b, "a") for b in acc] + [(b, "r") for b in rej]


# Presentation order, fine-first. t1 and t2 have opposite signs relative to t3
# on their target (D idle in t1, H active in t2), so that D and H each get one
# accept and one reject.
TRAINING = [
    ("t1", M("AB", "CD")),
    ("t2", M("GH", "EF")),
    ("t3", M("ABCD", "EFGH")),
]
TESTS = [  # (machine, test type, observations, probes); order shuffled per subject
    ("near", "near", M("EF", "AB"), TARGETS),
    ("mid",  "mid",  M("EG", "AC"), TARGETS),
    ("far",  "far",  M("AE", ""),   TARGETS),
]
CODE = {"ACC": "acc", "REJ": "rej", "?": "unk"}
# What each test machine really takes; outcomes after probes follow it. Each must
# fit the hierarchy (see "Outcomes" above and check_truths).
TRUTH = {"near": "EFGH", "mid": "EFGH", "far": "ABCDEFGH"}


def outcome(name, base):
    return "a" if base in TRUTH[name] else "r"


def fits_hierarchy(active, idle):
    """True if the smallest categories holding each side don't overlap."""
    if not active or not idle:
        return True
    L = Lattice(BASES, HIERARCHY)
    return not (L.close(active) & L.close(idle))


def check_truths():
    for name, _, seq, _ in TESTS:
        truth = set(TRUTH[name])
        assert all((s == "a") == (b in truth) for b, s in seq), f"{name}: its screens contradict its truth"
        assert fits_hierarchy(truth, set(BASES) - truth), f"{name}: its truth cuts across the hierarchy"

# ── Practice (workbench tour + a sorting task), before the main block ───────
# Design B of training_design.py: two machines that cut across four flat groups,
# so no history cell IS a group and dragging cells in doesn't solve it.
# One symbol from each family the main task never uses, so looks don't carry over.
PRACTICE_FAMILIES = list("ABCIMNORS")
# Three results a screen, outcomes mixed: one-outcome screens would always put a
# whole group on one screen. Here every group is split across screens, and no
# two members of a group sit next to each other in a history cell.
PRACTICE_SCREENS = [["adf", "beh", "cgi"],   # machine 1: +abcde -fghi
                    ["afd", "bgh", "cei"]]   # machine 2: +abcfg -dehi


def screens(seq):
    """Accepts first, then rejects, BASES_PER_SCREEN bases to a screen."""
    out = []
    for state in "ar":
        bases = [b for b, s in seq if s == state]
        out += [[(b, state) for b in bases[i:i + BASES_PER_SCREEN]]
                for i in range(0, len(bases), BASES_PER_SCREEN)]
    return out


def roles_str(seq):
    return " ".join(("+" if s == "a" else "-") + b for b, s in seq)


def machines_in_order():
    return TRAINING + [(n, s) for n, _, s, _ in TESTS]


def simulate(negatives, coarsen=False, training=TRAINING, tests=TESTS, interleaved=True):
    """Predictions for every probe. interleaved: each test machine is predicted
    right after its own screens (as shipped); else all screens first, then all
    probes. coarsen: coarsen at the training -> test break."""
    L = Learner(BASES, negatives)
    observe = lambda name, seq: [L.observe_many(name, [(b, s == "a") for b, s in scr]) for scr in screens(seq)]
    for name, seq in training:
        observe(name, seq)
    if coarsen:
        L.coarsen()
    preds = {}
    predict = lambda name, probes: preds.update({(name, p): CODE[L.predict(name, p)] for p in probes})
    for name, _, seq, probes in tests:
        observe(name, seq)
        if interleaved:
            predict(name, probes)
    if not interleaved:
        for name, _, _, probes in tests:
            predict(name, probes)
    return preds


def schedule_invariant(ref, negatives):
    """True if every test order, interleaved or not, gives the same predictions."""
    return all(simulate(negatives, tests=list(order), interleaved=inter) == ref
               for order in itertools.permutations(TESTS) for inter in (True, False))


def learned_types(negatives):
    """Non-trivial types after training only."""
    L = Learner(BASES, negatives)
    for name, seq in TRAINING:
        for scr in screens(seq):
            L.observe_many(name, [(b, s == "a") for b, s in scr])
    return {"".join(sorted(t)) for t in L.L.T if 1 < len(t) < len(BASES)}


def order_robustness(ref, negatives):
    """How many training-machine orders reproduce the shipped predictions."""
    orders = list(itertools.permutations(TRAINING))
    return sum(simulate(negatives, training=list(o)) == ref for o in orders), len(orders)


def check_trials(trials):
    """Verify the generated trial list itself, not the design tables."""
    # Every machine, with the outcomes revealed after its probes, must fit the hierarchy.
    final = defaultdict(lambda: {"a": set(), "r": set()})
    for t in trials:
        for it in (t["items"] if t["type"] == "observation" else [t]):
            final[t["machineSlot"]][it["state"]].add(it["elementRole"][1:])
    bad = {m: s for m, s in final.items() if not fits_hierarchy(s["a"], s["r"])}
    assert not bad, f"machines that cut across the hierarchy once outcomes are shown: {bad}"
    tally = defaultdict(lambda: [0, 0])
    for t in (t for t in trials if t["type"] == "observation"):
        assert 2 <= len(t["items"]) <= 4, t
        shown = defaultdict(set)
        for it in t["items"]:
            shown[it["elementRole"]].add(it["symbol"])
            tally[(it["elementRole"][1:], it["symbol"])][it["state"] == "r"] += 1
        assert all(v == set(SYMBOLS) for v in shown.values()), f"a base is missing a symbol: {t}"
    assert all(tally[(b, k)][0] == tally[(b, k)][1] for b in TARGETS for k in SYMBOLS), dict(tally)
    assert all(t["elementRole"][1:] in TARGETS for t in trials if t["type"] == "probe")
    # Each test machine is one consecutive run: its screens, then round 1, then round 2,
    # and each round asks every target once.
    runs = [(seg, list(g)) for seg, g in itertools.groupby(trials, key=lambda t: t.get("segment"))]
    tested = [seg for seg, _ in runs if seg is not None]
    assert tested == [n for n, _, _, _ in TESTS], f"a test machine's trials are split: {tested}"
    for seg, run in runs:
        if seg is None:
            assert all(t["type"] == "observation" for t in run), "probes outside a test machine"
            continue
        kinds = [t["type"] for t in run]
        assert kinds == sorted(kinds), f"{seg}: probes before observations"
        probes = [t for t in run if t["type"] == "probe"]
        assert [t["round"] for t in probes] == sorted(t["round"] for t in probes)
        for rnd in (1, 2):
            asked = [(t["elementRole"][1:], t["symbol"]) for t in probes if t["round"] == rnd]
            assert sorted(b for b, _ in asked) == sorted(TARGETS) and {k for _, k in asked} == {SYMBOLS[rnd - 1]}, asked
    return dict(tally)


def practice_section():
    groups, machines = CROSSED["groups"], CROSSED["machines"]
    assert len(PRACTICE_FAMILIES) == len(ELEMS) and not set(PRACTICE_FAMILIES) & set(FAMILIES)
    role = lambda x: f"p{x.upper()}"
    trials, machine_roles, cells = [], {}, []
    for n, ((active, idle), screens_) in enumerate(zip(machines, PRACTICE_SCREENS)):
        alias = f"p{n + 1}"
        shown = "".join(screens_)
        assert sorted(shown) == sorted(active + idle), f"{alias} must test every element once"
        for scr in screens_:
            assert 2 <= len(scr) <= 4
            assert not any(set(g) <= set(scr) for g in groups), f"{scr} shows a whole group"
            state = lambda x: "a" if x in active else "r"
            trials.append({"type": "observation", "machineSlot": alias,
                           "items": [{"elementRole": role(x), "state": state(x)} for x in scr]})
        machine_roles[alias] = " ".join([f"+{x.upper()}" for x in active] + [f"-{x.upper()}" for x in idle])
        cells += [[x for x in shown if x in active], [x for x in shown if x in idle]]
    group_of = {x: g for g in groups for x in g}
    assert not any(group_of[a] == group_of[b] for cell in cells for a, b in zip(cell, cell[1:])), \
        "two members of a group sit next to each other in a history cell"
    # The groups are what the trials say they are: same outcome on every machine.
    pattern = defaultdict(dict)
    for t in trials:
        for it in t["items"]:
            pattern[it["elementRole"]][t["machineSlot"]] = it["state"]
    derived = defaultdict(list)
    for r in sorted(pattern):
        derived[tuple(sorted(pattern[r].items()))].append(r)
    assert sorted(derived.values()) == sorted([role(x) for x in g] for g in groups)
    return {
        "_comment": "Practice before the main block: watch two machines, a guided workbench tour, then sort "
                    "these 9 elements and see the actual groups. GENERATED from training_design.py (design B, "
                    "crossed machines). Groups are flat: 3 + 2 + 2 + 2 elements with the same outcome on both "
                    "machines; no history cell equals a group. Families are disjoint from elements.majorClasses, "
                    "one random symbol each; machines are 2 of those the main block doesn't use.",
        "majorClasses": PRACTICE_FAMILIES,
        "groups": [[role(x) for x in g] for g in groups],
        "machineRoles": machine_roles,
        "trials": trials,
    }


def build():
    preds = {}
    for neg in ("generalized", "local"):
        raw, coarse = simulate(neg), simulate(neg, True)
        if neg == "generalized":  # the paper's default must not depend on a coarsening step
            assert raw == coarse, {k: (raw[k], coarse[k]) for k in raw if raw[k] != coarse[k]}
        preds[neg] = raw
    # Nor on the probe schedule or the (shuffled) test order.
    assert schedule_invariant(preds["generalized"], "generalized")

    assert HIERARCHY <= learned_types("generalized"), "training must teach the full hierarchy"
    check_truths()

    # Zero-padded aliases sort in presentation order, so the ledger lists
    # machines in the order they first appear.
    alias = {name: f"m{i + 1:02d}" for i, (name, _) in enumerate(machines_in_order())}

    def screens_of(name, seq, **tag):
        return [{"type": "observation", "machineSlot": alias[name], **tag,
                 "items": [{"elementRole": f"e{b}", "symbol": k, "state": s} for b, s in scr for k in SYMBOLS]}
                for scr in screens(seq)]

    trials = [t for name, seq in TRAINING for t in screens_of(name, seq)]
    for name, kind, seq, probes in TESTS:
        trials += screens_of(name, seq, segment=name)
        for rnd, k in enumerate(SYMBOLS, 1):
            for p in probes:
                trials.append({"type": "probe", "machineSlot": alias[name], "segment": name, "round": rnd,
                               "elementRole": f"e{p}", "symbol": k, "testType": kind,
                               "state": outcome(name, p),
                               "model": preds["generalized"][(name, p)],
                               "modelLocalNeg": preds["local"][(name, p)]})
    tally = check_trials(trials)

    config = {
        "_comment": "Exp 2b, design (b) 'level of join', one-block ledger layout. GENERATED by "
                    "design/exp2b/build_config.py; edit that, not this. Roles eA..eH are bases; each is one symbol "
                    "family (random, disjoint) that uses only 2 of its 4 symbols, and every observation of a base shows "
                    "both ('symbol': 1 and 2). Training induces AB CD EF GH < ABCD EFGH. No mirror twins: only the "
                    "target bases D and H are balanced exactly, and only they are probed, on every test machine, one "
                    "symbol at a time. Observation trials with 'items' show up to 4 results on one screen. Each test "
                    "machine ('segment') is probed right after its screens: round 1 one symbol of D and H, round 2 the "
                    "other; probes are shuffled within a round, and the test machines' order is shuffled per subject "
                    "(shuffleTestMachines). 'state' is the outcome shown after the answer and added to the history; it "
                    "follows each test machine's truth (near and mid take EFGH, far takes everything), which fits "
                    "the hierarchy. "
                    "'model' = join/refine prediction (generalized rejections, the paper's default); 'modelLocalNeg' = "
                    "with rejections kept local.",
        "machines": {"groups": [list(range(1, 13))]},
        "elements": {"majorClasses": FAMILIES, "symbolsPerBase": len(SYMBOLS)},
        "randomization": {
            "randomizeGroupSelection": False,
            "randomizeSlotOrderWithinGroup": True,
            "randomizeElementMapping": True,
            "sameElementsAcrossBlocks": True,
            "randomizeMinorVariant": False,
            "shuffleProbes": True,
            "shuffleTestMachines": True,
        },
        "debug": {"skipIntro": False, "skipTutorial": True, "skipTransitions": False,
                  "skipAttentionChecks": True, "attentionFailLimit": 0, "showProbeSummary": True,
                  "skipPractice": False},
        "practice": practice_section(),
        "blocks": [{
            "phase": "main",
            "condition": "exp2b_main",
            "machineRoles": {alias[n]: roles_str(s) for n, s in machines_in_order()},
            "trials": trials,
        }],
    }
    OUT.write_text(json.dumps(config, indent=2) + "\n")
    return config, preds, tally


def report(config, preds, tally):
    print(f"wrote {OUT.relative_to(HERE.parents[1])}")
    per_base = {b: tally[(b, SYMBOLS[0])] for b in BASES}  # a base's two symbols share one history
    print("accept/reject per base: " + "  ".join(f"{b} {a}/{r}" for b, (a, r) in per_base.items()))
    print("per category:           " + "  ".join(
        f"{c} {sum(per_base[b][0] for b in c)}/{sum(per_base[b][1] for b in c)}" for c in CATEGORIES))
    tr = config["blocks"][0]["trials"]
    obs = [t for t in tr if t["type"] == "observation"]
    print(f"screens: {len(tr)} = {len(obs)} observation screens "
          f"({sum(len(t['items']) for t in obs)} results) + {len(tr) - len(obs)} probes")
    parts = []
    for seg, run in itertools.groupby(tr, key=lambda t: t.get("segment")):
        run = list(run)
        n_obs = sum(t["type"] == "observation" for t in run)
        parts.append(f"{seg or 'training'}: {n_obs} screens" + (f" + {len(run) - n_obs} probes" if seg else ""))
    print("schedule: " + " | ".join(parts) + "  (test machines in random order)")
    pr = config["practice"]
    print(f"practice: {len(pr['trials'])} screens, groups {' '.join(''.join(r[1] for r in g) for g in pr['groups'])}, "
          f"machines {' | '.join(pr['machineRoles'].values())}\n")
    print("model predictions (batch screens, no coarsening needed):")
    for name, kind, seq, probes in TESTS:
        cells = "  ".join(f"{p}:{preds['generalized'][(name, p)]}"
                          + ("" if preds["generalized"][(name, p)] == preds["local"][(name, p)]
                             else f"/{preds['local'][(name, p)]}")
                          + f" (shown: {'active' if outcome(name, p) == 'a' else 'idle'})"
                          for p in probes)
        print(f"  {kind:<4} [{roles_str(seq):<11}] truth {TRUTH[name]:<8} {cells}")
    print("  (x/y = generalized / local rejections, where they differ)")
    print(f"  same predictions under every test order and probe schedule: generalized "
          f"{schedule_invariant(preds['generalized'], 'generalized')}, local {schedule_invariant(preds['local'], 'local')}\n")
    for neg in ("generalized", "local"):
        ok, n = order_robustness(preds[neg], neg)
        print(f"training-machine orders matching these predictions, {neg} rejections: {ok}/{n}")
    print()
    by_size = lambda t: (len(t), t)
    for neg in ("generalized", "local"):
        got = learned_types(neg)
        print(f"after training, {neg}: missing [{' '.join(sorted(HIERARCHY - got, key=by_size))}]  "
              f"extra [{' '.join(sorted(got - HIERARCHY, key=by_size))}]")


if __name__ == "__main__":
    report(*build())
