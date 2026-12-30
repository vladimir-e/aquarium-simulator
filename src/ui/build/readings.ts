/**
 * What each device is doing right now, as the inspector reads it out. Every
 * figure is an engine value or an engine formula — nothing here is a plausible
 * number, and a device that is off says so rather than reporting its rating as
 * if it were running.
 */

import {
  ALGAE,
  ALGAE_KINDS,
  calculateHeatingRate,
  calculateParAtDepth,
  calculateTankHeight,
  columnPass,
  getFilterFlow,
  getAirPumpFlow,
  getAirPumpOutput,
  getLightOutput,
  isAirPumpUndersized,
  isFilterAirDriven,
  isScheduleActive,
  lightLoss,
  FILTER_SPECS,
  FILTER_SURFACE,
  FISH_SPECIES_DATA,
  POWERHEAD_FLOW_LPH,
  type DailySchedule,
  type Fish,
  type FishSpeciesData,
  type SimulationState,
} from '../../simulation/index.js';
import { WATER_LEVEL_THRESHOLD } from '../../simulation/equipment/ato.js';
import { formatCo2Rate } from '../../simulation/equipment/co2-generator.js';
import { sum } from '../../simulation/core/sum.js';
import { Co2Resource, SurfaceResource } from '../../simulation/resources/index.js';
import { READINGS } from '../../readings/index.js';
import type { TunableConfig } from '../../simulation/config/index.js';
import {
  bacteriaReadout,
  colonyCount,
  cycleWord,
  floraStarving,
  dailyLightReading,
  doseDeltas,
  formatDose,
  figure,
  DAILY_LIGHT_UNIT,
  printsAsZero,
  type BacteriaReadout,
  type Colony,
  type HourAhead,
  type Status,
} from '../run/index.js';
import {
  formatDeliveredFlow,
  formatFlowRate,
  formatRequiredFlow,
  formatTemperature,
  formatVolume,
  getTemperatureUnit,
  type UnitSystem,
} from '../utils/units.js';
import { formatFeed, type EquipmentId } from './devices.js';
import { hourLabel, scheduleRange } from './schedules.js';

export interface DeviceReading {
  label: string;
  value: string;
  note?: string;
  status?: Status;
}

export interface DeviceReadingInput {
  state: SimulationState;
  config: TunableConfig;
  ahead: HourAhead;
  units: UnitSystem;
}

/** A temperature difference, which converts by scale alone — no 32° offset. */
function temperatureGap(celsius: number, units: UnitSystem): string {
  const scaled = units === 'imperial' ? (celsius * 9) / 5 : celsius;
  return `${scaled.toFixed(1)} ${getTemperatureUnit(units)}`;
}

/**
 * Flow as tank volumes per hour, at the tenth every surface quotes. The
 * epsilon is what holds a tank sitting exactly on a tolerance there:
 * `flow / water` lands a float hair above the round number often enough to
 * matter, and ceiling that hair would warn about a fish that is over nothing.
 */
function volumesPerHour(litersPerHour: number, waterVolume: number): number {
  return Math.ceil((litersPerHour / waterVolume) * 10 - 1e-9) / 10;
}

/**
 * Flow as tank volumes per hour. Against the water in the tank, not its
 * capacity — the engine charges a fish against that same figure.
 */
export function turnover(litersPerHour: number, waterVolume: number): string {
  if (waterVolume <= 0) return '—';
  return `${volumesPerHour(litersPerHour, waterVolume).toFixed(1)} × tank volume/h`;
}

/** The same figure where a widget row has room for four characters: `8.1×/h`. */
export function turnoverShort(litersPerHour: number, waterVolume: number): string {
  if (waterVolume <= 0) return '—';
  return `${volumesPerHour(litersPerHour, waterVolume).toFixed(1)}×/h`;
}

/** How much longer a running schedule has, for one that ever stops. */
function runsUntil(schedule: DailySchedule): string {
  if (schedule.duration >= 24) return 'all day';
  return `until ${hourLabel((schedule.startHour + schedule.duration) % 24)}`;
}

