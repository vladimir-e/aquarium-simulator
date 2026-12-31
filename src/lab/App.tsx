import type { ReactElement } from 'react';
import { Redirect, Route, Router, Switch } from 'wouter';
import { useHashLocation } from 'wouter/use-hash-location';
import { PRESETS, type PresetId } from '../presets/index.js';
import { Plate } from './plate/Plate.js';
import { Shelf } from './shelf/Shelf.js';
import { useFresh } from './tank/useFresh.js';
import { Stage } from './theme/Stage.js';

/** A tank's plate, once its record is here. */
function Opened({ id }: { id: PresetId }): ReactElement {
  const fresh = useFresh(id);
  if (fresh !== 'lost' && fresh !== null) return <Plate id={id} />;
  return (
    <main className="opening" aria-busy={fresh === null}>
      {fresh === 'lost' && <p role="alert">This tank did not load. Reload the page to try again.</p>}
    </main>
  );
}

export function App(): ReactElement {
  return (
    <Stage>
      <Router hook={useHashLocation}>
        <Switch>
          <Route path="/" component={Shelf} />
          <Route path="/tank/:id">
            {({ id }) => {
              const preset = PRESETS.find((known) => known.id === id);
              return preset ? <Opened key={preset.id} id={preset.id} /> : <Redirect to="/" />;
            }}
          </Route>
          <Route>
            <Redirect to="/" />
          </Route>
        </Switch>
      </Router>
    </Stage>
  );
}
