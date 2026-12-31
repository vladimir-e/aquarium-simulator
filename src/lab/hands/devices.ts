import {
  BUBBLE_RATE_OPTIONS,
  DEFAULT_CONFIG,
  DOSE_AMOUNT_OPTIONS,
  FILTER_TYPES,
  HEATER_WATTAGE_OPTIONS,
  LIGHT_PAR_OPTIONS,
  LID_TRANSMISSION,
  MAX_FEED_G,
  MIN_FEED_G,
  POWERHEAD_FLOW_RATES,
  settlePassiveResources,
  swapFilter,
  type AutoDoser,
  type AutoFeeder,
  type Co2Generator,
  type DailySchedule,
  type Equipment,
  type FilterType,
  type Heater,
  type Lid,
  type LidType,
  type Light,
  type Powerhead,
  type SimulationState,
} from '../../index.js';
import { celsius, fahrenheit, hourName } from '../tank/figures.js';
import { hand, picks, withCurrent, type Control, type Hand } from './hand.js';

/** Everything fitted to a tank that has settings of its own. The bed and the scape are built instead. */
export type DeviceId = Exclude<keyof Equipment, 'substrate' | 'hardscape'>;

/** Whether the filter has media to open: one never fitted has neither dirt nor bacteria on it. */
export const hasMedia = ({ equipment: { filter }, resources }: SimulationState): boolean =>
  filter.enabled || filter.debris.grams > 0 || resources.mediaNitrosomonas + resources.mediaComammox + resources.mediaNob > 0;

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

function changed<S extends object>(was: S, now: S): (keyof S)[] {
  return (Object.keys(now) as (keyof S)[]).filter((key) => !same(was[key], now[key]));
}

/** The tank with a device set so, or the same tank where it stands so already. */
function set<D extends DeviceId>(state: SimulationState, device: D, settings: Partial<Equipment[D]>): SimulationState {
  const was = state.equipment[device];
  if (changed({ ...was, ...settings }, was).length === 0) return state;
  const equipment = { ...state.equipment, [device]: { ...was, ...settings } };
  return settlePassiveResources({ ...state, equipment }, DEFAULT_CONFIG.optics);
}

type Settings<D extends DeviceId> = D extends 'filter'
  ? { enabled: boolean; type: FilterType }
  : D extends 'heater'
    ? Omit<Heater, 'isOn'>
    : D extends 'co2Generator'
      ? Omit<Co2Generator, 'isOn'>
      : D extends 'autoDoser'
        ? Omit<AutoDoser, 'dosedToday'>
        : Equipment[D];

type Running = { enabled: boolean };

interface Fitting<D extends DeviceId> {
  name: string;
  read: (state: SimulationState) => Settings<D>;
  /** What is set, in a few words. */
  says: (settings: Settings<D>) => string;
  /** What setting it does to a running tank. */
  note: string;
  set?: (state: SimulationState, settings: Settings<D>) => SimulationState;
  settings: (settings: Settings<D>, state: SimulationState) => Control<Settings<D>>[];
  moves: Hand['moves'];
  follow: Hand['moves'][number];
}

const isOff = (settings: object): boolean => 'enabled' in settings && !(settings as Running).enabled;

