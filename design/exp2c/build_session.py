"""Build the Exp 2c config from the plan in plan_check.py (edit the plan there):

  public/data/blocks-config-exp2c.json   the session: flat practice, then the hierarchy
                                         block (exp2.html?config=exp2c; add &test=1 for
                                         the engine's test mode: no intro or practice,
                                         elements A, B, C... in order)

plan_check.check() runs first. The conjunctive design has its own copy of these scripts
in design/exp2-conjunctive.

Elements: within a block every role is its own symbol family (there are 20, of four symbols
each). The session needs 12 + 8, and the practice and the block, which follow each other,
share none (elements.drawPerBlock). Labels are letters (elements.labels = "letters"), drawn per
session: the elements of a base type ("types" in a block, "groups" in the practice) get
neighbouring letters (user, 2026-12-17), each run of letters at a random place in the
alphabet.

One block (user, 2026-12-22: "we are entirely doing away with part 2. ... Everything is on
part 1"); the second is kept in plan_check.py as a record only.

Machines: the block draws six from 19 (machines.drawPerBlock), and the practice takes
three of the rest, so no machine appears twice. 13-19 were drawn for this
(design/machines; src/Machines has them under the originals' names; user, 2026-12-17: "we
can add one more machine too since we are creating new"). Elements may carry over from an
earlier block (user, 2026-12-17: "share elements"): a block's "known" types are the earlier
block's elements of the same names (sharedElements in the config).

One cell per screen (user, 2026-12-17): an observation screen shows everything a machine
accepts, or everything it rejects, as a list to scroll ("screens": "list"), in the
block's "order" from plan_check. Predictions, outcomes and attention checks are one per
screen. Machine aliases follow the order machines first appear, so History rows fill
from the top.

Outcomes (user, 2026-12-17): "outcomes": "atEnd" holds every prediction's outcome back
until the last prediction is answered; the engine then shows them one by one, in the
order they were asked (experiment2.js, outcomesAtEnd). A page that only says "Prediction
2 of 3" comes before every prediction and is clicked through, so the next question can't be
mistaken for the same page. The practice does the same. "bonus": how many right
predictions earn it.

Each question carries three model predictions: 'model' (jr_sim's clash rule),
'modelLocalNeg' (idle results stay local) and 'modelLargerGivesWay' (in a clash the
larger group gives way), and what it is for ('testType': critical, easy or control).
Block 1 also asks about elements on training machines (plan_check "more"; user,
2026-12-22). In real sessions a block's questions on the test machine come first in a
random order (the engine shuffles a run of questions on one machine), then those others
in a random order ('shuffleGroup' puts them in one run). Test mode keeps the config order.

Run:  python3 design/exp2c/build_session.py
"""
import json
from pathlib import Path

import plan_check as pc

DATA = Path(__file__).resolve().parents[2] / "public" / "data"
FAMILIES = list("ABCDEFGHIJKLMNOPQRST")

# The practice's sort-and-reveal task is off for now (user, 2026-12-10). Set True to
# bring it back (the runner then runs it after the Workbench tour).
PRACTICE_SORT = False

