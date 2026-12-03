import js from '@eslint/js';
import comments from '@eslint-community/eslint-plugin-eslint-comments/configs';
import globals from 'globals';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import { defineConfig, globalIgnores } from 'eslint/config';
import pokesearch from './eslint/pokesearchPlugin.js';

const CRITICAL_NON_DISABLEABLE_RULES = [
  'no-restricted-imports',
  'pokesearch/no-use-effect',
  'pokesearch/enforce-mvc-boundaries',
  'pokesearch/no-ios-input-zoom',
  'pokesearch/no-outline-none-without-focus-ring',
  'pokesearch/wcag-color-contrast',
  'pokesearch/no-offline-breaking-cdn',
  'pokesearch/require-cors-anonymous-img',
  'pokesearch/ui-integrity-and-no-dark-patterns',
  'pokesearch/no-hardcoded-dex-or-year-ceilings',
  'pokesearch/no-workaround-comments',
  'react/button-has-type',
  'react/no-danger',
  'react/jsx-no-target-blank',
  'react/jsx-no-script-url',
  'jsx-a11y/*',
];

export default defineConfig([
  globalIgnores(['dist', 'coverage']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      react.configs.flat.recommended,
      react.configs.flat['jsx-runtime'],
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
      jsxA11y.flatConfigs.strict,
      comments.recommended,
    ],
    plugins: {
      pokesearch,
    },
    settings: {
      react: {
        version: 'detect',
      },
    },
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    rules: {
      // JavaScript safety, security & code hygiene
      'no-unused-vars': [
        'error',
        { varsIgnorePattern: '^[A-Z_]', argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      'no-alert': 'error',
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-script-url': 'error',
      'no-var': 'error',
      'prefer-const': 'error',
      eqeqeq: ['error', 'always', { null: 'ignore' }],

      // ESLint comment hygiene: prevent disabling critical architecture, a11y, mobile & PWA rules
      '@eslint-community/eslint-comments/no-unlimited-disable': 'error',
      '@eslint-community/eslint-comments/no-unused-disable': 'error',
      '@eslint-community/eslint-comments/require-description': ['error', { ignore: [] }],
      '@eslint-community/eslint-comments/no-restricted-disable': [
        'error',
        ...CRITICAL_NON_DISABLEABLE_RULES,
      ],

      // React PWA, semantic buttons & security best practices
      'react/prop-types': 'off',
      'react/button-has-type': 'error',
      'react/no-danger': 'error',
      'react/no-danger-with-children': 'error',
      'react/jsx-no-target-blank': [
        'error',
        { allowReferrer: false, enforceDynamicLinks: 'always' },
      ],
      'react/jsx-no-script-url': 'error',
      'react/no-unstable-nested-components': ['error', { allowAsProps: true }],
      'react/iframe-missing-sandbox': 'error',
      'react/self-closing-comp': 'error',

      // Accessibility: strict WCAG/WAI-ARIA enforcement for nested/htmlFor labels
      'jsx-a11y/label-has-associated-control': [
        'error',
        {
          assert: 'either',
          depth: 4,
        },
      ],

      // Zero useEffect / useLayoutEffect
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react',
              importNames: ['useEffect', 'useLayoutEffect'],
              message:
                'This codebase enforces zero useEffect/useLayoutEffect. Use useSyncExternalStore for external state, React 19 ref cleanup callbacks for DOM observers/dialogs, or synchronous event handlers.',
            },
          ],
        },
      ],
    },
  },
  // Production src/ architectural, mobile PWA, contrast, ethical UI & comment standards
  {
    files: ['src/**/*.{js,jsx}'],
    ignores: ['**/*.test.{js,jsx}'],
    rules: {
      'pokesearch/no-use-effect': 'error',
      'pokesearch/enforce-mvc-boundaries': 'error',
      'pokesearch/no-ios-input-zoom': 'error',
      'pokesearch/no-outline-none-without-focus-ring': 'error',
      'pokesearch/wcag-color-contrast': 'error',
      'pokesearch/no-offline-breaking-cdn': 'error',
      'pokesearch/require-cors-anonymous-img': 'error',
      'pokesearch/ui-integrity-and-no-dark-patterns': 'error',
      'pokesearch/no-hardcoded-dex-or-year-ceilings': 'error',
      'pokesearch/no-workaround-comments': 'error',
    },
  },
  // Node.js scripts, build configs, ESLint plugin & test suites
  {
    files: [
      'scripts/**/*.{js,jsx}',
      'eslint/**/*.{js,jsx}',
      'tests/**/*.{js,jsx}',
      '**/*.test.{js,jsx}',
      '*.config.js',
    ],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    rules: {
      'react-refresh/only-export-components': 'off',
    },
  },
  // Test suites intentionally construct adversarial javascript: URL fixtures to test sanitizers
  {
    files: ['**/*.test.{js,jsx}', 'tests/**/*.{js,jsx}'],
    rules: {
      'no-script-url': 'off',
    },
  },
]);
