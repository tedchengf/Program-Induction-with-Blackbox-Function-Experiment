"""Build the conjunctive (overlapping types) config from plan_check.py in this folder:

  public/data/blocks-config-exp2-conjunctive.json   the flat practice, then the
                                                     conjunctive block
                                                     (exp2.html?config=exp2-conjunctive)

Saved from Exp 2c on 2026-12-17 (it was block 2 there); see plan_check.py. The block is
the one that ran in the Exp 2c session: 13 elements (one symbol family each, letters as
labels, drawn per session), 3 machines, one result per screen, five attention checks,
one prediction with its outcome shown right after the answer.

Run:  python3 design/exp2-conjunctive/build_session.py
"""
import json
from pathlib import Path

import plan_check as pc

DATA = Path(__file__).resolve().parents[2] / "public" / "data"
FAMILIES = list("ABCDEFGHIJKLMNOPQRST")

# The practice's sort-and-reveal task is off for now (user, 2026-12-10). Set True to
# bring it back (the runner then runs it after the Workbench tour).
PRACTICE_SORT = False

# Attention checks (user, 2026-12-10): per block, three about an outcome ("did this
# machine activate or stay idle with this element?") and two about a pair ("have these
# two elements behaved the same way on every machine so far?"). None after the
# prediction: it is always the last trial.
# Spread and targets follow Exp 1 (blocks-config-4obj.json: 6 checks in 27 trials, one
# every 3-6 screens, the first after a few results, the last inside the target machine's
# screens shortly before the prediction; they asked about the target category's members
# on each machine, the critical element's result on the source machine, and a filler).
# Here: results that carry the structure the question rests on, plus a neutral check.
# The user approved the overlap block's arrangement (2026-12-10: "perfect"); the
# positions below go with the mixed orders in plan_check (picked together with them).
# Each entry: (after this many results of the block, check, designed answer), where a
# check is
#   ("outcome", machine, element)   answered by what that machine did
#   ("same", element, element)      answered by the results so far (check_same)
# An outcome check never asks about the result on the screen just before it, and the
# last check sits in the test machine's last run (as in Exp 1).
CHECKS = {
    "Conjunctive block": [
        (4, ("outcome", "M1", "V"), "idle"),      # V idle on M1 (neutral: a filler)
        (8, ("outcome", "M1", "B"), "active"),    # B active on M1 (M1's group is ABCDE; B never meets M2)
        (14, ("same", "C", "E"), "yes"),          # C and E: alike on M1 and M2 (the overlap acts as one)
        (16, ("outcome", "M2", "Z"), "idle"),     # Z idle on M2 (neutral: a filler)
        (18, ("same", "A", "C"), "no"),           # A and C: alike on M1, not on the test machine
    ],
}
# The practice, after the prediction practice: Exp 1's two outcome checks (the first lets
# only the correct answer be picked, the second only the wrong one, to show what a failed
# check looks like) with a guided pair check between them. None of them count.
PRACTICE_ATTENTION = [("outcome", "PM1", "a", "accept"), ("same", "a", "b", "accept"), ("outcome", "PM1", "b", "reject")]
# A wrong answer gets a warning and a retry; the session ends when wrong answers exceed
# this number (Exp 1's setting: the second wrong answer ends it). None: never ends.
ATTENTION_FAIL_LIMIT = 1


def check_same(shown, x, y):
    """The answer to "have x and y behaved the same way on every machine so far?", from
    shown = [(machine, element, active), ...]: No if some machine treated them
    differently; Yes if both were tested on the same machines, alike on each. Anything
    else (one untested where the other was) has no clear answer and is refused."""
    rx = {m: a for m, e, a in shown if e == x}
    ry = {m: a for m, e, a in shown if e == y}
    if any(rx[m] != ry[m] for m in rx.keys() & ry.keys()):
        return False
    assert rx and rx.keys() == ry.keys(), f"{x}, {y}: no clear answer from {rx} and {ry}"
    return True


def outcome_check(alias, shown, machine, element, tagged_role, **extra):
    past = [a for m, e, a in shown if m == machine and e == element]
    assert past, f"attention check asks about {element} on {machine}, not shown yet"
    return {"type": "attentionCheck", "machineSlot": alias, "elementRole": tagged_role,
            "state": "a" if past[0] else "r", **extra}