# Attention checks (user, 2026-12-17): five, all about a pair: "have these two elements
# behaved the same way on every machine that has tested both?" (wording since 2026-12-22,
# user: say the checks are about machines where both were tested). The "did this machine activate with this
# element?" kind is gone, from the practice too. With A = AB, B = CDE, C = FG, the tree is
# [[A, B], C], and two checks are about its two splits: one element from A and one from B,
# and one from B and one from C. The other three: within B, within another type, and between
# two other types.
# A pair is only asked about when every machine has been tested with both elements or with
# neither (user, 2026-12-17: a machine that has shown one of the two makes the question
# ambiguous); check_same() refuses anything else. No check asks about an element on the
# screen just before it, none comes after the first prediction, and none asks about A and F
# together: that would hint at the bigger type.
# Each entry: (after this many screens of the block, element, element, designed answer, what
# the pair is).
CHECKS = {
    "Hierarchy block": [
        (3, "C", "E", "yes", "within B"),            # alike on M1 and M2
        (6, "D", "G", "no", "B and C"),              # alike on M2, different on M1
        (8, "J", "K", "no", "two other types"),      # different on M4
        (10, "K", "L", "yes", "within another type"),  # alike on M4 and M6
        (12, "B", "C", "no", "A and B"),             # alike on M1 and M2, different on M3 and M5
    ],
    # Dropped with block 2 (2026-12-22); unused.
    # [[A, B], [C], [D, E]] with A = AB, B = CD, C = E, D = FG, E = HI: one check for each
    # split under the top group that a check can reach, one within B, one within another
    # type. C (E) can't be in a check: M6 and M7 show it with one side only.
    "Hierarchy block 2": [
        (5, "B", "I", "no", "AB and DE"),          # different on M1
        (8, "B", "D", "no", "A and B"),            # alike on M1 and M3, different on M2
        (11, "G", "I", "no", "D and E"),           # alike on M1 and M3, different on M4
        (14, "C", "D", "yes", "within B"),         # alike on M1, M2, M3 and M5
        (17, "A", "B", "yes", "within another type"),  # alike on M1, M2, M3, M5 and M6
    ],
}
# The practice, after the prediction practice: a guided check, then one where only the wrong
# answer can be picked, to show what a failed check looks like (as in Exp 1). Neither counts.
# Every practice pair that can be asked about by then is alike (PM3 has shown one element of
# each mixed pair), so the tooltip says when the answer would be No.
PRACTICE_ATTENTION = [("a", "b", "accept"), ("g", "h", "reject")]
# A wrong answer gets a warning and a retry; the session ends when wrong answers exceed
# this number. User, 2026-12-17: "tolerate up to 4 attention check failures" (ten checks
# then); 2026-12-22, five checks: "tolerate 2 attention check failures", so the third wrong
# answer ends it (a wrong answer on a retry counts too). None: never ends.
ATTENTION_FAIL_LIMIT = 2


# Right predictions that earn the bonus. The user's rule is two of three (2026-12-17, when
# there was one block); with three questions in each of two blocks that was four of six. With
# ten questions (user, 2026-12-22: seven in block 1, three in block 2) two thirds was seven.
# Then eleven (user, 2026-12-22: G on M6 added) and the user's cut-off, eight of eleven.
# Then block 2 went (user, 2026-12-22), and its three questions with it: eight questions,
# six of them active. User, 2026-12-22: "The cutoff should be 6 of 8. The proliferation of
# active is fine -- they don't see the answer before the end. We don't need 3 extra
# questions." So "always active" earns the bonus too; the outcomes come only after the last
# prediction (outcomes: atEnd), so nobody learns that from the answers.
# Then K and H on M1 (user, 2026-12-22): ten questions, six active and four idle. User,
# 2026-12-22: "I think the cutoff is 6 out of 10. The rest 4 don't have a clear answer" (the
# four controls, J K H on M1 and A on M4: their answers hold only if a machine accepts one
# group of the tree). All ten still count; "always active" gets six and earns it, as with
# 6 of 8 above.
BONUS_MIN_CORRECT = 6
N_QUESTIONS = 10

# Real participants (user, 2026-12-22): Prolific only. Exp 1's paid consent form ("Same as
# Exp 1": $4, about 20 minutes, a $2 bonus; since 2026-12-22 $3 and a $2 bonus, PAY below), here
# for BONUS_MIN_CORRECT right predictions of
# N_QUESTIONS), every entry saved to the server (exp2_* tables), Exp 1's debrief for
# everyone, then Prolific's completion link. Test mode (?test=1) drops all of it and saves
# nothing; it alone shows the pilot report (showProbeSummary).
# Exp 2c's own Prolific completion code (user, 2026-12-22). Set to None, the last page says
# it's missing instead of sending people to Prolific.
PROLIFIC_COMPLETION_CODE = "C13OBGTX"  # user, 2026-12-22 (https://app.prolific.com/submissions/complete?cc=C13OBGTX)
# Dollars, shown on the consent form (user, 2026-12-22: "$3 for base pay and $2 for bonus").
PAY, BONUS_PAY = 3, 2
# Minutes, shown on the consent form (user, 2026-12-22, after testing: "it takes about 15 minutes").
MINUTES = 15