function heaterReadings({ state, units }: DeviceReadingInput): DeviceReading[] {
  const { heater } = state.equipment;
  const { temperature, water } = state.resources;
  const gap = temperature - heater.targetTemperature;
  const rate = calculateHeatingRate(heater.wattage, water);

  return [
    {
      label: 'Water now',
      value: formatTemperature(temperature, units, 1),
      note: !heater.enabled
        ? 'unheated'
        : Math.abs(gap) < 0.05
          ? 'at target'
          : `${temperatureGap(Math.abs(gap), units)} ${gap > 0 ? 'over' : 'under'} target`,
    },
    {
      label: 'Element',
      value: !heater.enabled ? 'off' : heater.isOn ? 'heating' : 'idle',
    },
    {
      label: 'Heat rate',
      value: `${temperatureGap(rate, units)}/h`,
      note: `${heater.wattage} W in ${formatVolume(water, units, 0)}`,
    },
    {
      label: 'Room',
      value: formatTemperature(state.environment.roomTemperature, units, 0),
      note: 'set in Setup',
    },
  ];
}

const mediaColony = (state: SimulationState): number => READINGS.media_aob.read(state) + READINGS.media_nob.read(state);

function mediaNote(state: SimulationState): string {
  const onMedia = mediaColony(state);
  if (!state.equipment.filter.enabled) {
    return onMedia > 0 ? 'no water reaches it, and its bacteria are suffocating' : 'no water reaches it';
  }
  if (onMedia === 0) return 'no bacteria on it yet';
  const everywhere = READINGS.aob.read(state) + READINGS.nob.read(state);
  return `${Math.round((onMedia / everywhere) * 100)} % of the tank’s bacteria live on it`;
}

function filterReadings({ state, units }: DeviceReadingInput): DeviceReading[] {
  const { filter } = state.equipment;
  const lph = getFilterFlow(filter.type, state.tank.capacity);
  const media = FILTER_SURFACE[filter.type];

  return [
    {
      label: 'Flow',
      value: filter.enabled ? formatDeliveredFlow(lph, units) : 'none',
      note: filter.enabled ? turnover(lph, state.resources.water) : 'no circulation while off',
    },
    {
      label: 'Media surface',
      value: SurfaceResource.format(media),
      note: mediaNote(state),
    },
    {
      label: 'Rated to',
      value: formatVolume(FILTER_SPECS[filter.type].maxCapacityLiters, units, 0),
    },
  ];
}

function lightReadings({ state, config, ahead }: DeviceReadingInput): DeviceReading[] {
  const { light } = state.equipment;
  const hour = state.tick % 24;
  const lit = light.enabled && isScheduleActive(hour, light.schedule);
  const depth = calculateTankHeight(state.tank.capacity);
  const surfacePar = getLightOutput(light, hour);
  const loss = lightLoss(state, config.optics);
  const wouldLand = Math.round(calculateParAtDepth(light.par, depth, loss.extinction));
  const clouding = ALGAE_KINDS.flatMap((kind) => {
    const taken = (1 - columnPass(loss.blooms[kind], depth)) * 100;
    return printsAsZero(taken, 0) ? [] : [`${ALGAE[kind].name.toLowerCase()} taking ${Math.round(taken)} %`];
  });
  const column = [`${Math.round(depth)} cm of water`, ...clouding].join(', ');
  const daily = dailyLightReading(ahead);

  return [
    {
      label: 'Output now',
      value: `${surfacePar} PAR`,
      note: !light.enabled
        ? 'fixture off'
        : lit
          ? `lit ${runsUntil(light.schedule)}`
          : `next on at ${hourLabel(light.schedule.startHour)}`,
    },
    {
      label: 'At substrate',
      value: `${Math.round(READINGS.light.read(state))} PAR`,
      note: lit ? `through ${column}` : `would land ${wouldLand} PAR through ${column}`,
    },
    {
      label: 'Daily light',
      value: `${daily.text} ${DAILY_LIGHT_UNIT}`,
      note: daily.need || undefined,
      status: daily.status,
    },
    { label: 'Photoperiod', value: `${light.schedule.duration} h/day` },
  ];
}

