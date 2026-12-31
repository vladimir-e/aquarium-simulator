import { describe, expect, it } from 'vitest';
import { DAY } from '../figures.js';
import type { DeviceId, LabTank } from '../terms.js';
import { livedOn, setTo } from '../testing.js';
import { FILTERED, HEATED, LIT, animals, both, crowded, gassed, handsIn, harmedBy, holdsOn, inRoom, isNeeded, leadFor, opened, placesOf, planted, stop, tanksWith, type Held } from '../sweep.js';
import { standingOf } from '../lenses/standing.js';

const TIME = 240_000;

function holdsWithout(tank: LabTank, device: DeviceId): void {
  holdsOn(tank);
  if (!standingOf(tank).isEmpty && isNeeded(tank, device)) expect([device, leadFor(tank).reach?.hand]).toEqual([device, device]);
}

const has = (held: Held, count: number): { id: string }[] => tanksWith(held, count).map((id) => ({ id }));

describe('the advice holds against the engine, and what is needed leads', () => {
  it.each([...new Set([...tanksWith(crowded, 1), ...tanksWith(both(FILTERED, animals), 0)])].map((id) => ({ id })))('with the filter of $id just stopped, and hours after', ({ id }) => {
    for (const hours of [0, 6]) holdsWithout(livedOn(stop(opened(id), 'filter'), hours), 'filter');
  }, TIME);

  it.each(has(both(FILTERED, animals), 2))('with the filter of $id off for three days, and for ten', ({ id }) => {
    const three = livedOn(stop(opened(id), 'filter'), 3 * DAY);
    for (const tank of [three, livedOn(three, 7 * DAY)]) holdsWithout(tank, 'filter');
  }, TIME);

  it.each(has(both(HEATED, animals), 1))('with the heater of $id off in a cold room and in a warm one', ({ id }) => {
    const [cold, warm] = [16, 26].map((room) => livedOn(stop(inRoom(opened(id), room), 'heater'), DAY)) as [LabTank, LabTank];
    holdsWithout(cold, 'heater');
    expect(leadFor(cold).reach?.hand).toBe('heater');
    holdsWithout(warm, 'heater');
    expect(leadFor(warm).reach?.hand).not.toBe('heater');
  }, TIME);

  it.each(has(both(HEATED, animals), 1))('with the heater of $id set far too high', ({ id }) => {
    const hot = livedOn(setTo(opened(id), 'heater', { enabled: true, targetTemperature: 31 }), 2 * DAY);
    holdsOn(hot);
    expect(leadFor(hot).reach?.hand).toBe('heater');
  }, TIME);

  it.each(has(crowded, 1))('with the air pump of $id stopped', ({ id }) => {
    holdsWithout(livedOn(stop(livedOn(setTo(opened(id), 'airPump', { enabled: true }), DAY), 'airPump'), DAY), 'airPump');
  }, TIME);

  it.each(has(both(FILTERED, animals, planted), 1))('with the CO₂ of $id far too hard, and off after that', ({ id }) => {
    const tank = gassed(opened(id));
    holdsOn(tank);
    expect(leadFor(tank)).toMatchObject({ reach: { hand: 'co2Generator', settings: { enabled: false } } });
    const off = livedOn(stop(tank, 'co2Generator'), DAY);
    holdsOn(off);
    const start = { hand: 'co2Generator' as const, settings: { ...off.state.equipment.co2Generator, enabled: true } };
    if (harmedBy(off, start).length > 0) expect(placesOf(off).filter((place) => handsIn(place, off).includes('co2Generator'))).toEqual([]);
  }, TIME);

  it.each(has(both(LIT, planted, animals), 1))('with the lamp of $id off for five days', ({ id }) => {
    holdsWithout(livedOn(stop(opened(id), 'light'), 5 * DAY), 'light');
  }, TIME);
});
