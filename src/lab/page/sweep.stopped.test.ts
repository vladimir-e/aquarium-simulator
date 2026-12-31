import { describe, expect, it } from 'vitest';
import { DAY } from '../figures.js';
import type { DeviceId, LabTank } from '../terms.js';
import { livedOn, setTo } from '../testing.js';
import { FILTERED, HEATED, LIT, animals, both, crowded, gassed, handsIn, harmedBy, holdsOn, inRoom, isNeeded, leadPastTheDead, opened, placesOf, planted, stop, tanksWith, type Held } from '../sweep.js';
import { standingOf } from '../lenses/standing.js';

const TIME = 240_000;

function holdsWithout(tank: LabTank, device: DeviceId): void {
  holdsOn(tank);
  if (!standingOf(tank).isEmpty && isNeeded(tank, device)) expect([device, leadPastTheDead(tank).reach?.hand]).toEqual([device, device]);
}

const has = (held: Held, count: number): { id: string }[] => tanksWith(held, count).map((id) => ({ id }));

describe('the advice holds against the engine, and what is needed leads', () => {
  const suffocated = [...new Set([...tanksWith(crowded, 1), ...tanksWith(both(FILTERED, animals), 0)])];
  it.each(suffocated.flatMap((id) => [0, 6].map((hours) => ({ id, hours }))))('with the filter of $id stopped $hours hours ago', ({ id, hours }) => {
    holdsWithout(livedOn(stop(opened(id), 'filter'), hours), 'filter');
  }, TIME);

  it.each(has(both(FILTERED, animals), 2).flatMap(({ id }) => [3, 10].map((days) => ({ id, days }))))('with the filter of $id off for $days days', ({ id, days }) => {
    holdsWithout(livedOn(stop(opened(id), 'filter'), days * DAY), 'filter');
  }, TIME);

  it.each(has(both(HEATED, animals), 1).flatMap(({ id }) => [{ id, room: 16, isCold: true }, { id, room: 26, isCold: false }]))('with the heater of $id off in a room at $room °C', ({ id, room, isCold }) => {
    const tank = livedOn(stop(inRoom(opened(id), room), 'heater'), DAY);
    holdsWithout(tank, 'heater');
    expect(leadPastTheDead(tank).reach?.hand === 'heater').toBe(isCold);
  }, TIME);

  it.each(has(both(HEATED, animals), 1))('with the heater of $id set far too high', ({ id }) => {
    const hot = livedOn(setTo(opened(id), 'heater', { enabled: true, targetTemperature: 31 }), 2 * DAY);
    holdsOn(hot);
    expect(leadPastTheDead(hot).reach?.hand).toBe('heater');
  }, TIME);

  it.each(has(crowded, 1))('with the air pump of $id stopped', ({ id }) => {
    holdsWithout(livedOn(stop(livedOn(setTo(opened(id), 'airPump', { enabled: true }), DAY), 'airPump'), DAY), 'airPump');
  }, TIME);

  describe.each(has(both(FILTERED, animals, planted), 1))('with the CO₂ of $id', ({ id }) => {
    it('far too hard', () => {
      const tank = gassed(opened(id));
      holdsOn(tank);
      expect(leadPastTheDead(tank)).toMatchObject({ reach: { hand: 'co2Generator', settings: { enabled: false } } });
    }, TIME);

    it('off for a day after that', () => {
      const off = livedOn(stop(gassed(opened(id)), 'co2Generator'), DAY);
      holdsOn(off);
      const start = { hand: 'co2Generator' as const, settings: { ...off.state.equipment.co2Generator, enabled: true } };
      if (harmedBy(off, start).length > 0) expect(placesOf(off).filter((place) => handsIn(place, off).includes('co2Generator'))).toEqual([]);
    }, TIME);
  });

  it.each(has(both(LIT, planted, animals), 1))('with the lamp of $id off for five days', ({ id }) => {
    holdsWithout(livedOn(stop(opened(id), 'light'), 5 * DAY), 'light');
  }, TIME);
});
