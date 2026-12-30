import { useEffect } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { SetupSection } from './SetupSection';
import { ThemeProvider } from '../hooks/useTheme';
import { UnitsProvider, useUnits } from '../hooks/useUnits';
import { PresetLoadProvider } from '../hooks/usePresetLoad';
import { PersistenceProvider } from '../persistence/index.js';
import { DEFAULT_CONFIG } from '../../simulation/config/index.js';
import type { useSimulation } from '../hooks/useSimulation';
import { PRESETS, presetOf, type PresetId } from '../../presets/authoring.js';
import { stubSim } from '../test/stubSim';
import { presetTank } from '../test/presetTank';

afterEach(() => {
  globalThis.localStorage.clear();
  cleanup();
});

const bare = presetTank('bare');
const planted = presetTank('low-tech-planted');

// Runs on mount only, so a test that flips the units toggle isn't undone by it.
function ForceUnits(): null {
  const { setUnitSystem } = useUnits();
  useEffect(() => setUnitSystem('metric'), [setUnitSystem]);
  return null;
}

function renderSection(
  sim: ReturnType<typeof useSimulation>,
  { onLoad = vi.fn(), current = 'low-tech-planted' }: { onLoad?: (id: PresetId) => void; current?: PresetId } = {}
): void {
  render(
    <ThemeProvider>
      <PersistenceProvider>
        <UnitsProvider>
          <ForceUnits />
          <PresetLoadProvider current={current} state={sim.state} untouched={sim.untouched} onLoad={onLoad}>
            <SetupSection sim={sim} config={DEFAULT_CONFIG} />
          </PresetLoadProvider>
        </UnitsProvider>
      </PersistenceProvider>
    </ThemeProvider>
  );
}

function group(title: string): HTMLElement {
  return screen.getByRole('heading', { level: 2, name: title }).closest('section')!;
}

