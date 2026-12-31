/** Redraws a second. A little under two frames of a 60 Hz screen, so every other one draws. */
const BETWEEN_FRAMES = 31;

type Frame = (seconds: number) => void;

const frames = new Set<Frame>();
let request = 0;
let last = 0;

function run(now: number): void {
  request = requestAnimationFrame(run);
  if (now - last < BETWEEN_FRAMES) return;
  last = now;
  for (const frame of frames) frame(now / 1000);
}

/** Calls `frame` 30 times a second, on one clock with every other tank on the screen, until it is told to stop. */
export function onFrame(frame: Frame): () => void {
  frames.add(frame);
  if (frames.size === 1) request = requestAnimationFrame(run);
  return () => {
    frames.delete(frame);
    if (frames.size === 0) cancelAnimationFrame(request);
  };
}
