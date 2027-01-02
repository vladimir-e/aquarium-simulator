import eslint from '@eslint/js';
import tseslint from '@typescript-eslint/eslint-plugin';
import tsparser from '@typescript-eslint/parser';

const NOTHING_AT_RUN_TIME = [
  { selector: 'ImportExpression', message: 'Import it at the top of the file, where the module boundaries are checked.' },
  { selector: 'TSImportType', message: 'Import the type at the top of the file, where the module boundaries are checked.' },
];

const SETTINGS = '/^(equipment|environment|logLimit)$/';
const ONE_DOOR = 'A tank changes through `tick` and `applyAction` alone.';

/** `tank.equipment`, and `tank['equipment']`. */
const SETTING = `:matches([computed=false][property.name=${SETTINGS}], [property.value=${SETTINGS}])`;

/** That member, or one reached through it, where `place` takes it. */
const within = (place) => [`${place}${SETTING}`, `${place} MemberExpression${SETTING}`];

/** How a host would write a tank's devices, room, tap or log limit itself: a copy of the state with others in it, a copy of its own, a write in place, or immer. */
const WRITING_A_TANK = [
  `ObjectExpression:has(> SpreadElement) > Property:matches([key.name=${SETTINGS}], [key.value=${SETTINGS}])`,
  `SpreadElement > MemberExpression${SETTING}`,
  ...within('AssignmentExpression > MemberExpression.left'),
  ...within('UpdateExpression > MemberExpression.argument'),
  ...within("UnaryExpression[operator='delete'] > MemberExpression.argument"),
  ...within("CallExpression[callee.object.name='Object'][callee.property.name='assign'] > MemberExpression.arguments:first-child"),
  "ImportDeclaration[source.value='immer']",
].map((selector) => ({ selector, message: ONE_DOOR }));

/** How a step would write the tank's log itself. */
const WRITING_THE_LOG = [
  "AssignmentExpression > MemberExpression.left[property.name='logs']",
  "AssignmentExpression > MemberExpression.left > MemberExpression.object[property.name='logs']",
  "CallExpression > MemberExpression.callee[property.name=/^(push|pop|shift|unshift|splice|sort|reverse)$/] > MemberExpression.object[property.name='logs']",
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
    rules: boundary({ regex: '/(readings|keeper|presets|cli|lab)(/|$)', message: 'The engine imports nothing built on it.' }),
  },
  {
    files: ['src/simulation/**/*.ts'],
    ignores: ['**/*.test.ts', 'src/simulation/core/tank-log.ts'],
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
