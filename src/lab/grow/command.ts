import { renameSync, writeFileSync } from 'node:fs';
import { argv, pid } from 'node:process';
import type { PresetId } from '../../presets/index.js';
import { grow } from './grow.js';

const [id, file] = argv.slice(2) as [PresetId, string];
const part = `${file}.${pid}`;
writeFileSync(part, JSON.stringify(grow(id)));
renameSync(part, file);
