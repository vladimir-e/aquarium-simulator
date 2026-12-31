import { useRef, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react';
import type { SimulationState } from '../../index.js';
import { WATERLINE_STOPS, stopNear } from '../hands/care.js';
import { boxOf } from '../scene/box.js';
import { camera, type Shot, type Spot3 } from '../scene/camera.js';
import { waterlineOf } from '../scene/scene.js';
import { useStageScale } from '../theme/Stage.js';
import { LITERS_PER_GALLON } from '../figures.js';

const STEP = WATERLINE_STOPS[1]!;
const MOST = WATERLINE_STOPS.at(-1)!;

export function Waterline({ state, shot, width, height, share, isHeld, onDrag }: { state: SimulationState; shot: Shot; width: number; height: number; share: number; isHeld: boolean; onDrag: (share: number) => void }): ReactElement {
  const scale = useStageScale();
  const grip = useRef(0);
  const box = boxOf(state.tank.capacity);
  const level = waterlineOf(state);
  const left = level * (1 - share);
  const project = camera(box, shot);
  const at = (...spot: Spot3): string => project(...spot).slice(0, 2).map((n) => n.toFixed(1)).join(' ');
  const [half, back] = [box.width / 2, box.depth];
  const [, top] = project(-half, level, 0);
  const [, floor] = project(-half, 0, 0);
  const [handleX, handleY] = project(-half, left, 0);
  const [middleX, middleY] = project(0, (level + left) / 2, 0);
  const gallons = ((state.resources.water * share) / LITERS_PER_GALLON).toFixed(1);

  const pointed = ({ clientY, currentTarget }: PointerEvent<SVGElement>): number =>
    (clientY - currentTarget.ownerSVGElement!.getBoundingClientRect().top) / scale;
  const drag = (event: PointerEvent<SVGElement>): void => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const next = stopNear((pointed(event) - grip.current - top) / (floor - top));
    if (next !== share) onDrag(next);
  };
  const press = (event: KeyboardEvent): void => {
    const to = { ArrowDown: share + STEP, ArrowRight: share + STEP, ArrowUp: share - STEP, ArrowLeft: share - STEP, Home: 0, End: MOST }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    onDrag(stopNear(to));
  };

  return (
    <svg className="waterline" data-held={isHeld || undefined} width={width} height={height}>
      {isHeld && (
        <>
          <path d={`M${at(-half, level, 0)}L${at(half, level, 0)}L${at(half, left, 0)}L${at(-half, left, 0)}z`} fill="var(--alcian)" fillOpacity=".34" />
          <path d={`M${at(half, level, 0)}L${at(half, level, back)}L${at(half, left, back)}L${at(half, left, 0)}z`} fill="var(--alcian)" fillOpacity=".44" />
          <path d={`M${at(-half, left, 0)}L${at(half, left, 0)}L${at(half, left, back)}`} fill="none" stroke="#fff" strokeWidth="4" />
          <path d={`M${at(-half, left, 0)}L${at(half, left, 0)}L${at(half, left, back)}`} fill="none" stroke="var(--alcian)" strokeWidth="2" strokeDasharray="7 5" />
        </>
      )}
      {share > 0 && (
        <text x={middleX} y={middleY + 9} textAnchor="middle">
          {gallons} gal out
        </text>
      )}
      <g
        role="slider"
        tabIndex={0}
        aria-label="Waterline"
        aria-orientation="vertical"
        aria-valuemin={0}
        aria-valuemax={MOST * 100}
        aria-valuenow={Math.round(share * 100)}
        aria-valuetext={`${Math.round(share * 100)}%, ${gallons} gallons out`}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          grip.current = pointed(event) - handleY;
        }}
        onPointerMove={drag}
        onKeyDown={press}
      >
        <path className="reach" d={`M${at(-half, left, 0)}L${at(half, left, 0)}`} />
        <circle className="reach" cx={handleX} cy={handleY} r="1" />
        <circle cx={handleX} cy={handleY} r={isHeld ? 25 : 15} />
        <path className="arrows" d={isHeld ? `M${handleX - 6} ${handleY - 5}l6-7 6 7M${handleX - 6} ${handleY + 5}l6 7 6-7` : `M${handleX - 4} ${handleY - 3}l4-4 4 4M${handleX - 4} ${handleY + 3}l4 4 4-4`} />
      </g>
    </svg>
  );
}
