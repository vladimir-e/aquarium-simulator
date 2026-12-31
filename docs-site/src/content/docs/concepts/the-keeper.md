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
| A feed by rations | Weighs each fish and feeds so many times its [day's ration](#a-days-ration), so the food follows the stock as it grows, breeds and dies |
| A feed by share of stock | Weighs the fish and feeds that share of their mass, big fish and small alike |
| A water change with a hardness | Changes the water with water of that carbonate hardness, 0 dKH or more, and leaves the tap as it was |
| A thinning | Pulls the youngest plants until the planting fits its floor. A trim cuts and pulls nothing |
| A rescape | Lifts every piece of hardscape and sets it back fresh, and uproots every other plant |
| A switch-off | Turns a device off and back on when its hours, whole and 1 or more, are up — a filter outage, a blackout — or for good, as a heater that fails |

A device stays off while any of its switch-offs lasts, so overlapping outages end
with the last of them and nothing brings back one that failed. Switching off a
device the tank does not run is refused, and does not bring it on. A run knows
such a device by finding it off at the start with no outage in the schedule to
account for it, so one must not begin inside the hours of an outage the tank
never had.

### A day's ration

A ration is the dry food that holds a fish at its weight in warm water: 1.4 % of
its weight a day for a fish of one gram, on the ¾ power of its mass, so a small
fish is fed more for its size.

| Fish | Share of its weight a day |
|---|---|
| A neon from the shop, 0.11 g | 2.4 % |
| A guppy from the shop, 0.14 g | 2.3 % |
| A corydoras, 2 g | 1.2 % |
| A grown angelfish, 16 g | 0.7 % |

It is anchored on one measurement, a neon of 0.18 g that held its weight on 3.8 mg
a day at 26 °C (Pannevis and Earle, 1994, in the table of Sales and Janssens,
2003), the one tropical fish there given as more than an upper bound. For the bigger
fish it lands in the 0.5–1.0 % extension services give pet fish, and it is under what
laboratories feed: 3–4 % for neons of 0.27 g. The water's temperature does
not enter.

A neon here takes up about half of it and leaves the rest to rot: see
[livestock](/subsystems/livestock/#status).

## Running forward

`runForward` takes a tank, a keeper, a config and a length — some days, or until a
tick — and returns two things.

| Returned | What it is |
|---|---|
| `state` | The tank at the end |
| `history` | What was read off it on the way, and what was done to it |

An hour no day has, or a period under a day, throws: no tank could run it.

`openKeeper` is the keeper alone, for a host that runs the hours itself: given the
tank they take on, it answers with what they do to it before each hour.

```ts
import { createSimulation, DEFAULT_CONFIG } from 'aquarium-simulator';
import { runForward, type Keeper } from 'aquarium-simulator/keeper';

const keeper: Keeper = {
  schedule: [
    { every: 1, action: { type: 'feed', rations: 1 } },
    { every: 7, action: { type: 'waterChange', amount: 0.25 } },
    { on: 30, action: { type: 'switchOff', device: 'filter', hours: 12 } },
  ],
};

const { state, history } = runForward(createSimulation({ tankCapacity: 60 }), {
  keeper,
  config: DEFAULT_CONFIG,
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
| `chores` | Each chore that changed the tank, on the tick the keeper came to it |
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
refused.

`joinHistory` puts two histories end to end, and the histories of two runs back to
back join into the history of the one run. A tick both sampled reads as the later
has it, which is how a change made by hand between ticks is read; histories that
overlap by more throw, since what was done in both would count twice. `lastSamples`
keeps the end of a history. A run hands no raw states back: `observe` is called
with the tank each hour leaves.

## Source

`src/keeper/`.
