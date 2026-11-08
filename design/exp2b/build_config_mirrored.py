"""SNAPSHOT of the 12-machine mirrored version (writes next to this file, not to public/data).

To go back to it: copy blocks-config-exp2b-mirrored.json over public/data/blocks-config-exp2b.json.

Build the config for design (b) and verify it.

Design (b), "level of join": training induces the hierarchy
    AB  CD  EF  GH        (level 1)
    ABCD    EFGH          (level 2)
and the test asks whether how far a new machine generalizes depends on the
level at which its observed bases join:
    near  +A +B           join = AB    -> C, D unknown
    mid   +A +C           join = ABCD  -> B, D accepted
    far   +A +E           join = TOP   -> everything accepted

Bases: each role (eA..eH) is one symbol family, assigned at random per
subject (disjoint). A family only ever uses 2 of its 4 symbols (sampled per
subject), and whenever a base is tested BOTH symbols are shown, side by side
on one screen. So the two symbols are seen to behave identically on every
machine: the base is observed directly, and the family resemblance only makes
it easier to see. It is not something subjects have to infer from looks.

Layout: one block. All 12 machines stay in the left-hand ledger for the
whole session, so the training history is on screen at test. A screen shows
2 bases (4 results) from one machine; the model processes a screen as one
batch (jr_sim.observe_many). All probes come last, after every observation,
so each probe sees the full, balanced history.

Base-level neutrality: every machine has a mirror twin with accept/reject
swapped. Refinement only sees the partition, not its sign, so the twin adds
no type, but it cancels every base's accept/reject count. A base's two
symbols share one history, so each symbol is balanced too.

Run:  python3 design/exp2b/build_config.py
"""
import json
import random
from collections import defaultdict
from pathlib import Path

from jr_sim import Learner

BASES = "ABCDEFGH"
HERE = Path(__file__).resolve().parent
OUT = HERE / "blocks-config-exp2b-mirrored.json"
# Families whose 4 variants share a clear motif (loose ones like M, B, R, S, C left out).
FAMILIES = list("DEFGHJKLPQT")
SYMBOLS = (1, 2)
BASES_PER_SCREEN = 2


def M(acc, rej):
    return [(b, "a") for b in acc] + [(b, "r") for b in rej]


# Presentation order, coarse-first; each machine is followed by its mirror twin.
TRAINING = [
    ("t1",  M("ABCD", "EFGH")),
    ("t1m", M("EFGH", "ABCD")),
    ("t2",  M("AB", "CD")),
    ("t2m", M("CD", "AB")),
    ("t3",  M("EF", "GH")),
    ("t3m", M("GH", "EF")),
]
TESTS = [  # (machine, test type, observations, probes)
    ("near",  "near", M("AB", "EF"), "CDGH"),
    ("nearm", "near", M("EF", "AB"), "CDGH"),
    ("mid",   "mid",  M("AC", "EG"), "BDFH"),
    ("midm",  "mid",  M("EG", "AC"), "BDFH"),
    ("far",   "far",  M("AE", ""),   "BCFG"),
    ("farm",  "far",  M("", "AE"),   "BCFG"),
]
CODE = {"ACC": "acc", "REJ": "rej", "?": "unk"}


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


def simulate(negatives, coarsen_before_probes=False, training=TRAINING):
    L = Learner(BASES, negatives)
    for name, seq in training + [(n, s) for n, _, s, _ in TESTS]:
        for scr in screens(seq):
            L.observe_many(name, [(b, s == "a") for b, s in scr])
    if coarsen_before_probes:
        L.coarsen()
    return {(name, p): CODE[L.predict(name, p)] for name, _, _, probes in TESTS for p in probes}


def order_robustness(ref, negatives, n=400):
    """How many random training-machine orders reproduce the shipped predictions."""
    rng = random.Random(0)
    return sum(simulate(negatives, training=rng.sample(TRAINING, len(TRAINING))) == ref for _ in range(n)), n


def check_trials(trials):
    """Verify the generated trial list itself, not the design tables."""
    tally = defaultdict(lambda: [0, 0])
    for t in (t for t in trials if t["type"] == "observation"):
        assert 2 <= len(t["items"]) <= 4, t
        shown = defaultdict(set)
        for it in t["items"]:
            shown[it["elementRole"]].add(it["symbol"])
            tally[(it["elementRole"][1:], it["symbol"])][it["state"] == "r"] += 1
        assert all(v == set(SYMBOLS) for v in shown.values()), f"a base is missing a symbol: {t}"
    assert all(a == r for a, r in tally.values()), dict(tally)
    return dict(tally)