def check_same(shown, x, y):
    """The answer to "have x and y behaved the same way on every machine that has tested both?", from
    shown = [(machine, element, active), ...]: Yes if every machine treated them alike, No
    if some machine treated them differently. Refused if any machine has shown only one of
    the two so far: the question would be ambiguous (user, 2026-12-17)."""
    rx = {m: a for m, e, a in shown if e == x}
    ry = {m: a for m, e, a in shown if e == y}
    assert rx and rx.keys() == ry.keys(), \
        f"{x}, {y}: ambiguous, {sorted(rx.keys() ^ ry.keys())} has shown only one of them"
    return rx == ry


def same_check(shown, x, y, roles, **extra):
    return {"type": "sameCheck", "elementRoles": roles, "same": check_same(shown, x, y), **extra}


def observation(alias, role, cell, **tag):
    """One screen: a machine with one or more elements (a whole cell of the History)."""
    items = [{"elementRole": role(b), "state": "a" if active else "r"} for b, active in cell]
    if len(items) == 1:
        return {"type": "observation", "machineSlot": alias, **items[0], **tag}
    return {"type": "observation", "machineSlot": alias, "items": items, **tag}


def role_map(block):
    """Design name -> engine role: A -> eA."""
    return {c: f"e{block['names'][c]}" for c in block["elements"]}


def aliases(block):
    """Aliases in the order machines first appear: the History's rows fill from the top."""
    machines = list(dict.fromkeys(m for m, _ in pc.screen_list(block)))
    return {name: f"m{i + 1:02d}" for i, name in enumerate(machines)}


def block_def(block, condition, earlier=()):
    """earlier: the blocks before this one, for the elements it shares with them."""
    pc.check(block)
    role = role_map(block)
    shared = {}
    for t in block.get("known", ()):
        k, src = next((k, b) for k, b in enumerate(earlier) if t in b["base_types"])
        shared.update({role[e]: [k, role_map(src)[e]] for e in t})
    tests = {name for name, *_ in block["tests"]}
    alias = aliases(block)
    preds = {label: pc.predictions(block, block["tests"], neg, cls) for label, cls, neg in pc.MODELS}

    def roles_str(seq):
        flat = pc.flat(seq)
        return " ".join([f"+{role[b][1:]}" for b, a in flat if a] + [f"-{role[b][1:]}" for b, a in flat if not a])

    checks = {n: rest for n, *rest in CHECKS[block["title"]]}
    assert len(checks) == len(CHECKS[block["title"]]), "two checks after the same screen"
    assert all(b - a >= 2 for a, b in zip(sorted(checks), sorted(checks)[1:])), "two checks with one screen between them"
    trials, shown = [], []
    for n, (name, cell) in enumerate(pc.screen_list(block), 1):
        tag = {"segment": name} if name in tests else {}
        trials.append(observation(alias[name], role.get, cell, **tag))
        shown += [(name, b, a) for b, a in cell]
        if n not in checks:
            continue
        x, y, answer, pair = checks[n]
        assert not {x, y} & {b for b, _ in cell}, f"check on {x}/{y} right after a result of one of them"
        t = same_check(shown, x, y, [role[x], role[y]], pair=pair, **tag)
        assert t["same"] == (answer == "yes"), f"pair check {x}/{y}: not {answer}"
        print(f"  check after screen {n}: {x} and {y} ({pair}): {answer}")
        trials.append(t)
    assert max(checks) <= n

    for name, seq, asked, truth in block["tests"]:
        for e in asked:
            kind = block["kinds"][e]
            trials.append({"type": "probe", "machineSlot": alias[name], "segment": name, "round": 1,
                           "elementRole": role[e], "testType": kind, "critical": kind == "critical",
                           "state": "a" if e in truth else "r",
                           "model": preds["generalized"][name][e],
                           "modelLocalNeg": preds["local"][name][e],
                           "modelLargerGivesWay": preds["larger gives way"][name][e]})
    # Questions on training machines (user, 2026-12-22), after the test machine's. No segment:
    # the engine reorders segments (shuffleTestMachines) only when a block has two or more.
    # The ones with a clear answer come first, the controls last (user, 2026-12-22: "all
    # control trials will always come after the actual 6 trials that have a correct answer").
    # The engine shuffles only within a run of one shuffleGroup, so the runs keep this order:
    # the test machine's questions, then "more-easy", then "more-control".
    more = sorted(block.get("more", ()), key=lambda q: q[2] == "control")
    for m, e, kind in more:
        trials.append({"type": "probe", "machineSlot": alias[m], "round": 1, "shuffleGroup": f"more-{kind}",
                       "elementRole": role[e], "testType": kind, "critical": False,
                       "state": "a" if e in pc.accepts(block, m) else "r",
                       "model": preds["generalized"][m][e],
                       "modelLocalNeg": preds["local"][m][e],
                       "modelLargerGivesWay": preds["larger gives way"][m][e]})
    n_asked = sum(len(asked) for _, _, asked, _ in block["tests"]) + len(block.get("more", ()))
    assert all(t["type"] == "probe" for t in trials[-n_asked:]), "the predictions must be the last trials"
    asked_kinds = [t["testType"] for t in trials[-n_asked:]]
    first_control = asked_kinds.index("control") if "control" in asked_kinds else len(asked_kinds)
    assert all(k == "control" for k in asked_kinds[first_control:]), "the controls come last"
    kinds = [t["type"] for t in trials]
    assert kinds.count("attentionCheck") == 0 and kinds.count("sameCheck") == 5
    return {
        "phase": "main",
        "condition": condition,
        "outcomes": "atEnd",
        "types": [[role[b] for b in t] for t in block["base_types"]],
        "machineRoles": {alias[name]: roles_str(seq) for name, seq in
                         block["training"] + [(n, s) for n, s, *_ in block["tests"]]},
        # role -> [earlier block, its role]: the same element (engine: drawElementsPerBlock)
        **({"sharedElements": shared} if shared else {}),
        "trials": trials,
    }


