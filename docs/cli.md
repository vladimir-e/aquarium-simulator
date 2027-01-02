# Headless commands

`src/cli/sim.ts` drives the engine headless (`npx tsx src/cli/sim.ts <command>`); `src/cli/amp/command.ts` transcribes Add-my-Pet entries (`npm run amp`), and `src/cli/presets/command.ts` grows the tanks saved ahead of time (`npm run presets`).

## Presets

`npm run presets` grows every recipe — the presets, and the scenarios' own tanks — from an empty tank to its age and saves it, in about half a minute. Each is stamped with its recipe and the state version, and `src/presets/grown.stamp` holds one hash of the sources they were all grown under; a tank that grows as it was saved is left as it is. `npm run presets:check` grows them all again and fails if one no longer matches; two builds of Node may differ in a float's last bits, so it lets a part in a billion go. Either fails on a life that asks for a chore its tank refuses, or that takes a stock past its bound. Both take recipe ids: `npm run presets -- community hot`.

Run it after any edit to the engine, the readings, the keeper or the presets, and commit what it saves: the unit tests fail until it is run. Name no recipe then, as only a run of them all writes the sources' hash. A merge conflict in that file or in a saved tank is resolved by running it again.

## Validation

`npm run validate` runs a fixed list of cases across the machine's cores, in about four minutes on eight of them and up to fourteen on CI's runner, and exits non-zero naming whatever should hold and does not.

- **Presets** — each opened and kept by its own keeper, read at days 15, 30, 90, 180 and 300, and graded on the scenario table's bands with the preset's own over them. Red fails; amber is printed.
- **Scenario tanks** — the tanks grown for the table below that are no preset, the same way at days 15, 30 and 90, on the bands the table holds them to.
- **Stories** — a tank, a keeper, and what must happen to it, each check printed true or false with what was seen. False fails.

A reading or a single check of a story can be marked open, with the question it leaves and how far it is excused. It is listed at the end and fails nothing while it stays inside that; past it, or once it holds, it fails, and a marker on a check that holds is to be removed. The rest of its case is held as ever. A chore the tank refuses, a stock taken past its bound, a figure that isn't finite, or a case that throws or runs past ten minutes fails by name, and the others still report.

```bash
npm run validate                                   # every case
npm run validate -- community filter-off           # named cases
npm run validate -- --json=/tmp/validate.json      # the same, machine-readable; bare --json prints it
```

The presets go by their ids, the scenario tanks by their names in the table and the stories by theirs: `new-tank-cycles`, `starters-give-way`, `overdosed-cycle-sticks`, `uncycled-water-poisons`, `overfeeding-crashes`, `ordinary-tank-overfed`, `plants-against-algae`, `plants-grow-on-light-and-co2`, `carpet-closes`, `carpet-without-co2`, `untrimmed-carpet`, `unfed-sword-runs-short`, `film-smothers-slow-growers`, `blackout`, `rock-and-wood-change-the-water`, `alkaline-water-wears-on-tetras`, `hot-water-cooks`, `heater-fails-in-winter`, `heater-stuck-on`, `old-tank-collapses`, `filter-off`, `dead-fish-fouls`, `the-dead-are-eaten`, `filter-clogs`, `stopped-filter-goes-septic`, `soil-binds-phosphate`, `iron-rusts-out`, `airless-bed-gives-iron-back`, `guppies-find-their-population`, `guppies-eat-their-young`, `egg-layers-raise-a-few`, `shrimp-find-their-population`, `snails-follow-the-food`, `window-goes-green`, `small-water-forgives-less`, `big-water-holds-its-heat`, `still-water-starves`, `cold-slows-rot`, `fresh-soil-leaches`. To look closer at a preset that went off, open it in the scenarios below: `npm run scenarios -- overcrowded --days=300`.

## Scenarios

