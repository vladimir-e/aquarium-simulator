import './theme/fonts.css';
import './theme/tokens.css';
import './theme/base.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { LabContext } from './tank/context.js';
import { createLab } from './tank/lab.js';
import { startForesight, startRunner } from './tank/runner.js';
import { browserSaves } from './tank/saves.js';

const saves = browserSaves((unsaved) => lab.setState({ unsaved }));
const lab = createLab(startRunner(), startForesight(), saves, await saves.load().catch(() => undefined));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LabContext.Provider value={lab}>
      <App />
    </LabContext.Provider>
  </StrictMode>
);
