"""Write one CSV per part of the Exp 2c session (user, 2026-12-17; one part since 2026-12-22,
"we are entirely doing away with part 2"), read from the session file
the experiment runs (public/data/blocks-config-exp2c.json; run build_session.py first after a
design change):

  design/exp2c/exp2c-part1.csv

Each has two tables, one under the other:
  1. Machines and elements: what each machine did with each element it shows (active or
     idle). On the test machine, the asked elements are marked "asked", with the outcome
     shown after the last prediction.
  2. Sequence: every screen in order. An observation screen is one machine with a list of
     elements, all with the same result. Then the attention checks (with the right answer),
     the predictions, and the outcomes shown at the end. "First time shown" lists the
     elements that appear for the first time on that screen.

Letters are the design's names, as test mode (?test=1) shows them; real sessions draw random
letters. Machines: the design's name (M1 ...) and the number test mode shows (real sessions
draw random pictures).

Run:  python3 design/exp2c/build_csv.py
"""
import csv
import json
from pathlib import Path

import build_session as bs
import plan_check as pc

HERE = Path(__file__).resolve().parent
CONFIG = HERE.parents[1] / "public/data/blocks-config-exp2c.json"
STATE = {"a": "active", "r": "idle"}


def letter(role):
    return role[1:]  # eA -> A (test mode shows the role's name)


def part_rows(n, block, plan, first_number):
    aliases = sorted(block["machineRoles"])
    design = {alias: name for name, alias in bs.aliases(plan).items()}
    number = {alias: first_number + i for i, alias in enumerate(aliases)}
    tests = {name for name, *_ in plan["tests"]}
    probes = [t for t in block["trials"] if t["type"] == "probe"]

    shown = {alias: {} for alias in aliases}  # alias -> element -> state
    for alias, roles in block["machineRoles"].items():
        for r in roles.split():
            shown[alias][r[1:]] = STATE["a" if r[0] == "+" else "r"]
    for t in probes:
        shown[t["machineSlot"]][letter(t["elementRole"])] = f"asked: {STATE[t['state']]}"
    elements = sorted({letter(r) for t in block["types"] for r in t})
    type_of = {letter(r): "".join(letter(x) for x in t) for t in block["types"] for r in t}

    rows = [[f"Exp 2c, part {n}: {plan['title']}"],
            [f"Types: {', '.join(''.join(letter(r) for r in t) for t in block['types'])}. "
             "Letters as in test mode; real sessions draw random letters and machine pictures."
             + (f" {' and '.join(sorted(letter(r) for r in block['sharedElements']))} are the same elements as in part 1"
                " (same symbols and letters)." if block.get("sharedElements") else "")],
            [],
            ["1. Machines and elements"],
            ["Machine", "Test-mode machine", "Kind", *elements],
            ["Type", "", "", *(type_of[e] for e in elements)]]
    for alias in aliases:
        name = design[alias]
        rows.append([name, number[alias], "test" if name in tests else "training",
                     *(shown[alias].get(e, "") for e in elements)])

    rows += [[], ["2. Sequence"],
             [("Real sessions ask the test machine's questions first, in a random order, then the other questions "
               "with a clear answer, then the controls in a random order; test mode keeps the order below. "
               if any(t.get("shuffleGroup") for t in probes)
               else "Predictions come in a random order in real sessions. ")
              + "The outcomes follow in the order asked."],
             ["Step", "Screen", "Machine", "Test-mode machine", "Result", "Elements", "First time shown"]]
    seen, step, obs = set(), 0, 0
    for t in block["trials"]:
        step += 1
        if t["type"] == "observation":
            obs += 1
            items = t.get("items") or [{"elementRole": t["elementRole"], "state": t["state"]}]  # one element: no list
            elems = sorted(letter(it["elementRole"]) for it in items)
            states = {it["state"] for it in items}
            assert len(states) == 1, "an observation screen mixes results"
            new = [e for e in elems if e not in seen]
            seen.update(elems)
            rows.append([step, f"observation {obs}", design[t["machineSlot"]], number[t["machineSlot"]],
                         STATE[states.pop()], " ".join(elems), " ".join(new)])
        elif t["type"] == "sameCheck":
            x, y = (letter(r) for r in t["elementRoles"])
            rows.append([step, "attention check: have these behaved the same way?", "", "",
                         f"right answer: {'Yes' if t['same'] else 'No'}", f"{x} and {y}", ""])
        elif t["type"] == "probe":
            e = letter(t["elementRole"])
            new = [e] if e not in seen else []
            seen.add(e)
            rows.append([step, "prediction", design[t["machineSlot"]], number[t["machineSlot"]],
                         "asked", e, " ".join(new)])
        else:
            raise ValueError(f"unexpected trial type {t['type']}")
    for t in probes:
        step += 1
        rows.append([step, "outcome (after the last prediction)", design[t["machineSlot"]],
                     number[t["machineSlot"]], STATE[t["state"]], letter(t["elementRole"]), ""])
    return rows, len(aliases)


if __name__ == "__main__":
    config = json.loads(CONFIG.read_text())
    assert [b["condition"] for b in config["blocks"]] == ["exp2c_hierarchy"]
    first = 1
    for n, (block, plan) in enumerate(zip(config["blocks"], pc.BLOCKS), 1):
        rows, used = part_rows(n, block, plan, first)
        first += used
        path = HERE / f"exp2c-part{n}.csv"
        with path.open("w", newline="", encoding="utf-8") as f:
            csv.writer(f).writerows(rows)
        print(f"wrote {path.relative_to(HERE.parents[1])}: {used} machines, "
              f"{sum(1 for r in rows if len(r) > 1 and str(r[1]).startswith('observation'))} observation screens")
