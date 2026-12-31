---
title: "Tunables"
description: "The engine's adjustable constants, grouped by module, with what each one means and the unit it carries."
---

A tunable is a claim about how real aquariums behave, held apart from the code
that reads it. All of them live in `src/simulation/config/`, addressed as
`section.key`.

Every tunable declares its own metadata alongside its default — a label, a unit,
a spinner step and, for everything but six nitrogen-cycle leaves, a
`min`/`max`. Two writers consult that range: the CLI refuses a `config set`
outside it, and the tunables drawer holds its field to it. The save path does
not — its bounds are hand-written per leaf and mostly assert shape rather than
range, so a stored `digestionRate` of −1 loads without complaint against a
declared minimum of `0.01`. A module constant elsewhere in the engine — an alert
line, an action bound, a device rating — is not a tunable: it declares no range,
and the config layer cannot reach it.

## Sections

| Section | Path prefix | Governs |
|---|---|---|
| Decomposition | `decomposition.` | How fast each organic pool rots, what temperature and oxygen do to it, and how fast food and waste settle into the bed or are trapped by the filter |
| Nitrogen cycle | `nitrogenCycle.` | Ammonia to nitrite to nitrate, and the two nitrifier guilds |
| Gas exchange | `gasExchange.` | O₂ and CO₂ across the surface and through an air pump's bubbles |
| Temperature | `temperature.` | Drift toward the room, scaled by tank size |
| Evaporation | `evaporation.` | How readily the open surface gives its vapour to the room |
| Algae | `algae.` | What thriving plants do to any bloom; a bloom's own kind is its traits, and the rest of it runs on `plants.` |
| Optics | `optics.` | What the water column, the blooms and the leaves above take out of the light on the way down |
| Water chemistry | `waterChemistry.` | What calcite, driftwood and aqua soil do to KH and GH, and what every bed does to phosphate and iron |
| Plants | `plants.` | Photosynthesis, the energy budget and stores, harm, income, shedding |
| Nutrients | `nutrients.` | Fertilizer formula, root tab, the bed's leak, half-saturations, demand tiers, minerals in food |
| Livestock | `livestock.` | The food's carbon and nitrogen, feeding, pace, toxin loads, health and repair, broods, death |

The values themselves are not repeated here. They move when the model is
recalibrated, and the file that holds each one carries the reference it was read
off — which is the part that makes a number checkable.

Every rate that temperature paces is quoted at one reference temperature, 20 °C.

## Decomposition

| Tunable | Meaning | Unit |
|---|---|---|
| `rate.food` · `.waste` · `.carrion` · `.mulm` · `.debris` | First-order rate each pool rots at, at 20 °C in oxygenated water — the aerobic path's Monod maximum. Waste's is also the pace the water pays the oxygen airless rot left owing | /hr |
| `oxygenHalfSaturation` | Dissolved O₂ at which the aerobic path runs at half rate | mg/L |
| `anaerobicShare` | The anaerobic path's pace in water with no oxygen, as a share of the aerobic | of aerobic |
| `settlingRate` | First-order rate food and standing waste settle into the bed in still water | /hr |
| `settlingHalfTurnover` | Tank turnovers per hour at which flow lifts back half of what falls, droppings and green water alike | turnovers/hr |
| `trappedShare` | Share of the food and standing waste a filter traps each time it turns the tank over | per turnover |

## Nitrogen cycle

| Tunable | Meaning | Unit |
|---|---|---|
| `bacteriaProcessingRate` | Ammonia one bacteria unit of `throughput` 1 oxidises per tick at 20 °C — the Monod maximum, at saturating ammonia and oxygen | mg/unit/tick |
| `seedingRate` | Nitrifiers reaching the tank per litre of water per tick, each kind | units/L/tick |
| `bacteriaPerCm2` | Biofilm carrying capacity — the colony's ceiling per cm² of surface | units/cm² |
| `bacteriaDeathRate` | Maintenance loss at 20 °C, charged whether or not the colony is working | /tick |
| `anoxicDeathRate` | What that loss slows to with no oxygen at all, at 20 °C | /tick |
| `detachmentRate` | Share of a colony shed into the water where it passes fastest, less the slower it does, to settle wherever there is room | /tick |
| `survivalOxygenHalfSaturation` | Dissolved O₂ at which death stands halfway to its anoxic rate | mg/L |
| `bacteriaOxygenDemand` | O₂ that burning one bacteria unit's biomass takes: what maintenance loss breathes | mg O₂/unit |
| `stillFilm` | Boundary layer over an open surface in still water | cm |
| `briskFilm` | Boundary layer over an open surface at `briskTurnover` | cm |
| `briskTurnover` | Tank turnovers per hour that thin the boundary layer to `briskFilm` | turnovers/hr |
| `porewaterExchange` | Water the bed trades with the tank through its top, per cm² of floor | cm/h |
| `acidSlope` | How steeply every kind loses its pace under its half-pace pH, in powers of ten; hand-set | per pH unit |

