import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { shelved } from './shelf.js';

let shelf: string;
beforeEach(() => void (shelf = mkdtempSync(join(tmpdir(), 'lab-shelf-'))));
afterEach(() => rmSync(shelf, { recursive: true }));

it('never keeps tanks under the stamp of sources that changed while they grew', async () => {
  let source = 'old';
  const read: string[] = [];
  const folder = await shelved(shelf, () => source, (into) => {
    if (read.length === 0) source = 'new';
    read.push(source);
    writeFileSync(join(into, 'tank.json'), read.length === 1 ? 'half old, half new' : source);
    return Promise.resolve();
  });
  expect(read).toHaveLength(2);
  expect(folder).toBe(join(shelf, 'new'));
  expect(readFileSync(join(folder, 'tank.json'), 'utf8')).toBe('new');
  expect(readdirSync(shelf)).toEqual(['new']);
});

it('leaves nothing behind that a stopped growing could be taken for whole by, and grows a stamp once', async () => {
  await expect(shelved(shelf, () => 'a', () => Promise.reject(new Error('stopped')))).rejects.toThrow('stopped');
  expect(readdirSync(shelf)).not.toContain('a');
  let grown = 0;
  const grow = (): Promise<void> => Promise.resolve(void grown++);
  await shelved(shelf, () => 'a', grow);
  await shelved(shelf, () => 'a', grow);
  expect(grown).toBe(1);
});

it('takes the tanks another run put there first', async () => {
  const slow = shelved(shelf, () => 'a', async (into) => {
    writeFileSync(join(into, 'tank.json'), 'slow');
    await new Promise((done) => setTimeout(done, 20));
    rmSync(join(shelf, 'a'), { recursive: true, force: true });
    writeFileSync(join(into, 'tank.json'), 'slow');
  });
  await slow;
  expect(readdirSync(shelf)).toEqual(['a']);
});
