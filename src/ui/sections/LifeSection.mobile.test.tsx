import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { LifeSection } from './LifeSection';
import { stocked } from '../test/run';
import type { Run } from '../../keeper/index.js';
import { group, renderStage } from '../test/stage';
import { stubMatchMedia, viewport, type MatchMediaStub } from '../test/matchMedia';
import { stubSim } from '../test/stubSim';
import { DEFAULT_CONFIG } from '../../simulation/config/index.js';
import { debParams, fishLifeStage, type Clutch, type Fish, type SimulationState } from '../../simulation/index.js';
import { hatchling } from '../../simulation/systems/deb.js';

let media: MatchMediaStub;

beforeEach(() => {
  media = stubMatchMedia(viewport(390));
});

afterEach(() => {
  media.restore();
  cleanup();
});

function busy(): Run {
  const run = stocked();
  const fry = (id: string, species: Fish['species']): Fish => ({
    ...run.state.fish[0],
    id,
    species,
    budget: hatchling(debParams(species)),
  });
  const clutch: Clutch = {
    id: 'clutch_a_1',
    species: 'neon_tetra',
    eggs: 20,
    development: 0,
  };
  const state: SimulationState = {
    ...run.state,
    fish: [
      ...run.state.fish.filter((fish) => fishLifeStage(fish) === 'adult'),
      fry('fish_z_1', 'guppy'),
      fry('fish_z_2', 'betta'),
    ],
    clutches: [clutch],
  };
  return { ...run, state };
}

function declared(className: string): number {
  const template = /(?:^|\s)grid-cols-\[([^\]]+)\]/.exec(className)![1];
  return template.split('_').length;
}

function span(cell: HTMLElement): number {
  const match = /(?:^|\s)col-span-(\d+)/.exec(cell.className);
  return match ? Number(match[1]) : 1;
}

function onPhone(cell: HTMLElement): boolean {
  return !/(?:^|\s)hidden(?:\s|$)/.test(cell.className) && !cell.className.includes('absolute');
}

function filled(row: HTMLElement): number {
  return cells(row).filter(onPhone).reduce((total, cell) => total + span(cell), 0);
}

function cells(row: HTMLElement): HTMLElement[] {
  return [...row.children] as HTMLElement[];
}

function rowsOf(table: 'Fish' | 'Plants'): HTMLElement[] {
  return [...group(table).querySelectorAll<HTMLElement>('div.grid')];
}

describe('LifeSection (phone)', () => {
  it('fills every track the phone template declares, on every row kind', () => {
    renderStage(<LifeSection sim={stubSim(busy().state)} config={DEFAULT_CONFIG} />);
    fireEvent.click(
      within(group('Fish')).getByRole('button', { name: /^Neon Tetra — \d/ })
    );

    const rows = [...rowsOf('Fish'), ...rowsOf('Plants')];
    expect(rows.length).toBeGreaterThan(6);

    for (const row of rows) {
      expect(filled(row)).toBe(declared(row.className));
    }
  });

  it('drops the figures between the name and the status, and keeps the rest', () => {
    renderStage(<LifeSection sim={stubSim(busy().state)} config={DEFAULT_CONFIG} />);
    const headings = rowsOf('Fish')[0];

    const visible = cells(headings).filter(onPhone).map((cell) => cell.textContent);
    expect(visible).toEqual(['', 'species', 'count', 'condition', 'status', '']);

    const dropped = cells(headings)
      .filter((cell) => !onPhone(cell))
      .map((cell) => cell.textContent);
    expect(dropped).toEqual(['mass', 'age', 'gut']);
  });

  it('still opens a row’s ledger, where there is no room to read it in the table', () => {
    renderStage(<LifeSection sim={stubSim(stocked().state)} config={DEFAULT_CONFIG} />);
    fireEvent.click(
      within(group('Fish')).getByRole('button', { name: /inspect the worst of 6/ })
    );

    expect(within(screen.getByRole('dialog')).getByText('Helping')).toBeTruthy();
  });
});
