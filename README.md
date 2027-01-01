# Aquarium Simulator

A simulation engine for a freshwater aquarium. One hourly tick moves the whole
tank: heat, light, water chemistry, the nitrogen cycle, plants, algae and fish,
each reading from and writing to the same shared stocks. The engine is pure and
immutable — `tick(state)` returns a new state — so persistence, scheduling and
rendering are yours.

**Demo:** [engine.fishroom.app](https://engine.fishroom.app) · **Docs:** [docs.fishroom.app](https://docs.fishroom.app)

## Install

```bash
npm install aquarium-simulator
```

## Usage

```ts
import { applyAction, createSimulation, tick } from 'aquarium-simulator';

const GALLON = 3.785; // the engine works in litres and °C

let state = createSimulation({ tankCapacity: 20 * GALLON }); // new, filled at the tap, empty

state = applyAction(state, { type: 'doseAmmonia', ppm: 2 }).state; // a fishless cycle
for (let hour = 0; hour < 24 * 7; hour++) state = tick(state);

state = applyAction(state, { type: 'waterChange', amount: 0.25 }).state;

const { nitrate, water, temperature } = state.resources;
console.log(`NO₃ ${(nitrate / water).toFixed(1)} ppm at ${(temperature * 1.8 + 32).toFixed(1)} °F`);
```

A tank that has already been lived in is a preset: grown by the engine from an
empty one, and handed over with the keeper that looks after it.

```ts
import { DEFAULT_CONFIG } from 'aquarium-simulator';
import { runForward } from 'aquarium-simulator/keeper';
import { openPreset } from 'aquarium-simulator/presets';

const { state, keeper } = openPreset('community');
const later = runForward(state, { keeper, config: DEFAULT_CONFIG, days: 30 });
```

## Demo: the lab

[engine.fishroom.app](https://engine.fishroom.app) is a shelf of living tanks, each
grown by the engine. Lay a hand on one and see its next two days with the act and
without it; follow a system through the water; or go in, where every reading and
every species has its page, with what feeds it, what drains it and what to do.

```bash
npm install
npm run lab   # the same, on your machine
```

`npm run ui` runs the older console, with every constant of the engine open to edit.

## Validation and scenarios

`npm run validate` runs every preset for 300 days and the classic hobby stories,
and fails when a tank does what a real one would not. `npm run scenarios` runs
tanks headless to explore, under any keeper, on the same green, amber and red
bands.

```bash
npm run scenarios                                           # every tank
npm run scenarios -- low-tech --water-change=off --days=30  # skip water changes, watch nitrate climb
npm run scenarios -- --json=/tmp/before.json                # save a baseline…
npm run scenarios -- --diff=/tmp/before.json                # …and show only what moved
```

Flags are in [`docs/cli.md`](docs/cli.md).

## Documentation

[docs.fishroom.app](https://docs.fishroom.app) covers the whole system: concepts,
one page per subsystem, and reference tables.

## License

MIT