function airPumpReadings({ state, units }: DeviceReadingInput): DeviceReading[] {
  const { airPump, filter } = state.equipment;
  const capacity = state.tank.capacity;
  const output = formatFlowRate(getAirPumpOutput(capacity), units);

  return [
    {
      label: 'Air output',
      value: airPump.enabled ? output : 'none',
      note: airPump.enabled
        ? `+${formatFlowRate(getAirPumpFlow(capacity), units)} of flow`
        : `would move ${output}`,
    },
    {
      label: 'Through the water',
      value: state.resources.airFlow > 0 ? formatFlowRate(state.resources.airFlow, units) : 'none',
      note: isFilterAirDriven(filter.type) && filter.enabled ? 'counting the air-driven filter' : undefined,
    },
  ];
}

function atoReadings({ state, units }: DeviceReadingInput): DeviceReading[] {
  const { water } = state.resources;
  const capacity = state.tank.capacity;

  return [
    {
      label: 'Water level',
      value: `${capacity > 0 ? Math.round((water / capacity) * 100) : 0} %`,
      note: `${formatVolume(water, units, 1)} of ${formatVolume(capacity, units, 0)}`,
    },
    {
      label: 'Tops off below',
      value: `${Math.round(WATER_LEVEL_THRESHOLD * 100)} %`,
      note: 'refills to full in one hour',
    },
  ];
}

function co2Readings({ state }: DeviceReadingInput): DeviceReading[] {
  const { co2Generator } = state.equipment;
  const hour = state.tick % 24;
  const injecting = co2Generator.enabled && isScheduleActive(hour, co2Generator.schedule);

  return [
    { label: 'CO₂ now', value: `${figure(READINGS.co2.read(state), Co2Resource.precision)} ${Co2Resource.unit}` },
    {
      label: 'Injecting',
      value: !co2Generator.enabled ? 'off' : injecting ? 'yes' : 'no',
      note: !co2Generator.enabled
        ? `would run ${scheduleRange(co2Generator.schedule)}`
        : injecting
          ? runsUntil(co2Generator.schedule)
          : `next at ${hourLabel(co2Generator.schedule.startHour)}`,
    },
  ];
}

function powerheadReadings({ state, units }: DeviceReadingInput): DeviceReading[] {
  const { powerhead } = state.equipment;
  const { flow, water } = state.resources;
  const lph = POWERHEAD_FLOW_LPH[powerhead.flowRateGPH];

  return [
    {
      label: 'Tank circulation',
      value: formatFlowRate(flow, units),
      note: turnover(flow, water),
    },
    {
      label: 'This powerhead',
      value: powerhead.enabled ? formatFlowRate(lph, units) : 'off',
      note: powerhead.enabled ? turnover(lph, water) : `would add ${formatFlowRate(lph, units)}`,
    },
  ];
}

/** Hours, 1 to 24, until the next tick that runs `hour` of the day: this state has already run its own. */
function hoursUntil(tick: number, hour: number): number {
  return ((((hour - tick - 1) % 24) + 24) % 24) + 1;
}

function autoDoserReadings({ state }: DeviceReadingInput): DeviceReading[] {
  const { autoDoser } = state.equipment;
  const until = hoursUntil(state.tick, autoDoser.startHour);

  return [
    {
      label: 'Next dose',
      value: autoDoser.enabled ? hourLabel(autoDoser.startHour) : 'off',
      note: !autoDoser.enabled
        ? `would dose at ${hourLabel(autoDoser.startHour)}`
        : autoDoser.dosedToday
          ? 'dosed today'
          : `in ${until} h`,
    },
  ];
}

