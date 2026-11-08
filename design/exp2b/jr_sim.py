"""Standalone join/refine learner (no external imports), written from the paper.

Lattice: a closure system over bases, stored as a set of frozensets that always
contains the singletons, TOP and the empty set, and is closed under intersection.
  close(xs)      = intersection of every type containing xs           (join / alpha)
  refine(T,t,B)  = T  u  { u & (t - B) : u in T }                       (§4.1; = insert t-B)
  coarsen(T,K)   = intersection-closure of K u bases u {TOP, {}}        (§4.2)
observe_many() adds a whole screen's observations before repairing, which is
how a 2-4 observation screen is modeled.
Per machine: t+ = close(acc), t- = close(rej) ("generalized", paper default) or
rej as seen ("local"). On t+ & t- != {} apply the §6.3 X rule, recompute all
machines (lattice is shared) until consistent.
"""
from itertools import combinations


class Lattice:
    def __init__(self, bases, types=()):
        self.bases = frozenset(bases)
        self.T = {frozenset(), self.bases} | {frozenset([b]) for b in bases}
        for t in types:
            self.T = self._with(frozenset(t))

    def _with(self, s):
        return self.T | {u & s for u in self.T} | {s}

    def close(self, xs):
        xs = frozenset(xs)
        out = self.bases
        for t in self.T:
            if xs <= t:
                out = out & t
        return out

    def refine(self, t, B):
        s = frozenset(t) - frozenset(B)
        if s in self.T:
            return False
        self.T = self._with(s)
        return True

    def coarsen(self, keep):
        L = Lattice(self.bases, keep)
        self.T = L.T

    def mid_types(self):
        return sorted(("".join(sorted(t)) for t in self.T if 1 < len(t) < len(self.bases)),
                      key=lambda s: (len(s), s))


class Learner:
    def __init__(self, bases, negatives="generalized"):
        self.L = Lattice(bases)
        self.neg = negatives
        self.ev = {}

    def bounds(self, m):
        e = self.ev.get(m, {"acc": set(), "rej": set()})
        tp = self.L.close(e["acc"]) if e["acc"] else frozenset()
        if self.neg == "generalized":
            tm = self.L.close(e["rej"]) if e["rej"] else frozenset()
        else:
            tm = frozenset(e["rej"])
        return tp, tm

    def observe(self, m, base, accepted):
        self.observe_many(m, [(base, accepted)])

    def observe_many(self, m, items):
        """Add a screen's observations together, then repair once (batch)."""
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
                if Xp & Xm:
                    raise RuntimeError(f"uniformity violated on {mm}")
                c1 = self.L.refine(tp, Xm | Xq)
                c2 = self.L.refine(tm, Xp | Xq) if self.neg == "generalized" else False
                if c1 or c2:
                    changed = True
                    break
            if not changed:
                return

    def coarsen(self):
        keep = []
        for m in self.ev:
            keep += [t for t in self.bounds(m) if t]
        self.L.coarsen(keep)

    def predict(self, m, base):
        tp, tm = self.bounds(m)
        return "ACC" if base in tp else "REJ" if base in tm else "?"
