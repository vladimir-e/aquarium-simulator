import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { hashSources } from './sources.js';

let root: string;

const write = (file: string, text: string): void => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
};
const hash = (): string => hashSources(['engine', 'one.ts'], root);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'sources-'));
  write('engine/systems/light.ts', 'export const PAR = 40;');
  write('one.ts', 'export const ONE = 1;');
});

afterEach(() => rmSync(root, { recursive: true }));

it('moves with a constant, a new file and a file named on its own', () => {
  const hashes = [hash()];
  write('engine/systems/light.ts', 'export const PAR = 41;');
  hashes.push(hash());
  write('engine/heat.ts', '');
  hashes.push(hash());
  write('one.ts', 'export const ONE = 2;');
  hashes.push(hash());
  expect(new Set(hashes).size).toBe(hashes.length);
});

it('stays through a test, a grown tank and whatever stands outside', () => {
  const before = hash();
  for (const file of ['engine/light.test.ts', 'engine/tests/tank.ts', 'engine/grown/bare.json', 'engineer/light.ts']) write(file, '1');
  expect(hash()).toBe(before);
});
