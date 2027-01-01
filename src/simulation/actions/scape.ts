/**
 * What a keeper builds the tank out of: its bed, and the rock and wood on it.
 * What each move costs the life on them is the equipment's.
 */

import { produce } from 'immer';
import type { SimulationState } from '../state.js';
import type { Acted } from '../core/acts.js';
import { createLog } from '../core/logging.js';
import { checkHardscapeCapacity, createHardscapeItem, HARDSCAPE_SURFACE } from '../equipment/hardscape.js';
import { liftHardscape, placeHardscape, rescape, resetHardscape } from '../equipment/refit.js';
import { SUBSTRATE_SURFACE_PER_LITER } from '../equipment/substrate.js';
import { done, idle, refused } from './result.js';
import type { ActionResult, Alteration, LayBedAction, LiftHardscapeAction, PlaceHardscapeAction } from './types.js';

const spoken = (type: string): string => type.replaceAll('_', ' ');

const logged = ({ state, transfers }: Acted, message: string, altered: Alteration): ActionResult =>
  done({ state: produce(state, (draft) => void draft.logs.push(createLog(draft.tick, 'user', 'info', message, altered))), transfers }, message);

export function placePiece(state: SimulationState, { item }: PlaceHardscapeAction): ActionResult {
  const { items } = state.equipment.hardscape;
  if (!item || !Object.hasOwn(HARDSCAPE_SURFACE, item.type)) return refused(state, `Hardscape is one of ${Object.keys(HARDSCAPE_SURFACE).join(', ')}`);
  const { id, type } = item;
  if (items.some((piece) => piece.id === id)) return refused(state, `A piece called ${id} is in the tank already`);
  const { ok, message } = checkHardscapeCapacity(items, state.tank.hardscapeSlots);
  if (!ok) return refused(state, message);
  return logged(placeHardscape(state, createHardscapeItem(id, type)), `Placed hardscape: ${spoken(type)}`, { event: 'hardscape-placed', pieces: [{ id, type }] });
}

export function liftPiece(state: SimulationState, { id }: LiftHardscapeAction): ActionResult {
  const { items } = state.equipment.hardscape;
  const piece = items.find((item) => item.id === id);
  if (!piece) return refused(state, `No piece called ${id}: the tank has ${items.map((item) => item.id).join(', ') || 'none'}`);
  return logged(liftHardscape(state, [id]), `Lifted hardscape out: ${spoken(piece.type)}`, { event: 'hardscape-lifted', pieces: [{ id, type: piece.type }] });
}

export function resetPieces(state: SimulationState): ActionResult {
  const pieces = state.equipment.hardscape.items.map(({ id, type }) => ({ id, type }));
  if (pieces.length === 0) return idle(state, 'No hardscape to reset');
  return logged(resetHardscape(state), `Lifted ${pieces.length} piece(s) of hardscape and set them back fresh`, { event: 'hardscape-reset', pieces });
}

export function layBed(state: SimulationState, { bed }: LayBedAction): ActionResult {
  const was = state.equipment.substrate.type;
  if (!Object.hasOwn(SUBSTRATE_SURFACE_PER_LITER, bed)) return refused(state, `A bed is one of ${Object.keys(SUBSTRATE_SURFACE_PER_LITER).join(', ')}`);
  if (bed === was) return idle(state, `The bed is ${spoken(bed)} already`);
  return logged(rescape(state, bed), `Changed the bed: ${spoken(was)} → ${spoken(bed)}`, { event: 'bed-laid', from: was, to: bed });
}
