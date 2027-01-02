---
title: The hour
description: How one simulated hour is worked out — slow stocks, fast stocks and conditions, and the three steps that open an hour, balance it and close it.
---

An hour is long for a tank. The bed hardly changes in one, and the oxygen turns
over many times. The engine takes each at its own pace with four ideas: slow
stocks, fast stocks, conditions, and the three steps an hour runs in.

## What a tank holds in an hour

| | What it is | For example | How the hour treats it |
|---|---|---|---|
| Slow stock | Barely moves in an hour | Hardness, the bed's nutrients, a plant's tissue, a colony of bacteria | Read as the hour opened, then moved by [transfers](/concepts/the-tick/#what-an-hour-hands-back) |
| Fast stock | Turns over many times in an hour | Oxygen, CO₂, a pool being grazed | Balanced: read at the level the hour leaves |
| Condition | A fact that follows from the slow stocks and the equipment | Light at a height, flow, surface, how much oxygen the water holds at saturation | Read once as the hour opens, never written and never stored in the tank |

A fact that depends on a fast stock is not a condition. pH follows CO₂, so it is
read off the water with the level. And a tank's conditions are not an organism's
[condition](/concepts/vitality/), which is its health.

## Finding a level

Read a fast stock as the hour opened, and everything drawing on it would take as
if the others were not there. Instead each taker states what it would take at any
given level, and the **balance** finds the level where supply and takers agree.
Nobody goes first. A stronger taker is a steeper curve, and as the level falls
every one of them takes less, so together they never take more than there is.

| Balanced together | Between |
|---|---|
| Oxygen | Everything that breathes — fish, colonies, embryos, plants, blooms, rot and the nitrifiers — with the air |
| CO₂ | Plants, blooms and the spores that land |
| Each nutrient | Plants, blooms and spores |
| Food and bodies | Fish and colonies |
| Waste, mulm, filter debris and film | The colonies that graze them |
| Ammonia and nitrite | Every kind of nitrifier, wherever it lives |

Oxygen is the one level the whole hour shares. The others are each settled among
the takers named.

## Open, balance, close

| Step | What happens |
|---|---|
| Open | The clock advances, the room and the devices move the slow stocks, and the conditions are read |
| Balance | The flora take up their nutrients, the livestock and the microbes open on the water that leaves, and all of them respond to the fast levels, as often as it takes to find the level they leave together |
| Close | The rest of the transfers land, each organism's own state moves, the air answers for the gases, eggs hatch and are laid, and the alerts read the tank that is left |

A response only says what would happen at a level. Nothing grows, dies or is
eaten until the level is found, so trying one costs the tank nothing. The flora's
uptake turns on no level of oxygen, so it lands once, before the trying starts.

What happens by whole bodies waits for the close. A death, a hatch or a spawn
burns no oxygen of its own, since a draw that switched on with an event could
leave the hour no level to settle at.

## How true an hour is

The tank is held to reading true within a few hours, not within one. Inside an
hour some things run in an order a real tank doesn't have, and a lag that washes
out in two or three hours is fine.

Two things are never excused:

- **A bias that repeats every hour.** It adds up, and the tank drifts.
- **Matter taken that wasn't there.** The books have to close every hour.

## What runs in an order

| What | The order |
|---|---|
| CO₂ and pH | Solved apart from oxygen: the flora fix their carbon first, and what the tank breathes out over the hour is there for them in the next |
| Ammonia | Plants and blooms take theirs before the bacteria |
| Food, waste and bodies | Eaten before rot meets them |
| A fish's meal | Food, then bodies with the room left, then what it caught |
| The hunt | Three moments: a colony's young as the hour opens, fish and a colony's grown animals as it closes, eggs once the rest has closed |
| Hatching | Two moments: embryos develop in the balance, and the clutch loses its dead and hatches on the tank the hour leaves |
| Flow | The filter's media are read live, at the debris grazing leaves in them; the tank's own flow is the one the hour opened on |
| What the living shed, and their dead | Land after the hour's rot, and rot from the next |

## Source

`src/simulation/hour/` — the three steps and how the conditions are read; the
balance's arithmetic is in `src/simulation/base/`, and the groups that share the
hour are in `microbes/`, `flora/` and `livestock/` beside them.
