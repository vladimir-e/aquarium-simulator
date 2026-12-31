import { writeFileSync } from 'node:fs';
import { argv } from 'node:process';
import type { PresetId } from '../../presets/index.js';
import { grow } from './grow.js';

const [id, file] = argv.slice(2) as [PresetId, string];
writeFileSync(file, JSON.stringify(grow(id)));