function autoFeederReadings({ state }: DeviceReadingInput): DeviceReading[] {
  const { autoFeeder } = state.equipment;
  const at = hourLabel(autoFeeder.startHour);
  const until = hoursUntil(state.tick, autoFeeder.startHour);

  return [
    {
      label: 'Next feeding',
      value: autoFeeder.enabled ? at : 'off',
      note: autoFeeder.enabled ? `in ${until} h` : `would feed at ${at}`,
    },
  ];
}

/** What the cycle reading rests on, in the terms a keeper tests for. */
function cycleNote(readout: BacteriaReadout): string {
  if (readout.cycled) return 'free NH₃ and NO₂ held below harm, both stages keeping up';
  const flora = floraStarving(readout);
  if (flora !== null) return `the ${flora} take the ammonia first`;
  if (!readout.holds.aob && readout.rates.netAmmonia > 0) return 'ammonia still climbing';
  if (readout.underEdge) return 'colonies too small to hold a feeding';
  return readout.rates.netNitrite > 0 ? 'nitrite still climbing' : 'NH₃ or NO₂ still reading';
}

function biofilterReadings({ state, config, ahead }: DeviceReadingInput): DeviceReading[] {
  const readout = bacteriaReadout(state, config, ahead);
  const count = (colony: Colony): string => `${colonyCount(colony.count)} / ${colonyCount(colony.ceiling)}`;
  const note = ({ pct, count, onMedia }: Colony): string =>
    `${Math.round(pct)} % of ceiling · ${count > 0 ? Math.round((onMedia / count) * 100) : 0} % on the media`;

  return [
    {
      label: 'Cycle',
      value: cycleWord(readout.cycled),
      note: cycleNote(readout),
    },
    {
      label: 'AOB · ammonia → nitrite',
      value: count(readout.aob),
      note: note(readout.aob),
    },
    {
      label: 'NOB · nitrite → nitrate',
      value: count(readout.nob),
      note: note(readout.nob),
    },
    { label: 'Biofilm surface', value: SurfaceResource.format(readout.surface) },
  ];
}

const DEVICE_READINGS: Record<EquipmentId, (input: DeviceReadingInput) => DeviceReading[]> = {
  filter: filterReadings,
  heater: heaterReadings,
  light: lightReadings,
  airPump: airPumpReadings,
  ato: atoReadings,
  co2Generator: co2Readings,
  powerhead: powerheadReadings,
  autoDoser: autoDoserReadings,
  autoFeeder: autoFeederReadings,
  biofilter: biofilterReadings,
};

export function deviceReadings(id: EquipmentId, input: DeviceReadingInput): DeviceReading[] {
  return DEVICE_READINGS[id](input);
}

/** Share of their pace under which the feeder's card speaks of the fish's oxygen before their ration. */
const OXYGEN_SHORT = 0.75;

export interface DeviceHint {
  text: string;
  tone: 'muted' | 'warn';
}

/** The stocked species least able to bear `charged` volumes per hour. */
function strainedByFlow(fish: readonly Fish[], charged: number): FishSpeciesData | null {
  let tightest: FishSpeciesData | null = null;
  for (const { species } of fish) {
    const data = FISH_SPECIES_DATA[species];
    if (data.maxTurnover >= charged) continue;
    if (tightest === null || data.maxTurnover < tightest.maxTurnover) tightest = data;
  }
  return tightest;
}

/**
 * Circulation is a tank-level figure, so one card owns the warning about it:
 * the most discretionary of the devices moving the water — the one whose
 * switch the player can most usefully reach for. A filter is the device a
 * stocked tank cannot do without, so it speaks only when nothing else does.
 */
function flowSpeaker({ equipment }: SimulationState): EquipmentId | null {
  if (equipment.powerhead.enabled) return 'powerhead';
  if (equipment.airPump.enabled) return 'airPump';
  if (equipment.filter.enabled) return 'filter';
  return null;
}