def same_check(shown, x, y, roles, **extra):
    return {"type": "sameCheck", "elementRoles": roles, "same": check_same(shown, x, y), **extra}


def observation(alias, role, result, **tag):
    b, active = result
    return {"type": "observation", "machineSlot": alias, "elementRole": role, "state": "a" if active else "r", **tag}


def role_map(block):
    """Design name -> engine role: A -> eA."""
    return {c: f"e{block['names'][c]}" for c in block["elements"]}


def block_def(block, condition):
    pc.check(block)
    role = role_map(block)
    tests = {name for name, *_ in block["tests"]}
    # Aliases in the order machines first appear: the History's rows fill from the top.
    machines = list(dict.fromkeys(m for m, _ in block["order"]))
    alias = {name: f"m{i + 1:02d}" for i, name in enumerate(machines)}
    preds = {label: pc.predictions(block, block["tests"], neg, cls) for label, cls, neg in pc.MODELS}

    def roles_str(seq):
        flat = pc.flat(seq)
        return " ".join([f"+{role[b][1:]}" for b, a in flat if a] + [f"-{role[b][1:]}" for b, a in flat if not a])

    checks = {n: (c, answer) for n, c, answer in CHECKS[block["title"]]}
    assert len(checks) == len(CHECKS[block["title"]]), "two checks after the same result"
    assert all(b - a >= 2 for a, b in zip(sorted(checks), sorted(checks)[1:])), "two checks too close together"
    last_run = len(block["order"][-1][1])
    n_screens = len(pc.screen_list(block["order"]))
    assert n_screens - last_run < max(checks) < n_screens, "the last check belongs in the test machine's last run"
    trials, shown = [], []

    def show(name, r, **tag):
        trials.append(observation(alias[name], role[r[0]], r, **tag))
        shown.append((name, r[0], r[1]))
        if len(shown) in checks:
            (kind, *what), answer = checks[len(shown)]
            if kind == "outcome":
                m, e = what
                t = outcome_check(alias[m], shown, m, e, role[e], **tag)
                assert (m, e) != shown[-1][:2], f"check on {e} right after its result"
                assert {"a": "active", "r": "idle"}[t["state"]] == answer, f"check on {e}: not {answer}"
            else:
                x, y = what
                t = same_check(shown, x, y, [role[x], role[y]], **tag)
                assert t["same"] == (answer == "yes"), f"pair check {x}/{y}: not {answer}"
            trials.append(t)

    for name, run in block["order"]:
        for r in run:
            show(name, r, **({"segment": name} if name in tests else {}))
    for name, seq, asked, truth in block["tests"]:
        for e in asked:
            trials.append({"type": "probe", "machineSlot": alias[name], "segment": name, "round": 1,
                           "elementRole": role[e], "testType": name,
                           "state": "a" if e in truth else "r",
                           "model": preds["generalized"][name][e],
                           "modelLocalNeg": preds["local"][name][e],
                           "modelLargerGivesWay": preds["larger gives way"][name][e]})
    assert max(checks) < len(shown), "a check would come after the prediction"
    assert trials[-1]["type"] == "probe", "the prediction must be the last trial"
    kinds = [t["type"] for t in trials]
    assert kinds.count("attentionCheck") == 3 and kinds.count("sameCheck") == 2
    return {
        "phase": "main",
        "condition": condition,
        "machineRoles": {alias[name]: roles_str(seq) for name, seq in
                         block["training"] + [(n, s) for n, s, *_ in block["tests"]]},
        "trials": trials,
    }


