## Project Overview

Building a comprehensive aquarium ecosystem simulation engine that models all aspects of a fish tank environment.

## Documentation-Driven Development

This project follows documentation-driven development:
1. **Docs describe the system as it is** - the portal covers the whole system (rules in **Docs discipline** below)
2. **Code is iterative** - Implementation happens in scoped tasks, each with a clearly defined brief
3. **Keep docs current** - If you find inconsistencies or conflicts between the docs and your task, flag them! Update docs when implementation reveals better approaches

### Understanding the Project

1. **Start here:** Documentation lives in `docs-site/src/content/docs/` and is published at docs.fishroom.app — read the Overview for the architecture and how the pages are organised
2. **Check what to trust:** Each subsystem page carries a Status table — settled vs scaffolding vs missing. Read it before building on, defending, or "fixing" that system
3. **Check progress:** Read `CHANGELOG.md` to see what's implemented

### Modules

| Module | What it is | Imports |
|---|---|---|
| `src/simulation` | The engine: state, a tick, actions. `createSimulation` makes one thing, a new empty tank; life goes in by action | nothing of the others |
| `src/readings` | Every figure read off a tank, each defined once: a name, a unit, a function of the state; what they say together (a tank cycled, a planting short of something); and the bands they are judged by | the engine, through its `index.js` |
| `src/keeper` | Carries a tank forward under a schedule, and records the history of its run | the engine and the readings, through theirs |
| `src/presets` | The tanks to open: recipes the engine grows by running forward, and the grown states saved beside them | the engine and the keeper, through theirs |
| `src/cli` | The headless tools: a session, scenarios, the gate, the preset grower | all four, through theirs, and the presets' `authoring.js`; only `amp`, which writes the engine's species entries, reaches inside, to `livestock/amp.js` |
| `src/lab` | The lab console, the demo at engine.fishroom.app (`npm run lab`): a tank drawn alive on a canvas and everything done to it in the band beneath. The engine runs in a worker | the engine through `src/index.js`, the other three through theirs; nothing of the CLI |

ESLint holds them all to it, dynamic imports barred; the CLI's tests may also use the engine's test helpers. `src/simulation/index.ts` is the engine's door: a name is on it because a host uses it or would need it to keep a tank, never for a test or to show a step of a calculation, and its table on the portal's Public API page moves with it. **The engine knows nothing about presets**, and no table of numbers stands in for a tank's past: an established tank is a preset, or in an engine test a state the test writes (`colonised`, `stock` in `src/simulation/tests/stocking.ts`).

The engine's folders stand in order too, lowest first, each importing only those before it. `index.ts` and `create-simulation.ts` stand at the root, on all of them. ESLint holds it with no exemption but for the tests, and `src/simulation/boundaries.test.ts` holds the rule. An import that would point up is resolved by moving the shared piece down or passing it as an argument.

| Folder | Holds |
|---|---|
| `base` | Maths, units, chemistry, geometry, the clock and the draw stream; it knows of no tank |
| `organism` | The one condition and the one reserve every living thing runs on |
| `tank` | What a tank is and how anything in it moves: its shape, stocks, causes, transfers, deaths, log, conditions and the contract of an hour |
| `equipment` | The devices, the bed and the scape: what each asks of the water in an hour |
| `water` | What the room does to the water: drift, evaporation, gas exchange |
| `microbes` | Rot and the nitrifiers |
| `flora` | Plants and blooms whole: species, canopy, formulas and the pass that runs them |
| `livestock` | Fish, snails and shrimp whole: species, budget, health, feeding, hunting, eggs |
| `alerts` | The alarms |
| `hour` | The order of an hour, and how its conditions are read |
| `actions` | Everything a keeper can do, the dials each setting takes, and what a refit costs |

**After any edit to the engine run `npm run presets`** and commit the grown tanks with it.

## Principles

**Project priorities:**
- Accurate simulation - the physics and biology should be realistic
- Clean, extensible architecture - elegant solutions over immediate wins

**No backward compatibility:**
- When removing code, clean it up completely as if it never existed
- No deprecated functions, no compatibility shims, no "kept for backward compatibility" comments

**A constant lives beside the system that uses it** — a plain exported `const` in that system's file, with its unit, its meaning and what it was read off; one several systems read lives with the system whose behaviour it is. Tuning is editing it: nothing overrides a constant at run time, and no object of them is handed down the hour.

