import eslint from '@eslint/js';
import tseslint from '@typescript-eslint/eslint-plugin';
import tsparser from '@typescript-eslint/parser';

/** What a module may not import, a directory by its bare name included. Nothing is imported at run time, where these patterns cannot see it. */
const boundary = (...patterns) => ({
  'no-restricted-imports': ['error', { patterns }],
  'no-restricted-syntax': [
    'error',
    { selector: 'ImportExpression', message: 'Import it at the top of the file, where the module boundaries are checked.' },
    { selector: 'TSImportType', message: 'Import the type at the top of the file, where the module boundaries are checked.' },
  ],
});

const labBoundary = (...patterns) =>
  boundary(
    { regex: '/ui(/|$)|/cli(?!/scenarios/readings\\.js$)(/|$)', message: "The lab imports nothing from the old console, and of the CLI only its readings' bands." },
    {
      regex: '/simulation(/|$)|/(readings|keeper|presets)(?!/index\\.js$)(/|$)',
      message: "Import the engine through its public entries: 'index.js', and the readings', the keeper's and the presets' own.",
    },
    ...patterns
  );

/** The files at the lab's root its folders are built on; the rest there are built on the folders. */
const LAB_ROOT = ['figures', 'once', 'terms'];

/** The lab's folders, each built on the ones before it. */
const LAB_FOLDERS = ['theme', 'draw', 'run', 'grow', 'scene', 'bands', 'hands', 'lenses', 'tank', 'shelf', 'page', 'plate'];

export default [
  {
    ignores: ['dist/**', 'dist-ui/**', 'dist-lab/**', 'node_modules/**', '*.config.js', '*.config.ts'],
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
        window: 'readonly',
        document: 'readonly',
        HTMLElement: 'readonly',
        HTMLButtonElement: 'readonly',
        HTMLSelectElement: 'readonly',
        HTMLDivElement: 'readonly',
        SVGElement: 'readonly',
        DOMRect: 'readonly',
        KeyboardEvent: 'readonly',
        PointerEvent: 'readonly',
        clearInterval: 'readonly',
        console: 'readonly',
        React: 'readonly',
        ResizeObserver: 'readonly',
        global: 'readonly',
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
  },
  {
    files: ['src/simulation/**/*.ts'],
    rules: boundary({ regex: '/(readings|keeper|presets|cli|ui|lab)(/|$)', message: 'The engine imports nothing built on it.' }),
  },
  {
    files: ['src/readings/**/*.ts'],
    rules: boundary(
      { regex: '/simulation(?!/index\\.js$)(/|$)', message: "Import the engine through its public entry, 'simulation/index.js'." },
      { regex: '/(keeper|presets|cli|ui|lab)(/|$)', message: 'The readings import the engine and nothing else.' }
    ),
  },
  {
    files: ['src/keeper/**/*.ts'],
    rules: boundary(
      {
        regex: '/(simulation|readings)(?!/index\\.js$)(/|$)',
        message: "Import the engine and the readings through their public entries, 'simulation/index.js' and 'readings/index.js'.",
      },
      { regex: '/(presets|cli|ui|lab)(/|$)', message: 'The keeper imports the engine and the readings and nothing else.' }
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
      { regex: '/(cli|ui|lab)(/|$)', message: 'Presets import the engine, the readings and the keeper and nothing else.' }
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
        IntersectionObserver: 'readonly',
        URL: 'readonly',
        Worker: 'readonly',
        cancelAnimationFrame: 'readonly',
        clearTimeout: 'readonly',
        indexedDB: 'readonly',
        performance: 'readonly',
        requestAnimationFrame: 'readonly',
        setTimeout: 'readonly',
        structuredClone: 'readonly',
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
        message: `Of the files at the lab's root its folders import only ${LAB_ROOT.map((file) => `${file}.js`).join(' and ')}.`,
      },
      ...(i < LAB_FOLDERS.length - 1
        ? [{ regex: `(^|/)(${LAB_FOLDERS.slice(i + 1).join('|')})(/|$)`, message: `src/lab/${folder} imports only the folders under it: ${LAB_FOLDERS.join(', ')}, lowest first.` }]
        : [])
    ),
  })),
  {
    files: ['src/lab/playwright.config.ts'],
    languageOptions: { globals: { process: 'readonly' } },
  },
];
