import { createContext, useContext, useEffect, useState, type ReactElement, type ReactNode } from 'react';

/** Every screen is laid out once, for a landscape iPad, and scaled to the one it is on. */
export const STAGE = { width: 1180, height: 820 } as const;

const fit = (): number => Math.min(window.innerWidth / STAGE.width, window.innerHeight / STAGE.height);

const Scale = createContext(1);
export const useStageScale = (): number => useContext(Scale);

export function Stage({ children }: { children: ReactNode }): ReactElement {
  const [scale, setScale] = useState(fit);
  useEffect(() => {
    const refit = (): void => setScale(fit());
    window.addEventListener('resize', refit);
    return (): void => window.removeEventListener('resize', refit);
  }, []);
  return (
    <Scale.Provider value={scale}>
      <div className="stage" style={{ width: STAGE.width, height: STAGE.height, transform: `translate(-50%, -50%) scale(${scale})` }}>
        {children}
      </div>
    </Scale.Provider>
  );
}
