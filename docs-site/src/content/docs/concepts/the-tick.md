---
title: The tick
description: One tick is one simulated hour — what it hands back, the transfers it is told by, and why the state is replaced rather than edited.
---

## One tick is one hour

The engine advances in whole simulated hours. There are no partial ticks and no
variable timesteps. Everything a tank does in an hour settles in one call, and no
host sees a tank partway through one. [The hour](/concepts/the-hour/) tells how
it is worked out.

The rest of time is derived from a single counter. Hour of day is that counter
modulo 24 and day number is it divided by 24, so a photoperiod, a feeding routine
and a month of cycling are all read off the same integer.

## What an hour hands back

`tick` answers with the next state alone. `runHour` runs the same hour and
returns it opened up: the tank each step left, the conditions it ran in, the
oxygen level it settled at, what it did to each plant, fish and colony, the tank
at its end, every transfer that landed, in the order they did, every
[fault](#a-fault), and every line it wrote on [the log](/subsystems/alerts-and-logging/#how-much-of-it-a-tank-keeps).

| Landed | Transfers |
|---|---|
| First | The room's drift and evaporation, the top-off, the other devices |
| Then | What the flora take up, what the livestock eat and excrete, what rots, settles and is trapped, what the nitrifiers oxidise |
| Then | What closing leaves: the bacteria's growth and losses, what the flora shed, droppings and bodies |
| Then | Every move of oxygen and CO₂ from the devices on, whoever made it, with the air's exchange |
| Last | Dead eggs and milt |

Evaporation and the top-off change how much water there is, so the gases they
concentrate and dilute land with them.

A transfer names its cause, out of the one list of them the engine exports, and
the part of it where several share one:

| Cause | Its parts |
|---|---|
| Ammonia oxidised; nitrite cleared, the comammox's share apart from the nitrite oxidisers' | The open surfaces, the bed, the filter media |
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
books what it moves as the hour does.

Transfers are not kept in a history. A state holds its own draws, so the hours
after a stored one are replayed from it, given the same acts,
and come out as they were with their transfers.

## A fault

A transfer that would take a stock past its bounds is a fault: the engine's own
mistake, and no run should have one. The stock stops at its bound, the transfer is
booked at what landed, so a ledger still closes on the tank, and the part that had
nowhere to go comes back as the fault, with its stock and its cause. Where several
transfers took the stock there together, each falls short by the same share. That
holds stock by stock: where matter moves between two and one side falls short, the
other still lands in full, so mass across them does not close in that hour. Nor is
an organism's budget cut back: a root whose uptake falls short keeps all of it. A
transfer that asks for no finite amount is a fault whole, before anything meets it,
and the others of its stock land as if it had not been asked.

Nothing throws, and the tank runs on. Whoever keeps it decides what a fault is worth:

| A host that calls | Finds it in |
|---|---|
| `runHour` | The hour's `faults` |
| `applyAction` | The result's `faults`: an act is held as an hour is |
| `tick` | The tank's log, as the only kind of entry that is an `error`: one line for as long as it comes back every hour |
| `runForward` | The run's `faults`, each with its tick, and each hour's as `observe` is handed it |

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

`src/simulation/hour/` for the tick, and `src/simulation/tank/` for the causes
and transfers.
