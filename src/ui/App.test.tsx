import React from 'react';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import App from './App';
import { ThemeProvider } from './hooks/useTheme';
import { UnitsProvider } from './hooks/useUnits';
import { ConfigProvider } from './hooks/useConfig';
import { PersistenceProvider } from './persistence/index.js';
import { SECTIONS } from './nav';
import { TRACKS } from './review';
import { stubMatchMedia, viewport, type MatchMediaStub } from './test/matchMedia';

let media: MatchMediaStub;

beforeEach(() => {
  media = stubMatchMedia(viewport(1180));
});

afterEach(() => {
  media.restore();
  globalThis.localStorage.clear();
  cleanup();
});

function BackButton(): React.JSX.Element {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(-1)}>
      test-back
    </button>
  );
}

async function renderApp(path = '/'): Promise<void> {
  render(
    <ThemeProvider>
      <PersistenceProvider>
        <ConfigProvider>
          <UnitsProvider>
            <MemoryRouter initialEntries={[path]}>
              <App />
              <BackButton />
            </MemoryRouter>
          </UnitsProvider>
        </ConfigProvider>
      </PersistenceProvider>
    </ThemeProvider>
  );
  await screen.findByRole('main');
}

function pageTitle(): string {
  return screen.getAllByRole('heading', { level: 1 })[0].textContent ?? '';
}

describe('App routing', () => {
  it('opens on the Overview, with every widget a window onto its module', async () => {
    await renderApp();
    const stage = within(screen.getByRole('main'));

    expect(
      ['Nitrogen', 'Life', 'Water', 'Gear', 'Nutrients'].map(
        (title) => stage.getByRole('link', { name: `${title} module` }).getAttribute('href')
      )
    ).toEqual(['/water', '/life', '/water', '/gear', '/water']);
  });

  it('gives every rail item its own address, titled as the rail names it', async () => {
    for (const section of SECTIONS) {
      await renderApp(section.path);
      expect(screen.getByRole('link', { name: section.label }).getAttribute('aria-current')).toBe(
        'page'
      );
      if (section.id !== 'overview' && section.id !== 'life') expect(pageTitle()).toBe(section.label);
      cleanup();
    }
  });

  it('moves between sections on back', async () => {
    await renderApp();

    fireEvent.click(screen.getByRole('link', { name: 'Water' }));
    expect(pageTitle()).toBe('Water');

    fireEvent.click(screen.getByRole('link', { name: 'Setup' }));
    expect(pageTitle()).toBe('Setup');

    fireEvent.click(screen.getByRole('button', { name: 'test-back' }));
    expect(pageTitle()).toBe('Water');
  });

  it('addresses a drill-in, and steps back out of it', async () => {
    await renderApp('/gear');
    const stage = within(screen.getByRole('main'));
    expect(stage.queryByRole('dialog')).toBeNull();

    fireEvent.click(stage.getByRole('link', { name: /^Heater —/ }));
    expect(stage.getByRole('dialog', { name: 'Heater' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'test-back' }));
    expect(pageTitle()).toBe('Gear');
    expect(stage.queryByRole('dialog')).toBeNull();
  });

  it('sends an unknown path home', async () => {
    await renderApp('/nowhere');
    expect(await screen.findByRole('link', { name: 'Nitrogen module' })).toBeTruthy();
  });

  it('marks the section you are standing in', async () => {
    await renderApp('/water');
    expect(screen.getByRole('link', { name: 'Water' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Gear' }).getAttribute('aria-current')).toBeNull();
  });
});

function dialogs(): (string | null)[] {
  return screen.queryAllByRole('dialog').map((d) => d.getAttribute('aria-label'));
}

describe('one drawer on the stage', () => {
  it('hands the stage from a module inspector to the picker that displaces it', async () => {
    await renderApp('/life');
    fireEvent.click(screen.getByRole('button', { name: /^Film — / }));
    expect(dialogs()).toEqual(['Film']);

    const header = screen.getByRole('heading', { level: 1, name: 'Life' }).parentElement!;
    fireEvent.click(within(header).getByRole('button', { name: '+ Add' }));
    fireEvent.click(within(header).getByRole('button', { name: 'Add fish' }));

    expect(dialogs()).toEqual(['Add fish']);
  });

  it('leaves an inspector behind with the module it belonged to', async () => {
    await renderApp('/gear');
    fireEvent.click(within(screen.getByRole('main')).getByRole('link', { name: /^Heater —/ }));
    fireEvent.click(screen.getByRole('link', { name: 'Water' }));

    fireEvent.keyDown(window, { key: 'k', metaKey: true });

    expect(dialogs()).toEqual(['Act']);
    expect(pageTitle()).toBe('Water');
  });
});

describe('App at 700 px', () => {
  beforeEach(() => {
    media.set(viewport(700));
  });

  it('folds the rail into the tab bar', async () => {
    await renderApp();
    const nav = screen.getByRole('navigation', { name: 'Sections' });
    expect(within(nav).getAllByRole('link')).toHaveLength(4);
    expect(screen.getByRole('button', { name: 'More' })).toBeTruthy();
  });

  it('stacks History in one column — every track, then the transcript', async () => {
    await renderApp('/history');
    const stage = screen.getByRole('main');

    for (const def of TRACKS) {
      expect(within(stage).getByRole('img', { name: def.title })).toBeTruthy();
    }
    expect(within(stage).getByRole('group', { name: 'Log category' })).toBeTruthy();
  });

  it('opens the Gear inspector as a sheet over the rack', async () => {
    await renderApp('/gear');

    fireEvent.click(within(screen.getByRole('main')).getByRole('link', { name: /^Heater —/ }));

    expect(screen.getByRole('dialog', { name: 'Heater' })).toBeTruthy();
  });
});
