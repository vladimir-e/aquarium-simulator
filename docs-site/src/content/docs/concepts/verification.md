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

A planting is graded on the plants that died, as a share of those it started
with. A keeper's thinning and trimming move its head count and never that.

A preset's character sets bands of its own over the general ones, and a band can
hold for only the days a tank is settling: nitrite may stand at a ppm or so in
the starter kit's first month, and at no other time.

**Every tank grown for the scenario table** below that is no preset runs too, read
at days 15, 30 and 90 on the same bands.

**Every story the hobby tells** is a tank, a keeper whose care or neglect makes
it, and a check of what must happen. A check is a relation over the run, often
against the same tank kept well, and never a pinned number.

| Story | What must happen | Open: not so yet |
|---|---|---|
| A new tank cycles | In a 10 gal kit stocked with six guppies on its first evening ammonia peaks and falls, nitrite peaks after it and falls to under a quarter of that, nitrate rises, and both toxins end under their alert lines | |
| One kind starts a tank and another keeps it | *Nitrosomonas* are most of the same new tank's ammonia oxidisers for its first four weeks and under a tenth of an established one's, which stands clearly less nitrite after a spill of ammonia than it would settled on them alone | |
| An overdosed fishless cycle sticks | In soft water the buffer is spent and nitrite piles up and stays; on the same doses hard water, or half of it changed a week, sees the cycle through | |
| An uncycled tank poisons its fish | Nitrite stands past its line for ten days and more, free ammonia passes its own, the fish sicken and most die; the same fish in a cycled tank all live | |
| Overfeeding crashes a full tank | On five times its usual food waste piles up to more than twice the usual's before the first fish die, nitrite and free ammonia pass their lines, oxygen falls under what its fish need and they suffocate; on the usual none of it happens, and under an air pump they live | |
| Overfeeding fouls an ordinary tank | On five times its usual food nitrite passes its line, what rots uses up the oxygen, and most of the fish die inside two months | Nitrate climbs to over three times what the usual leaves while every fish still lives |
| Plants and algae fight for the light | Under long bright days a sparse tank ends covered, over three times as far as a planted one, whose water stays clear and whose plants hold | |
| Plants grow on what they are given | With CO₂ a planting grows half again as large in six weeks and outgrows itself without it, and in the dark it dies back | |
| A carpet closes | Planted in tufts under CO₂, bare floor still shows at four weeks and none at eight | |
| A carpet without CO₂ | Bare floor still shows at three months | None shows at six |
| A carpet nobody trims | | It stops thickening once it has closed the floor |
| A sword goes unfed | | In bare gravel, given only light and top-offs, it stops growing and pales within four months |
| Film smothers slow growers | Left alone, film coats most of everything, and the ferns and anubias under it have stopped growing by the fifth month and lose ground from there; wiped each week, they at least double | |
| Plants sit out a blackout | A week costs none its life, and they green up over the weeks after, not the days; in the dark for good none goes in ten days, all go inside ten weeks, the carpet first and the anubias last | |
| Rock and wood change the water | In soft water limestone raises KH and GH, driftwood lowers pH and spends KH | |
| Alkaline water wears on tetras | Past pH 8 what neons do not die are left under a quarter of their health, and the guppies beside them next to untouched; in soft water no neon is lost or worn | |
| Hot water cooks a tank | At 90 °F the neons, corydoras and carpet die, and the java fern and as many guppies live as in a cool room, give or take one to old age; in the cool room all but the old do | |
| A heater fails in winter | Off for one night it costs no fish; left off in a 59 °F room, every neon is dead within the week and the guppies and corydoras are still there | |
| A heater sticks on | The water passes 100 °F and every fish is dead within two days; on a steady heater none is | |
| An old tank's pH collapses | KH runs out, pH falls and the cycle stalls on ammonium, not nitrite; it stands harmless to the neons and corydoras until a big change with harder water makes it toxic within the day | The acid takes the angelfish; some of the hardy fish come through the rescue |
| A filter left off four days | More than half the bacteria on its media sit it out, against what keepers say, but nothing works on the ammonia while it stands: ammonia and nitrite rise past anything the tank stood at before, and what died is weeks growing back | |
| A dead fish fouls the water | In a small tank its body raises ammonia; it lies whole for a day, and taken out that evening it leaves under half as much | |
| The dead are eaten | A neon dead in a community is all but gone in two days, and a fish dead alone lies there for days | |
| A filter clogs | On three times the food a canister nobody opens slows by a fifth and more, and a rinse brings the flow back for a little of the colony | |
| A stopped filter goes septic | What rots in it raises the ammonia of the day it restarts, and not if it is rinsed first | |
| Soil binds phosphate | Under fish it holds the water at less than half what gravel leaves | |
| Iron rusts out | Dosed with nothing growing it is all but gone in two weeks, and a bed charged with it gives it back to airless water | |
| A stocked tank finds its population | A guppy pair multiplies; a shrimp colony grows and levels off | The guppies level off inside ten months |
| A guppy colony eats its young | Past its first year its numbers hold, though several times as many young are born as it has fish | |
| Egg-layers raise a few | A pair of neons in soft water and one of corydoras, left with their eggs, raise a few fry and never fill the tank | |
| A snail boom follows the food | On three pinches a day a colony booms and ends several times what one pinch feeds; where a careful keeper leaves nothing over they dwindle | |
| A sunny window goes green | Overfed, fertilised and unplanted, a new tank's water is green inside eight weeks; without the fertiliser and fed one pinch it stays clearer, and under an ordinary lamp clear | Without the fertiliser it still greens inside four months; swords and hairgrass keep it clear |
| Small water forgives less | The same six fish put into a new nano and a new 75 gal make ammonia and nitrite peak several times higher in the nano; most neons die of it there and all live in the big tank, and guppies, among the hardiest fish there are, stay well in both | |
| Big water holds its heat | Its heater dead in a cold room, a nano is halfway to the room by morning, and a 75 gal takes more than twice as long | |
| Still water starves | A crowded tank whose filter stops is short of oxygen within the day, and not with the filter running or an air stone in | |
| Cold slows rot | Food left lying a day rots half again as fast at 28 °C as at 18, and leaves half again the ammonia | |
| Fresh soil leaches | Ammonia passes 1 ppm in its first three weeks and is gone inside two months; with no water changed nitrite stands many times its line and neons put in on day 1 die, and those put in after six weeks of big water changes live through a cycle a tenth as high at most; over gravel there is no ammonia | |

A check or a reading the engine does not get right yet is marked open, with the
question it leaves and how far off it is excused. It fails nothing while it stays
within that, and nothing else in its case is excused with it. Once it holds it
fails until the marker is removed, so an answered question cannot linger.

Where what happens turns on a draw, who dies or what hatches, a story is told on
several seeds and a check holds only where it holds on all of them. Each seed costs
the story's run over again.

A story's keeper feeds [a pinch](/concepts/the-keeper/#a-pinch), and one who
overfeeds, so many of them.

Whatever the case, a [fault](/concepts/the-tick/#a-fault) anywhere in a run, in the
tank's making or after, fails it.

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
keeper, and without the water changes its nitrate climbs to several times as much.

## Source

The bands live under `src/readings/`, the scenario table and what each preset
asks over them under `src/cli/scenarios/`, the validation cases under
`src/cli/validate/`, and the invariant tests under `src/simulation/tests/`.
