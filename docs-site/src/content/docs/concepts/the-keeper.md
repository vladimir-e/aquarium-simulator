---
title: The keeper
description: A schedule of maintenance as plain data, and the runner that carries a tank forward under it and hands back what happened.
---

## A tank does not keep itself

The engine knows an hour and an action. Whoever feeds the fish on Tuesday, changes
the water on Sunday and forgets the filter in March stands outside it, and that is
the keeper: a schedule of chores, written as plain data, that serializes with the
tank it belongs to. The keeper is built on the engine's public surface alone.

## A schedule

Each entry is a chore and when it is done — once, on one day, or every so many
whole days, counted from the day `from` and stopping at `until` where it names
them. A tank's first day is day 1, so a chore done every seven days is done on
days 1, 8, 15, and one from day 211 on 211, 218, 225. Chores are
done at the keeper's `hour`, 19:00 for one who names none, in the order they are
listed, before that hour is simulated.

| Chore | What it does |
|---|---|
| Any engine [action](/subsystems/actions/) | What the action does |
| A feed by pinches | Feeds as a keeper does [by eye](#a-pinch), so many times over: twice what the fish eat, so the food follows the stock as it grows, breeds and dies |
| A feed by rations | Feeds so many times what the fish [eat in a day](#a-days-ration): one is a careful keeper's |
| A feed by share of stock | Weighs the fish and feeds that share of their mass, big fish and small alike |
| A thinning | Pulls the youngest plants until the planting fits its floor. A trim cuts and pulls nothing |
| A rescape | Lifts every piece of hardscape and sets it back fresh, and uproots every other plant |
| A switch-off | Turns a device off and back on when its hours, whole and 1 or more, are up — a filter outage, a blackout — or for good, as a heater that fails |

A device stays off while any of its switch-offs lasts, so overlapping outages end
with the last of them, and one that failed stays off until something else switches
it on. An outage brings back only what an outage switched off: on a device the tank
is not running, or one set off for good, it is a mistake in the schedule, counted
among the refusals, and does not bring the device on.

The keeper tells the two apart by the tank's log, which has every switch and its
hour, so a run split in two restores what one straight through does. Where the log
no longer goes back to the switch, a device off at the start is taken to be out if
the schedule has it out then, so such a run must not begin inside the hours of an
outage the tank never had.

### A day's ration

A ration is what the fish eat: the dry food a healthy one of its size takes up in
a day, off its own [budget](/subsystems/livestock/#feeding-and-the-gut), in water
as warm as the heater holds it. A grown fish pays its upkeep with it and a young
one grows. In the tank they find some nineteen twentieths of it before it rots.

| Fish, at 26 °C | Share of its weight a day |
|---|---|
| A neon from the shop, 0.21 g | 1.6 % |
| A guppy from the shop, 0.15 g | 0.7 % |
| A corydoras, 1.7 g | 0.9 % |
| A betta, 1.5 g | 0.5 % |
| A grown angelfish, 16 g | 0.45 % |

No figure is set for it here, so it is as good as the budgets behind it, which
breathe within two or three times of [what is measured](/subsystems/livestock/#against-a-real-fish).
Extension services give pet fish 0.5–1.0 % to hold their weight. One trial of
tropical fish (Pannevis and Earle, 1994, in the table of Sales and Janssens, 2003)
puts a kribensis of 1 g under 1.0 %, a gourami of 1.9 g under 1.5 % and a danio of
0.3 g under 2.4 %, which these agree with, and a neon of 0.18 g at 2.1 %, where ours
takes 1.6.

### A pinch

Nobody weighs flake for six guppies. A keeper is told to feed what is gone in two
or three minutes, once or twice a day, judges it by how the fish come up for it, and
puts in more than they need. So a pinch is set as rations: two, and every preset and
story is fed it but where its keeper is a careful one. The fish eat about half and the
rest settles and rots, which is what loads a new tank.

| What is given | Share of weight a day | Against what such a fish takes up here |
|---|---|---|
| Flake, to neons of 0.27 g in a trial meant to keep them well (Kasprzak et al., 2021) | 3–4 % | 2.6 times |
| Dry feed, to grown zebrafish in laboratories (Licitra et al., 2024) | 5 % | 1.7 times |
| A pinch here: a shop neon, a shop guppy, a corydoras, a grown angelfish | 3.1 · 1.4 · 1.8 · 0.9 % | 2 times |
| Hobby guides, grown fish · young | 0.5–2 % · 2–5 % | |
| Merck's veterinary manual, grown fish · fry | 3 % · up to 5 % | 2 times a neon's, 4 a guppy's, 7 an angelfish's |

How much of a pinch small fish reach before it sinks was found measured nowhere, nor
what a pinch weighs. So the figure is hand-set, and the tanks lean on it: the
presets, grown and kept on two, are healthy on that number, and half as much again
is already too much for the fullest of them. Grown and kept on others, by
[the stories](/concepts/verification/#whole-tanks-validation):

| Rations a day | What it does |
|---|---|
| 1, a careful keeper | Nineteen twentieths is eaten. A few small fish make too little ammonia to cycle a tank or to harm one another, and snails dwindle |
| 1.5 | Every preset stays well. Two checks fail, and two open ones run past their excuse: an uncycled tank's free ammonia stops at 0.018 ppm, short of its line; an ordinary tank on five times its food keeps every fish; an old tank's angelfish outlast its acid; and an unfertilised window greens by less |
| 2, the pinch | About half is eaten |
| 3 | The overcrowded preset is red on oxygen at every check-in, near 3.8 mg/L by day and down to 2.1, and fourteen checks fail or run past their excuse: overfed, that tank's fish die even under an air pump; a dead neon takes more than two days to be picked clean; and most neons put into new soil after six weeks' wait die |
| 4, near Merck's figure | About a quarter is eaten. The overcrowded tank's fish suffocate before it is handed over and neons put into new soil after six weeks' wait die, while the community tank keeps its fish |

## Running forward

`runForward` takes a tank, a keeper and a length — some days, or until a
tick — and returns two things.

| Returned | What it is |
|---|---|
| `state` | The tank at the end |
| `history` | What was read off it on the way, and what was done to it |

An hour no day has, or a period under a day, throws: no tank could run it.

`openKeeper` is the keeper alone, for a host that runs the hours itself: given the
tank they take on, it answers with what they do to it before each hour.

```ts
import { createSimulation } from 'aquarium-simulator';
import { runForward, type Keeper } from 'aquarium-simulator/keeper';

const keeper: Keeper = {
  schedule: [
    { every: 1, action: { type: 'feed', pinches: 1 } },
    { every: 7, action: { type: 'waterChange', amount: 0.25 } },
    { on: 30, action: { type: 'switchOff', device: 'filter', hours: 12 } },
  ],
};

const { state, history } = runForward(createSimulation({ tankCapacity: 60 }), {
  keeper,
  days: 90,
});

history.readings.no3; // NO₃ in ppm, one value a sample
history.chores; // [{ tick: 19, type: 'waterChange', message: '…' }, …]
```

A run adds nothing of its own: it is the engine ticked by hand with the same
actions. Chores are timed off the tank's own clock, so the same tank and keeper
live the same life every time, and two runs end to end live what one straight
through does. An empty schedule is a tank left alone.

## History

A history is a table of plain data: a row a sample, a column a reading.

| Part | What it holds |
|---|---|
| `ticks` | When each sample was taken |
| `readings` | A column for each reading: temperature, the nitrogen forms, gases, pH and hardness, nutrients, water level, light, food, waste, bodies and mulm, the filter's flow and its debris, both guilds of bacteria, the planting, the fish, each colony and each bloom. Null where the tank has nothing to read it off |
| `alive` | How many of each species stood at each sample, snails and shrimp by their head count |
| `chores` | Each chore that changed the tank, on the tick the keeper came to it, with what it set on a device |
| `refusals` | Each chore the tank would not take, when, and the reason |
| `tallies` | What the run added up to: its hours, deaths, births, alerts, litres of water changed, and grams of food put in by hand |

[A reading](/reference/public-api/#reading-a-tank) is defined once — a name, a unit
and how it is read off a tank — and its value is kept in the engine's units, unrounded. °F, a kit's floor under KH and
decimal places belong to whoever prints it.

Samples fall once a day at 14:00, lights on, unless `sampleEvery` asks for them
closer together: every hour, or every six, the 14:00 sample always among them
where the day divides evenly. `sampleAt` names ticks beside those. The tank a run
starts from is not among its samples; `historyOf` reads a single one off a tank as
it stands. 300 days of hours come to a few megabytes.

A chore with nothing to do — a scrub of clean glass, a feed with no fish, a sale
with no fry — leaves no mark; one that asks for what cannot be done is always
refused, and so is an outage on a device that was off already for another reason.

`joinHistory` puts two histories end to end, and the histories of two runs back to
back join into the history of the one run. A tick both sampled reads as the later
has it, which is how a change made by hand between ticks is read; histories that
overlap by more throw, since what was done in both would count twice. `lastSamples`
keeps the end of a history. A run hands no raw states back: `observe` is called
with each hour as it passes: the tank before and after it, and every transfer that
moved.

## Source

`src/keeper/`.