**Every change to a tank is an action** — a host moves a tank through `tick` and `applyAction` and nothing else, so the lines they hand back tell its whole story; ESLint holds them off writing equipment, room, tap and log limit themselves. The state keeps only the latest of those lines, up to its `logLimit`, so whatever counts events over a run reads the `logs` each hour and act hand back, never `state.logs`, and nothing in the engine decides by it. Inside the engine a step or an act hands its lines back as it does its transfers, and `closeLog` alone puts them on the tank, but for the line a new one starts with; ESLint holds the rest of the engine off writing `logs` in place or into a copy of a `state` or a `draft`. What each setting of a device, the room and the tap takes is its dial, in `src/simulation/actions/dials.ts`: a new tank is fitted by it and the acts refuse by it.

**Every transfer names its cause from one list** — `CAUSES` in `src/simulation/tank/causes.ts`, each with the parts it is told by; anything that matches on a cause is typed against it, never a bare string. What an act moves is booked too, as `keeper` with the act for its part: `moveBy` and `moveTo` in `src/simulation/tank/acts.ts` go through `applyEffects` as the hour does, and `applyAction` hands back what landed. Nothing in `actions/` writes a stock itself, and a new act that moves one joins the keeper's parts.

**A stock is declared once** — its record in `STOCKS` (`src/simulation/tank/resources/stocks.ts`) is what the state's shape, `applyEffects`, the ledger, the readings' names and the conservation tests are built from, and none of them lists stocks by hand.
- Its bounds are on that record, and nothing clamps a stock by hand: a transfer past one is a **fault**. `applyEffects` stops the stock there, books what landed, hands back the rest with its cause, and the tank runs on; `closeLog` (`src/simulation/tank/tank-log.ts`) tells one that stands once, as an error. The gate, the preset check and the invariant tests fail on any: fix the rate that asked, never the bound.
- To add a stock: its record, the rate that moves it, a bumped `STATE_VERSION`, and `npm run presets`. To show it: an entry in the readings, and in the lab's `TOLD_STOCKS`; the typecheck then names each table that wants its words.
- A pool that rots also needs: its `ROT_RATE`, its place in the colonies' diets, and its line in `COMES_BY` (`src/simulation/livestock/colonies/index.ts`), whether a colony grazes it there or is served it with the fish.

**A death is recorded once** — `recordDeath` in `src/simulation/tank/deaths.ts` counts it and hands back its line for the log, with what it was of, a `DeathCause`, as `diedOf`. The cause is worded there, and nothing reads the words back: match on `diedOf`. A new harm joins its organism's list in the same file, and the typecheck asks for its word.

**A condition is read, never stored** — what follows from the slow stocks and the equipment (the light at every height, the flow, the air, the surface, the gases at saturation) is a field of `Conditions` (`src/simulation/tank/conditions.ts`), and `tankConditions` in `src/simulation/hour/conditions.ts` reads them all off a tank as the hour opens. They stand for the whole hour and are handed down it; only the filter's own flow through its media is read again mid-hour (`rotIn`). A host with only a state calls the same function. What turns on a stock that turns over within the hour, as pH does on CO₂, is not one.

**A device answers the hour in transfers** — `processEquipment` in `src/simulation/equipment/hour.ts` asks each but the top-off for its own off the opened tank, and a device keeps nothing of the hour on the state. That a heater heats or CO₂ bubbles is read off the last hour's transfers, by their cause: in the lab, `didWork` in `src/lab/run/hour.ts`.

