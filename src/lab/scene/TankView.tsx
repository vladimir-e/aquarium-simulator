import { useEffect, useLayoutEffect, useMemo, useRef, type MouseEvent, type ReactElement } from 'react';
import type { SimulationState } from '../../index.js';
import type { Species } from '../draw/catalogue.js';
import type { DeviceId } from '../terms.js';
import type { LastHour } from '../run/hour.js';
import { useStageScale } from '../theme/Stage.js';
import type { Shot } from './camera.js';
import type { Footing } from './layers.js';
import { onFrame } from './loop.js';
import { TankRenderer, type Over } from './renderer.js';
import { layScene } from './scene.js';

interface TankViewProps {
  state: SimulationState;
  /** Left out, only the devices running are drawn. */
  fitted?: readonly DeviceId[];
  /** The last it went through, null where none is on record. */
  hour: LastHour | null;
  shot: Shot;
  width: number;
  height: number;
  footing: Footing;
  dark?: boolean;
  /** Painted over every frame. */
  over?: Over;
  /** Told whom a tap on the tank is on or near; nobody is a tap like any other. */
  onPick?: (species: Species) => void;
  label: string;
}

const SHARPEST = 2.5;
const pixelRatio = (scale: number): number => Math.min(SHARPEST, Math.max(1, Math.min(2, window.devicePixelRatio) * scale));

const holdsStill = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** One living tank: the engine's state in, the picture out. It stops and unloads while it is off the screen. */
export function TankView({ state, fitted, hour, shot, width, height, footing, dark = false, over, onPick, label }: TankViewProps): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<TankRenderer | null>(null);
  const painted = useRef(over);
  const scale = useStageScale();
  const scene = useMemo(() => layScene(state, fitted, hour), [state, fitted, hour]);
  const view = useMemo(() => ({ width, height, shot, footing, ratio: pixelRatio(scale) }), [width, height, shot, footing, scale]);

  useLayoutEffect(() => {
    if (renderer.current) renderer.current.look(scene, view);
    else renderer.current = new TankRenderer(canvas.current!, scene, view);
    renderer.current.setDark(dark);
    painted.current = over;
    if (holdsStill()) {
      renderer.current.settle();
      renderer.current.draw(over);
    }
  }, [scene, view, dark, over]);

  useEffect(() => {
    const forget = (): void => {
      renderer.current?.release();
      renderer.current = null;
    };
    if (holdsStill()) return forget;
    let stop: (() => void) | null = null;
    const start = performance.now() / 1000;
    const watch = new IntersectionObserver((entries) => {
      stop?.();
      stop = null;
      if (entries.at(-1)!.isIntersecting) {
        stop = onFrame((now) => {
          renderer.current?.step(now - start);
          renderer.current?.draw(painted.current);
        });
      } else renderer.current?.release();
    });
    watch.observe(canvas.current!);
    return (): void => {
      watch.disconnect();
      stop?.();
      forget();
    };
  }, []);

  const picked = (event: MouseEvent<HTMLCanvasElement>): void => {
    const box = event.currentTarget.getBoundingClientRect();
    const [x, y] = [((event.clientX - box.left) / box.width) * width, ((event.clientY - box.top) / box.height) * height];
    const species = renderer.current?.whoIsAt(x, y);
    if (species) onPick?.(species);
  };

  return <canvas ref={canvas} style={{ width, height }} role="img" aria-label={label} onClick={onPick && picked} />;
}
