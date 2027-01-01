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
| Published | `dist/` — the engine, the readings, the keeper and the presets. The web UI is not part of the package |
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
| Read any figure | `READINGS`, `READING_IDS`, `Reading`, `ReadingId` | Each reading's name, unit and how it is read off a state and its config: in the engine's units, unrounded, null where the tank has nothing to read it off — no fish, no plants, no water |
| Find a bloom's | `BLOOM_READING` | The reading each kind of bloom goes by |
| Ask whether it is cycled | `isCycled` | Whether both toxins stand under their alert lines on colonies that would hold them there, off the state and the `Hour` that `runHour` has ahead of it |
| Judge a reading | `bandsFor`, `Band`, `Bands`, `Range`, `Household` | What a fishkeeper would accept of each reading, in its own unit: green, amber, why, and the engine's own alarm where that comes sooner. A toxin's ends at the alert line of the most sensitive animal there |
| Judge it for who lives there | `edgesFor`, `Edge`, `Edges`, `Side` | Where each reading leaves its band and where it turns dangerous in this tank, on either side: nothing for harm nobody there would take, and the waterline alone in an empty tank |
| Find what suits everyone | `comfortRange`, `ComfortReading`, `ComfortEnd`, `AnimalSpecies` | The temperature, pH or GH every fish and colony of a tank can stand, and the species that set each end |
| Tell a real lack from a trace | `SICK_LOSS_PER_DAY`, `DEPLETED_PPM`, `EMPTY_TABS` | The condition lost a day that counts as sick, the ppm under which water holds none of a nutrient, and the root tabs' worth under which a bed is empty |
| Read a planting's stores | `plantingStores`, `PlantingStores`, `PoolStores`, `LowestStore` | For the water and the bed apart, the lowest-running store of each nutrient among the plants that feed there, and whether they go short of it |
| Account for an hour | `ledger`, `Ledger`, `LedgerRow`, `LedgerStock`, `passHour`, `PassedHour`, `BeforeHour` | One stock's hour as `feeds` and `drains` by cause and part, in the stock's unit, with anything left `unaccounted`; and a tick that keeps its transfers, whatever is done to the tank first told apart from them |
| Go back over past hours | `replay`, `ReplayOptions` | The hours between two ticks run again off the nearest stored state, one at a time, each ready for a ledger |

## Carrying a tank forward

| Capability | Exports of `aquarium-simulator/keeper` | What it gives you |
|---|---|---|
| Describe a keeper | `Keeper`, `Schedule`, `ScheduleEntry`, `Chore`, `Device`, `SwitchOff` | A schedule of recurring and one-off chores as plain data, and the hour they are done at |
| Run it | `runForward`, `RunOptions`, `RunLength`, `Run` | The tank some days on and the history of the way there |
| Read a run back | `History`, `Mark`, `Tallies`, `historyOf`, `joinHistory`, `lastSamples`, `isAlert` | Every reading over time as columns of plain numbers, the chores done and refused on the timeline, and what the run added up to; histories opened, joined and cut |
| Weigh out food | `dayRation`, `RATIONS_PER_PINCH`, `foodIn` | What a tank's fish eat in a day, how many of those a keeper's pinch is, and the grams any feed chore puts in for them |
| Record a run of your own | `emptyHistory`, `sampleInto`, `tally` | A history with nothing on it yet, a tank's readings entered on it as one more sample, and a stretch of the log added up, for a host that runs the hours itself |
| Tend a tank hour by hour | `openKeeper` | What a keeper does to a tank before each hour, for a host that runs the hours itself or replays them |
| Do one chore | `doChore`, `ChoreResult` | A chore done now, answered as `applyAction` answers, with whether the tank refused it |
| Read its clock | `KEEPER_HOUR`, `SAMPLE_HOUR`, `dayOf`, `lastDue` | The hours chores fall at for a keeper who names none and samples always do, the day a tick falls on, from 1, and the last tick an entry of a schedule was due at |

## Opening a grown tank

| Capability | Exports of `aquarium-simulator/presets` | What it gives you |
|---|---|---|
| Open a preset | `openPreset`, `OpenedPreset`, `PRESETS`, `Preset`, `PresetId` | A grown tank and its keeper, and the recipes to list them by |
| Grow a recipe | `growPreset`, `emptyTank`, `Recipe`, `Grown` | The tank a recipe of your own grows into, and the chores of its life refused |