**One word per idea** (the split is deliberate — don't unify it):
- `offshoot` in identifiers; "plantlet" only as the reader's word in labels and prose
- `allelopathy` in code; "exudates" in prose
- a bloom has `coverage`; every organism has a `budget`

## One abstraction

Matter sits in one of two boxes. A **stock** is one amount that only transfers move: the water's chemistry, the organic pools, the bacteria. An **organism** is a budget its own hour steps: a plant, a bloom, a fish, a colony of snails or shrimp. Being alive is not the line; having a budget is. Matter moves between them three ways:
- Stock to organism, as a root's uptake or a meal, and organism to stock, as droppings or a body: each booked as a transfer on the stock.
- Organism to organism, by eating and by making young, with no stock between them and so no transfer. A meal goes from budget to gut: the fish's hunt, the eggs they eat and the film a colony eats. Young are bought from the parent's budget: an offshoot, or a brood, whose eggs the clutch holds until they hatch. Of these, only what a colony ate is told on the hour (`livestock.colonies`).

Every organism runs one vitality model. Condition is the buffer between dying and thriving, normal at 100: damage rates lower it, and the benefits its surroundings give and the repair its reserve pays for raise it on the share of it that is missing, so nothing dies or heals instantly, nothing mends an organism that is whole, and every damage rate has a condition it settles at. Every organism's reserve buys what it makes — a fish's growth and broods, a plant's growth and offshoots, a bloom's growth — and pays its repair. Any organism dies at 0; a plant, a bloom or a colony below 100 sheds tissue. An organism is sick while its damage outruns its healing.

Designing a mechanic is choosing rates of benefit and harm. A new stock, clock or special path for one organism leaves the model — stop and raise it instead of building it. A threshold that switches a mechanism on or off, or a clamp standing in for kinetics, is a defect; a rate that starts at a tolerance edge is not. Algae is a plant without a position: the plants' rates and constants on its own traits, and a habitat it fills in place of a size, its crowding the room its growth has. A second kind of bloom is a second entry of that model, not a second path. A colony of snails or shrimp is a fish without the individual: the fish's budget, loads and stressors run on its mean animal and counted once a head, its young the growth it has, its habitat the room for them. A species is a roster entry, and what sets it apart is data on it.

## Build first, tune last

Build out mechanics first; tune last. The bar for a mechanic is that it works and moves the right stock in the right direction.

Whole-tank behaviour is checked headless, two ways on one set of readings and bands (`docs/cli.md`):
- `npm run validate` is the gate, and CI's: a fixed list of tanks and hobby stories, failing on a red or a check that does not hold.
- `npm run scenarios` is for looking closer: the same tanks for any length, under another keeper, diffed against a baseline.

Amber or red is a question to reason about. One left standing is marked open in `src/cli/validate`, on its one check, with its question and how far it is excused; answered, it fails until the marker is taken off. Never tune a constant during build-out just to turn a cell green, and never add complexity to hit a number.

**Fix the middle, not the ends.** When a number is off, or a mechanic seems to need bolting on downstream — a special rate, a patch, a cliff at a set age — look first at the transformation in between: how inputs become outputs. A downstream patch usually means that logic is missing a term or has the wrong shape, and the established science for that transformation usually has it. Fix the model; the patch dissolves.

A preset is a recipe, never a table of numbers. When one doesn't grow into the tank its blurb promises, change the recipe the way a keeper would — stock later, cycle longer — not the engine, and report what looks like the engine's fault.

Tests pin formulas and invariants, never whole-tank outcomes or coefficient values — what a preset promises is the exception, stated as a relation in `src/presets`. `expect(flow).toBe(160)` is a tripwire; "doubling capacity doubles flow" is a statement about the model. When a change breaks a test that pins a number rather than a behaviour, delete or rewrite it without ceremony.

Verify your own mechanic change headless. Save a baseline first (`npm run scenarios -- --json=/tmp/before.json`); after the change, run `npm run presets` — the scenarios open tanks grown ahead of time, and those must be grown by the new mechanic — then `npm run scenarios -- --diff=/tmp/before.json` and `npm run validate`, plus one ad-hoc run built to push the mechanic hard at its favourable extreme — many plants and no CO₂ for a CO₂ mechanic. If the mechanic doesn't visibly fire there, it isn't done. Hand-back reports carry the diff and the targeted run's relevant lines, never full tables. Runs take seconds; don't build elaborate verification.

## Quick Start for AI Agents

- Do not amend or force push commits, prioritize data safety
- Use git commands from the working directory and avoid the `git -C` argument — it causes unnecessary permission requests

**Task workflow:**

Task briefs are provided by the maintainer or orchestrator per task — there's no task file to open or update. For each task:

1. Create a new branch
2. Implement the task
3. Write tests for new formulas and invariants — no coverage target
4. Run `npm run lint` and fix any issues
5. Run all unit tests and build to validate your work; after any edit to the engine, `npm run presets` first, and after a mechanics change `npm run validate` after; commit the grown tanks with it
6. Update the docs pages your change touched (`docs-site/`); quirks go in code comments
7. Commit with a short message and raise a PR
8. Add its entry to `CHANGELOG.md`, tagged with the PR number

**Docs discipline:**

- A page describes how the system works, in present tense, for a human reader — not a changelog, not a statement of intent
- Tables over prose wherever the content is a set of values, statuses or seams
- A page says what a mechanic does and why; formulas stay in code. A rewrite of an existing mechanic comes out no longer than the page went in.
- Source pointers name directories only, never filenames or signatures
- Docs change when behaviour changes, not when code gets refactored
- Never mention downstream consumers of the engine

## Gotchas

- **The canopy is one O(N²) pass a tick** — `tankConditions` builds `canopyLight` once through `readPlantLight`, off the start-of-tick planting; photosynthesis and vitality read it there, and a caller of `runHour` takes it from `conditions.light.plants`. Never build it per plant or inside a `respond`.
- **Light runs through the water as it stands** — `calculateParAtDepth`, `scheduledLightByHour` and `columnGain` take an extinction; pass the one in `conditions.light.loss`, never the bare `WATER_ATTENUATION_PER_CM`, or green water stops shading.
- **Plants and the blooms share one pass** — the flora's `open` feeds them all because they fill their stores and build every kind's spores in one `drawNutrients` call, and fix carbon — spores included — from one carbon solve; split them and whichever runs second gets second pick of the water.
- **The whole hour shares one oxygen solve** — each group opens, responds and closes as `src/simulation/tank/system.ts` says. Read the level off `levels.oxygen`, never `resources.oxygen`, which stays the hour's start. Every draw on oxygen runs smooth in that level and falls to nothing with it, or the hour can take more than the water holds. What ignores the level goes in `open`. The microbes read a pool, the KH and the filter's flow off `levels.afterBreath`, the tank as the living leave it, never off what they opened on.
- **Nothing that happens by whole bodies may move the hour's oxygen** — a burn that switches on with an event leaves no level the hour can end on. A spawn and a hatch only move organics between stocks, in `processBodies`, after the solve; their costs are rates, on the flux into the brood buffer and over the incubation. Living waste, a body with it, is left by a `close`, after the hour's rot, and rots from the next.
- **Gases land at the end of the hour** — an effect on `oxygen` or `co2` is a source held back until the exchange answers all of them together, so no step sees another's. Only evaporation's and a top-off's land at once, booked in `openHour` ahead of the equipment.
- **`co2` is only the free part of the water's carbon** — the bicarbonate and carbonate are read off `co2` and `kh` (`boundCarbon`), so a tick effect that moves `kh` alone is taken as protons and frees or binds CO₂ to match. One that brings carbon with its KH, as calcite does, has to push that carbon as `co2` too, or the ledger opens.
- **Spores land in every test of the flora pass** — they are a trait and land every hour for every kind, built from the water, so nothing keeps a bloom empty: a test that counts tissue, uptake or waste counts every kind's spores too.
- **Health and appetite read a fish's load, not the water** — the toxin stressors charge `fish.load`, which lags the water, so a test that poisons the water and expects a sick fish, or expects her carried brood thinned, has to saturate the fish too (`saturated`, or `poisoned` for ammonia, in `src/simulation/tests/fish.ts`).
- **Being hunted wears `survival`, not health** — a hunted fish stays at full health until its survival falls under its draw, so a test or a readout that looks for the hunt in `health` or the stressors finds nothing.
- **A colony's head count is a readout** — `headCount` divides the pooled structure by an animal of the species' `meanSize`, so moving `meanSize` changes every colony's count and appetite, and which fish have room to swallow it, at once, and nothing holds a count to write to: add and remove go through `stockColony`, `joinColonies` and `scaleColony`.
- **Fish and colonies are served food in one `serve` call** — each on its own curve at the level the food ends the hour on; feed either apart and it eats before the other. What the fish catch of a colony reaches their guts after, in the livestock's `close`, once deaths have left the hunters that eat.
- **A reading is defined once, in `src/readings`** — in the engine's units, unrounded; add it there and every history carries it, the CLI session's among them, so bump `SESSION_VERSION`. The scenario table (`TABLE`) and the lab's `GAUGES` pick readings by id and add only what is theirs: decimals, °F, waste in mg/L, KH floored at 0. A live figure is the same reading, `READINGS[id].read`, so never compute one off the state again in the CLI or the lab. What is dissolved in the water is null in a dry tank, and prints as a dash.
- **A band is defined once, in `src/readings/bands.ts`** — in the reading's own unit, and off the engine's own edge wherever it has one, never a number typed in beside it. `bandsFor` is what any tank is graded on, and the gate adds only each preset's own (`preset-bands.ts`) and the shares of a run's start; `edgesFor` holds those bands to who lives in the tank, and the lab turns it into its figures' units. Moving one moves the gate's grades.
- **`npx tsc --noEmit` alone skips `src/lab`** — the root `tsconfig.json` excludes it; `npm run typecheck` checks both projects.
- **The lab's tests hold through a recalibration** — one builds its tank (`tankOf` in `src/lab/testing.ts`) or reads what it expects off the preset, never a preset's figures written down. `npm run lab:e2e` drives the built app in Chrome.
- **The lab opens tanks its build grew** — `virtual:grown` (`src/lab/grow`) lives every preset's life over for its last thirty days on record and carries it to 2 pm. It is cached under `node_modules/.cache/aquarium-lab` by a stamp of the engine's sources, so it runs once per engine change and the first `lab`, `lab:build` or `test` after one waits for it. Nothing outside Vite can import it: a Playwright spec that reaches `src/lab/tank/tank.ts` will not start.
- **`freshTank(id)` in the lab throws until `openFresh(id)` has loaded that preset's record** — `src/lab/testing.ts` opens them all as it is imported, so a test that reads a preset imports it.
- **The lab's folders stand in order** — `theme`, `draw`, `run`, `grow`, `scene`, `bands`, `hands`, `lenses`, `tank`, `shelf`, `page`, `plate`: each imports only those before it, and ESLint holds it.
- **The lab judges a condition by the day** — it settles a little under 100 and breathes with the lamp, so a species is judged by the weakest of it that is falling, or with none by the weakest whose own hours show a course, off the `day` a tank carries (`src/lab/run/day.ts`). Falling is a point lost over the day that does not slow from the day before, or that leads under good health; any other loss is a condition settling, and is no warning. Each hour is judged as it joins the record, and a colony a hand adds to or takes from starts a new one.
- **A new cause stops the lab's typecheck, and a new reading its tests** — every cause in the engine's list has its words in both tables of `src/lab/lenses/causes.ts`, every reading belongs to one lens in `lenses.ts` beside it, and every band has its sentence in `finding.ts`. A finding takes its figures from the flows the ribbons are drawn off (`movers.ts`), so the two never differ; a cause no flow gathers is told in its vessel's remainder.
- **A fault on the lab is the simulation's and not the tank's** — it is drawn in ink, never in the alizarin of a warning, and the tank carries it as `faults` (`src/lab/run/faults.ts`) for a day after it last came, or one that comes once a day would flash by, and one that came while the tank was run ahead until it is dismissed or a hand is laid on the tank. Its words are in `src/lab/lenses/faults.ts`, where a new stock needs its name and the reading it is met at; the typecheck asks.
- **The lab's page stops its tests when the engine gains something it cannot tell** — `src/lab/page/*.test.ts` fails on a reading with no words, section or cause behind it, and on a species, a harm, a benefit or a plant store with no drawing, place on the body or name, and says which line to add.
- **The lab advises off one table** — every act worth trying on a tank (`src/lab/hands/candidates.ts`) is forecast two days ahead once, and the plate and every section read it by one rule, `src/lab/lenses/advice.ts`, its thresholds at the top; the rule itself is told on the portal's UI page. A new hand or device goes in `candidates.ts` and needs no list of what it is for. `acts` in `src/lab/page/words.ts` is only what is tried for a reading nothing is wrong with. `src/lab/page/sweep.*.test.ts` hold the rule against the engine, small tanks standing in for the largest presets; `SWEEP=all` runs them on every preset.
- **Nothing inherited may change on `.page` as the lab goes in** — `visibility`, `pointer-events` or `inert` on it, or a selector under `[data-in]` that ends in `*`, restyles its thousands of elements in the move's first frame. It waits off the plate's edge, and is made `inert` once the move is over.
- **Two versions guard a save** — bump the engine's `STATE_VERSION` when the shape of the state, or what a number in it means, changes; the lab's `SAVE_VERSION` when the shape of what it keeps beside the state does, or a cause is renamed or removed, its recorded days being keyed by them. Presets, CLI sessions and the lab's saves check the first, and a session its own `SESSION_VERSION` beside it.
- **Ids are tank-unique, not process-unique** — two tanks emit the same id sequence, so whatever is kept by organism id has to go with its tank; seeds are nameable and two tanks can share one.
- **Any edit to the engine makes the saved tanks stale** — `src/presets/grown.stamp` is a hash of every non-test source in `src/simulation`, `src/readings`, `src/keeper` and `src/presets`, a comment included, and until `npm run presets` rewrites it the unit tests fail and `scenarios` and `validate` grow every tank they open. A tank's own file changes only when its recipe, its state or `STATE_VERSION` does. Resolve a conflict in the stamp or in a tank by running it again. `npm run presets:check` (its own CI job) proves the states.
- **`presets/authoring.js` loads no grown tank, `presets/index.js` loads them all** — the script that grows them imports the first, or a preset not grown yet stops it from starting.
- **Releasing is automated** — bump version + GitHub Release → Actions publishes with provenance. `aquarium-simulator@0.1.x`, MIT, dist is the engine, the readings (`aquarium-simulator/readings`), the keeper (`aquarium-simulator/keeper`) and the presets (`aquarium-simulator/presets`), sole runtime dep immer.
- **Two Vercel projects deploy this repo** — the lab off the root `vercel.json`, at engine.fishroom.app, and the docs off `docs-site/vercel.json`. Without its own file the docs project inherits the root one and runs the lab's build; both stay.