function fitting<D extends DeviceId>(device: D, { name, read, says, note, settings, moves, follow, ...own }: Fitting<D>): Hand {
  return hand<Settings<D>>({
    name: name[0]!.toUpperCase() + name.slice(1),
    start: (state) => (isOff(read(state)) ? { ...read(state), enabled: true } : read(state)),
    do: (state, to) => (own.set ? own.set(state, to) : set(state, device, to as Partial<Equipment[D]>)),
    stands: (state) => says(read(state)),
    refusal: () => `This is how the ${name} stands. Change a setting to see what it does.`,
    title: (to, state) => {
      const was = read(state);
      if (isOff(was) && isOff(to)) return `The ${name} is off`;
      if (isOff(to)) return `Switch the ${name} off`;
      if (isOff(was)) return `Start the ${name}`;
      return changed(was, to).length === 0 ? `The ${name}, ${says(to)}` : `Set the ${name} to ${says(to)}`;
    },
    button: (to, state) => (isOff(to) ? 'Switch it off' : isOff(read(state)) ? 'Start it' : 'Set it so'),
    note: () => note,
    controls: (to, state) => [
      ...('enabled' in to
        ? [
            {
              kind: 'pick' as const,
              label: 'Power',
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
    note: 'Most of the bacteria that clear ammonia live on its media. Another filter comes with none, and switched off they begin to die.',
    set: (state, { enabled, type }) => set(swapFilter(state, type), 'filter', { enabled }),
    settings: (settings) => [
      { kind: 'pick', label: 'Kind', options: picks(FILTER_TYPES, settings.type, (type) => FILTER[type], (type) => ({ ...settings, type })) },
    ],
    moves: ['flow', 'ammoniaBacteria', 'nitriteBacteria', 'ammonia', 'nitrite', 'oxygen'],
    follow: 'nitrite',
  }),

  heater: fitting('heater', {
    name: 'heater',
    read: ({ equipment: { heater } }) => ({ enabled: heater.enabled, targetTemperature: heater.targetTemperature, wattage: heater.wattage }),
    says: ({ targetTemperature, wattage }) => `${fahrenheit(targetTemperature).toFixed(0)} °F, ${wattage} W`,
    note: 'Warmer water holds less oxygen and everything in it lives faster.',
    settings: (settings) => {
      const degrees = Math.round(fahrenheit(settings.targetTemperature));
      return [
        {
          kind: 'amount',
          label: 'Holds',
          value: degrees,
          min: 60,
          max: 90,
          step: 1,
          says: `${degrees} °F`,
          to: (value) => ({ ...settings, targetTemperature: celsius(value) }),
        },
        {
          kind: 'pick',
          label: 'Watts',
          options: picks(withCurrent(HEATER_WATTAGE_OPTIONS, settings.wattage), settings.wattage, String, (wattage) => ({ ...settings, wattage })),
        },
      ];
    },
    moves: ['temperature', 'oxygen', 'freeAmmonia', 'co2', 'evaporation', 'level'],
    follow: 'temperature',
  }),

  light: fitting('light', {
    name: 'lamp',
    read: ({ equipment: { light } }) => light,
    says: ({ par, schedule }: Light) => `${par} PAR, ${hourly(schedule.startHour, schedule.duration)}`,
    note: 'Plants and film both live on it. What the plants cannot use, the film does.',
    settings: (settings) => [
      {
        kind: 'pick',
        label: 'PAR',
        options: picks(withCurrent(LIGHT_PAR_OPTIONS, settings.par), settings.par, String, (par) => ({ ...settings, par })),
      },
      ...scheduled(settings, 'Burns'),
    ],
    moves: ['light', 'dailyLight', 'oxygen', 'co2', 'film', 'plantCondition'],
    follow: 'oxygen',
  }),

  airPump: fitting('airPump', {
    name: 'air pump',
    read: ({ equipment }) => equipment.airPump,
    says: () => 'on',
    note: 'Its bubbles trade gas both ways: oxygen comes in and CO₂ goes out.',
    settings: () => [],
    moves: ['oxygen', 'co2', 'ph', 'flow', 'nitrite', 'plantCondition'],
    follow: 'oxygen',
  }),

  co2Generator: fitting('co2Generator', {
    name: 'CO₂',
    read: ({ equipment: { co2Generator } }) => ({
      enabled: co2Generator.enabled,
      bubbleRate: co2Generator.bubbleRate,
      schedule: co2Generator.schedule,
    }),
    says: ({ bubbleRate, schedule }) => `${bubbleRate} a second, ${hourly(schedule.startHour, schedule.duration)}`,
    note: 'Plants grow on it, and it lowers pH. Past 30 mg/L fish cannot breathe it out.',
    settings: (settings) => [
      {
        kind: 'pick',
        label: 'Bubbles a second',
        options: picks(withCurrent(BUBBLE_RATE_OPTIONS, settings.bubbleRate), settings.bubbleRate, String, (bubbleRate) => ({ ...settings, bubbleRate })),
      },
      ...scheduled(settings, 'Runs'),
    ],
    moves: ['co2', 'ph', 'oxygen', 'plantCondition', 'nitrate', 'film'],
    follow: 'co2',
  }),

  autoDoser: fitting('autoDoser', {
    name: 'doser',
    read: ({ equipment: { autoDoser } }) => ({ enabled: autoDoser.enabled, doseAmountMl: autoDoser.doseAmountMl, startHour: autoDoser.startHour }),
    says: ({ doseAmountMl, startHour }) => `${doseAmountMl} ml at ${hourName(startHour)}`,
    note: 'The same bottle a hand doses from, every day at its hour.',
    settings: (settings) => [
      {
        kind: 'pick',
        label: 'Milliliters',
        options: picks(withCurrent(DOSE_AMOUNT_OPTIONS, settings.doseAmountMl), settings.doseAmountMl, String, (doseAmountMl) => ({ ...settings, doseAmountMl })),
      },
      daily(settings),
    ],
    moves: ['nitrate', 'phosphate', 'potassium', 'iron', 'film', 'plantCondition'],
    follow: 'phosphate',
  }),

  autoFeeder: fitting('autoFeeder', {
    name: 'feeder',
    read: ({ equipment }) => equipment.autoFeeder,
    says: ({ amount, startHour }: AutoFeeder) => `${amount.toFixed(2)} g at ${hourName(startHour)}`,
    note: 'It feeds every day whether they are hungry or not, on top of what the keeper gives.',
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
    read: ({ equipment }) => equipment.lid,
    says: ({ type }: Lid) => LID[type],
    note: 'The more it covers, the less water leaves the tank.',
    settings: ({ type }) => [{ kind: 'pick', label: 'Lid', options: picks(LIDS, type, (each) => LID[each], (each) => ({ type: each })) }],
    moves: ['evaporation', 'level', 'temperature', 'gh', 'nitrate', 'oxygen'],
    follow: 'level',
  }),

  ato: fitting('ato', {
    name: 'top-off',
    read: ({ equipment }) => equipment.ato,
    says: () => 'on',
    note: 'It fills the tank from the tap whenever the level slips.',
    settings: () => [],
    moves: ['level', 'evaporation', 'temperature', 'gh', 'kh', 'nitrate'],
    follow: 'level',
  }),

  powerhead: fitting('powerhead', {
    name: 'powerhead',
    read: ({ equipment }) => equipment.powerhead,
    says: ({ flowRateGPH }: Powerhead) => `${flowRateGPH} gal/h`,
    note: 'It moves water through the tank and over its surface. Slow-water fish tire against it.',
    settings: (settings) => [
      {
        kind: 'pick',
        label: 'Gallons an hour',
        options: picks(POWERHEAD_FLOW_RATES, settings.flowRateGPH, String, (flowRateGPH) => ({ ...settings, flowRateGPH })),
      },
    ],
    moves: ['flow', 'oxygen', 'co2', 'ph', 'evaporation', 'nitrite'],
    follow: 'oxygen',
  }),
};

/** What a device's chip reads: its one setting worth knowing, or that it is off. */
export const CHIP: Record<DeviceId, (equipment: Equipment) => string> = {
  filter: () => 'On',
  heater: ({ heater }) => `${fahrenheit(heater.targetTemperature).toFixed(0)}°`,
  light: ({ light }) => `${light.schedule.duration} h`,
  airPump: () => 'On',
  co2Generator: ({ co2Generator }) => `${co2Generator.bubbleRate}/s`,
  autoDoser: ({ autoDoser }) => `${autoDoser.doseAmountMl} ml`,
  autoFeeder: ({ autoFeeder }) => `${Number(autoFeeder.amount.toFixed(2))} g`,
  lid: ({ lid }) => (lid.type === 'none' ? 'Open' : LID[lid.type][0]!.toUpperCase() + LID[lid.type].slice(1)),
  ato: () => 'On',
  powerhead: ({ powerhead }) => `${powerhead.flowRateGPH}`,
};

export const DEVICE_IDS = Object.keys(DEVICES) as DeviceId[];

export const isRunning = ({ equipment }: SimulationState, device: DeviceId): boolean => {
  const fitted = equipment[device];
  return 'enabled' in fitted ? fitted.enabled : fitted.type !== 'none';
};