## Capabilities

Everything from here on is on the package root.

| Capability | Key exports | What it gives you |
|---|---|---|
| Create a tank | `createSimulation`, `SimulationConfig`, `STATE_VERSION`, `settlePassiveResources`, `DEFAULT_HEATER`, `DEFAULT_LID`, `DEFAULT_ATO`, `DEFAULT_LIGHT` | A new, empty tank from a capacity and whatever devices you name; `createSimulation(config, rngSeed)` names its draw stream. Everything else falls back to a default, and a non-finite or impossible input throws rather than settling. Its `optics` should be the ones you tick with: the first day's light is read through them, the shipped ones by default. `STATE_VERSION` moves whenever a saved state would no longer read true. `settlePassiveResources` settles the passive readings after writing equipment or optics |
| Advance time | `tick`, `runHour`, `Hour`, `raiseAlerts`, `HOURS_PER_DAY`, `getHourOfDay`, `getDayNumber` | One tick is one hour. `tick` is pure: same state and config in, same state out. `runHour` returns the hour opened up, every transfer it applied among it, and `raiseAlerts` on its `end` makes that the tick's state |
| Act on the tank | `applyAction`, `Action` and the per-verb action types, `ActionResult` | The eighteen husbandry verbs — feed, water change, top-off, dose, ammonia dose, root tab, filter clean, media swap, trim, scrub, add and remove plants, fish and colonies, sell fry, remove bodies — dispatched through one call; alone, `scrubAlgae(state, plantsConfig)` and `addPlant(state, action, plantsConfig)` take the plants config |
| Ask before acting | `canDose`, `canRootTab`, `canAddPlant`, `canAddFish`, `canTrimPlants`, `onTheGlass`, `checkPlantFootprint`, `checkFishCapacity`, `livestockMass`, `stockedMass`, `getDosePreview`, `getPlantsToTrimCount`, `getMaxFishMass` | Whether the tank can be dosed, tabbed, stocked or trimmed — and what a scrub would take off the glass — asked before the verb runs, so a control greys rather than fails. `canAddPlant(state, species)` asks whether its footprint fits the floor left, `canTrimPlants(state, { targetSize, plantId?, familyId? })` whether the trim names a plantable target and a plant over it; `checkPlantFootprint` answers with the floor free, the floor needed and `addPlant`'s refusal. `getDosePreview` meters by the `FertilizerFormula` handed it — pass the config's, the one `dose` mixes to. The other refusals — a water change out of range, a top-off on a full tank, a non-positive feed, an id that names nothing, selling with no fry — carry no preflight; the action's message reports them |
| Use the engine's own option sets | `WATER_CHANGE_AMOUNTS`, `RINSE_KEEPS`, `isRinseWater`, `MAX_DOSE_ML`, `MAX_ROOT_TABS`, `MIN_PLANTABLE_SIZE`, `isPlantableSize`, `shopSize`, `MAX_STOCKED_SIZE`, `isStockableSize` | The values an action legitimately takes, so a caller offers choices the engine will accept |
| Read the state | `SimulationState`, `Tank`, `Resources`, `Environment`, `Equipment`, `Plant`, `Fish`, `Colony`, `Clutch`, `AlgaeState`, `Blooms`, `AlertState`, `quietAlerts` | The whole tank as plain data. Nitrogen compounds and nutrients are stored as mass in mg, KH and GH as mg of CaCO₃; dissolved gases as mg/L. A plant's and a bloom's `budget` is a `FloraState`, a fish's a `DebState`, and a fish's `load` a `ToxinVector` in ppm; food, waste, a fish's `gut` and the bed's mulm are `Organics` |
| Read it in display terms | `ResourceRegistry`, `AllResources`, `ResourceDefinition`, `ResourceKey`, `FoodResource`, `WasteResource`, `isOrganicPool`, `organicPool`, `getPpm`, `freeAmmoniaPpm`, `guildPopulation`, `guildIn`, `kindPopulation`, `AMMONIA_OXIDISERS`, `Nitrifier`, `getMassFromPpm`, `getDkh`, `kitDkh`, `getKhMass`, `getDgh`, `getGhMass` | Per-resource metadata — bounds, unit, display precision — so a host formats a reading the way the engine means it. `getDkh` is signed; `kitDkh` floors it at 0, as a kit reads past the buffer. The registry holds every scalar stock; the organic pools — `food`, `waste`, `carrion`, `mulm`, `debris` and `septic` among the `ResourceKey`s — move as `Organics`, and `FoodResource` and `WasteResource` carry only a unit and a precision |
| Weigh nitrogen | `MW_N`, `MW_NH3`, `MW_NO2`, `MW_NO3` | Molecular weights, g/mol: what turns a mass of ammonia, nitrite or nitrate into the nitrogen in it |
| Read pH and carbon | `getPh`, `carbonatePh`, `inorganicCarbon`, `usableCarbon` | pH is not stored: it is derived from CO₂ and KH, and these read it off a tank or off any pair of values. `inorganicCarbon` splits the water's carbon the same way, and `usableCarbon` is what of it a leaf can fix, by how well it takes bicarbonate |
| Understand a number | `computeVitality`, `computeFishVitality`, `computePlantVitality`, `computeAlgaeVitality`, `buildPlantStressors`, `buildPlantBenefits`, `buildAlgaeStressors`, `buildAlgaeBenefits`, `plantNitrateEdge`, `VitalityResult`, `VitalityBreakdown`, `AlgaeVitalityContext`, `HEALTHY_CONDITION` | The per-factor breakdown behind a condition score — which stressors charge and how much, the peak each of the `benefits` gives at a whole deficit, what each `earned` in the hour, and what the reserve repaired — off the hour the organism's budget ran, a fish's `FishHour` or a flora's `FloraFluxes`; `plantNitrateEdge` is the nitrate a species takes harm past, and `HEALTHY_CONDITION` the condition an organism reads healthy from |
| Read a planting | `readPlantLight`, `PlantLight`, `canopyLight`, `CanopyLight`, `LightPath`, `sizeOf`, `unitOf`, `Planted`, `Unit`, `plantHeight`, `leafArea`, `rateUnits`, `LEAF_AREA_PER_RATE_UNIT`, `floorCover`, `floorShade`, `floorLight`, `plantLightTaken`, `isOvergrown` | What each plant stands in — its size, height and leaf in cm² and rate units, read off a `Unit` (`unitOf`), PAR at its mean leaf and crown top, the day there against its rated day, and what took the lamp's light on the way — and the planting's floor cover, shade and light, and the share of its light each bloom takes. `readPlantLight` builds the canopy once for the whole planting |
| Follow a flora's budget | `plantParams`, `unitParams`, `bloomParams`, `FloraState`, `FloraParams`, `FloraFluxes`, `storeFill`, `storeGap`, `droopLimits`, `droopFactor`, `fullDroopFactor`, `fillAtDroop`, `floraOrganics`, `stocked`, `scaleFlora`, `offshootReady`, `offshootShare`, `offshootStructure`, `VIGOUR_SPAN` | Each kind's parameters, and a unit's at its vigour; each store's fill, gap and Droop limit, the ruling one, its ceiling on full stores, and the fill an edge sits at; the organics a flora holds; a flora stocked, or a share of one; a plant's offshoot — ready, how far built, its size — and the span its vigour is drawn within |
| Read any budget's reserve | `reserveDensity`, `wellFed`, `starvation`, `oxygenPace`, `NO_STRESS`, `DebStress` | How full an organism's reserve stands and how well fed that leaves it, the share of its upkeep an hour left unpaid, and the oxygen pace and stress multipliers every budget takes |
| Follow a fish's budget | `fishMass`, `fishSize`, `fishLength`, `fishOrganics`, `FISH_COMPOSITION`, `frySize`, `eggMass`, `fishLifeStage`, `countFry`, `mature`, `debParams`, `fishParams`, `incubation`, `DebState`, `DebParams`, `readyToBrood`, `paysTowardBrood`, `FishHour` | What a fish's budget reads as — its weight, its size against grown length, how long it is, the organics it holds and what a gram of them, an egg or a brood is made of, its maturity and life stage — its species' parameters and incubation, and whether it spawns or pays toward a brood this hour |
| Read a colony | `headCount`, `colonyMass`, `animalLength`, `colonyOrganics`, `colonyHabitat`, `habitatFill`, `colonyParams`, `colonyThermalPace`, `meanAnimal`, `stockColony`, `COLONY_SPECIES`, `COLONY_SPECIES_DATA`, `isColonySpecies`, `ColonyHour`, `ColonyLosses` | How many animals a colony is, what it weighs and holds, how long one of a species is, the surface it lives on and how full of it that stands; its species' budget and its paces at a temperature, the mean animal its budget is an even share of, a colony as the shop sells it, what an hour did to one, and the shares low condition, old age and the fish took |
| Follow a clutch | `clutchMass`, `clutchesWithMothers` | What a clutch's eggs weigh, and which clutches still have a mother to carry them |
| Follow a hunted fish | `hunterOf`, `Hunter`, `gapeShare`, `clearance`, `clearances`, `huntedRate`, `Prey`, `preyVulnerability`, `coverSurface`, `openShare`, `openFish` | The water a hunter searches and its reach, what one or all of them clear of prey a length, the rate an animal is taken at, how it outgrows the chase, the cover the tank hides the small in and the share of them left in the open |
| Follow a fish's load | `waterToxins`, `toxinEdges`, `fishHardiness`, `TOXINS`, `Toxin`, `ToxinVector` | What the water holds of each toxin a fish loads — the free share of its ammonia, its nitrite, its nitrate, its CO₂, in ppm — the levels every fish's `load` moves toward, and where each starts to harm an animal of a hardiness, a fish's own its species' and its offset. A `ToxinVector` is one figure each of them — a load, the load rates |
| Follow a feeder's nutrients | `speciesDemand`, `formHalfSaturations`, `formShares`, `bedPool`, `tankPools`, `plantFeeder`, `poolDraws`, `nutrientsIn`, `mapNutrients`, `Nutrient`, `tissueMass`, `Feeder`, `NutrientPool`, `TankPools`, `PoolDraw`, `NutrientForm`, `FormVector` | The water and the bed a feeder draws on, how much of its stores' ask each form meets — nitrogen as ammonia, then nitrate — where it feeds, a plant by its form's roots, and the grams a size of plant weighs |
| Follow the blooms | `ALGAE`, `ALGAE_KINDS`, `AlgaeKind`, `AlgaeHabitat`, `AlgaeTraits`, `EMPTY_BLOOM`, `emptyBlooms`, `isAlgaeKind`, `mapKinds`, `habitatSize`, `habitatGain`, `placeShare`, `HabitatPlace`, `HabitatTank`, `REMOVED_BY`, `BloomRemoval`, `bloomLight`, `columnGain`, `BloomLight`, `lightLoss`, `waterExtinction`, `columnPass`, `bloomPass`, `LightLoss`, `BloomLightLoss`, `BloomTank`, `bloomCoverage`, `coverageOf`, `bloomTissue`, `bloomRateUnits`, `bloomFeeder`, `bloomFixer`, `sporesBuilt`, `landSpores`, `coverageAt`, `clearPlace`, `thrivingPlantDensity`, `allelopathy` | Each kind and where it lives — its habitat's size and the light over it — its coverage off its tissue and back, what it fixes and feeds at, its spores, and the exudates of thriving leaf per litre that lower its assimilation; the light each kind takes off a `BloomTank` — green water in the water's extinction, film as a coat on every leaf — its coverage at a place, a place laid bare, and the verb that takes each habitat's bloom out |
| Build an organism's factors | `hardened`, `VitalityFactor`, `VitalityInput` | Scale a stressor list by `1 − hardiness` before it reaches `computeVitality`, which charges every factor as given and adds the points the reserve `healed` |
| Follow a fish's feeding | `appetite`, `gutCapacity`, `worthInFish`, `fullPaceLine`, `dayOfFood`, `upkeepFood`, `energyYield`, `reserveYield`, `roomPast`, `loadStress`, `Pace`, `tankPaces` | A fish's appetite and what its gut holds at a pace — τ, its supply pace, ω and its load's stress — in grams of fish of the same energy, what a food is worth in those, the fullness under which its gut digests less than its budget can take up, the food a healthy one takes up in a day, the food whose assimilation pays the upkeep it owes, the reserve a gram of a food builds by its energy and by its scarcest element, the room a gut on any budget has past what it holds, the stress a load puts on it, and the pace every fish in a tank runs at |
| Adjust the model | `TunableConfig`, `FertilizerFormula`, `NutrientVector`, `DEFAULT_CONFIG` | The whole constant surface as one object. Pass a modified copy to `tick` and it takes effect that hour. A `NutrientVector` is one figure each of NO₃, PO₄, K and Fe — a formula, a root tab, the bed's store |
| Inspect the catalogs | `FISH_SPECIES_DATA`, `PLANT_SPECIES_DATA`, `GROWTH_FORMS`, `growthFormOf`, `FishSpecies`, `FishSpeciesData`, `PlantSpecies`, `PlantSpeciesData`, `GrowthForm`, `GrowthFormData`, `FishBreedingData` | What each species is: tolerance bands, hardiness, growth, lifespan, breeding, and what one full unit of a plant's growth form is |
| Pace an organism by its water | `thermalPace`, `ThermalPace`, `ThermalParams` | The two paces a temperature sets an organism on its thermal performance curve: τ, what it owes at, rising with warmth without end, and its supply pace, what it takes in at, falling away past its band |
| Read the flora law | `FloraTraits`, `plantTraits`, `CARE_SHEET_PHOTOPERIOD`, `saturationIrradiance`, `dailyLightEdge`, `floraPace`, `TISSUE_PER_RATE_UNIT`, `shedShare`, `FloraLoss` | The traits a plant species and a bloom are both written in — `plantTraits` reads a species into them, its thermal curve with them — the PAR each saturates at and its rated day, the paces its budget runs at — τ and supply — the grams in a rate unit of tissue, and the share low condition sheds and what losses leave as waste, a dead flora's stores with it |
| Build and read equipment | `FILTER_SPECS`, `FILTER_SURFACE`, `SUBSTRATE_SURFACE_PER_LITER`, `SUBSTRATE_ORGANIC_PER_LITER`, `SUBSTRATE_KH_RESERVE_PER_LITER`, `SUBSTRATE_NUTRIENTS_PER_LITER`, `SUBSTRATE_PHOSPHATE_SITES_PER_LITER`, `HARDSCAPE_SURFACE`, `HARDSCAPE_TANNINS`, `createHardscapeItem`, `POWERHEAD_FLOW_RATES`, `HEATER_WATTAGE_OPTIONS`, `LIGHT_PAR_OPTIONS`, `LID_TRANSMISSION`, `getFilterFlow`, `filterFlow`, `getSubstrateSurface`, `getSubstrateNutrients`, `calculateBedLeak`, `bedExchange`, `calculatePhosphateExchange`, `phosphateSites`, `calculateIronRusted`, `calculateParAtDepth`, `scheduledLightByHour`, `scheduledLightHistory`, `dailyLightIntegral`, `rescape`, `swapFilter`, `colonisableSurface`, `placeHardscape`, `liftHardscape`, `resetHardscape`, `disturbBed` | Every device catalog, and the functions that turn a device into the surface, flow and light the tank gets — by the hour and over the day — what a fresh bed of a type holds for roots, what a bed leaks an hour and what it trades with the water, and the flow a filter moves as clogged as it is |
| Size a tank | `calculateTankHeight`, `calculateFloorArea`, `calculateTankGlassSurface`, `calculateHardscapeSlots` | The geometry a capacity implies — depth for the light calculation, floor for the planting, glass area for the colony, slots for the scape |
| Run schedules | `DailySchedule`, `isScheduleActive`, `isValidSchedule`, `formatSchedule` | The start-hour-plus-duration shape every scheduled device uses, and the check for whether it is on |
| Watch for trouble | `checkAlerts`, `alerts`, `Alert`, `AlertResult`, `bloomAlert`, `bloomAlerts`, `bloomLevel`, `BloomLevel`, `waterLevelAlertLine`, `PLANT_LIGHT_LINE`, `BLOOM_COVERAGE_LINE`, `BLOOM_VISIBLE_LINE`, `BODY_LINE`, `bloomShows`, `alertLines`, `FREE_AMMONIA_EDGE`, `NITRITE_EDGE`, `NITRATE_EDGE`, `CO2_EDGE`, `OXYGEN_EDGE`, `OXYGEN_COMFORT`, `toleranceFactor` | The alerts a tick raises, one per kind of bloom among them; the lines the water level, each bloom — by the plants' light it takes and its coverage, read as a `BloomLevel` — free ammonia, nitrite, nitrate, CO₂ and oxygen alert at, and the coverage a bloom shows from, and whether one does; where each toxin alerts over the livestock in this tank; how far hardiness carries a fish's own edge past them; and where the O₂ benefit is full |
| Read the log | `LogEntry`, `LogSeverity`, `LogEvent`, `LogQuantity`, `LogText`, `QuantityFormat`, `createLog`, `measured`, `liters`, `celsius`, `grams`, `coverage`, `logText`, `metricQuantity` | The event stream a tick appends to, and the constructor for a host's own entries. A line's volumes, temperatures, weights and a die-back's coverage stay quantities — built with `` measured`…${liters(x)}…` `` — and `logText(entry, format)` reads it in the host's units, metric by default |
| Weigh organic matter | `Organics`, `NO_ORGANICS`, `OrganicElement`, `addOrganics`, `scaleOrganics`, `atRecipe`, `foodRecipe`, `RecipeConfig`, `scarcest` | Organic matter as food, a gut, waste and mulm hold it — grams, the carbon in them and the N, P, K and Fe — pooled or scaled; food at its recipe; and the element one composition runs out of first building another |
| Follow the rot | `microbialSystem`, `rotPace`, `poolShares`, `rotShare`, `lostShare`, `decompose`, `decomposePools`, `nitrifyTank`, `nitrifyAtRest`, `secondStep`, `unionizedAmmoniaFraction`, `filterFlush`, `owedPaid`, `PoolShares`, `PoolHour`, `FilterFlush`, `Nitrified` | How fast rot runs at a temperature, 1 at 20 °C, the shares of a pool an hour takes — aerobic, anaerobic, settling and trapped by the filter — what that hour does to the pool it meets: the matter rotted, settled and trapped, the mg of O₂ it takes (`oxygen`) and the mg its airless share leaves to be taken later (`owed`). `decomposePools(state, oxygen, inFilter, config)` runs every pool's: the filter's debris rots on `inFilter`, the mg/L of O₂ in its media, which `nitrifyTank(state, config, oxygen).oxygen.media` gives, the nitrifiers there sharing it. `nitrifyAtRest(state, load, config, oxygen)` is their hour once the ammonia stands where they take just the `load`, mg, that arrives. `filterFlush` is what the filter's flow carries out of its rot, with the O₂ that still owes, and what stays in the media; `owedPaid` the mg of the water's `oxygenOwed` an hour takes out of its oxygen |
| Reproduce a run | `RngState` | The seed and stream position every draw comes off. Serialize it and the tank replays exactly |
| Reach into a tick | `System`, `coreSystems`, `exchangeRates`, `gasSaturation`, `gasHours`, `GasHours`, `GasHour`, `CarbonHour`, `hourEnd`, `carbonLeft`, `surfaceExchange`, `Effect`, `EffectPart`, `EffectTier`, `applyEffects`, `processFlora`, `FloraProcessingResult`, `processLivestock`, `processBodies`, `BloomHour`, `offerCarbon`, `plantFixer`, `CarbonFixer`, and the per-system calculators | The tick's own machinery, to measure one step of the hour. A system's `update` takes the oxygen the hour's aerobic draws leave the water at together. `gasHours` is what the air does to each gas over an hour, `hourEnd` where a steady source leaves the oxygen and `carbonLeft` the CO₂, its bicarbonate moving with it, and `surfaceExchange` what crosses. `processFlora` runs plants and every bloom in one pass, returning each one's vitality, light and budget fluxes, and the stores' uptake from the water — the plants' summed, each bloom's its own, with its spores and the exudates' hold; `processLivestock` every fish's budget, feeding and health and every embryo's development, with each fish's hour, meals and vitality, and `processBodies` the egg losses, hatches and spawns on the tank the hour leaves, with what they leave as `Organics`; `offerCarbon` gives every carbon fixer its share of one stock of carbon |

## Types you inherit

Every state shape, every configuration shape, every enum a host would otherwise
restate — species ids, filter and substrate and lid and hardscape types, action
types, life stages, breeding modes — is exported as a type. A consumer's own
model can be written against them rather than beside them.

## What is not in it

| Absent | Why it matters |
|---|---|
| The web UI | It consumes this package like any other host; nothing in `dist/` knows it exists |
| CommonJS | The `exports` map offers `import` only |
| Persistence | The engine has no storage opinion. State is plain serializable data — the host decides where it goes |
| A mass-to-ppm helper | `getMassFromPpm` turns a test-kit reading into stored mass. The inverse is not on the barrel, so a host displaying a concentration divides by `resources.water` itself |
| A clock | Nothing schedules a tick. `runForward` takes as many as it is asked for; autoplay, stepping and speed belong to the host |