`npm run scenarios` runs every setup headless — a grown tank, and a keeper for it — and prints its readings at days 1, 7, 30, 90 and 300 after it is opened, each graded green/amber/red against a plausibility band — the readings' own, from `src/readings`, a toxin's off the alert lines of the tank as it stands that day. A run is 90 days by default and any length with `--days`; the final day is always sampled. Beside the water chemistry, `waste` reads the organic waste standing in the water and `mulm` what the bed holds, both in mg per litre of tank — `—` over a bare bottom. `AOB` and `NOB` are the nitrifying bacteria in bacteria units, `on media` the part of each on the filter media, and `fish mass mean` is grams a fish, all ungraded; `fish reserve` is how full the fish's reserves run, which drains weeks before `fish health` falls. `plants died` counts the units that died since the tank was opened, never those the keeper pulled, and is graded as the share of the starting planting they leave; the `plants` head count is ungraded. Each species of snail or shrimp adds its mass in grams, 0 once it has died out, and its condition. A line under the table counts each species alive on every sample day, snails and shrimp by their head count.

```bash
npm run scenarios                                  # every setup, 90 days
npm run scenarios -- low-tech nano --days=300      # named setups, longer run
npm run scenarios -- --bands                       # print the bands and why
npm run scenarios -- low-tech --trace=30           # hourly PAR/temp/O2/CO2/pH for day 30
npm run scenarios -- --json=/tmp/before.json       # machine-readable results, `alive.<species>` counts among them
npm run scenarios -- --feed=1g --diff=/tmp/before.json  # only readings that moved against a saved run
```

Setups: `nano`, `low-tech`, `high-tech`, `community`, `sword-gravel`, `low-flow`, `cold`, `hot`, `old-tank`, `guppy-pair`, `neon-pair`, `snail-boom`, `shrimp-tank`, `shrimp-fish`. `low-tech`, `high-tech`, `community` and `shrimp-tank` are presets; the rest are grown for the table. Any other preset runs when named by its id.

Tweaks apply to every setup in the run, and what one touches decides the tank it opens:

- **The keeper** — chores, and what befalls the tank once: the saved tank is opened as it is, and the tweak begins with the run. Days count from the opening, and so do a tweak's periods: its chore is done on day 1 and every period after, whatever the tank's age. The routine the tank came with goes on, on the days it already falls on.
- **How the tank came to be** — its size, kit, tap, room, planting or stock: no saved tank is that one, so it is grown again under the tweak, which takes seconds. A tank with `--light=1.5` has lived under that light since its first day.
- **`--uncycled`** opens the tank at age 0 instead, everything its life ever puts in it there at once.

A saved tank whose recipe or engine has moved on is grown again the same way, every run until `npm run presets` saves it.

**The keeper**

| Flag | Effect |
| --- | --- |
| `--feed=2g/1d`, `--feed=2x`, `--feed=3%` | Feed grams, so many of a keeper's pinches, or a share of stocked fish mass; optional period |
| `--water-change=30%/1w` | Water-change share, optional period |
| `--vac=15%`, `--vac=off` | Share of the bed's mulm vacuumed at every water change; setups vac 15 % |
| `--dose=2ml/1w` | Fertilizer dose, up to the engine's per-dose cap, optional period |
| `--root-tab=4tab/30d` | Root tabs pushed into the bed — whole tabs, up to the engine's per-push cap — optional period; monthly by default |
| `--trim[=2w]` | Cut every plant to 85 % and thin the youngest until the planting fits its floor; planted setups trim weekly |
| `--scrub[=1w]`, `--top-off[=1d]` | Maintenance chores, optional period |
| `--<chore>=off` | Drop that chore |
| `--heater-off=30` | On that day the heater fails for good: the water cools from its target toward the room |
| `--filter-off=30:12` | On that day the filter stops for that many hours, and the readings gain the days after it |
| `--blackout=30:5` | On that day the light goes off for that many days, and the readings gain the days after it |
| `--rescue=300:50%:5` | On that day, one extra water change of that share, with water at that dKH in place of the tap's |
| `--filter-clean=4w:tank`, `--filter-clean=30:tap` | Rinse the filter media in tank or tap water, every period or once on that day |
| `--media-swap=30`, `--media-swap=30:50%` | On that day, replace the filter media, or that share of them, with fresh |
| `--ammonia=1:2ppm` | On that day, one dose of bottled ammonia, by the rise in total ammonia. A fishless cycle: `low-flow --uncycled --fish=off --feed=off --ammonia=1:2ppm` |
| `--net-dead`, `--net-dead=1w` | Take every body out, daily when no period is named |
| `--rescape=30` | On that day, lift and reset every hardscape piece and uproot every other plant |

