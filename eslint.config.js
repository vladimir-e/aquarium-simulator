import eslint from '@eslint/js';
import tseslint from '@typescript-eslint/eslint-plugin';
import tsparser from '@typescript-eslint/parser';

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
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ regex: '/(readings|keeper|presets|cli|ui)/', message: 'The engine imports nothing built on it.' }] },
      ],
    },
  },
  {
    files: ['src/readings/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { regex: '/simulation/(?!index\\.js$)', message: "Import the engine through its public entry, 'simulation/index.js'." },
            { regex: '/(keeper|presets|cli|ui)/', message: 'The readings import the engine and nothing else.' },
          ],
        },
      ],
    },
  },
  {
    files: ['src/keeper/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '/(simulation|readings)/(?!index\\.js$)',
              message: "Import the engine and the readings through their public entries, 'simulation/index.js' and 'readings/index.js'.",
            },
            { regex: '/(presets|cli|ui)/', message: 'The keeper imports the engine and the readings and nothing else.' },
          ],
        },
      ],
    },
  },
  {
    files: ['src/presets/**/*.ts'],
    languageOptions: {
      globals: {
        structuredClone: 'readonly',
      },
    },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '/(simulation|readings|keeper)/(?!index\\.js$)',
              message: "Import the engine, the readings and the keeper through their public entries, each one's 'index.js'.",
            },
            { regex: '/(cli|ui)/', message: 'Presets import the engine, the readings and the keeper and nothing else.' },
          ],
        },
      ],
    },
  },
  {
    files: ['src/lab/**/*.{ts,tsx}'],
    languageOptions: {
      globals: {
        CanvasGradient: 'readonly',
        CanvasRenderingContext2D: 'readonly',
        HTMLCanvasElement: 'readonly',
        IntersectionObserver: 'readonly',
        URL: 'readonly',
        Worker: 'readonly',
        cancelAnimationFrame: 'readonly',
        clearTimeout: 'readonly',
        performance: 'readonly',
        requestAnimationFrame: 'readonly',
        setTimeout: 'readonly',
        structuredClone: 'readonly',
      },
    },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { regex: '/(ui|cli)/', message: 'The lab imports nothing from the old console or the CLI.' },
            {
              regex: '/simulation/|/(readings|keeper|presets)/(?!index\\.js$)',
              message: "Import the engine through its public entries: 'index.js', and the readings', the keeper's and the presets' own.",
            },
          ],
        },
      ],
    },
  },
];