def practice_def():
    """Stages, in order (the stage is the trial's segment): watch two machines ("watch"),
    a third machine for prediction practice ("predict"), then the attention checks
    ("attention"; user 2026-12-10: after the Workbench and the predictions, since the
    pair check is about types)."""
    role = lambda x: f"p{x.upper()}"  # noqa: E731
    machines = pc.PRACTICE["machines"] + [pc.PRACTICE["predict"][:2]]
    alias = {name: f"p{n + 1}" for n, (name, _) in enumerate(machines)}
    trials = [observation(alias[name], role(r[0]), r, segment="watch") for name, run in pc.PRACTICE["order"] for r in run]
    name, seq, asked = pc.PRACTICE["predict"]
    trials += [observation(alias[name], role(r[0]), r, segment="predict") for r in seq]
    trials += [{"type": "prediction", "machineSlot": alias[name], "elementRole": role(e),
                "state": "a" if v else "r", "segment": "predict"} for e, v in asked.items()]
    # Everything in the History by then, the predictions' outcomes included.
    shown = [(n, b, a) for n, sq in pc.PRACTICE["machines"] for b, a in sq] + [(name, b, a) for b, a in seq] \
        + [(name, e, v) for e, v in asked.items()]
    for kind, x, y, answer in PRACTICE_ATTENTION:
        extra = {"segment": "attention", "lockedAnswer": answer, "isTutorial": True}
        if kind == "outcome":
            trials.append(outcome_check(alias[x], shown, x, y, role(y), **extra))
        else:
            trials.append(same_check(shown, x, y, [role(x), role(y)], **extra))
    machine_roles = {alias[n]: " ".join([f"+{b.upper()}" for m, b, a in shown if m == n and a]
                                        + [f"-{b.upper()}" for m, b, a in shown if m == n and not a])
                     for n, _ in machines}
    groups = [[role(b) for b, a in seq if a == v] for _, seq in pc.PRACTICE["machines"] for v in (True, False)]
    assert all(len(g) == 2 for g in groups)
    return {
        "_comment": "Practice: watch two machines over separate elements (four types of two; each History cell "
                    "is one type), a third machine for prediction practice (the Workbench shows the four types "
                    "first), then three attention checks (outcome, pair, and an outcome check that only lets the "
                    "wrong answer be picked). GENERATED by design/exp2-conjunctive/build_session.py. Families: any of the "
                    "20; the engine gives each element a symbol no block uses. Machines: 3 the blocks don't use. "
                    "'segment' is the stage.",
        "majorClasses": FAMILIES,
        "sortTask": PRACTICE_SORT,
        "groups": groups,
        "machineRoles": machine_roles,
        "trials": trials,
    }


def config(blocks, *, practice, comment):
    return {
        "_comment": comment,
        "machines": {"groups": [list(range(1, 13))], "drawPerBlock": True},
        "elements": {"majorClasses": FAMILIES, "symbolsPerBase": 1, "randomSymbol": True, "labels": "letters"},
        "randomization": {
            "randomizeGroupSelection": False,
            "randomizeSlotOrderWithinGroup": True,
            "randomizeElementMapping": True,
            "sameElementsAcrossBlocks": True,
            "randomizeMinorVariant": False,
            "shuffleProbes": True,
            "shuffleTestMachines": True,
            "shuffleBlocks": False,
        },
        "debug": {"skipIntro": False, "skipTutorial": True, "skipTransitions": False,
                  "skipAttentionChecks": False, "attentionFailLimit": ATTENTION_FAIL_LIMIT, "showProbeSummary": True,
                  "skipPractice": practice is None},
        **({"practice": practice} if practice else {}),
        "blocks": blocks,
    }


def write(name, cfg):
    path = DATA / f"blocks-config-{name}.json"
    path.write_text(json.dumps(cfg, indent=2) + "\n")
    trials = [t for b in cfg["blocks"] for t in b["trials"]]
    print(f"wrote {path.relative_to(DATA.parents[1])}: {len(cfg['blocks'])} block(s), "
          f"{sum(t['type'] == 'observation' for t in trials)} results, {sum(t['type'] == 'probe' for t in trials)} questions, "
          f"{sum(t['type'] == 'attentionCheck' for t in trials)} outcome checks, "
          f"{sum(t['type'] == 'sameCheck' for t in trials)} pair checks"
          + (f"; practice {len(cfg['practice']['trials'])} trials" if "practice" in cfg else ""))


GENERATED = "GENERATED by design/exp2-conjunctive/build_session.py from plan_check.py; edit those, not this. "

if __name__ == "__main__":
    block = block_def(pc.OVERLAP, "exp2_conjunctive")
    pc.check_practice()
    write("exp2-conjunctive", config([block], practice=practice_def(), comment=GENERATED
          + "Exp 2 conjunctive design: practice, then one block (roles eA..eZ: groups ABCDE and CDEFG, fillers "
            "UVW and XYZ; the test shows A G active, C E idle and asks D). Five attention checks (three outcome, "
            "two pair). 'state' is the outcome shown after the answer."))
    print("  " + "   ".join(f"{a}: {r}" for a, r in block["machineRoles"].items()))
