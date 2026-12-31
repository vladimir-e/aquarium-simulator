import type { ReactElement } from 'react';
import { Redirect, Route, Router, Switch } from 'wouter';
import { useHashLocation } from 'wouter/use-hash-location';
import { PRESETS } from '../presets/index.js';
import { Plate } from './plate/Plate.js';
import { Shelf } from './shelf/Shelf.js';
import { Stage } from './theme/Stage.js';

export function App(): ReactElement {
  return (
    <Stage>
      <Router hook={useHashLocation}>
        <Switch>
          <Route path="/" component={Shelf} />
          <Route path="/tank/:id">
            {({ id }) => {
              const preset = PRESETS.find((known) => known.id === id);
              return preset ? <Plate key={preset.id} id={preset.id} /> : <Redirect to="/" />;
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