describe('SetupSection', () => {
  it('names the preset the tank came from, and says when its kit has moved from it', () => {
    const { name } = presetOf('low-tech-planted');
    const header = (): HTMLElement => screen.getByRole('heading', { level: 1, name: 'Setup' }).parentElement!;
    renderSection(stubSim(planted));
    expect(within(header()).getByText(name)).toBeTruthy();
    cleanup();

    renderSection(stubSim({ ...planted, equipment: { ...planted.equipment, lid: { type: 'sealed' } } }));
    expect(within(header()).getByText(`${name} · modified`)).toBeTruthy();
  });

  it('lists every preset with what it is, the one that is open to be reset', () => {
    renderSection(stubSim(planted));
    const presets = within(group('Presets'));

    for (const { name, blurb } of PRESETS) {
      expect(presets.getByText(name)).toBeTruthy();
      expect(presets.getByText(blurb)).toBeTruthy();
    }
    expect(presets.getAllByRole('button', { name: 'Open' })).toHaveLength(PRESETS.length - 1);
    expect(presets.getAllByRole('button', { name: 'Reset' })).toHaveLength(1);
  });

  it('sends a preset pick through the confirmation once the tank has been touched', () => {
    const onLoad = vi.fn();
    renderSection(stubSim(planted, undefined, { untouched: false }), { onLoad });

    fireEvent.click(within(group('Presets')).getByRole('button', { name: 'Reset' }));
    expect(onLoad).not.toHaveBeenCalled();
    expect(screen.getByText('Open a preset?')).toBeTruthy();

    const dialog = screen.getByText('Open a preset?').parentElement as HTMLElement;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Open' }));
    expect(onLoad).toHaveBeenCalledWith('low-tech-planted');
  });

  it('opens a pick at once from a tank that stands as it was opened', () => {
    const onLoad = vi.fn();
    renderSection(stubSim(planted, undefined, { untouched: true }), { onLoad });

    fireEvent.click(within(group('Presets')).getAllByRole('button', { name: 'Open' })[0]);
    expect(onLoad).toHaveBeenCalledWith('bare');
  });

  it('runs the tank forward, and says who keeps it meanwhile', () => {
    const sim = stubSim(planted);
    renderSection(sim);
    fireEvent.click(within(group('Run')).getByRole('button', { name: '+30 d' }));
    expect(sim.forward).toHaveBeenCalledWith(30);
    expect(within(group('Run')).getByText(`kept as the ${presetOf('low-tech-planted').name} is`)).toBeTruthy();
    cleanup();

    renderSection(stubSim(bare), { current: 'bare' });
    expect(within(group('Run')).getByText('nobody tends or feeds it')).toBeTruthy();
  });

  it('drives the tank and environment fields through the sim', () => {
    const sim = stubSim(bare);
    renderSection(sim);

    fireEvent.change(screen.getByRole('combobox', { name: 'Tank size' }), {
      target: { value: '150' },
    });
    expect(sim.changeTankCapacity).toHaveBeenCalledWith(150);

    fireEvent.change(screen.getByRole('combobox', { name: 'Lid type' }), {
      target: { value: 'sealed' },
    });
    expect(sim.updateLidType).toHaveBeenCalledWith('sealed');

    const room = screen.getByRole('group', { name: 'Room temperature' });
    fireEvent.click(within(room).getByRole('button', { name: 'increase' }));
    expect(sim.updateRoomTemperature).toHaveBeenCalledWith(bare.environment.roomTemperature + 1);

    const kh = screen.getByRole('group', { name: 'Tap water KH' });
    fireEvent.click(within(kh).getByRole('button', { name: 'decrease' }));
    expect(sim.updateTapKh).toHaveBeenCalledWith(bare.environment.tapKh - 0.5);

    const gh = screen.getByRole('group', { name: 'Tap water GH' });
    fireEvent.click(within(gh).getByRole('button', { name: 'increase' }));
    expect(sim.updateTapGh).toHaveBeenCalledWith(bare.environment.tapGh + 0.5);
  });

  it('offers the lids in the one wording the rest of the app uses', () => {
    renderSection(stubSim(planted));
    const lid = screen.getByRole('combobox', { name: 'Lid type' });

    expect([...lid.querySelectorAll('option')].map((o) => o.textContent)).toEqual([
      'no lid',
      'mesh lid',
      'full lid',
      'sealed lid',
    ]);
  });

  it('states the capacity as the very size the resize picker stands on', () => {
    renderSection(stubSim(planted));
    const picker = screen.getByRole('combobox', { name: 'Tank size' }) as HTMLSelectElement;
    const standing = [...picker.querySelectorAll('option')].find((o) => o.value === picker.value);

    expect(within(group('Tank')).getByText('Capacity').nextElementSibling!.textContent).toBe(
      standing!.textContent
    );
  });

  it('offers the round sizes to resize to, and stands on the one the tank is', () => {
    renderSection(stubSim(bare));
    const picker = (): HTMLSelectElement =>
      screen.getByRole('combobox', { name: 'Tank size' }) as HTMLSelectElement;
    const sizes = (): (string | null)[] =>
      [...picker().querySelectorAll('option')].map((o) => o.textContent);

    expect(sizes()).toContain('40 L');
    expect(sizes().every((size) => size?.endsWith(' L'))).toBe(true);
    expect(picker().value).toBe(String(bare.tank.capacity));

    fireEvent.click(screen.getByRole('button', { name: 'gal/°F' }));

    expect(sizes()).toContain('10 gal');
    expect(sizes()).toContain('10.6 gal');
    expect(picker().value).toBe(String(bare.tank.capacity));
  });

  it('stops to confirm a resize of a tank with anything to lose', () => {
    const sim = stubSim(planted);
    renderSection(sim);

    fireEvent.change(screen.getByRole('combobox', { name: 'Tank size' }), {
      target: { value: '20' },
    });
    expect(sim.changeTankCapacity).not.toHaveBeenCalled();

    const dialog = screen.getByText('Resize tank?').parentElement as HTMLElement;
    expect(within(dialog).getByText(/Rebuilding at 20 L sets up a new, empty tank/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(sim.changeTankCapacity).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole('combobox', { name: 'Tank size' }), {
      target: { value: '20' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Resize' }));
    expect(sim.changeTankCapacity).toHaveBeenCalledWith(20);
  });

  it('states what the environment does to the tank, in the engine’s own terms', () => {
    renderSection(stubSim(planted));
    const tank = group('Tank');

    expect(within(tank).getByText(/%\/d evaporates/)).toBeTruthy();
    expect(within(group('Room')).getByText(/the water (drifts|is already there)/)).toBeTruthy();
  });

  it('counts the run in days and in ticks', () => {
    renderSection(stubSim({ ...planted, tick: 50 }));
    const run = group('Run');

    expect(within(run).getByText('2d 2h ago')).toBeTruthy();
    expect(within(run).getByText('50')).toBeTruthy();
  });

  it('holds the theme beside the units, and moves it', () => {
    renderSection(stubSim(planted));
    const display = group('Display');

    fireEvent.click(within(display).getByRole('button', { name: 'Light' }));
    expect(document.documentElement.classList.contains('light')).toBe(true);

    fireEvent.click(within(display).getByRole('button', { name: 'Dark' }));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('says what the simulation is, and links out to where it is explained', () => {
    renderSection(stubSim(planted));
    const about = group('About');

    expect(within(about).getByText(/one fishkeeper’s experience and judgement/)).toBeTruthy();
    expect(within(about).getByRole('link', { name: 'docs.fishroom.app' })).toBeTruthy();
    expect(within(about).getByRole('link', { name: 'GitHub' })).toBeTruthy();
  });
});