def practice_def():
    """Stages, in order (the stage is the trial's segment): watch two machines ("watch"),
    a third machine for prediction practice ("predict"), then the attention checks
    ("attention"; user 2026-12-10: after the Workbench and the predictions, since the
    checks are about types)."""
    role = lambda x: f"p{x.upper()}"  # noqa: E731
    machines = pc.PRACTICE["training"] + [pc.PRACTICE["predict"][:2]]
    alias = {name: f"p{n + 1}" for n, (name, _) in enumerate(machines)}
    trials = [observation(alias[name], role, cell, segment="watch") for name, cell in pc.screen_list(pc.PRACTICE)]
    name, seq, asked = pc.PRACTICE["predict"]
    trials += [observation(alias[name], role, [r], segment="predict") for r in seq]
    trials += [{"type": "prediction", "machineSlot": alias[name], "elementRole": role(e),
                "state": "a" if v else "r", "segment": "predict"} for e, v in asked.items()]
    # Everything in the History by then, the predictions' outcomes included.
    shown = [(n, b, a) for n, sq in pc.PRACTICE["training"] for b, a in sq] + [(name, b, a) for b, a in seq] \
        + [(name, e, v) for e, v in asked.items()]
    for x, y, answer in PRACTICE_ATTENTION:
        trials.append(same_check(shown, x, y, [role(x), role(y)], segment="attention", lockedAnswer=answer, isTutorial=True))
    assert [t["same"] for t in trials[-2:]] == [True, True], "the first is answered right, the second wrong"
    machine_roles = {alias[n]: " ".join([f"+{b.upper()}" for m, b, a in shown if m == n and a]
                                        + [f"-{b.upper()}" for m, b, a in shown if m == n and not a])
                     for n, _ in machines}
    groups = [[role(b) for b, a in seq if a == v] for _, seq in pc.PRACTICE["training"] for v in (True, False)]
    assert all(len(g) == 2 for g in groups)
    return {
        "_comment": "Practice: watch two machines over separate elements (four types of two; each History cell "
                    "is one type), a third machine for prediction practice (the Workbench shows the four types "
                    "first; outcomes after both answers), then two attention checks (the second only lets the "
                    "wrong answer be picked). GENERATED by design/exp2c/build_session.py. Families: any of the "
                    "20; the engine gives each element a symbol no block uses. Machines: 3 the blocks don't use. "
                    "'segment' is the stage.",
        "majorClasses": FAMILIES,
        "sortTask": PRACTICE_SORT,
        "outcomes": "atEnd",
        "lettersByGroup": True,
        "groups": groups,
        "machineRoles": machine_roles,
        "trials": trials,
    }


