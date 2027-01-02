import eslint from '@eslint/js';
import tseslint from '@typescript-eslint/eslint-plugin';
import tsparser from '@typescript-eslint/parser';

const NOTHING_AT_RUN_TIME = [
  { selector: 'ImportExpression', message: 'Import it at the top of the file, where the module boundaries are checked.' },
  { selector: 'TSImportType', message: 'Import the type at the top of the file, where the module boundaries are checked.' },
];

const SETTINGS = '/^(equipment|environment|logLimit)$/';
const ONE_DOOR = 'A tank changes through `tick` and `applyAction` alone.';

/** `tank.logs`, and `tank['logs']`, for the members `names` matches. */
const member = (names) => `:matches([computed=false][property.name=${names}], [property.value=${names}])`;

/** The same as a key of an object. */
const key = (names) => `:matches([key.name=${names}], [key.value=${names}])`;

const ASSIGN = "CallExpression[callee.object.name='Object'][callee.property.name='assign']";

/** That member, or one reached through it, where `place` takes it. */
const within = (place, names) => [`${place}${member(names)}`, `${place} MemberExpression${member(names)}`];

/** Those members written in place. */
const writing = (names) => [
  ...within('AssignmentExpression > MemberExpression.left', names),
  ...within('UpdateExpression > MemberExpression.argument', names),
  ...within("UnaryExpression[operator='delete'] > MemberExpression.argument", names),
  ...within(`${ASSIGN} > MemberExpression.arguments:first-child`, names),
];

/** How a host would write a tank's devices, room, tap or log limit itself: a copy of the state with others in it, a copy of its own, a write in place, or immer. */
const WRITING_A_TANK = [
  `ObjectExpression:has(> SpreadElement) > Property${key(SETTINGS)}`,
  `SpreadElement > MemberExpression${member(SETTINGS)}`,
  ...writing(SETTINGS),
  "ImportDeclaration[source.value='immer']",
].map((selector) => ({ selector, message: ONE_DOOR }));

const LOGS = '/^logs$/';

/** How a step would write the tank's log itself: in place, or in a copy of a `state` or a `draft`. What it hands back carries `logs` too, so another copy may. */
const WRITING_THE_LOG = [
  ...writing(LOGS),
  ...within('CallExpression > MemberExpression.callee[property.name=/^(push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin)$/] > MemberExpression.object', LOGS),
  `${ASSIGN} > ObjectExpression > Property${key(LOGS)}`,
  `ObjectExpression:has(> SpreadElement[argument.name=/^(state|draft)$/]) > Property${key(LOGS)}`,
].map((selector) => ({ selector, message: 'Hand lines back as `logs`: `closeLog` alone puts them on the tank.' }));

/** What a module may not import, a directory by its bare name included. Nothing is imported at run time, where these patterns cannot see it. */
const boundary = (...patterns) => ({
  'no-restricted-imports': ['error', { patterns }],
  'no-restricted-syntax': ['error', ...NOTHING_AT_RUN_TIME],
});

const labBoundary = (...patterns) =>
  boundary(
    { regex: '/cli(/|$)', message: 'The lab imports nothing from the CLI.' },
    {
      regex: '/simulation(/|$)|/(readings|keeper|presets)(?!/index\\.js$)(/|$)',
      message: "Import the engine through its public entries: 'index.js', and the readings', the keeper's and the presets' own.",
    },
    ...patterns
  );

/** The CLI is a host like the lab. `readable` names what a tool may reach past the engine's entry. */
const cliBoundary = (...readable) =>
  boundary(
    { regex: '/lab(/|$)', message: 'The CLI imports nothing from the lab.' },
    {
      regex: `/simulation(?!/(${['index\\.js$', ...readable].join('|')}))(/|$)|/(readings|keeper)(?!/index\\.js$)(/|$)`,
      message: "Import the engine through its public entries: 'index.js', and the readings', the keeper's and the presets' own.",
    },
    {
      regex: '/presets(?!/(index|authoring)\\.js$|(?<=^\\.\\.?/presets)/(cache|command|drift)\\.js$)(/|$)',
      message: "Import the presets through 'presets/index.js' or 'presets/authoring.js'.",
    }
  );

