/**
 * What a keeper builds the tank out of: its bed, and the rock and wood on it.
 * What each move costs the life on them is the equipment's.
 */

import { produce } from 'immer';
import type { SimulationState } from '../state.js';
import { createLog } from '../core/logging.js';
import { checkHardscapeCapacity, createHardscapeItem, HARDSCAPE_SURFACE } from '../equipment/hardscape.js';
import { liftHardscape, placeHardscape, rescape, resetHardscape, SUBSTRATE_SURFACE_PER_LITER } from '../equipment/index.js';
import type { ActionResult, Alteration, LayBedAction, LiftHardscapeAction, PlaceHardscapeAction } from './types.js';

const spoken = (type: string): string => type.replaceAll('_', ' ');

const logged = (state: SimulationState, message: string, altered: Alteration): ActionResult => ({
  state: produce(state, (draft) => {
    draft.logs.push(createLog(draft.tick, 'user', 'info', message, altered));
  }),
  message,
});

export function placePiece(state: SimulationState, { item: { id, type } }: PlaceHardscapeAction): ActionResult {
  const { items } = state.equipment.hardscape;
  if (!Object.hasOwn(HARDSCAPE_SURFACE, type)) return { state, message: `Hardscape is one of ${Object.keys(HARDSCAPE_SURFACE).join(', ')}` };
  if (items.some((item) => item.id === id)) return { state, message: `A piece called ${id} is in the tank already` };
  const { ok, message } = checkHardscapeCapacity(items, state.tank.hardscapeSlots);
  if (!ok) return { state, message };
  return logged(placeHardscape(state, createHardscapeItem(id, type)), `Placed hardscape: ${spoken(type)}`, { event: 'hardscape-placed', pieces: [{ id, type }] });
}

export function liftPiece(state: SimulationState, { id }: LiftHardscapeAction): ActionResult {
  const piece = state.equipment.hardscape.items.find((item) => item.id === id);
  if (!piece) return { state, message: 'Hardscape not found' };
  return logged(liftHardscape(state, id), `Lifted hardscape out: ${spoken(piece.type)}`, { event: 'hardscape-lifted', pieces: [{ id, type: piece.type }] });
}

export function resetPieces(state: SimulationState): ActionResult {
  const pieces = state.equipment.hardscape.items.map(({ id, type }) => ({ id, type }));
  if (pieces.length === 0) return { state, message: 'No hardscape to reset' };
  return logged(resetHardscape(state), `Lifted ${pieces.length} piece(s) of hardscape and set them back fresh`, { event: 'hardscape-reset', pieces });
}

export function layBed(state: SimulationState, { bed }: LayBedAction): ActionResult {
  const was = state.equipment.substrate.type;
  if (!Object.hasOwn(SUBSTRATE_SURFACE_PER_LITER, bed)) return { state, message: `A bed is one of ${Object.keys(SUBSTRATE_SURFACE_PER_LITER).join(', ')}` };
  if (bed === was) return { state, message: `The bed is ${spoken(bed)} already` };
  return logged(rescape(state, bed), `Changed the bed: ${spoken(was)} → ${spoken(bed)}`, { event: 'bed-laid', from: was, to: bed });
}