def config(blocks, *, practice, comment, participants=None):
    return {
        "_comment": comment,
        **({"participants": participants} if participants else {}),
        "screens": "list",
        # With one part, the page that shows its machines and elements (the part page,
        # user 2026-12-17) still comes before it, as "The Machines".
        "machinesPage": True,
        "bonus": {"minCorrect": BONUS_MIN_CORRECT},
        "machines": {"groups": [list(range(1, 20))], "drawPerBlock": True},
        "elements": {"majorClasses": FAMILIES, "symbolsPerBase": 1, "drawPerBlock": True, "labels": "letters"},
        "randomization": {
            "randomizeGroupSelection": False,
            "randomizeSlotOrderWithinGroup": True,
            "randomizeElementMapping": True,
            "sameElementsAcrossBlocks": False,
            "randomizeMinorVariant": False,
            "shuffleProbes": True,
            "shuffleTestMachines": True,
            "shuffleBlocks": False,
        },
        "debug": {"skipIntro": False, "skipTutorial": True, "skipTransitions": False,
                  "skipAttentionChecks": False, "attentionFailLimit": ATTENTION_FAIL_LIMIT, "showProbeSummary": False,
                  "skipPractice": practice is None},
        **({"practice": practice} if practice else {}),
        "blocks": blocks,
    }


def write(name, cfg):
    path = DATA / f"blocks-config-{name}.json"
    path.write_text(json.dumps(cfg, indent=2) + "\n")
    trials = [t for b in cfg["blocks"] for t in b["trials"]]
    print(f"wrote {path.relative_to(DATA.parents[1])}: {len(cfg['blocks'])} block(s), "
          f"{sum(len(t.get('items', [t])) for t in trials if t['type'] == 'observation')} results on "
          f"{sum(t['type'] == 'observation' for t in trials)} screens, {sum(t['type'] == 'probe' for t in trials)} questions, "
          f"{sum(t['type'] == 'sameCheck' for t in trials)} pair checks"
          + (f"; practice {len(cfg['practice']['trials'])} trials" if "practice" in cfg else ""))


GENERATED = "GENERATED by design/exp2c/build_session.py from plan_check.py; edit those, not this. "

if __name__ == "__main__":
    # One block (user, 2026-12-22: "we are entirely doing away with part 2").
    blocks = [block_def(pc.HIERARCHY, "exp2c_hierarchy")]
    assert all(len(role_map(b)) <= len(FAMILIES) for b in pc.BLOCKS), "within a block each role needs its own family"
    n_questions = sum(t["type"] == "probe" for b in blocks for t in b["trials"])
    # The cut-off is the user's (no longer two thirds, since 2026-12-22: 6 of 10).
    assert n_questions == N_QUESTIONS and 0 < BONUS_MIN_CORRECT <= n_questions
    # The same answer to every question: it earned nothing until block 2 went; since then
    # "always active" reaches the cut-off, which the user accepted (2026-12-22, above).
    for state, word in (("a", "active"), ("r", "idle")):
        n = sum(t.get("state") == state for b in blocks for t in b["trials"] if t["type"] == "probe")
        print(f"  always {word}: {n} of {N_QUESTIONS} right" + (" (earns the bonus; accepted by the user)" if n >= BONUS_MIN_CORRECT else ""))
    pc.check_practice()
    write("exp2c", config(blocks, practice=practice_def(),
                          participants={"consent": "paid", "pay": PAY, "bonusPay": BONUS_PAY, "minutes": MINUTES,
                                        "prolificCompletionCode": PROLIFIC_COMPLETION_CODE},
                          comment=GENERATED
          + "Exp 2c session, one History cell per screen: practice, then one hierarchy block (the second was dropped, "
            "2026-12-22). Roles eA..eL, "
            "the tree [[[A B] [C D E]] [F G]] with H I J and K L outside it; the test machine shows A F active, K L "
            "idle and asks C, E, D (core), B and G (easy), then J on M2 (easy, H I J are one type), J on M1, A on M4, K and H on M1 "
            "(controls). Five attention checks, "
            "every one about a pair of elements. 'state' is the outcome, shown after each block's last prediction "
            "(outcomes: atEnd)."))
    for b in blocks:
        print("  " + "   ".join(f"{a}: {r}" for a, r in b["machineRoles"].items()))
