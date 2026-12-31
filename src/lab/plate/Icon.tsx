import {
  Droplets,
  Egg,
  Fan,
  Fish,
  FishOff,
  FlaskConical,
  Layers,
  Mountain,
  Pill,
  RefreshCw,
  Ruler,
  Shell,
  ShowerHead,
  Shovel,
  Snail,
  Sprout,
  type LucideIcon,
} from 'lucide-react';
import type { ReactElement } from 'react';
import type { HandId } from '../terms.js';

type Drawn = 'more' | 'change' | 'feed' | 'top' | 'dose' | 'scrub' | 'trim' | 'filter' | 'air' | 'heat' | 'lamp' | 'lid' | 'bubbles' | 'doser' | 'net' | 'stone';

const DRAWN: Record<Drawn, ReactElement> = {
  more: <path d="M5 6h14M5 12h14M5 18h9" />,
  change: (
    <>
      <path d="M4 8h11l-1 12H5zM5 13h9.4" />
      <path d="M12 5c5-3 8 1 7 6" />
      <path d="M19 14.5c1.2 1.6 1.8 2.4 1.8 3.4a1.8 1.8 0 0 1-3.6 0c0-1 .6-1.8 1.8-3.4z" />
    </>
  ),
  feed: (
    <>
      <path d="M5 9h14l-1.2 11H6.2zM7 9V6.5a5 2.5 0 0 1 10 0V9" />
      <path d="M10 14h.01M14 13h.01M12 17h.01" strokeWidth="2" />
    </>
  ),
  top: (
    <>
      <path d="M4 20V7M20 20V7M4 20h16M4 11c2.7-1.6 5.3 1.6 8 0s5.3 1.6 8 0" />
      <path d="M12 2v5M9.8 5 12 7.2 14.2 5" />
    </>
  ),
  dose: <path d="M9 3h6M10 3v5l-3.6 8.5A2.5 2.5 0 0 0 8.7 20h6.6a2.5 2.5 0 0 0 2.3-3.5L14 8V3M7.8 14h8.4" />,
  scrub: (
    <>
      <path d="M4 13h12v6H4z" />
      <path d="M7 13c0-5 9-3 9-8h4" />
      <path d="M18 12h2M18 15l3 1M18 18l2 1.5" />
    </>
  ),
  trim: (
    <>
      <circle cx="6.5" cy="17.5" r="2.5" />
      <circle cx="6.5" cy="6.5" r="2.5" />
      <path d="M8.6 8 20 17M8.6 16 20 7" />
    </>
  ),
  filter: <path d="M6 7h12v13H6zM5 4h14v3H5zM8 11h8M8 15h8" />,
  air: (
    <>
      <circle cx="8" cy="17" r="3" />
      <circle cx="15" cy="11" r="2.4" />
      <circle cx="10" cy="5.5" r="1.7" />
    </>
  ),
  heat: <path d="M10 4a2 2 0 0 1 4 0v9.5a4 4 0 1 1-4 0zM12 9v8" />,
  lamp: <path d="M3 6h18M6 6v3h12V6M8 12l-1.5 4M12 12v5M16 12l1.5 4" />,
  lid: <path d="M3 8h18M5 8v12h14V8M9 5h6" />,
  bubbles: (
    <>
      <path d="M7 21h10M9 21v-4h6v4" />
      <circle cx="9.5" cy="12" r="1.8" />
      <circle cx="14.5" cy="8" r="2.2" />
      <circle cx="10" cy="4.5" r="1.3" />
    </>
  ),
  net: (
    <>
      <path d="M3 5h12M15 5l6-2M4 5c0 7 1.6 12 5 14 3.4-2 5-7 5-14" />
      <path d="M4.6 10h8.8M6 14.5h6M7.4 5.2 9 18.6M10.6 5.2 9 18.6" strokeWidth="1.1" />
    </>
  ),
  stone: (
    <>
      <path d="M3 19 5 11l5-5 6 1.5L20 13l1 6z" />
      <path d="m10 6 1.5 6L5 11M11.5 12l8.5 1M11.5 12 10 19" strokeWidth="1.1" />
    </>
  ),
  doser: <path d="M4 7h16v13H4zM8 7V4h2v3M14 7V4h2v3M8 12h8M8 16h5" />,
};

const ICONS: Record<HandId, Drawn | LucideIcon> = {
  waterChange: 'change',
  feed: 'feed',
  topOff: 'top',
  dose: 'dose',
  scrubAlgae: 'scrub',
  trimPlants: 'trim',
  addFish: Fish,
  removeFish: 'net',
  sellFry: Egg,
  removeBodies: FishOff,
  addColony: Snail,
  removeColony: Shell,
  addPlant: Sprout,
  removePlant: Shovel,
  rootTab: Pill,
  filterClean: ShowerHead,
  mediaSwap: RefreshCw,
  doseAmmonia: FlaskConical,
  placeHardscape: Mountain,
  liftHardscape: 'stone',
  bed: Layers,
  size: Ruler,
  filter: 'filter',
  heater: 'heat',
  light: 'lamp',
  airPump: 'air',
  co2Generator: 'bubbles',
  autoDoser: 'doser',
  autoFeeder: 'feed',
  lid: 'lid',
  ato: Droplets,
  powerhead: Fan,
};

export function Icon({ of, size = 22 }: { of: HandId | 'more'; size?: number }): ReactElement {
  const icon = of === 'more' ? 'more' : ICONS[of];
  if (typeof icon !== 'string') {
    const Drawing = icon;
    return <Drawing size={size} strokeWidth={1.6} aria-hidden="true" />;
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {DRAWN[icon]}
    </svg>
  );
}
