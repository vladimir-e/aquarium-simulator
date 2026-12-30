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

Each entry is a chore and when it is done — every so many days, or once, on one
day. A tank's first day is day 1, and a chore done every seven days is first done
on day 7. Chores are done at 19:00, in the order they are listed, before that
hour is simulated.

| Chore | What it does |
|---|---|
| Any engine [action](/subsystems/actions/) | What the action does |
| A feed by share of stock | Weighs the fish and feeds that share of their mass, so the ration follows the stock as it grows, breeds and dies |
| A water change with a hardness | Changes the water with water of that carbonate hardness, and leaves the tap as it was |
| A trim | Cuts the plants to the target, then pulls the youngest until the planting fits its floor |
| A rescape | Lifts every piece of hardscape and sets it back fresh, and uproots every other plant |
| A switch-off | Turns a device off and back on when its hours are up — a filter outage, a blackout — or for good, as a heater that fails |

A switch-off ends with the device running, so it belongs on one the tank runs.

## Running forward

`runForward` takes a tank, a keeper, a config and a length — some days, or until a
tick — and returns three things.

| Returned | What it is |
|---|---|
| `state` | The tank at the end |
| `history` | The tank as it stood once a day at 14:00, lights on and before the day's chores, and at any other tick asked for |
| `refusals` | Each chore the tank would not take, when, and the reason. A routine chore with nothing to do — a scrub of clean glass, a top-off of a full tank — is not a refusal |

```ts
import { createSimulation, DEFAULT_CONFIG } from 'aquarium-simulator';
import { runForward, type Keeper } from 'aquarium-simulator/keeper';

const keeper: Keeper = {
  schedule: [
    { every: 1, action: { type: 'feed', shareOfStock: 0.01 } },
    { every: 7, action: { type: 'waterChange', amount: 0.25 } },
    { on: 30, action: { type: 'switchOff', device: 'filter', hours: 12 } },
  ],
};

const { state, history, refusals } = runForward(createSimulation({ tankCapacity: 60 }), {
  keeper,
  config: DEFAULT_CONFIG,
  days: 90,
});
```

A run adds nothing of its own: it is the engine ticked by hand with the same
actions. Chores are timed off the tank's own clock, so the same tank and keeper
live the same life every time, and two runs end to end live what one straight
through does. An empty schedule is a tank left alone.

## Source

`src/keeper/`.
