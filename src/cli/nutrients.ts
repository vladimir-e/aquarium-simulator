import { alertLines, canRootTab, getPpm, plantNitrateEdge, type SimulationState } from '../simulation/index.js';
import { FORMS_OF, NUTRIENTS, type Nutrient, type TunableConfig } from '../simulation/config/index.js';
import { READINGS, type PlantingStores, type PoolStores, type ReadingId } from '../readings/index.js';

const READING_OF = { nitrate: 'no3', phosphate: 'po4', potassium: 'k', iron: 'fe' } as const satisfies Record<Nutrient, ReadingId>;

const nameOf = (nutrient: Nutrient): string => READINGS[READING_OF[nutrient]].name;

/** Under this the water holds none of a nutrient: masses drain toward zero and never onto it. */
const DEPLETED_PPM = 0.001;

/** Root tabs' worth under which a bed is empty. */
const EMPTY_TABS = 0.05;

function waterShortage({ resources }: SimulationState, stores: PoolStores): string | null {
  const isDepleted = (n: Nutrient): boolean => FORMS_OF[n].every((form) => getPpm(resources[form], resources.water) <= DEPLETED_PPM);
  const lacking = NUTRIENTS.filter((n) => stores[n].short || isDepleted(n));
  if (lacking.length === 0) return null;
  if (NUTRIENTS.every(isDepleted)) return 'nothing dosed';
  const what = lacking.length === 1 ? nameOf(lacking[0]) : `${lacking.length} nutrients`;
  return `${what} ${lacking.some((n) => stores[n].short) ? 'short' : 'depleted'}`;
}

function bedShortage(state: SimulationState, stores: PoolStores, { nutrients: { rootTab } }: TunableConfig): string | null {
  if (!canRootTab(state)) return 'no bed';
  const held = state.equipment.substrate.nutrients;
  const tabs = Math.min(...NUTRIENTS.filter((n) => rootTab[n] > 0).map((n) => held[n] / rootTab[n]));
  if (tabs < EMPTY_TABS) return 'bed empty';
  return NUTRIENTS.some((n) => stores[n].short) ? 'bed short' : null;
}

/** The one thing to say about a planted tank's nutrients: what harms the plants before what they lack, in the water and then in the bed. */
export function nutrientAlert(state: SimulationState, { water, bed }: PlantingStores, config: TunableConfig): string | null {
  const nitrateLine = Math.min(alertLines(state).nitrate, ...state.plants.map(({ species }) => plantNitrateEdge(species, config.plants)));
  if ((READINGS.no3.read(state) ?? 0) > nitrateLine) return `${nameOf('nitrate')} high`;
  const shortages = [water && waterShortage(state, water), bed && bedShortage(state, bed, config)].filter((said) => said !== null);
  return shortages.length > 0 ? shortages.join(' · ') : null;
}
