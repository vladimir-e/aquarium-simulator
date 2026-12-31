import { createContext, useContext } from 'react';
import { useStore, type StoreApi } from 'zustand';
import type { Lab } from './lab.js';

export const LabContext = createContext<StoreApi<Lab> | null>(null);

export function useLab<T>(read: (lab: Lab) => T): T {
  const lab = useContext(LabContext);
  if (!lab) throw new Error('The lab is read inside its provider');
  return useStore(lab, read);
}