Each kind of nitrifier keeps its own traits, under `nitrosomonas`, `comammox` and
`nob`:

| Tunable | Meaning | Unit |
|---|---|---|
| `growthRate` | Per-capita growth at full utilization and 20 °C, before decay — ln 2 over its doubling time, plus `bacteriaDeathRate` | /tick |
| `halfSaturation` | Its substrate at which it oxidises at half rate: free NH₃, or nitrite for `nob` | ppm |
| `oxygenHalfSaturation` | Dissolved O₂ at which it oxidises and grows at half rate | mg/L |
| `acidHalfPh` | pH at which it keeps half the pace it holds in alkaline water | pH |
| `throughput` | What one of its cells puts through of its substrate at full pace, against `bacteriaProcessingRate` | × |
| `nitrousAcidInhibition` | Nitrous acid, as HNO₂, that halves what it oxidises, and what `nob` grows | ppm |
| `nitrousAcidGrowthInhibition` | Nitrous acid that halves the growth of `nitrosomonas` and `comammox` | ppm |
| `comammox.nitriteHalfSaturation` | Nitrite at which it carries its own on to nitrate at half rate | ppm |
| `comammox.nitriteShare` | What it carries on itself at full pace, per atom of the nitrogen it oxidises | — |
| `nob.ammoniaInhibition` | Free NH₃ that halves what it oxidises and grows | ppm |

Every trait but the growth rates carries a range, and so do the survival
half-saturation, the biomass's oxygen demand, the detachment rate, the acid slope
and the four that set delivery. The other eight leaves were never given bounds, so a writer that asks
gets nothing back. A test asserts exactly that split, so the gap is stated
rather than discovered.

A bacteria unit is 10⁶ cells, which is what makes `bacteriaPerCm2` a biofilm
density you can look up rather than a score. Throughput, ceiling density,
seeding rate and biomass oxygen demand carry an exact gauge symmetry — four
numbers, three physical degrees of freedom — so one of them is a units
convention, and the ceiling density is the one pinned to a real measurement.

## Gas exchange

| Tunable | Meaning | Unit |
|---|---|---|
| `stillFilm` | Film at the open surface of still water | cm |
| `briskFilm` | The same at `briskTurnover` | cm |
| `briskTurnover` | Tank turnovers per hour that thin the film to `briskFilm` | turnovers/hr |
| `bubbleTransfer` | Water a litre of pumped air brings to saturation, before the bubble fills — CO₂ fills it, oxygen barely | L/L |

## Temperature

| Tunable | Meaning | Unit |
|---|---|---|
| `coolingCoefficient` | Drift toward the room per °C of difference, at the reference volume | °C/hr/°C |
| `referenceVolume` | Volume the cooling coefficient is quoted at | L |
| `volumeExponent` | How drift scales with volume — the surface-to-volume ratio | — |
| `roomDailySwing` | How far the room runs above its mean at 17:00 and below it at 05:00 | °C |
| `lightWarmingPerPar` | Warming a lit fixture adds to the temperature the water drifts toward, per surface PAR | °C/PAR |

## Evaporation

| Tunable | Meaning | Unit |
|---|---|---|
| `airTransfer` | Transfer velocity on the air side of the open surface, before the lid | m/h |

## Algae

