import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, cleanup, fireEvent, within } from '@testing-library/react';
import { WaterSection } from './WaterSection';
import { bare, stocked } from '../test/run';
import type { Run } from '../../keeper/index.js';
import { group, renderStage, row } from '../test/stage';
import { stubSim } from '../test/stubSim';
import { DEFAULT_CONFIG } from '../../simulation/config/index.js';
import { createSimulation } from '../../simulation/index.js';
import { nutrientReadings, readHourAhead } from '../run';

afterEach(cleanup);

function renderWater(run: Run = bare()): { onAct: ReturnType<typeof vi.fn> } {
  const onAct = vi.fn();
  const sim = stubSim(run.state, run.history);
  renderStage(<WaterSection sim={sim} config={DEFAULT_CONFIG} />, { onAct, state: run.state });
  return { onAct };
}

describe('WaterSection', () => {
  it('reads down the left column and then the right, cycle above its bacteria', () => {
    renderWater(stocked());

    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Water',
      'Gases',
      'Nutrients',
      'Nitrogen',
      'Biofilter',
      'Waste',
    ]);
  });

  it('names every reading the tank takes, each in its own section', () => {
    renderWater(stocked());

    for (const [title, names] of [
      ['Water', ['Temp', 'pH', 'Level']],
      ['Gases', ['O₂', 'CO₂']],
      ['Nutrients', ['NO₃', 'PO₄', 'K', 'Fe']],
      ['Nitrogen', ['NH₃', 'NO₂', 'NO₃']],
    ] as const) {
      for (const name of names) {
        expect(within(group(title)).getByText(name)).toBeTruthy();
      }
    }
  });

  it('says what the tank is running on, and offers the two verbs that move it', () => {
    const { onAct } = renderWater();

    const header = screen.getByRole('heading', { level: 1, name: 'Water' }).parentElement!;
    expect(within(header).getByText(/^(no heater|heater on) · ATO (on|off)$/)).toBeTruthy();

    fireEvent.click(within(header).getByRole('button', { name: 'Water change · 25 %' }));
    fireEvent.click(within(header).getByRole('button', { name: /^Top off/ }));
    expect(onAct.mock.calls).toEqual([['waterChange'], ['topOff']]);
  });

  it('opens the same inspector from any row it is tapped on', () => {
    renderWater(stocked());
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(row('Nitrogen', 'NH₃'));
    const drawer = screen.getByRole('dialog', { name: 'NH₃' });
    expect(within(drawer).getByText(/Safe at or under/)).toBeTruthy();

    fireEvent.click(row('Water', 'Temp'));
    expect(screen.getByRole('dialog', { name: 'Temp' })).toBeTruthy();
  });

  it('leaves temperature unbanded until something in the tank prefers one', () => {
    renderWater();
    expect(row('Water', 'Temp').querySelector('[data-band]')).toBeNull();

    cleanup();
    renderWater(stocked());
    expect(row('Water', 'Temp').querySelector('[data-band]')).toBeTruthy();
  });

  it('states the band at the precision the reading is read to', () => {
    renderWater(stocked());
    fireEvent.click(row('Water', 'Temp'));

    const drawer = screen.getByRole('dialog', { name: 'Temp' });
    expect(within(drawer).getByText(/^\d+\.\d–\d+\.\d°[CF] — the span/)).toBeTruthy();
  });

  it('opens the toxin from the cycle’s NO₃ and the plant food from the nutrients’', () => {
    const run = stocked();
    const nitrate = nutrientReadings(run.state, DEFAULT_CONFIG).find((reading) => reading.key === 'nitrate')!;
    renderWater(run);

    expect(nitrate.asked).toBe(true);
    fireEvent.click(row('Nitrogen', 'NO₃'));
    const toxin = screen.getByRole('dialog', { name: 'NO₃' });
    expect(within(toxin).getByText(/^The plants' nitrogen, beside the ammonia they take first; the engine alerts over/)).toBeTruthy();
    fireEvent.click(within(toxin).getByRole('button', { name: 'Close NO₃' }));

    fireEvent.click(row('Nutrients', 'NO₃'));
    expect(
      within(screen.getByRole('dialog', { name: 'NO₃' })).getByText(/^The plants store it, the store running lowest \d+ % full/)
    ).toBeTruthy();
  });

  it('carries the biofilter, its guilds and where the nitrite peak falls', () => {
    renderWater(stocked());

    const biofilter = group('Biofilter');
    expect(within(biofilter).getByText('uncycled')).toBeTruthy();
    expect(within(biofilter).getByText('AOB')).toBeTruthy();
    expect(within(biofilter).getByText('NOB')).toBeTruthy();
    expect(within(biofilter).getByText(/Uncycled\.|Nitrite rising/)).toBeTruthy();
    expect(within(biofilter).getByText(/The cycle alone peaks nitrite at|No nitrite peak within/)).toBeTruthy();
  });

  it('names every waste source, and every pool that rots, on an unstocked soil tank', () => {
    const state = createSimulation({ tankCapacity: 200, substrate: { type: 'aqua_soil' } });
    renderWater(bare(state));

    const waste = group('Waste');
    for (const label of ['Livestock', 'Plants', 'Algae']) {
      expect(within(waste).getByText(label)).toBeTruthy();
    }
    expect(within(waste).getAllByRole('rowheader').map((cell) => cell.textContent)).toEqual(['Food', 'Waste', 'Mulm']);
    const mulm = within(waste).getByRole('rowheader', { name: 'Mulm' }).closest('tr')!;
    const { met } = readHourAhead(state, DEFAULT_CONFIG).rot.mulm;
    expect(within(mulm).getByText(met.grams.toFixed(3))).toBeTruthy();
  });

  it('rots food and waste in the water alone over a bare bottom', () => {
    renderWater();

    const waste = group('Waste');
    expect(within(waste).getAllByRole('rowheader').map((cell) => cell.textContent)).toEqual(['Food', 'Waste']);
  });

  it('prints a flow arm under its own precision as none rather than a signed zero', () => {
    renderWater();
    fireEvent.click(row('Waste', 'Waste'));

    const drawer = screen.getByRole('dialog', { name: 'Waste' });
    expect(within(drawer).queryByText(/[+−]0\.000 g\/h/)).toBeNull();
    expect(within(drawer).queryByText('steady')).toBeNull();
    expect(within(drawer).getAllByText('none').length).toBeGreaterThan(0);
  });
});
