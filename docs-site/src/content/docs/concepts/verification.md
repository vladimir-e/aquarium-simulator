---
title: Verification
description: Mechanics are built first and tuned last; validation judges whole tanks, and tests pin formulas and invariants.
---

## Build first, tune last

A mechanic is done when it works and moves the right stock in the right
direction. Tuning its constants to real-tank numbers comes after the mechanics
around it exist, because every new mechanic shifts the chemistry the old ones
were tuned against.

## Whole tanks: validation

Whole-tank behaviour is judged by running grown tanks headless, each under
[a keeper](/concepts/the-keeper/), and reading them off the run's
[history](/concepts/the-keeper/#history). `npm run validate` runs a fixed list
of cases and fails when one that should hold does not. It is the gate, and CI
runs it on every change.

**Every [preset](/reference/presets/)** is opened and kept by its own keeper,
and read at days 15, 30, 90, 180 and 300. Each reading is graded against a
plausibility band — wide, what a fishkeeper would accept — but the few with no
right value, a colony's size and a fish's mean mass among them:

| Grade | Meaning | What it does |
|---|---|---|
| Green | Inside what a real tank of that kind shows | |
| Amber | Unusual but possible — worth a look | Reported |
| Red | Not something a real tank does | Fails the run |

A preset's character sets bands of its own over the general ones, and a band can
hold for only the days a tank is settling: nitrite may stand at a ppm or so in
the starter kit's first month, and at no other time.

**Every tank grown for the scenario table** below that is no preset runs too, read
at days 15, 30 and 90 on the same bands.

**Every story the hobby tells** is a tank, a keeper whose care or neglect makes
it, and a check of what must happen. A check is a relation over the run, often
against the same tank kept well, and never a pinned number.

| Story | What must happen |
|---|---|
| A new tank cycles | Ammonia peaks and falls, nitrite after it, nitrate rises, and both toxins end under their alert lines |
| An uncycled tank poisons its fish | Ammonia and nitrite pass their lines, the fish sicken and die after the peak; the same fish in a cycled tank stay well |
| Overfeeding crashes a full tank | Waste piles up, free ammonia passes its line, oxygen sags and the fish suffocate; on the ration, or under an air pump, they live |
| Overfeeding fouls an ordinary tank | Nitrate climbs, ammonia passes its line and the fish sicken |
| Plants and algae fight for the light | Under long bright days a sparse tank ends far more covered than a planted one, whose plants hold |
| Plants grow on what they are given | With CO₂ a planting outgrows itself without it, and in the dark it dies back |
| Rock and wood change the water | In soft water limestone raises KH and GH, driftwood lowers pH |
| Alkaline water wears on tetras | Past pH 8 most neons die and the guppies beside them do not |
| Hot water cooks a tank | At 90 °F the neons, corydoras and carpet die, the guppies and java fern live; in a cool room all do |
| An old tank's pH collapses | KH runs out, pH falls and takes the angelfish but not the neons, ammonium stands harmless until a big change with harder water makes it toxic |
| A filter left off crashes the colony | The bacteria on the media die, ammonia and nitrite rise, and the colony is weeks growing back |
| A dead fish fouls the water | In a small tank its body raises ammonia, and lies long enough to be taken out |
| A stocked tank finds its population | A guppy pair, and a shrimp colony, multiply and then level off |
| A snail boom follows the food | An overfed colony ends several times a rationed one, of which a handful live on |

A check or a reading the engine does not get right yet is marked open, with the
question it leaves and how far off it is excused. It fails nothing while it stays
within that, and nothing else in its case is excused with it. Once it holds it
fails until the marker is removed, so an answered question cannot linger.

## Trying things: the scenario table

`npm run scenarios` is the same machinery for looking closer: the same tanks — a
cold room and a hot one, soft water left to run out, a pair left to breed — run
for any length, their readings graded on the same bands and none of it a verdict.
Per-action flags replay a tank under a different keeper: more food, no water
changes, extra fish, a heater that fails. A run saved as a baseline can be
diffed against a later one, so a change shows as the few readings it moved.
A constant is never moved during build-out just to turn a cell green.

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

The scenario table and its bands live under `src/cli/scenarios/`, the validation
cases under `src/cli/validate/`, the invariant tests under
`src/simulation/tests/`, and the constants under `src/simulation/config/`.
