/** A colony as the roster reads it: how many it is, what it weighs and how it does. */

import { COLONY_SPECIES_DATA, colonyMass, headCount, type Colony, type ColonyHour } from '../../simulation/index.js';
import { projectedDrift, vitalReading } from './status.js';
import { CONDITION_BAND, type PopulationRosterRow } from './roster.js';

export function colonyRow(colony: Colony, hour: ColonyHour): PopulationRosterRow {
  const heads = headCount(colony);
  const { shed, aged, caught } = hour.losses;
  const expected = hour.vitality.newCondition > 0 ? headCount(hour.colony) * (1 - shed - aged - caught) : 0;
  return {
    kind: 'population',
    key: colony.species,
    name: COLONY_SPECIES_DATA[colony.species].name,
    figure: `~${Math.round(heads)}`,
    caption: `· ${colonyMass(colony).toFixed(2)} g`,
    trend: projectedDrift(expected - heads),
    at: colony.condition / 100,
    band: CONDITION_BAND,
    ...vitalReading(colony.condition, hour.vitality.newCondition).reading,
  };
}