const engineBoundary = (...patterns) =>
  boundary(
    { regex: '/(readings|keeper|presets|cli|lab)(/|$)', message: 'The engine imports nothing built on it.' },
    { regex: '^aquarium-simulator(/|$)', message: 'The engine imports nothing by the name it is published under.' },
    ...patterns
  );

const TEST_HELPERS = { regex: '(^|/)tests(/|$)', message: "Only tests import the engine's test helpers." };

/** The engine's folders, each built on the ones before it; the files at its root are built on them all. */
const ENGINE_FOLDERS = ['base', 'organism', 'tank', 'equipment', 'water', 'microbes', 'flora', 'livestock', 'alerts', 'hour', 'actions'];

/** The files at the lab's root its folders are built on; the rest there are built on the folders. */
const LAB_ROOT = ['figures', 'once', 'terms'];

/** The lab's folders, each built on the ones before it. */
const LAB_FOLDERS = ['theme', 'draw', 'run', 'grow', 'scene', 'bands', 'hands', 'lenses', 'tank', 'shelf', 'page', 'plate'];

export default [
  {
    ignores: ['dist/**', 'dist-lab/**', 'node_modules/**', '*.config.js', '*.config.ts'],
  },
  {
    files: ['src/**/*.ts', 'src/**/*.tsx'],
    languageOptions: {
      parser: tsparser,
      parserOptions: {
        ecmaVersion: 2022,
        sourceType: 'module',
        ecmaFeatures: {
          jsx: true,
        },
      },
      globals: {
        console: 'readonly',
      },
    },
    plugins: {
      '@typescript-eslint': tseslint,
    },
    rules: {
      ...eslint.configs.recommended.rules,
      ...tseslint.configs.recommended.rules,
      '@typescript-eslint/explicit-function-return-type': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-console': 'warn',
    },
  },
  {
    files: ['src/cli/**/*.ts'],
    languageOptions: {
      globals: {
        process: 'readonly',
        fetch: 'readonly',
      },
    },
    rules: cliBoundary(),
  },
  {
    // It writes the engine's own species entries, off Add-my-Pet's pages.
    files: ['src/cli/amp/**/*.ts'],
    rules: cliBoundary('livestock/amp\\.js$'),
  },
  {
    // Its tests build tanks with the engine's own test helpers, and check the entries `amp` writes.
    files: ['src/cli/**/*.test.ts'],
    rules: cliBoundary('tests/', 'livestock/amp\\.js$'),
  },
  {
    files: ['src/simulation/**/*.ts'],
    rules: engineBoundary(),
  },
  {
    files: ['src/simulation/**/*.ts'],
    ignores: ['**/*.test.ts', 'src/simulation/tests/**'],
    linterOptions: { noInlineConfig: true },
  },
  {
    files: ['src/simulation/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: engineBoundary(TEST_HELPERS),
  },
  ...ENGINE_FOLDERS.map((folder, i) => ({
    files: [`src/simulation/${folder}/**/*.ts`],
    ignores: ['**/*.test.ts'],
    rules: engineBoundary(
      TEST_HELPERS,
      {
        regex: '(^|/)(\\.\\.|simulation)(/\\.?)*(/(index|create-simulation)(\\.js)?)?$',
        message: "The engine's folders import nothing of its root, nor an index above them.",
      },
      ...(i < ENGINE_FOLDERS.length - 1
        ? [{ regex: `(^|/)(${ENGINE_FOLDERS.slice(i + 1).join('|')})(/|$)`, message: `src/simulation/${folder} imports only the folders under it: ${ENGINE_FOLDERS.join(', ')}, lowest first.` }]
        : [])
    ),
  })),
  {
    files: ['src/simulation/**/*.ts'],
    ignores: ['**/*.test.ts', 'src/simulation/tank/tank-log.ts'],
    rules: { 'no-restricted-syntax': ['error', ...NOTHING_AT_RUN_TIME, ...WRITING_THE_LOG] },
  },
  {
    files: ['src/readings/**/*.ts'],
    rules: boundary(
      { regex: '/simulation(?!/index\\.js$)(/|$)', message: "Import the engine through its public entry, 'simulation/index.js'." },
      { regex: '/(keeper|presets|cli|lab)(/|$)', message: 'The readings import the engine and nothing else.' }
    ),
  },
  {
    files: ['src/keeper/**/*.ts'],
    rules: boundary(
      {
        regex: '/(simulation|readings)(?!/index\\.js$)(/|$)',
        message: "Import the engine and the readings through their public entries, 'simulation/index.js' and 'readings/index.js'.",
      },
      { regex: '/(presets|cli|lab)(/|$)', message: 'The keeper imports the engine and the readings and nothing else.' }
    ),
  },
  {
    files: ['src/presets/**/*.ts'],
    languageOptions: {
      globals: {
        structuredClone: 'readonly',
      },
    },
    rules: boundary(
      {
        regex: '/(simulation|readings|keeper)(?!/index\\.js$)(/|$)',
        message: "Import the engine, the readings and the keeper through their public entries, each one's 'index.js'.",
      },
      { regex: '/(cli|lab)(/|$)', message: 'Presets import the engine, the readings and the keeper and nothing else.' }
    ),
  },
  {
    files: ['src/lab/**/*.{ts,tsx}'],
    languageOptions: {
      globals: {
        AbortController: 'readonly',
        CanvasGradient: 'readonly',
        CanvasRenderingContext2D: 'readonly',
        Event: 'readonly',
        EventTarget: 'readonly',
        HTMLCanvasElement: 'readonly',
        HTMLDivElement: 'readonly',
        HTMLElement: 'readonly',
        IntersectionObserver: 'readonly',
        KeyboardEvent: 'readonly',
        SVGElement: 'readonly',
        URL: 'readonly',
        Worker: 'readonly',
        cancelAnimationFrame: 'readonly',
        clearTimeout: 'readonly',
        document: 'readonly',
        indexedDB: 'readonly',
        performance: 'readonly',
        requestAnimationFrame: 'readonly',
        setTimeout: 'readonly',
        structuredClone: 'readonly',
        window: 'readonly',
      },
    },
    rules: labBoundary(),
  },
  ...LAB_FOLDERS.map((folder, i) => ({
    files: [`src/lab/${folder}/**/*.{ts,tsx}`],
    ignores: ['src/lab/**/*.test.ts'],
    rules: labBoundary(
      {
        regex: `(^(\\./)*\\.\\.|/lab)/(\\./)*(?!(${LAB_ROOT.join('|')})\\.js$)[^/]+$`,
        message: `Of the files at the lab's root its folders import only ${LAB_ROOT.map((file) => `${file}.js`).join(', ')}.`,
      },
      ...(i < LAB_FOLDERS.length - 1
        ? [{ regex: `(^|/)(${LAB_FOLDERS.slice(i + 1).join('|')})(/|$)`, message: `src/lab/${folder} imports only the folders under it: ${LAB_FOLDERS.join(', ')}, lowest first.` }]
        : [])
    ),
  })),
  {
    files: ['src/{readings,keeper,presets,lab}/**/*.{ts,tsx}'],
    ignores: ['**/*.test.ts'],
    rules: { 'no-restricted-syntax': ['error', ...NOTHING_AT_RUN_TIME, ...WRITING_A_TANK] },
  },
  {
    files: ['src/cli/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: { 'no-restricted-syntax': ['error', ...NOTHING_AT_RUN_TIME, ...WRITING_A_TANK] },
  },
  {
    files: ['src/lab/playwright.config.ts'],
    languageOptions: { globals: { process: 'readonly' } },
  },
];
