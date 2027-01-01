import {
  BUBBLE_RATE_OPTIONS,
  DOSE_AMOUNT_OPTIONS,
  FILTER_TYPES,
  HEATER_WATTAGE_OPTIONS,
  LIGHT_PAR_OPTIONS,
  LID_TRANSMISSION,
  MAX_FEED_G,
  MIN_FEED_G,
  POWERHEAD_FLOW_RATES,
  alertLines,
  isPowered,
  toFahrenheit,
  toCelsius,
  type AutoFeeder,
  type CutPowerAction,
  type DailySchedule,
  type DeviceSettings,
  type Equipment,
  type FilterType,
  type Lid,
  type LidType,
  type Light,
  type Powerhead,
  type SetDeviceAction,
  type SimulationState,
} from '../../index.js';
import { capital, hourName, uncapital } from '../figures.js';
import type { DeviceId } from '../terms.js';
import { sayEdgeWithUnit } from '../bands/gauges.js';
import { actAll, hand, picks, stepped, withCurrent, type Control, type Hand } from './hand.js';

/** Whether the filter has media to open: one never fitted has neither dirt nor bacteria on it. */
export const hasMedia = ({ equipment: { filter }, resources }: SimulationState): boolean =>
  filter.enabled || filter.debris.grams > 0 || resources.mediaNitrosomonas + resources.mediaComammox + resources.mediaNob > 0;

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

function changed<S extends object>(was: S, now: S): (keyof S)[] {
  return (Object.keys(now) as (keyof S)[]).filter((key) => !same(was[key], now[key]));
}

/** Whether a device runs as the tank stands: switched on and not out, or a lid that covers anything. */
export const isRunning = ({ equipment }: SimulationState, device: DeviceId): boolean => {
  const fitted = equipment[device];
  return 'enabled' in fitted ? isPowered(fitted) : fitted.type !== 'none';
};

/** Whether a device stands still only for want of power: switched on, and out. */
export const lacksPower = ({ equipment }: SimulationState, device: DeviceId): boolean => {
  const fitted = equipment[device];
  return 'enabled' in fitted && fitted.enabled && !isPowered(fitted);
};

type Running = { enabled: boolean };

interface Fitting<D extends DeviceId> {
  name: string;
  /** One of them as it is fitted, where that is not `a` and its name. */
  one?: string | ((settings: DeviceSettings[D]) => string);
  read: (state: SimulationState) => DeviceSettings[D];
  says: (settings: DeviceSettings[D]) => string;
  note: string | ((state: SimulationState) => string);
  settings: (settings: DeviceSettings[D], state: SimulationState) => Control<DeviceSettings[D]>[];
  moves: Hand['moves'];
  follow: Hand['moves'][number];
}

const isOff = (settings: object): boolean => 'enabled' in settings && !(settings as Running).enabled;
const isOn = (settings: object): boolean => 'enabled' in settings && (settings as Running).enabled;

/** What switching a device off is called, whoever does it. */
export const switchOff = (name: string): string => `Switch the ${uncapital(name)} off`;
export const cutPower = (name: string): string => `Cut the power to the ${uncapital(name)}`;
export const restorePower = (name: string): string => `Restore power to the ${uncapital(name)}`;

