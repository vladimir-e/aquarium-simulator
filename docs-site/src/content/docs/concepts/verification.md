---
title: Verification
description: Mechanics are built first and tuned last; the scenario runner judges whole tanks, and tests pin formulas and invariants.
---

## Build first, tune last

A mechanic is done when it works and moves the right stock in the right
direction. Tuning its constants to real-tank numbers comes after the mechanics
around it exist, because every new mechanic shifts the chemistry the old ones
were tuned against.

## Whole tanks: the scenario runner

Whole-tank behaviour is judged by running grown tanks headless — some of them
[presets](/reference/presets/), the rest grown to press one mechanic: a cold room
and a hot one, soft water left to run out, a pair left to breed, snails overfed —
each under [a keeper](/concepts/the-keeper/), read off the run's [history](/concepts/the-keeper/#history) at fixed days and always on the last one. Each reading but the
sizes with no right value, a colony's and a fish's mean mass, is graded against a
plausibility band:

| Grade | Meaning |
|---|---|
| Green | Inside what a real tank of that kind shows |
| Amber | Unusual but possible — worth a look |
| Red | Not something a real tank does |

Per-action flags replay a tank under a different keeper: more food, no water
changes, extra fish, a heater that fails. A run saved as a baseline can be
diffed against a later one, so a change shows as the few readings it moved.
Amber and red are questions to reason about, not failures to fix — a constant is
never moved during build-out just to turn a cell green.

## Tests: formulas and invariants

The test suite pins what holds regardless of tuning:

| Kind | Example |
|---|---|
| Formula | A function computes what it says |
| Scaling | Doubling capacity doubles flow |
| Conservation | Carbon, nitrogen and every mineral close across rot, the nitrogen chain, every body and the gases |
| Soundness | No reading goes NaN or infinite |
| Determinism | The same seed runs the same life |

A test never pins a whole-tank outcome or a coefficient's value; those move
every time a mechanic lands. The one place that states outcomes is the presets'
own tests, and it states them as relations: the starter kit's fish live under its
keeper and die without the water changes.

## Source

The scenario runner and its bands live under `src/cli/scenarios/`, the invariant
tests under `src/simulation/tests/` — those that run over the scenario tanks
under `src/cli/__tests__/` — and the constants under
`src/simulation/config/`.
