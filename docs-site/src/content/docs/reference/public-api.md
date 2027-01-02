---
title: "Public API"
description: "What the npm package exposes: creating a tank, advancing it, acting on it, reading it, and the types that come with all of it."
---

`aquarium-simulator` publishes four modules. The package root is the engine, and
`aquarium-simulator/readings` is every figure read off a tank, on the root's own
exports. `aquarium-simulator/keeper` is [the keeper](/concepts/the-keeper/), which
carries a tank forward and records those readings, and `aquarium-simulator/presets`
is [the presets](/reference/presets/), grown by it. Nothing reaches past a barrel.

| Property | Value |
|---|---|
| Package | `aquarium-simulator`, MIT |
| Format | ESM only, types included |
| Published | `dist/` — the engine, the readings, the keeper and the presets. The lab is not part of the package |
| Runtime dependency | `immer`, and nothing else |
| Node | `^18.20` or `≥ 20.10`, for the JSON the presets import |
| Mutation | None. Every entry point returns a new state |

## The shape of a session

Build a tank, advance it an hour at a time, act on it between hours, and read
whatever you need off the state you were handed. The host owns the clock, the
storage and the rendering.

```ts
import { createSimulation, tick, applyAction } from 'aquarium-simulator';

let state = createSimulation({ tankCapacity: 60 });

state = applyAction(state, { type: 'feed', amount: 0.5 }).state;

for (let hour = 0; hour < 24; hour++) {
  state = tick(state);
}
```

## Reading a tank

| Capability | Exports of `aquarium-simulator/readings` | What it gives you |
|---|---|---|
| Read any figure | `READINGS`, `READING_IDS`, `Reading`, `ReadingId` | Each reading's name, unit and how it is read off a state: in the engine's units, unrounded, null where the tank has nothing to read it off — no fish, no plants, no water |
| Know what rots | `ROTTING` | The pools the `rotting` reading adds up: all that rots but the bodies |
| Find a bloom's | `BLOOM_READING` | The reading each kind of bloom goes by |
| Ask whether it is cycled | `isCycled` | Whether both toxins stand under their alert lines on colonies that would hold them there, off the state and the `Hour` that `runHour` has ahead of it |
| Judge a reading | `bandsFor`, `Band`, `Bands`, `Range`, `Household` | What a fishkeeper would accept of each reading, in its own unit: green, amber, why, and the engine's own alarm where that comes sooner. A toxin is judged by the line the engine alerts at over who lives there |
| Judge it for who lives there | `edgesFor`, `Edge`, `Edges`, `Side` | Where each reading leaves its band and where it turns dangerous in this tank, on either side: the range its animals share and whose each end is, nothing for harm nobody there would take, and the waterline alone in an empty tank |
| Tell a real lack from a trace | `SICK_LOSS_PER_DAY`, `DEPLETED_PPM`, `EMPTY_TABS` | The condition lost a day that counts as sick, the ppm under which water holds none of a nutrient, and the root tabs' worth under which a bed is empty |
| Read a planting's stores | `plantingStores`, `PlantingStores`, `PoolStores` | For the water and the bed apart, the lowest-running store of each nutrient among the plants that feed there, and whether they go short of it |
| Account for an hour | `ledger`, `Ledger`, `LedgerRow`, `passHour`, `PassedHour`, `BeforeHour` | Any stock's hour as `feeds` and `drains` by cause and part, in the stock's unit, with anything left `unaccounted`; and a tick that keeps its transfers, its faults and the lines it logged, those of whatever is done to the tank first ahead of them |

## Carrying a tank forward

| Capability | Exports of `aquarium-simulator/keeper` | What it gives you |
|---|---|---|
| Describe a keeper | `Keeper`, `Schedule`, `ScheduleEntry`, `Chore` | A schedule of recurring and one-off chores as plain data, and the hour they are done at |
| Run it | `runForward`, `RunOptions`, `RunLength`, `Run`, `DatedFault`, `TendedHour` | The tank some days on, the history of the way there and every fault on it, by its tick; `observe` is handed each hour as a `TendedHour`: a `PassedHour`, ready for a ledger, with the lines it logged and what each chore ahead of it moved |
| Read a run back | `History`, `Mark`, `Tallies`, `historyOf`, `joinHistory`, `lastSamples` | Every reading over time as columns of plain numbers, the chores done and refused on the timeline, and what the run added up to; histories opened, joined and cut |
| Weigh out food | `dayRation`, `RATIONS_PER_PINCH`, `foodIn` | What a tank's fish eat in a day, how many of those a keeper's pinch is, and the grams any feed chore puts in for them |
| Tend a tank hour by hour | `openKeeper` | What a keeper does to a tank before each hour, with what it moved, each chore told with its `ActionResult`, for a host that runs the hours itself, or runs them again off a stored state |
| Do one chore | `doChore` | A chore done now, answered as `applyAction` answers |
| Read its clock | `KEEPER_HOUR`, `SAMPLE_HOUR`, `dayOf`, `lastDue` | The hours chores fall at for a keeper who names none and samples always do, the day a tick falls on, from 1, and the last tick an entry of a schedule was due at |