function fitting<D extends DeviceId>(device: D, { name, one = `a ${name}`, read, says, note, settings, moves, follow }: Fitting<D>): Hand {
  const fit = (to: DeviceSettings[D]): string => `Fit ${typeof one === 'string' ? one : one(to)}`;
  const begin = (to: DeviceSettings[D], isNew?: boolean): string => (isNew ? fit(to) : `Start the ${name}`);
  const stays = (isNew?: boolean): string => (isNew ? `No ${name} fitted` : `The ${name} is off`);
  return hand<DeviceSettings[D]>({
    name: capital(name),
    start: (state) => (isOff(read(state)) ? { ...read(state), enabled: true } : read(state)),
    do: (state, to) =>
      actAll(state, [
        { type: 'setDevice', device, settings: to } as SetDeviceAction,
        ...(isOn(to) ? [{ type: 'cutPower', device, hours: 0 } as CutPowerAction] : []),
      ]),
    stands: (state) => says(read(state)),
    refusal: (_, to) => (isOff(to) ? 'Switch it on to see what it does.' : 'This is how it is set. Change it to see what that does.'),
    title: (to, state, isNew) => {
      const was = read(state);
      if (isOff(was) && isOff(to)) return stays(isNew);
      if (isOff(to)) return switchOff(name);
      if (isOff(was)) return changed({ ...was, enabled: true }, to).length === 0 ? begin(to, isNew) : `${begin(to, isNew)}, ${says(to)}`;
      if (lacksPower(state, device)) return changed(was, to).length === 0 ? restorePower(name) : `${restorePower(name)}, ${says(to)}`;
      return changed(was, to).length === 0 ? `The ${name}, ${says(to)}` : isNew ? fit(to) : `Set the ${name} to ${says(to)}`;
    },
    heading: (to, state, isNew) => {
      const was = read(state);
      if (isOff(to) || isOff(was)) return isOff(to) ? (isOff(was) ? stays(isNew) : switchOff(name)) : begin(to, isNew);
      if (lacksPower(state, device)) return restorePower(name);
      return changed(was, to).length === 0 ? `The ${name}` : isNew ? fit(to) : `Set the ${name}`;
    },
    button: (to, state, isNew) => (isNew ? 'Fit it' : isOff(to) ? 'Switch it off' : isOff(read(state)) ? 'Start it' : lacksPower(state, device) ? 'Restore power' : 'Set it so'),
    note: (_, state) => (typeof note === 'string' ? note : note(state)),
    controls: (to, state) => [
      ...('enabled' in to
        ? [
            {
              kind: 'pick' as const,
              label: 'Power',
              isTitled: true as const,
              options: picks([true, false], (to as Running).enabled, (on) => (on ? 'on' : 'off'), (enabled) => ({ ...to, enabled })),
            },
          ]
        : []),
      ...(isOff(to) ? [] : settings(to, state)),
    ],
    moves,
    follow: () => follow,
  });
}

const hourly = (from: number, hours: number): string => `${hourName(from)} to ${hourName(from + hours)}`;

const scheduled = <S extends { schedule: DailySchedule }>(settings: S, runs: string): Control<S>[] => {
  const { startHour, duration } = settings.schedule;
  const to = (schedule: DailySchedule): S => ({ ...settings, schedule });
  return [
    { kind: 'amount', label: 'From', value: startHour, min: 0, max: 23, step: 1, says: hourName(startHour), to: (value) => to({ startHour: value, duration }) },
    { kind: 'amount', label: runs, value: duration, min: 1, max: 24, step: 1, says: `${duration} h a day`, to: (value) => to({ startHour, duration: value }) },
  ];
};

const daily = <S extends { startHour: number }>(settings: S): Control<S> => ({
  kind: 'amount',
  label: 'At',
  value: settings.startHour,
  min: 0,
  max: 23,
  step: 1,
  says: hourName(settings.startHour),
  to: (startHour) => ({ ...settings, startHour }),
});

const FILTER: Record<FilterType, string> = { sponge: 'sponge', hob: 'hang-on', canister: 'canister', sump: 'sump' };
const LIDS = Object.keys(LID_TRANSMISSION) as LidType[];
const LID: Record<LidType, string> = { none: 'open', mesh: 'mesh', full: 'glass', sealed: 'sealed' };