**How the tank came to be**

| Flag | Effect |
| --- | --- |
| `--plant=java_fern:3:40` | Plant a group on day 1 (species:count:size, size a % of one full unit, from `MIN_PLANTABLE_SIZE` (1) to 100) |
| `--fish=neon_tetra:6:40`, `--fish=off` | Add a group of females (species:count:size, size a % of grown length from a hatchling's to 90, its species' at the shop's age when left out) the day the last of its animals goes in, or take every fish out |
| `--colony=pest_snail:5`, `--colony=off` | Add a colony of snails or shrimp by head count (species:count; `pest_snail`, `nerite`, `cherry_shrimp`, `amano_shrimp`), in place of the tank's own of that species; `--colony=off` takes every one out |
| `--rock=calcite_rock:2` | Add hardscape pieces (type:count) |
| `--tap-kh=8` | Tap water carbonate hardness, dKH |
| `--tap-gh=10` | Tap water general hardness, dGH |
| `--light=1.5`, `--light=1.5:12` | Scale fixture PAR, and set the hours a day it burns |
| `--co2=4`, `--co2=off` | CO₂ bubbles per second, on an hour before the lights, or none |
| `--air-pump` | Run an air stone all day |
| `--gal=40` | Change tank volume, the heater's watts with it |
| `--room=60` | Room temperature, °F |
| `--room-co2=420` | CO₂ in the room's air, ppm: 800 by default, a lived-in room's; outdoors is about 420 |
| `--room-humidity=70` | Relative humidity of the room's air, %: 50 by default |
| `--heater=90`, `--heater=off` | Heater target, °F, or no heater. The heater keeps its rated wattage, so drive a hot tank with `--room=95 --heater=off`, as the `hot` setup does at 90 °F |
| `--uncycled` | Open the tank new, with no biofilter, and everything its life puts in it there at once |

Periods are `<n>d` or `<n>w`; without one, feeding and top-off are daily, root tabs monthly and every other chore weekly. A chore set for one day adds the days after it to the readings.

`--diff` prints, per setup, only the readings whose grade changed or whose value moved past display rounding and 5 %, and any change in a species' count alive, or `no change`; sample days only one side has are named, so run as many `--days` as the baseline to compare its last column. Baselines match on setup name, so a tweaked run diffs against a plain one. A chore the engine refuses (a root tab over a bare bottom, say) warns on stderr, once a setup, with the first day it was refused.

## Interactive session

The session lives in `.simstate/current.json`; every command acts on it until a new one is created. A command that makes no sense, or asks for what the tank refuses, says why on stderr and exits 1; one that finds nothing to do exits 0. A [fault](https://docs.fishroom.app/concepts/the-tick/#a-fault) of the engine's is told on stderr and the command carries on.

```bash
npx tsx src/cli/sim.ts new --preset=community --name=my-run    # the preset as it was grown
npx tsx src/cli/sim.ts new --preset=community --empty          # its kit as a new tank, nothing in it
npx tsx src/cli/sim.ts new --preset=bare --tank-gal=10         # a size of its own is a new tank too

npx tsx src/cli/sim.ts add plant --species=amazon_sword --size=50
npx tsx src/cli/sim.ts add fish --species=neon_tetra --count=6 --size=40
npx tsx src/cli/sim.ts add colony --species=pest_snail --count=5
npx tsx src/cli/sim.ts remove colony pest_snail 0.5   # a share of it, all by default
npx tsx src/cli/sim.ts tick 5d

npx tsx src/cli/sim.ts observe
npx tsx src/cli/sim.ts trace --fields=temp,ph,kh,gh,tan,no3 --every=1d

npx tsx src/cli/sim.ts action feed 0.5
npx tsx src/cli/sim.ts action waterChange 40
npx tsx src/cli/sim.ts action waterChange 40 tapKh=8  # with water of its own KH, the tap left as it is
npx tsx src/cli/sim.ts action dose 1
npx tsx src/cli/sim.ts action rootTab 2
npx tsx src/cli/sim.ts action doseAmmonia 2      # ppm of total ammonia
npx tsx src/cli/sim.ts action filterClean tap    # or tank
npx tsx src/cli/sim.ts action mediaSwap 0.5      # share of the media, all of them by default

npx tsx src/cli/sim.ts action setDevice filter enabled=off    # or on
npx tsx src/cli/sim.ts action setDevice heater targetTemperature=27 wattage=200
npx tsx src/cli/sim.ts action setDevice light schedule=10:8    # from 10:00 for 8 h
npx tsx src/cli/sim.ts action cutPower filter 12               # out for 12 h, then back by itself; 0 gives it back now
npx tsx src/cli/sim.ts action setRoom roomTemperature=18 roomHumidity=40
npx tsx src/cli/sim.ts action setTap tapKh=6 tapGh=8

npx tsx src/cli/sim.ts action layBed aqua_soil                   # none leaves bare glass
npx tsx src/cli/sim.ts action placeHardscape driftwood my-wood   # its type, and an id to lift it by
npx tsx src/cli/sim.ts action setLogLimit 1000                   # lines the tank keeps of its log; all keeps every one
npx tsx src/cli/sim.ts action liftHardscape my-wood              # an id it does not have names those it has
npx tsx src/cli/sim.ts action resetHardscape                     # every piece lifted and set back fresh

npx tsx src/cli/sim.ts smoke   # end-to-end wiring check
```

The presets are `bare`, `starter-kit`, `aquascape-start`, `community` (the default), `low-tech-planted`, `nano-shrimp`, `high-tech`, `overcrowded` and `daily-changes`. A session ticks under no keeper: what is done to the tank is what its `action`s do.

KH is stored signed, negative once acid has outrun the buffer: `observe` shows it as a test kit would, 0, while the `kh` trace field and the scenario reading keep the sign as diagnostics. A trace's fields are the readings a [history](https://docs.fishroom.app/concepts/the-keeper/#history) records, by id, in the engine's units.

Durations accept `5d`, `48h`, or a bare integer (hours). Where anything is planted, `observe` reads the planting's budget: its mean reserve on the Plants line, and on the Nutrients line the store running its Droop limit lowest, % full, with nitrate once it stands past its alert's line, or else what the plants go short of in the water and the bed.

## Add-my-Pet entries

`npm run amp` transcribes a species' energy budget from the [Add-my-Pet](https://www.bio.vu.nl/thb/deb/deblab/add_my_pet/) collection into an entry module the livestock roster imports. Run it when a species joins the roster on an entry of its own, or to pick up a revised entry.

```bash
npm run amp -- Poecilia_reticulata                 # fetch, cache and transcribe one entry
npm run amp -- Betta_splendens Corydoras_aeneus    # several, one request a second
npm run amp -- Poecilia_reticulata --offline       # re-transcribe from the cached pages after a parser change
```

An entry's five pages are cached in `data/amp/<Entry>/` with the date they were fetched, and its module is written to `src/simulation/livestock/amp/entries/<Entry>.ts`. A failed download falls back to the cache. Each entry prints one line — its version, model, `s_M`, and whether it fits its data; parser warnings go to stderr.
