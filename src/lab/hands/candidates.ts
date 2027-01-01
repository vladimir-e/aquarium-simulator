import { COLONY_SPECIES, MAX_FEED_G, MIN_FEED_G, type SimulationState } from '../../index.js';
import type { Keeper } from '../../keeper/index.js';
import { edgesOf } from '../bands/bands.js';
import { celsius } from '../figures.js';
import { once } from '../once.js';
import type { DeviceId, HandId, Reach } from '../terms.js';
import type { WaterChange } from './care.js';
import { PINCH, RATION, gramsOf, type Feeding } from './feeding.js';
import { DEVICES, DEVICE_IDS, isRunning } from './devices.js';
import type { Control } from './hand.js';
import { DRIFTWOOD, GRAVEL_VAC, LIMESTONE, RINSE, opened, reached, type Act } from './index.js';

interface Kept {
  state: SimulationState;
  keeper: Keeper;
}

/** The acts that change who lives in a tank. Whom to keep is the keeper's to choose, and no cure for how those here fare. */
const STOCKING: readonly HandId[] = ['addFish', 'removeFish', 'sellFry', 'addColony', 'removeColony', 'addPlant', 'removePlant'];
export const isStocking = ({ hand }: Reach): boolean => STOCKING.includes(hand);

const CARE: readonly Act[] = ['waterChange', GRAVEL_VAC, 'topOff', 'dose', 'rootTab', 'scrubAlgae', 'trimPlants', 'removeBodies', LIMESTONE, DRIFTWOOD];

/** A water change as the keeper makes it, and half as large. */
function sizesOf(reach: Reach): Reach[] {
  const { share, vacuum } = reach.settings as WaterChange;
  return [share, Math.max(0.05, Math.round(share * 10) / 20)].map((each) => ({ ...reach, settings: { share: each, vacuum } }));
}

/** The settings one move of a control away, either way: a slider by a fifteenth of its run at the least. */
function besides(control: Control<object>): object[] {
  if (control.kind === 'pick') {
    const at = control.options.findIndex(({ chosen }) => chosen);
    return [control.options[at - 1], control.options[at + 1]].flatMap((option) => (option ? [option.to] : []));
  }
  const { value, min, max } = control;
  const step = control.kind === 'count' ? 1 : control.step * Math.max(1, Math.round((max - min) / 15 / control.step));
  return [value - step, value + step].filter((to) => to >= min && to <= max).map((to) => control.to(to));
}

/** The middle of the warmth everyone here is at home in. */
function midway(state: SimulationState): { targetTemperature: number }[] {
  const { low, high } = edgesOf(state).temperature ?? {};
  return low && high ? [{ targetTemperature: celsius(Math.round((low.watch + high.watch) / 2)) }] : [];
}

/** Whether something here lives by a running device: bacteria by the filter, plants by the lamp, animals by the feeder. It is not tried without, for what that costs takes longer than two days to show. */
const isLivedBy = (device: DeviceId, { fish, colonies, plants }: SimulationState): boolean =>
  device === 'filter' || (device === 'light' && plants.length > 0) || (device === 'autoFeeder' && fish.length + colonies.length > 0);

/** A device started, stopped, or set a step either way. Another filter comes without its bacteria, and is not tried. */
function waysOf(device: DeviceId, { state, keeper }: Kept, fed: Reach | null): object[] {
  const { settings } = opened({ state, keeper }, device)!;
  const own = device === 'heater' ? midway(state) : [];
  if (!isRunning(state, device) && device !== 'lid') {
    const isFeeder = device === 'autoFeeder';
    if (isFeeder && !fed) return [];
    const start = isFeeder ? { ...settings, amount: Math.min(MAX_FEED_G, Math.max(MIN_FEED_G, gramsOf(fed!.settings as Feeding, state))) } : settings;
    return [start, ...own.map((each) => ({ ...start, ...each }))];
  }
  if (device === 'filter') return [];
  const first = DEVICES[device].controls(settings, state).find((control) => !(control.kind === 'pick' && control.isTitled));
  return [...own.map((each) => ({ ...settings, ...each })), ...(first ? besides(first) : []), ...(device === 'lid' || isLivedBy(device, state) ? [] : [{ ...settings, enabled: false }])];
}

/** Everything worth trying on a tank as it stands, each once, and only what the tank takes. */
export const candidatesFor = once((kept: Kept): Reach[] => {
  const { state } = kept;
  const { fish, colonies, equipment } = state;
  const open = (act: Act): Reach[] => {
    const reach = opened(kept, act);
    return !reach ? [] : reach.hand === 'waterChange' ? sizesOf(reach) : [reach];
  };
  const fed = opened(kept, 'feed');
  const feedings = !fed ? [] : fish.length === 0 ? [fed] : [fed, ...[RATION, PINCH].map((settings): Reach => ({ hand: 'feed', settings }))];
  const crews = COLONY_SPECIES.filter((species) => colonies.some((colony) => colony.species === species));
  const all = [
    ...feedings,
    ...CARE.flatMap(open),
    ...(equipment.filter.enabled ? open(RINSE) : []),
    ...(fish.length + colonies.length === 0 ? open('doseAmmonia') : []),
    ...DEVICE_IDS.flatMap((device) => waysOf(device, kept, fed).map((settings): Reach => ({ hand: device, settings }))),
    ...STOCKING.flatMap((hand) => (hand === 'addColony' || hand === 'removeColony' ? crews.flatMap((species) => open({ hand, settings: { species } })) : open(hand))),
  ];
  return [...new Map(all.map((reach) => [JSON.stringify(reach), reach])).values()].filter((reach) => reached(state, reach) !== state);
});