export const DEVICES: Record<DeviceId, Hand> = {
  filter: fitting('filter', {
    name: 'filter',
    read: ({ equipment: { filter } }) => ({ enabled: filter.enabled, type: filter.type }),
    says: ({ type }) => `a ${FILTER[type]}`,
    note: 'The bacteria that clear ammonia live on its media. A new filter comes with none, and in one that is off they die.',
    settings: (settings) => [
      { kind: 'pick', label: 'Kind', options: picks(FILTER_TYPES, settings.type, (type) => FILTER[type], (type) => ({ ...settings, type })) },
    ],
    moves: ['flow', 'ammoniaBacteria', 'nitriteBacteria', 'ammonia', 'nitrite', 'oxygen'],
    follow: 'nitrite',
  }),

  heater: fitting('heater', {
    name: 'heater',
    read: ({ equipment: { heater } }) => ({ enabled: heater.enabled, targetTemperature: heater.targetTemperature, wattage: heater.wattage }),
    says: ({ targetTemperature, wattage }) => `${toFahrenheit(targetTemperature).toFixed(0)} °F, ${wattage} W`,
    note: 'Warm water holds less oxygen, and everything in it lives faster.',
    settings: (settings) => {
      const degrees = Math.round(toFahrenheit(settings.targetTemperature));
      return [
        {
          kind: 'amount',
          label: 'Holds',
          value: degrees,
          min: 60,
          max: 90,
          step: 1,
          says: `${degrees} °F`,
          to: (value) => ({ ...settings, targetTemperature: toCelsius(value) }),
        },
        stepped('Power', withCurrent(HEATER_WATTAGE_OPTIONS, settings.wattage), settings.wattage, (watts) => `${watts} W`, (wattage) => ({ ...settings, wattage })),
      ];
    },
    moves: ['temperature', 'oxygen', 'freeAmmonia', 'co2', 'evaporation', 'level'],
    follow: 'temperature',
  }),

  light: fitting('light', {
    name: 'lamp',
    read: ({ equipment: { light: { enabled, par, schedule } } }) => ({ enabled, par, schedule }),
    says: ({ par, schedule }: Light) => `${par} PAR, ${hourly(schedule.startHour, schedule.duration)}`,
    note: 'Plants grow on it. What they cannot use, algae will.',
    settings: (settings) => [
      stepped('Light', withCurrent(LIGHT_PAR_OPTIONS, settings.par), settings.par, (par) => `${par} PAR`, (par) => ({ ...settings, par })),
      ...scheduled(settings, 'Burns'),
    ],
    moves: ['light', 'dailyLight', 'oxygen', 'co2', 'film', 'plantCondition'],
    follow: 'oxygen',
  }),

  airPump: fitting('airPump', {
    name: 'air pump',
    one: 'an air pump',
    read: ({ equipment: { airPump } }) => ({ enabled: airPump.enabled }),
    says: () => 'on',
    note: 'Bubbles stir the surface: oxygen comes in, CO₂ goes out.',
    settings: () => [],
    moves: ['oxygen', 'co2', 'ph', 'flow', 'nitrite', 'freeAmmonia'],
    follow: 'oxygen',
  }),

  co2Generator: fitting('co2Generator', {
    name: 'CO₂',
    one: 'a CO₂ system',
    read: ({ equipment: { co2Generator } }) => ({
      enabled: co2Generator.enabled,
      bubbleRate: co2Generator.bubbleRate,
      schedule: co2Generator.schedule,
    }),
    says: ({ bubbleRate, schedule }) => `${bubbleRate} a second, ${hourly(schedule.startHour, schedule.duration)}`,
    note: (state) => `Plants grow faster on it, and pH drops. Past ${sayEdgeWithUnit('co2', alertLines(state).co2)} fish suffocate.`,
    settings: (settings) => [
      stepped('Bubbles', withCurrent(BUBBLE_RATE_OPTIONS, settings.bubbleRate), settings.bubbleRate, (rate) => `${rate} a second`, (bubbleRate) => ({ ...settings, bubbleRate })),
      ...scheduled(settings, 'Runs'),
    ],
    moves: ['co2', 'ph', 'oxygen', 'freeAmmonia', 'nitrate', 'film'],
    follow: 'co2',
  }),

  autoDoser: fitting('autoDoser', {
    name: 'doser',
    read: ({ equipment: { autoDoser } }) => ({ enabled: autoDoser.enabled, doseAmountMl: autoDoser.doseAmountMl, startHour: autoDoser.startHour }),
    says: ({ doseAmountMl, startHour }) => `${doseAmountMl} ml at ${hourName(startHour)}`,
    note: 'The same bottle you dose from by hand, every day at its hour.',
    settings: (settings) => [
      stepped('Dose', withCurrent(DOSE_AMOUNT_OPTIONS, settings.doseAmountMl), settings.doseAmountMl, (ml) => `${ml} ml a day`, (doseAmountMl) => ({ ...settings, doseAmountMl })),
      daily(settings),
    ],
    moves: ['nitrate', 'phosphate', 'potassium', 'iron', 'film', 'plantCondition'],
    follow: 'phosphate',
  }),

  autoFeeder: fitting('autoFeeder', {
    name: 'feeder',
    read: ({ equipment: { autoFeeder: { enabled, amount, startHour } } }) => ({ enabled, amount, startHour }),
    says: ({ amount, startHour }: AutoFeeder) => `${amount.toFixed(2)} g at ${hourName(startHour)}`,
    note: 'It feeds every day, hungry or not, on top of what the keeper gives.',
    settings: (settings) => [
      {
        kind: 'amount',
        label: 'Food',
        value: settings.amount,
        min: MIN_FEED_G,
        max: MAX_FEED_G,
        step: 0.05,
        says: `${settings.amount.toFixed(2)} g a day`,
        to: (amount) => ({ ...settings, amount }),
      },
      daily(settings),
    ],
    moves: ['food', 'fishFed', 'waste', 'ammonia', 'nitrite', 'nitrate'],
    follow: 'ammonia',
  }),

  lid: fitting('lid', {
    name: 'lid',
    one: ({ type }) => `a ${LID[type]} lid`,
    read: ({ equipment }) => equipment.lid,
    says: ({ type }: Lid) => LID[type],
    note: 'The more it covers, the less water evaporates.',
    settings: ({ type }) => [{ kind: 'pick', label: 'Lid', options: picks(LIDS, type, (each) => LID[each], (each) => ({ type: each })) }],
    moves: ['evaporation', 'level', 'water', 'gh', 'nitrate', 'oxygen'],
    follow: 'level',
  }),

  ato: fitting('ato', {
    name: 'top-off',
    one: 'an automatic top-off',
    read: ({ equipment: { ato } }) => ({ enabled: ato.enabled }),
    says: () => 'on',
    note: 'It fills the tank from the tap whenever the level drops.',
    settings: () => [],
    moves: ['level', 'water', 'gh', 'kh', 'nitrate', 'phosphate'],
    follow: 'level',
  }),

  powerhead: fitting('powerhead', {
    name: 'powerhead',
    read: ({ equipment: { powerhead: { enabled, flowRateGPH } } }) => ({ enabled, flowRateGPH }),
    says: ({ flowRateGPH }: Powerhead) => `${flowRateGPH} gal/h`,
    note: 'It stirs the tank and its surface. Fish from slow water tire against it.',
    settings: (settings) => [
      stepped('Flow', POWERHEAD_FLOW_RATES, settings.flowRateGPH, (rate) => `${rate} gal/h`, (flowRateGPH) => ({ ...settings, flowRateGPH })),
    ],
    moves: ['flow', 'oxygen', 'co2', 'ph', 'freeAmmonia', 'nitrite'],
    follow: 'oxygen',
  }),
};

/** What a device's chip reads: its one setting worth knowing, or that it is off. */
export const CHIP: Record<DeviceId, (equipment: Equipment) => string> = {
  filter: () => 'On',
  heater: ({ heater }) => `${toFahrenheit(heater.targetTemperature).toFixed(0)}°`,
  light: ({ light }) => `${light.schedule.duration} h`,
  airPump: () => 'On',
  co2Generator: ({ co2Generator }) => `${co2Generator.bubbleRate}/s`,
  autoDoser: ({ autoDoser }) => `${autoDoser.doseAmountMl} ml`,
  autoFeeder: ({ autoFeeder }) => `${Number(autoFeeder.amount.toFixed(2))} g`,
  lid: ({ lid }) => (lid.type === 'none' ? 'Open' : capital(LID[lid.type])),
  ato: () => 'On',
  powerhead: ({ powerhead }) => `${powerhead.flowRateGPH}`,
};

export const DEVICE_IDS = Object.keys(DEVICES) as DeviceId[];