/** What the device driving the water says when the roster cannot take it. */
function tooMuchCurrent(id: EquipmentId, state: SimulationState): DeviceHint | null {
  const { flow, water } = state.resources;
  if (water <= 0 || flowSpeaker(state) !== id) return null;

  const charged = volumesPerHour(flow, water);
  const strained = strainedByFlow(state.fish, charged);
  if (strained === null) return null;

  return {
    text: `Too much current for ${strained.name} — ${turnover(flow, water)} against its ${strained.maxTurnover} ×.`,
    tone: 'warn',
  };
}

/** The one sentence worth saying about a device beyond its own figures. */
export function deviceHint(
  id: EquipmentId,
  { state, config, ahead, units }: DeviceReadingInput
): DeviceHint | null {
  const { equipment, tank, resources } = state;
  const muted = (text: string): DeviceHint => ({ text, tone: 'muted' });

  switch (id) {
    case 'filter': {
      if (!equipment.filter.enabled) {
        return mediaColony(state) > 0
          ? muted('While the filter is off its media runs out of oxygen: the bacteria on it stop working, and slowly die back.')
          : null;
      }
      const current = tooMuchCurrent('filter', state);
      const spec = FILTER_SPECS[equipment.filter.type];
      // Only a deficit test because `getFilterFlow` caps at `maxFlowLph`:
      // delivered ≤ wanted always, so this never reads a surplus as a shortfall.
      const delivered = getFilterFlow(equipment.filter.type, tank.capacity);
      const wanted = tank.capacity * spec.targetTurnover;
      if (delivered < wanted) {
        return (
          current ?? {
            text: `Undersized for this tank — ${formatDeliveredFlow(delivered, units)} against the ${formatRequiredFlow(wanted, units)} a ${spec.targetTurnover} × turnover here would take.`,
            tone: 'warn',
          }
        );
      }
      return current;
    }
    case 'heater':
      return null;
    case 'light':
      return muted('Photoperiod drives plant growth, and the algae with it.');
    case 'airPump':
      return (
        tooMuchCurrent('airPump', state) ??
        (equipment.airPump.enabled && isAirPumpUndersized(tank.capacity)
          ? { text: 'Past what one air stone can aerate — this tank needs more.', tone: 'warn' }
          : muted('Its bubbles carry oxygen and CO₂ toward what the air holds.'))
      );
    case 'ato':
      return muted('Tops off with tap water, blending the tank toward tap pH and temperature.');
    case 'co2Generator':
      return muted(
        `${formatCo2Rate(equipment.co2Generator.bubbleRate, resources.water)} while injecting.`
      );
    case 'powerhead':
      return (
        tooMuchCurrent('powerhead', state) ??
        muted('Extra circulation and gas exchange on top of the filter.')
      );
    case 'autoDoser':
      return muted(
        `Each dose adds ${formatDose(
          doseDeltas(
            equipment.autoDoser.doseAmountMl,
            resources.water,
            config.nutrients.fertilizerFormula
          )
        )} ppm.`
      );
    case 'autoFeeder': {
      const fed = equipment.autoFeeder.amount;
      const digesting = sum(ahead.fish.map((fish) => fish.hour.pace.omega)) / Math.max(1, ahead.fish.length);
      return muted(
        state.fish.length === 0
          ? 'No fish to eat it — what it drops rots in the water.'
          : digesting < OXYGEN_SHORT
            ? `Short of oxygen, the fish digest at ${Math.round(100 * digesting)} % of their pace — what they eat sits in their guts.`
            : ahead.ration === null
              ? "No amount of this food pays the fish's upkeep — they need a richer food."
              : `A day's ration of ${formatFeed(fed)} is ${(fed / ahead.ration).toFixed(1)}× what pays the fish's upkeep.`
      );
    }
    case 'biofilter':
      return muted(
        'Colonies grow into whatever surface the filter, substrate, hardscape and glass offer — there is nothing to set here.'
      );
  }
}
