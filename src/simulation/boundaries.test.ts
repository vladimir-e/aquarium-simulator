import { readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const ENGINE = dirname(fileURLToPath(import.meta.url));
const ORDER = ['base', 'organism', 'tank', 'equipment', 'water', 'microbes', 'flora', 'livestock', 'alerts', 'hour', 'actions'];

const layerOf = (path: string): string => path.split('/')[0]!;

const entries = readdirSync(ENGINE, { withFileTypes: true, recursive: true }).map((entry) => ({
  path: relative(ENGINE, join(entry.parentPath, entry.name)),
  isFolder: entry.isDirectory(),
}));
const shipped = entries.filter(({ path }) => layerOf(path) !== 'tests' && !path.endsWith('.test.ts'));
const folders = shipped.filter(({ isFolder }) => isFolder).map(({ path }) => path);
const files = shipped.filter(({ isFolder }) => !isFolder).map(({ path }) => path);
const rootFiles = files.filter((file) => !file.includes('/'));

const eslint = new ESLint({ cwd: join(ENGINE, '../..') });

/** Every way to bring in each of these, named from the engine's root, to a file in `folder`. */
const bringing = (folder: string, targets: readonly string[]): string[] =>
  targets
    .map((target) => relative(join(ENGINE, folder), join(ENGINE, target)))
    .flatMap((path) => [`import '${path}';`, `import type { It } from '${path}';`, `export * from '${path}';`]);

/** Which of these lines a file in `folder` may not hold. */
async function barred(folder: string, lines: readonly string[]): Promise<string[]> {
  const [result] = await eslint.lintText(lines.join('\n'), { filePath: join(ENGINE, folder, 'probe.ts') });
  const at = result!.messages.filter((message) => message.ruleId === 'no-restricted-imports').map((message) => message.line);
  return lines.filter((_, i) => at.includes(i + 1));
}

const importRule = async (file: string): Promise<unknown> =>
  ((await eslint.calculateConfigForFile(join(ENGINE, file))) as { rules: Record<string, unknown> }).rules['no-restricted-imports'];

describe("the engine's folders", () => {
  it('are the ones in the order', () => {
    expect(folders.filter((folder) => !folder.includes('/')).sort()).toEqual([...ORDER].sort());
  });

  it.each(folders)('%s imports only what stands under it', async (folder) => {
    const within = (layers: readonly string[]): string[] =>
      bringing(folder, layers.flatMap((layer) => [`${layer}/probe.js`, `${layer}/deep/probe.js`]));
    const others = ORDER.filter((layer) => layer !== layerOf(folder));
    const above = ORDER.slice(ORDER.indexOf(layerOf(folder)) + 1);
    expect(await barred(folder, within(others))).toEqual(within(above));
  });

  it.each(folders)("%s imports neither the engine's root nor its test helpers", async (folder) => {
    const lines = [
      ...bringing(folder, [...rootFiles.map((file) => file.replace(/\.ts$/, '.js')), 'tests/fish.js']),
      "import '.././index.js';",
      "import 'aquarium-simulator';",
    ];
    expect(await barred(folder, lines)).toEqual(lines);
  });

  it('buy no exemption with a comment', async () => {
    const line = "import '../actions/probe.js'; // eslint-disable-line";
    expect(await barred('base', ['/* eslint-disable */', line])).toEqual([line]);
  });

  it('hold every file in them to one rule, and the root its files to another', async () => {
    for (const file of files) {
      const probe = file.includes('/') ? `${layerOf(file)}/probe.ts` : 'probe.ts';
      expect(await importRule(file), file).toEqual(await importRule(probe));
    }
  });
});
