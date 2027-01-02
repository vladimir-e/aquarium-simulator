import { readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const ENGINE = dirname(fileURLToPath(import.meta.url));
const ORDER = ['base', 'organism', 'tank', 'equipment', 'water', 'microbes', 'flora', 'livestock', 'alerts', 'hour', 'actions'];

const entries = readdirSync(ENGINE, { withFileTypes: true });
const folders = entries.filter((entry) => entry.isDirectory() && entry.name !== 'tests').map((entry) => entry.name);
const rootFiles = entries.filter((entry) => entry.isFile() && !entry.name.endsWith('.test.ts')).map((entry) => entry.name.replace(/\.ts$/, '.js'));

const eslint = new ESLint({ cwd: join(ENGINE, '../..') });

/** Which of these, named from the engine's root, a file in `folder` may not import. */
async function barred(folder: string, targets: readonly string[]): Promise<string[]> {
  const from = join(ENGINE, folder);
  const code = targets.map((target) => `import '${relative(from, join(ENGINE, target))}';`).join('\n');
  const [result] = await eslint.lintText(code, { filePath: join(from, 'probe.ts') });
  const lines = result!.messages.filter((message) => message.ruleId === 'no-restricted-imports').map((message) => message.line);
  return targets.filter((_, i) => lines.includes(i + 1));
}

describe("the engine's folders", () => {
  it('are the ones in the order', () => {
    expect([...folders].sort()).toEqual([...ORDER].sort());
  });

  it.each(ORDER)('%s imports only what stands under it', async (folder) => {
    const others = ORDER.filter((each) => each !== folder).map((each) => `${each}/probe.js`);
    const above = ORDER.slice(ORDER.indexOf(folder) + 1).map((each) => `${each}/probe.js`);
    expect(await barred(folder, others)).toEqual(above);
  });

  it.each(ORDER)("%s imports neither the engine's root nor its test helpers", async (folder) => {
    const targets = [...rootFiles, 'tests/fish.js'];
    expect(await barred(folder, targets)).toEqual(targets);
  });
});
