---
title: The tick
description: One tick is one simulated hour — the order that hour resolves in, and why the state is replaced rather than edited.
---

## One tick is one hour

The engine advances in whole simulated hours. There are no partial ticks, no
variable timesteps, no sub-hour ordering. Everything a tank does in an hour
settles in one call, and the hour is the smallest thing that exists.

The rest of time is derived from a single counter. Hour of day is that counter
modulo 24 and day number is it divided by 24, so a photoperiod, a feeding routine
and a month of cycling are all read off the same integer.

## What an hour resolves in

| Stage | What settles | Why here |
|---|---|---|
| Environment | The clock advances, the passive readings are recomputed — light, through the green water the hour starts with, flow, surface, air flow — and the hour's light is written into the day's history; then room-driven drift and evaporation apply | The hour has to exist before anything can read it |
| Equipment | Top-off, substrate, hardscape, heater, CO₂ and doser act on the water they have just met | Equipment answers conditions, so it cannot run ahead of them |
| Biology | Plants and the blooms in one pass, then the fish, the snail and shrimp colonies and the embryos developing in their clutches | Each reads the one before it; plants and the blooms draw on the water as one |
| Resources | Rot runs on the pools and nitrification on the ammonia the living just made; then everything the hour did to the gases lands, with the air's exchange over it, and what the living shed, which rots from the next hour | The chemistry closes the hour's books on everything emitted above |
| Eggs and broods | Clutches lose their dead and hatch, and females with a bout ready spawn | Whole eggs come and go once, on the tank the hour left |
| Alerts | Thresholds are compared against the settled hour, and each crossing is logged once | An alert on a mid-tick number describes a state the tank was never in |

## Order is a read graph, not a preference

The sequence exists so that every reader sees a value that has already settled
this hour. Plants and the blooms read the equipment's hour, livestock read a tank
the flora has already been through. Reversing any pair would not break anything
visibly — it would quietly make one of them an hour stale. Plants and the blooms
share one pass because they share the water: they fill their stores in one
call, so none gets first pick of the water, and each reads the others as the
hour starts. Against the nitrifying colony the order does pick: the flora take
their ammonia from what the colony left, and the colony oxidises what they
leave beside the hour's gill excretion.

Inside a stage the opposite rule holds. Systems in the same tier all read the
same state and their results are applied together, so two of them drawing on one
pool in the same hour never see each other's withdrawal. Their shared stock is
solved once for all of them instead, as the flora's pass solves its carbon. Oxygen
is shared by the whole hour: fish, colonies, flora, eggs, rot and both nitrifier guilds
breathe on the one level they leave the water at together, each on its own
curve. That is
[rates into stocks](/concepts/rates-into-stocks/) doing the scheduling.

## What an hour hands back

`tick` answers with the next state alone. `runHour` runs the same hour and
returns it opened up: the tank each stage left, the tank at its end, before the
alerts, and every transfer it applied, in the order it ran — the environment, the
equipment, the living, rot, the nitrifiers and the air's exchange among them.

A transfer names its cause, out of the one list of them the engine exports, and
the part of it where several share one:

| Cause | Its parts |
|---|---|
| Nitrification, each guild's | The open surfaces, the bed, the filter media |
| Uptake from the water | Plants, algae |
| Gill excretion | Fish, colonies |
| Rot, the oxygen airless rot owes, settling and what the filter traps | Food, waste, bodies, mulm, filter debris — the pool it came out of |
| Feeding, scavenging | Fish, colonies |
| The keeper | The act: a feeding, a water change, a dose… |

What passes between the bed and the water is a transfer on each side under one
cause, so what one loses the other gains. Soil's buffer is three: the hardness the
bed takes up leaves the water's KH and its GH alike. What roots take is the bed's
alone.

A **ledger** reads any [stock](/concepts/rates-into-stocks/#a-stock-is-declared-once)'s hour off them: what fed it and what drained it, by
cause, closing on what the stock moved by. What a keeper did before the hour ran
comes first among its transfers: an [act](/subsystems/actions/#what-an-act-moves)
books what it moves as the hour does, so nothing in a ledger is read as a
difference.

Transfers are not kept in a history. A state holds its own draws, so the hours
after a stored one are replayed from it, given the same acts,
and come out as they were with their transfers.

## The state is replaced, never edited

A tick takes a state and returns a new one. Nothing is mutated in place, and the
state handed in is still valid and still readable after the call.

| Property | What it buys |
|---|---|
| The input state survives the call | The hour can be diffed, replayed, or kept as an undo point |
| Changes are data before they are changes | Every movement of a resource carries the mechanism that produced it |
| Randomness is a serializable seed | The same state and the same seed give the same hour on any machine |
| Nothing reads a wall clock | The engine's only notion of time is the counter it is handed |

## What happens outside the tick

Keeper actions apply immediately rather than waiting for the hour to turn:
feeding, water changes, dosing, planting, trimming, scrubbing algae, and adding
or removing stock. They are the one path by which anything outside the engine
changes a tank, and the next tick meets the tank they left behind. Doing them on
a schedule, day after day, is [the keeper's](/concepts/the-keeper/) job.

## Source

`src/simulation/` — the tick and the system registry at its root, the core
systems under `systems/`, the devices under `equipment/`, and the per-organism
orchestrators under `flora/` — plants and the blooms — and `livestock/`.