## Opening a grown tank

| Capability | Exports of `aquarium-simulator/presets` | What it gives you |
|---|---|---|
| Open a preset | `openPreset`, `OpenedPreset`, `PRESETS`, `Preset`, `PresetId` | A grown tank and its keeper, and the recipes to list them by |
| Grow a recipe | `growPreset`, `emptyTank`, `Recipe`, `Grown` | The tank a recipe of your own grows into, the chores of its life refused and its faults |

## The engine

Everything from here on is on the package root, in the order its entry lists it.
Each capability is there because a host needs it; what the engine works a figure
out by is not.

### The tank and its hour

| Capability | Exports | What it gives you |
|---|---|---|
| Create a tank | `createSimulation`, `SimulationConfig`, `STATE_VERSION` | A new, empty tank from a capacity and whatever devices you name; `createSimulation(config, rngSeed)` names its draw stream. Everything else falls back to a default, and a non-finite or impossible input, or a setting a device does not have, throws. `STATE_VERSION` moves whenever a saved state would no longer read true |
| Advance time | `tick`, `runHour`, `Hour`, `HOURS_PER_DAY`, `getHourOfDay` | One tick is one hour. `runHour` returns the hour opened up, every transfer that landed, every fault and every line it logged among it, its `end` the state `tick` returns |
| Tell a fault | `Fault`, `faultText`, `isSameFault` | The part of a transfer its stock had no room for, or did not hold: [what a fault is](/concepts/the-tick/#a-fault), with the `bound` it went past, null where no finite amount was asked for, the line the log tells it by, and whether two are the same one come again: of one stock, past one bound, by one cause |

### Acts, and the checks made before them

| Capability | Exports | What it gives you |
|---|---|---|
| Act on the tank | `applyAction`, `Action`, `ActionType`, `ActionResult`, `ActionOutcome`, `RinseWater`, `DeviceId`, `DeviceSettings` | [Everything a keeper does](/subsystems/actions/), through one call and no other. The result's `outcome` says whether the tank changed, stood so already or refused, its `transfers` are every move of a stock the act made, its `faults` what of them did not land, and its `logs` the lines it wrote |
| Chain acts | `Acted`, `unmoved`, `andThen` | A tank with the transfers that led to it, their faults and the lines written: `unmoved` starts one, and `andThen` books what is done next after them |
| Ask before acting | `canDose`, `canRootTab`, `canAddPlant`, `canAddFish`, `canTrimPlants`, `onTheGlass`, `checkPlantFootprint`, `PlantFootprintResult`, `checkFishCapacity`, `FishCapacityResult` | Whether the tank can be dosed, tabbed, planted, stocked or trimmed, and what a scrub would take off the glass, so a control greys rather than fails. The two checks answer with the refusal's own words |
| Offer what an act takes | `isRinseWater`, `MAX_DOSE_ML`, `MAX_ROOT_TABS`, `MIN_PLANTABLE_SIZE`, `isPlantableSize`, `shopSize`, `MAX_STOCKED_SIZE`, `isStockableSize`, `unstockableSizeMessage`, `calculateHardscapeSlots`, `isValidSchedule`, `DEVICES`, `ROOM`, `TAP`, `Dial` | The values an action legitimately takes. Each setting of a device, the room and the tap is a `Dial`: what it takes, and that in words, with its two `ends` where it is a range |

### Catalogs

| Capability | Exports | What it gives you |
|---|---|---|
| Species | `FISH_SPECIES_DATA`, `PLANT_SPECIES_DATA`, `GROWTH_FORMS`, `growthFormOf`, `plantTraits`, `COLONY_SPECIES`, `COLONY_SPECIES_DATA`, `isColonySpecies`, `animalLength`, `ALGAE`, `ALGAE_KINDS`, `NITRIFIER_TRAITS` | What each fish, plant, colony, bloom and nitrifier is: tolerance bands, hardiness, growth, breeding |
| A fish fully grown | `grownLength`, `grownMass`, `maturityAge`, `lifespan` | The length in cm and weight in grams a female reaches, and the ticks to her first brood and to half her cohort's death |
| Devices | `FILTER_TYPES`, `FILTER_SPECS`, `FILTER_SURFACE`, `POWERHEAD_FLOW_RATES`, `POWERHEAD_FLOW_LPH`, `HEATER_WATTAGE_OPTIONS`, `LIGHT_PAR_OPTIONS`, `BUBBLE_RATE_OPTIONS`, `AIR_PUMP_SPEC`, `DOSE_AMOUNT_OPTIONS`, `MIN_FEED_G`, `MAX_FEED_G`, `LID_TRANSMISSION` | What each device comes in, and what each size of it does |
| The bed and the scape | `SUBSTRATE_SURFACE_PER_LITER`, `SUBSTRATE_ORGANIC_PER_LITER`, `SUBSTRATE_HARDNESS_SITES_PER_LITER`, `SUBSTRATE_NUTRIENTS_PER_LITER`, `SUBSTRATE_PHOSPHATE_SITES_PER_LITER`, `HARDSCAPE_SURFACE`, `HARDSCAPE_TANNINS` | What a fresh bed of each type brings a litre of tank, and each piece of hardscape |
| Stocks | `STOCKS`, `STOCK_KEYS`, `ORGANIC_POOLS`, `NUTRIENTS`, `FORMS_OF`, `AMMONIA_OXIDISERS`, `COLONY_KEYS` | One record a stock: its name, unit, bounds, where the tank keeps it, the nutrient it carries and how it prints. The pools that rot, the nutrients and the forms each is dissolved in, and the stock each nitrifier is kept as in each habitat |
| Causes | `CAUSES` | Every cause an `Effect` or a `LedgerRow` can name, with the parts each is told by |

### Constants

| Capability | Exports | What it gives you |
|---|---|---|
| The lines | `OXYGEN_EDGE`, `OXYGEN_COMFORT`, `CO2_EDGE`, `WATER_LEVEL_STRESS_THRESHOLD`, `BLOOM_COVERAGE_LINE`, `BODY_LINE`, `DROOP_EDGE`, `HEALTHY_CONDITION` | Where harm and alerts start, where a plant's stores run short, and the condition an organism reads healthy from |
| What a keeper puts in | `FOOD_RECIPE`, `ROOT_TAB`, `CARE_SHEET_PHOTOPERIOD`, `BACTERIA_PER_CM2` | A gram of food, a root tab, the day a plant is rated at, and the bacteria a cm² holds |
| Units | `LITERS_PER_GALLON`, `toFahrenheit`, `toCelsius`, `MG_PER_G`, `MW_N`, `MW_NH3`, `MW_NO2`, `MW_NO3`, `getPpm`, `getMassFromPpm`, `getDkh`, `kitDkh`, `getKhMass`, `getDgh`, `getGhMass` | Masses as the ppm and degrees a keeper reads, and back; molecular weights, g/mol. `getDkh` is signed; `kitDkh` floors it at 0, as a kit reads past the buffer |

### Figures off a tank

| Capability | Exports | What it gives you |
|---|---|---|
| Water | `stockHeld`, `freeAmmoniaPpm`, `unionizedAmmoniaFraction`, `getPh`, `inorganicCarbon`, `usableCarbon`, `calciteSaturation`, `calculateEvaporationRatePerDay`, `alertLines` | What a tank holds of any stock, its pH and carbon, derived from CO₂ and KH, and where each toxin alerts over the livestock in it |
| The cycle | `guildPopulation`, `guildIn`, `kindPopulation`, `nitrifyTank`, `nitrifyAtRest`, `SECOND_STEP`, `poolShares`, `lostShare` | The nitrifiers by guild, kind and habitat; their hour, and their hour once the ammonia stands where they take just what arrives; the shares of a pool an hour rots, settles and traps |
| Equipment and light | `isPowered`, `filterFlow`, `getFilterFlow`, `tankConditions`, `Conditions`, `TankLight`, `floorPar`, `colonisableSurface`, `hardnessSites`, `calculateTankHeight`, `getLightOutput`, `calculateParAtDepth`, `dailyLightIntegral` | The conditions a tank stands in — its surface, flow, air, the gases its water holds in balance with the room's, and the light at its floor and at every plant and bloom — and the light left at a depth of it |
| Plants and blooms | `sizeOf`, `plantHeight`, `floorCover`, `floorShade`, `floorLight`, `isOvergrown`, `offshootShare`, `bloomCoverage`, `bloomShows` | How big each plant is, the light it stands in, the floor they leave, and how much of its habitat a bloom fills |
| A flora's budget | `plantParams`, `unitParams`, `storeFill`, `storeGap`, `droopLimits`, `fillAtDroop`, `mapNutrients`, `tankPools`, `plantFeeder`, `poolDraws`, `formShares`, `nutrientsIn`, `plantFixer`, `floraPace`, `dailyLightEdge`, `plantNitrateEdge`, `scaleFlora` | How full each store stands and how far it holds growth, what a plant can draw from the water and the bed, the carbon it fixes, and the paces and edges of its species |
| Fish | `fishMass`, `fishSize`, `fishLength`, `totalFishMass`, `fishLifeStage`, `mature`, `countFry`, `frySize`, `fishParams`, `wellFed`, `gutCapacity`, `worthInFish`, `dayOfFood`, `fishPaceIn`, `fishHardiness`, `toxinEdges`, `oxygenEdge`, `toleranceFactor`, `preyVulnerability`, `clutchesWithMothers` | What a fish weighs, how grown and how well fed it is, what it eats, and where each toxin and the want of oxygen start to harm it |
| Colonies | `headCount`, `colonyMass`, `colonyHabitat`, `habitatFill`, `colonyGutCapacity`, `colonyParams` | How many animals a colony is, what it weighs and eats, and how full the surface it lives on is |

### The log

| Capability | Exports | What it gives you |
|---|---|---|
| Read it | `logText`, `LogEntry`, `LogEvent`, `LogSeverity`, `LogQuantity`, `LogText`, `QuantityFormat`, `DeviceSet`, `PowerChange` | The event stream a tick and an act write, of which the state keeps [the latest lines](/subsystems/alerts-and-logging/#how-much-of-it-a-tank-keeps). A line's volumes, temperatures and weights stay quantities, and `logText(entry, format)` reads it in the host's units, metric by default. An entry that tells of a setting carries it as data, and one that tells of a death what it was of |

### Types

| Of | Exports |
|---|---|
| The state | `SimulationState`, `Tank`, `Resources`, `Environment`, `Plant`, `Fish`, `Colony`, `Clutch`, `AlgaeState`, `Blooms`, `AlertState`, `Death`, `DeathCause`, `Deaths`, `Mortal`, `RngState`, `Organics`, `DebState`, `FloraState` |
| Its equipment | `Equipment`, `Heater`, `Lid`, `LidType`, `AutoTopOff`, `Filter`, `FilterType`, `FilterSpec`, `Powerhead`, `PowerheadFlowRate`, `Light`, `LightPar`, `Co2Generator`, `BubbleRate`, `AirPump`, `AutoDoser`, `DoseAmount`, `AutoFeeder`, `Substrate`, `SubstrateType`, `Hardscape`, `HardscapeItem`, `HardscapeItemSpec`, `HardscapeType`, `DailySchedule`, `Powered`, `PoweredDevice` |
| Species | `FishSpecies`, `FishSpeciesData`, `FishSex`, `FishLifeStage`, `BreedingMode`, `PlantSpecies`, `PlantSpeciesData`, `GrowthForm`, `GrowthFormData`, `ColonySpecies`, `ColonySpeciesData`, `ColonyFood`, `AlgaeKind`, `Nitrifier` |
| Stocks, causes and toxins | `StockKey`, `OrganicStock`, `OrganicPool`, `Nutrient`, `NutrientForm`, `NutrientVector`, `Toxin`, `ToxinVector`, `Effect`, `Cause`, `Caused`, `LoneCause`, `PartOf` |
| Acts, each member of `Action` | `TopOffAction`, `FeedAction`, `ScrubAlgaeAction`, `WaterChangeAction`, `TrimPlantsAction`, `AddPlantAction`, `RemovePlantAction`, `DoseAction`, `DoseAmmoniaAction`, `RootTabAction`, `FilterCleanAction`, `MediaSwapAction`, `AddFishAction`, `RemoveFishAction`, `RemoveBodiesAction`, `SellFryAction`, `AddColonyAction`, `RemoveColonyAction`, `SetDeviceAction`, `CutPowerAction`, `SetRoomAction`, `SetTapAction`, `PlaceHardscapeAction`, `LiftHardscapeAction`, `ResetHardscapeAction`, `LayBedAction`, `SetLogLimitAction` |
| What an hour reads back | `VitalityResult`, `Harm`, `PlantLight`, `CarbonFixer` |

In the state, nitrogen compounds and nutrients are mass in mg, KH and GH mg of
CaCO₃, and dissolved gases mg/L. Every draw comes off `rng`: serialize it with the
state and the tank runs on exactly as it would have.

## What is not in it

| Absent | Why it matters |
|---|---|
| [The lab](/ui/) | It consumes this package like any other host; nothing in `dist/` knows it exists |
| CommonJS | The `exports` map offers `import` only |
| Persistence | The engine has no storage opinion. State is plain serializable data — the host decides where it goes |
| A clock | Nothing schedules a tick. `runForward` takes as many as it is asked for; autoplay, stepping and speed belong to the host |