Both kinds of bloom run on the plants' constants, and what a kind is — its
habitat, its pace, its carbon, nitrogen and phosphorus affinities, its tissue
and quotas, its spores — sits in its traits, beside the plant species
([Algae](/subsystems/algae/#key-tunables-and-traits)). What is left here holds
for every kind.

| Tunable | Meaning | Unit |
|---|---|---|
| `allelopathySeverity` | How hard thriving plants' exudates cut a bloom's assimilation: it runs at 1 / (1 + severity × rate units of thriving plant per litre); at 0 plants leave blooms alone | L/unit |

## Optics

| Tunable | Meaning | Unit |
|---|---|---|
| `waterAttenuationPerCm` | Beer–Lambert attenuation of the water column, per cm of depth | /cm |
| `leafAttenuationPerLai` | Beer–Lambert extinction of a canopy, per unit of leaf area index; at 0 leaves shade nothing and a plant reads the water alone | /LAI |

### Blooms

| Tunable | Meaning | Unit |
|---|---|---|
| `algaeAbsorption` | Light a gram of a bloom's tissue takes, suspended or coating a surface, as an area; at 0 a bloom shades nothing | cm²/g |

## Water chemistry

| Tunable | Meaning | Unit |
|---|---|---|
| `calciteDissolutionRate` | CaCO₃ one calcite rock dissolves per hour at pH 7, all but level above pH 6 and faster in acid, slowing to nothing at saturation | mg/h |
| `calcitePrecipitationRate` | CaCO₃ a litre of water drops as scale per hour at twice saturation, were its crystals clean, by the square of how far past it stands | mg/L/h |
| `calciteGrowthShare` | Share of a clean crystal's growth that a rock or scale reaches in tank water, poisoned by phosphate, magnesium and organics | 0–1 |
| `tanninLeachRate` | Share of a driftwood piece's remaining tannins leached per hour where they dissociate fully | /h |
| `tanninPka` | pH at which half the tannins' acid holds on to its protons | pH |
| `bedExchangeRate` | Share of what the water holds that a bed with every site free takes up per hour: hardness, KH and GH alike, on aqua soil; phosphate on any | /h |
| `aquaSoilHalfLoadHardness` | Hardness the water settles at over a bed with half its sites filled | °d |
| `phosphateHalfLoad` | Phosphate it settles at over the same | ppm |
| `phosphatePerIron` | Phosphate a mg of iron in the bed has sites for | mg/mg |
| `ironOxidationRate` | Share of the dissolved iron that rusts out per hour in airy water | /h |
| `ironReductionRate` | Share of the bed's iron that dissolves back per hour under water with no oxygen | /h |
| `ironOxygenHalfSaturation` | Dissolved O₂ at which each of the two runs at half | mg/L |

## Plants

| Tunable | Meaning | Unit |
|---|---|---|
| `basePhotosynthesisRate` | Rate one rate unit — 500 cm² of leaf at growth rate 1 — fixes carbon at, at full carbon, saturating light and 20 °C | /hr |
| `lowCo2HalfSaturation` · `mediumCo2HalfSaturation` · `highCo2HalfSaturation` | CO₂ at which a species of each carbon need photosynthesises at half rate | mg/L |
| `saturationIrradianceFactor` | Multiple of a species' band low at which its light response saturates — the `Ik` of the light curve | × band low |
| `baseRespirationRate` | Maintenance per rate unit of leaf at upkeep rate 1 and 20 °C, in the units photosynthesis is, owed around the clock | /hr |
| `upkeepExponent` | Power of a plant's growth rate its upkeep rate runs at: at 1 it owes in step with what it fixes, at 0 every species owes alike | |
| `oxygenHalfSaturation` | Dissolved O₂ half-saturating a flora's oxygen pace, read against saturated water — what it takes in, mobilises and burns, never the upkeep it owes | mg/L |
| `co2PerRateUnit` | CO₂ carried by one rate unit, fixed and released alike; oxygen derives from it at the molar ratio | mg |

### Energy budget

| Tunable | Meaning | Unit |
|---|---|---|
| `somaShare` | κ: share of a plant's mobilised reserve that goes to its soma; the rest fills its offshoot buffer | — |
| `growthEfficiency` | κ_G: share of new structure's cost that ends up in it; the rest is burned building it | — |
| `reserveCapacity` | [E_m]: reserve a gram of structure holds when full | g/g |
| `healingRate` · `healingCost` | First-order rate a flora repairs its condition deficit at, at 20 °C for a leaf at growth rate 1 and scaled by the species', and the hours of its 20 °C maintenance a point costs | /hr · h |

### Nutrient stores

| Tunable | Meaning | Unit |
|---|---|---|
| `storeFillDays` | Days an empty store fills 63 % of the way in, from a saturating pool at 20 °C | days |
| `droopEdge` · `nutrientDeficiencySeverity` | The share of the Droop limit its full stores reach that a flora counts as fed at, so the edge sits under full stores at any quotas, and the damage at a Droop limit of 0, falling linearly to nothing at the edge | × full · %/hr |
| `quotaMin.nitrate` · `.phosphate` · `.potassium` · `.iron` | Q_min: each nutrient's element in a gram of plant structure | mg/g |
| `quotaMax.nitrate` · `.phosphate` · `.potassium` · `.iron` | Q_max: the same, with every store full | mg/g |

### Harm, income, shedding

| Tunable | Meaning | Unit |
|---|---|---|
| `starvationSeverity` | Damage at the hour's upkeep wholly unpaid, scaled by the share unpaid | %/hr |
| `lightExcessiveSeverity` | Damage per PAR unit above the species' tolerable band | %/PAR/hr |
| `phStressSeverity` · `ghStressSeverity` | Damage per pH unit or dGH outside the species' tolerable band | %/unit/hr |
| `nitrateStressSeverity` · `nitrateEdge` | Damage per e-fold of NO₃ past the plant's own edge, and where a hardiness-0 plant's edge sits | %/e-fold/hr · ppm |
| `co2BenefitPeak` · `phBenefitPeak` | Recovery a factor at its best earns on a whole deficit — pH at the band's centre; both run on reserve density times the Droop limit's share of full stores' | %/hr |
| `maxSheddingRate` | Share of itself a plant sheds per hour at condition 0, falling with the cube of the deficit | /hr |

Every severity is pre-hardiness: a species' hardiness scales each by
`1 − hardiness`, except nitrate, whose edge it carries out.

## Nutrients

| Tunable | Meaning | Unit |
|---|---|---|
| `fertilizerFormula.nitrate` · `.phosphate` · `.potassium` · `.iron` | The all-in-one fertilizer's composition per ml | mg/ml |
| `rootTab.nitrate` · `.phosphate` · `.potassium` · `.iron` | What one root tab pushes into the bed | mg |
| `bedLeakRate` | Share of each nutrient the bed holds, but for its phosphate and iron, that leaks into the water per hour | /hr |
| `halfSaturation.ammonia` · `.nitrate` · `.phosphate` · `.potassium` · `.iron` | The ppm of each form — total ammonia as NH₃ — at which a full-demand plant's stores get half what they ask of its nutrient | ppm |
| `demand.low.*` · `demand.medium.*` · `demand.high.*` | Each tier's share of the full need, per nutrient; scales the half-saturation of every form the nutrient comes in, ammonia's by nitrate's | — |
| `foodMineralContent.phosphate` · `.potassium` · `.iron` | Minerals in a gram of food; its nitrogen and carbon are under Livestock | mg/g |

## Livestock

A fish's energy budget — growth, reserve, maturity, brood buffer, ageing — comes from its species' Add-my-Pet entry and is a fixed table, not a tunable. These are what the tank does with it.

| Tunable | Meaning | Unit |
|---|---|---|
| `shopAgeDays` | Age the shop sells a fish at, which sets the size it is stocked at where none is named | days |
| `digestionRate` | First-order rate a gut digests at, at 20 °C; the species' supply pace scales it | /hr |
| `oxygenHalfSaturation` | Dissolved O₂ at which a fish's oxygen pace ω — the share of its intake and metabolism it can run — is half what saturated water gives | mg/L |
| `foodNitrogenFraction` | Nitrogen in a gram of food | g N/g food |
| `foodCarbonFraction` | Carbon in a gram of food | g C/g food |
| `phStressSeverity` · `ghStressSeverity` | Damage per pH unit or dGH outside the species' tolerable band | %/unit/hr |
| `coldStressSeverity` · `heatStressSeverity` | Damage per °C past the species' own cold or heat edge, scaled by how far the fish's hardiness departs from its species' | %/°C/hr |
| `shellStressSeverity` | Damage per e-fold the water's calcite saturation stands under the edge a snail's shell holds at | %/e-fold/hr |
| `ammoniaStressSeverity` · `nitriteStressSeverity` · `nitrateStressSeverity` · `co2StressSeverity` · `oxygenStressSeverity` | Damage per e-fold past the fish's own tolerance edge, which hardiness moves out — the toxins on its load, free NH₃ not total ammonia; oxygen counts e-folds under | %/e-fold/hr |
| `loadRate.ammonia` · `.nitrite` · `.nitrate` · `.co2` | Dominant rate a fish of 1 cm structural length loads and clears each toxin at, at 20 °C; its Arrhenius factor paces it and its length divides it | /hr |
| `loadAssimilationSeverity` | How hard a fish's load, in e-folds past its own edges summed, lowers its assimilation ceiling | /e-fold |
| `waterLevelStressSeverity` · `flowStressSeverity` | Damage per % of capacity under the threshold, and per turnover above the species' tolerance | %/%/hr · %/turnover/hr |
| `waterLevelStressThreshold` | Share of capacity the water-level stressor switches on under | % |
| `starvationSeverity` | Damage at a maintenance left wholly unpaid, before hardiness; the hour's shortfall scales it | %/hr |
| `hazardSeverity` | Damage per unit of the fish's DEB hazard, an hourly rate: what age does to health | %/hr per hazard |
| `phBenefitPeak` · `oxygenBenefitPeak` · `plantBenefitPeak` | Recovery a factor at its best earns on a whole deficit, on a full reserve | %/hr |
| `plantBenefitSaturationPoint` | Plant power at which the planted-tank benefit stops growing | power |
| `healingRate` | First-order rate a fish repairs its health deficit at, at 20 °C, paid from its reserve | /hr |
| `healingCost` | Hours of a fish's somatic upkeep one point of repair costs | h |
| `maleBufferTurnover` | First-order rate a male burns the brood buffer he has not spent fathering, at 20 °C | /hr |
| `femaleBufferTurnover` | First-order rate a female resorbs and burns the eggs she has not laid, at 20 °C | /hr |
| `eggSensitivity` | How many times harder the water harms a laid egg than a fish loaded to that water, as a share of the clutch an hour; a carried brood takes its mother's harm | × |
| `eggFinding` | How many times as easily a hunter finds a laid egg as a fry its length in the open, before the clutch's exposure | × |
| `searchRate` | Water a hunting fish searches an hour at 20 °C for each cm² of its structural length squared: DEB's searching rate | L/cm²/hr |
| `carrionHalfSaturation` | Dead bodies in the water at which fish picking at them would half-fill the room in their guts in an hour | g/L |
| `preyVulnerabilityExponent` | How steeply a growing fish gets too quick for its hunters: exposure is `(1 − size / 100)` to this power, size its structural length against grown | — |
| `fryHiding` | Newborn fry a cm² of hardscape and leaf hides; the bigger a fish, the fewer places fit it | /cm² |
| `colonyHiding` | Animals of a colony its habitat hides, for each it holds full | × |
| `maxSheddingRate` | Share of itself a colony loses an hour at condition 0, falling with the cube of its deficit to nothing at 100 | /hr |

## Fixed tables

Not everything numeric is tunable. These are catalogs rather than calibration:
they describe what a thing *is*, so they ship as plain constants and no writer
can move them at runtime.

| Table | Holds |
|---|---|
| Fish species | Per species: its Add-my-Pet energy budget — or a relative's, rescaled by hobby length, weight, maturity age and lifespan — hardiness, temperature / pH / GH / flow tolerance bands, and a breeding block — mode, clutch exposure, the male's share of an egg's cost |
| Colony species | Per species: its budget, hardiness and tolerance bands as a fish's, the calcite saturation its shell holds at, the size its animals are counted at, the share of its young that live, the heads a cm² holds, how thin it finds each food and how exposed it is to the fish; a shrimp's own toxin edges and how much harder soft water harms it |
| Plant species | Per species: growth rate, growth form, hardiness, CO₂ requirement, affinity for bicarbonate, nutrient demand tier, and the PAR band it tolerates, whose low end sets its `Ik` and its rated day |
| Growth forms | Per form: what one full unit is — its height and how height grows with size, its footprint, its leaf area index — the share of its food it draws through its roots, and its plantlet's size and name |
| Filters | Per type: biological surface, and the litres of media it stands for, target turnover, flow ceiling, tank-size ceiling, and whether it is air-driven |
| Substrates | Per type: colony surface per litre, the organic and KH reserves and the nutrient charge a fresh bed holds per litre, and its sites for phosphate; what a fresh bag's organics are made of, one composition for every type |
| Fish composition | What a gram of every fish, egg and brood is made of: Add-my-Pet's reserve for carbon and nitrogen, phosphorus at N:P 15, the default flake's potassium and iron |
| Hardscape | Per type: colony surface, and the tannins a fresh piece carries |
| Lids | Per type: the share of the open surface's vapour it passes |
| Fixtures and pumps | The catalog of ratings a device can be built with — heater wattages, light PAR ratings, powerhead flow rates, CO₂ bubble rates, doser amounts |
| Chemistry | Molecular weights and the mass ratios derived from them, the degree-to-CaCO₃ conversion shared by dKH and dGH, and the CaCO₃ in an equivalent with the protons each nitrogen process moves. Derived, never quoted twice |
