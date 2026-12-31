import type { ReactElement } from 'react';
import { Link, Redirect, Route, Router, Switch } from 'wouter';
import { useHashLocation } from 'wouter/use-hash-location';
import { PRESETS, type PresetId } from '../presets/index.js';
import { isPlace, type Place } from './page/places.js';
import { Plate } from './plate/Plate.js';
import { NAMES } from './shelf/captions.js';
import { Shelf } from './shelf/Shelf.js';
import { useFresh } from './tank/useFresh.js';
import { Mark } from './theme/Mark.js';
import { Stage } from './theme/Stage.js';
import './opening.css';

/** A tank, on its plate or gone into, once its record is here. */
function Opened({ id, place }: { id: PresetId; place: Place | null }): ReactElement {
  const fresh = useFresh(id);
  if (fresh !== 'lost' && fresh !== null) return <Plate id={id} place={place} />;
  return (
    <main className="opening" aria-busy={fresh === null}>
      {fresh === 'lost' && (
        <>
          <header>
            <Mark />
            <i />
            <b>{NAMES[id]}</b>
          </header>
          <div role="alert">
            <h1>This tank did not load</h1>
            <p>Its record did not come through. Nothing you have done to it is lost.</p>
            <button onClick={() => window.location.reload()}>Try again</button>
            <Link href="/">Back to the shelf</Link>
          </div>
        </>
      )}
    </main>
  );
}

export function App(): ReactElement {
  return (
    <Stage>
      <Router hook={useHashLocation}>
        <Switch>
          <Route path="/" component={Shelf} />
          <Route path="/tank/:id/:place?">
            {({ id, place }) => {
              const preset = PRESETS.find((known) => known.id === id);
              return preset ? <Opened key={preset.id} id={preset.id} place={isPlace(place) ? place : null} /> : <Redirect to="/" />;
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