def build():
    preds = {}
    for neg in ("generalized", "local"):
        raw, coarse = simulate(neg), simulate(neg, True)
        if neg == "generalized":  # the paper's default must not depend on a coarsening step
            assert raw == coarse, {k: (raw[k], coarse[k]) for k in raw if raw[k] != coarse[k]}
        preds[neg] = raw

    # Zero-padded aliases sort in presentation order, so the ledger lists
    # machines in the order they first appear.
    alias = {name: f"m{i + 1:02d}" for i, (name, _) in enumerate(machines_in_order())}

    trials = [{"type": "observation", "machineSlot": alias[name],
               "items": [{"elementRole": f"e{b}", "symbol": k, "state": s} for b, s in scr for k in SYMBOLS]}
              for name, seq in machines_in_order() for scr in screens(seq)]
    probe_sym = defaultdict(lambda: SYMBOLS[0])  # alternate the symbol shown across a base's probes
    for name, kind, _, probes in TESTS:
        for p in probes:
            trials.append({"type": "probe", "machineSlot": alias[name], "elementRole": f"e{p}",
                           "symbol": probe_sym[p], "testType": kind,
                           "model": preds["generalized"][(name, p)],
                           "modelLocalNeg": preds["local"][(name, p)]})
            probe_sym[p] = SYMBOLS[1] if probe_sym[p] == SYMBOLS[0] else SYMBOLS[0]
    tally = check_trials(trials)

    config = {
        "_comment": "Exp 2b, design (b) 'level of join', one-block ledger layout. GENERATED by "
                    "design/exp2b/build_config.py; edit that, not this. Roles eA..eH are bases; each is one symbol "
                    "family (random, disjoint) that uses only 2 of its 4 symbols, and every observation of a base shows "
                    "both ('symbol': 1 and 2). Training induces AB CD EF GH < ABCD EFGH. Every machine has a mirror "
                    "twin, so every base and symbol is accepted exactly as often as rejected. Observation trials with "
                    "'items' show up to 4 results on one screen. Probes show one symbol, no outcome, and are shuffled "
                    "per subject. 'model' = join/refine prediction (generalized rejections, the paper's default); "
                    "'modelLocalNeg' = with rejections kept local.",
        "machines": {"groups": [list(range(1, 13))]},
        "elements": {"majorClasses": FAMILIES, "symbolsPerBase": len(SYMBOLS)},
        "randomization": {
            "randomizeGroupSelection": False,
            "randomizeSlotOrderWithinGroup": True,
            "randomizeElementMapping": True,
            "sameElementsAcrossBlocks": True,
            "randomizeMinorVariant": False,
            "shuffleProbes": True,
        },
        "debug": {"skipIntro": False, "skipTutorial": True, "skipTransitions": False,
                  "skipAttentionChecks": True, "attentionFailLimit": 0, "showProbeSummary": True},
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
    print("per symbol acc/rej: " + "  ".join(f"{b}{k} {a}/{r}" for (b, k), (a, r) in sorted(tally.items())))
    tr = config["blocks"][0]["trials"]
    obs = [t for t in tr if t["type"] == "observation"]
    print(f"screens: {len(tr)} = {len(obs)} observation screens "
          f"({sum(len(t['items']) for t in obs)} results) + {len(tr) - len(obs)} probes\n")
    print("model predictions (batch screens, no coarsening needed):")
    for name, kind, seq, probes in TESTS:
        cells = "  ".join(f"{p}:{preds['generalized'][(name, p)]}"
                          + ("" if preds["generalized"][(name, p)] == preds["local"][(name, p)]
                             else f"/{preds['local'][(name, p)]}") for p in probes)
        print(f"  {kind:<4} [{roles_str(seq):<11}] {cells}")
    print("  (x/y = generalized / local rejections, where they differ)\n")
    for neg in ("generalized", "local"):
        ok, n = order_robustness(preds[neg], neg)
        print(f"random training-machine orders matching these predictions, {neg} rejections: {ok}/{n}")


if __name__ == "__main__":
    report(*build())
