---
title: "Presets"
description: "Nine tanks to open: each one a recipe the engine grew from an empty tank, handed over with the keeper that looks after it."
---

A preset is a recipe: a tank as it was bought, and everything done to it since.
Nothing in it says how much ammonia is in the water or how big the colony is.
The engine lives the recipe out hour by hour, from an empty tank filled at the
tap, and what it grows into is the preset.

## The tanks

| Preset | Age | What it is |
|---|---|---|
| `bare` | new | 40 L of tap water, and no kit at all |
| `starter-kit` | 2 weeks | 20 L on a sponge filter with no heater, six guppies in from the second day. Ammonia stands near 0.1 ppm and nitrite is only starting. A water change every other day holds nitrite near 0.5 ppm; stop the changes and it peaks over 2, which the guppies live through, and nitrate climbs month after month with nothing to take it out |
| `aquascape-start` | 3 weeks | 60 L on aqua soil under bright light and CO₂, two carpets and a fern just rooting. No fish, and hardly a nitrifier |
| `community` | 7 months | 285 L on a canister: angelfish, neons, guppies and corydoras over easy plants |
| `low-tech-planted` | 6 months | 75 L on aqua soil, swords and epiphytes under a modest light, neons and corydoras |
| `nano-shrimp` | 5 months | 38 L on a sponge filter, a cherry shrimp colony breeding among ferns and anubias |
| `high-tech` | 6 months | 150 L of bright light, CO₂ and daily dosing. Its keeper feeds only what the fish eat, and its plants take the ammonia, so the filter holds almost no colony |
| `overcrowded` | 6 months | 110 L holding over a gram of fish a litre, its angelfish bought grown. A change every third day keeps the hardness its nitrifiers spend; fed and otherwise left, the KH runs out, the pH falls under what its fish bear, the first bodies foul the water, and they are all dead inside seven weeks |
| `daily-changes` | 6 months | 110 L with half its water changed every day, its bed vacuumed, its filter rinsed under the tap each week and its media replaced every month: tap water, a bare bed, and next to no colony in its filter |

## Status

| Tank | Status | Why |
|---|---|---|
| `starter-kit` | settled | It buys its guppies at the shop's seven months, about half their grown length, and on its water changes they live through the cycle |
| `overcrowded` | settled | Its oxygen is the crowd's: under its own keeper it dips below the 4 mg/L alert, to 3.8 or 3.9, on about 17 days in 30, and the alert is raised. That is the tank; the first of its fish is harmed under 3.2 |
| The rest | settled | Each grows into what its line promises, and the tests hold it to that |

## What a recipe holds

| Part | Contents |
|---|---|
| Tank | Capacity, kit, bed, hardscape, tap and room — what `createSimulation` takes |
| Life | A [schedule](/concepts/the-keeper/#a-schedule) from day 1: planting, the cycle, stocking in steps, and the routine kept up between, each chore first done when its own period is up |
| Age | Days the life runs before the tank is handed over |
| Keeper | The routine whoever opens the tank goes on with, on the days it already falls on |
| Random seed | The tank's draws, so it grows the same way every time |

A recipe is plain data and serializes. The life and the keeper are written apart
because they need not agree: a tank grown well can be handed to a keeper who
neglects it.

## Opening one

```ts
import { openPreset } from 'aquarium-simulator/presets';
import { runForward } from 'aquarium-simulator/keeper';

const { state, keeper } = openPreset('community');
const later = runForward(state, { keeper, days: 30 });
```

Opening one reads a tank grown ahead of time and simulates nothing. It opens at
midnight on the day after its last, its clock at its age and its log empty.
`growPreset` grows a recipe on the spot, your own among them, and answers with
the chores of its life the tank refused and any fault it ran into.

## Keeping them grown

| Command | What it does |
|---|---|
| `npm run presets` | Grows every recipe and saves its tank. Name some to grow only those |
| `npm run presets:check` | Grows every recipe again and compares it with the tank saved |

A saved tank is stamped with its recipe and the version of its state, and one
hash kept beside them all covers the code that grew them. The test suite fails
when either no longer matches. Any edit to the engine breaks the hash, a changed
constant among them, and growing every preset again mends it; a tank that grows
the same keeps its file. The check proves the saved states too: it grows
each tank and compares.
Both commands fail on a life that asks for a chore its tank refuses, or that runs
into a [fault](/concepts/the-tick/#a-fault).

The [scenario tanks](/concepts/verification/#trying-things-the-scenario-table) are
recipes too, grown and saved the same way.

## Source

`src/presets/`, and the commands in `src/cli/presets/`.
