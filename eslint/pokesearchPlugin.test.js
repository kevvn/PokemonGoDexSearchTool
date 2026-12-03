import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'vitest';
import { RuleTester } from 'eslint';
import pokesearchPlugin from './pokesearchPlugin.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const ruleTester = new RuleTester({
  languageOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
    parserOptions: {
      ecmaFeatures: { jsx: true },
    },
  },
});

describe('eslint/pokesearchPlugin custom review guardrails', () => {
  test('pokesearch/no-use-effect blocks imports, member access, destructuring, and calls', () => {
    ruleTester.run('no-use-effect', pokesearchPlugin.rules['no-use-effect'], {
      valid: [
        "import { useMemo, useSyncExternalStore } from 'react';",
        'const ref = (node) => () => cleanup(node);',
      ],
      invalid: [
        {
          code: "import { useEffect } from 'react';",
          errors: [{ message: /useEffect and useLayoutEffect are forbidden/ }],
        },
        {
          code: "import { useLayoutEffect } from 'react';",
          errors: [{ message: /useEffect and useLayoutEffect are forbidden/ }],
        },
        {
          code: "import React from 'react'; React.useEffect(() => {}, []);",
          errors: [{ message: /useEffect and useLayoutEffect are forbidden/ }],
        },
        {
          code: 'const { useLayoutEffect } = React;',
          errors: [{ message: /useEffect and useLayoutEffect are forbidden/ }],
        },
        {
          code: "React['useEffect'](() => {}, []);",
          errors: [{ message: /useEffect and useLayoutEffect are forbidden/ }],
        },
        {
          code: "const { 'useEffect': fx } = React;",
          errors: [{ message: /useEffect and useLayoutEffect are forbidden/ }],
        },
        {
          code: "const { ['useLayoutEffect']: fx } = React;",
          errors: [{ message: /useEffect and useLayoutEffect are forbidden/ }],
        },
      ],
    });
  });

  test('pokesearch/enforce-mvc-boundaries enforces strict 5-layer acyclic imports', () => {
    ruleTester.run('enforce-mvc-boundaries', pokesearchPlugin.rules['enforce-mvc-boundaries'], {
      valid: [
        {
          filename: path.join(ROOT_DIR, 'src/models/exampleModel.js'),
          code: "import { REGIONS_CONFIG } from '../data/speciesConstants';",
        },
        {
          filename: path.join(ROOT_DIR, 'src/views/exampleView.jsx'),
          code: "import { useWorkspaceController } from '../controllers/useWorkspaceController';",
        },
      ],
      invalid: [
        {
          filename: path.join(ROOT_DIR, 'src/models/badModel.js'),
          code: "import { useState } from 'react';",
          errors: [{ message: /MVC boundary violation: layer "models" cannot import package "react"/ }],
        },
        {
          filename: path.join(ROOT_DIR, 'src/views/badView.jsx'),
          code: "import { writeClipboardText } from '../services/copyService';",
          errors: [{ message: /MVC boundary violation: layer "views" cannot import from layer "services"/ }],
        },
        {
          filename: path.join(ROOT_DIR, 'src/views/badDynamicView.jsx'),
          code: 'const svc = import(`../services/copyService`);',
          errors: [{ message: /MVC boundary violation: layer "views" cannot import from layer "services"/ }],
        },
        {
          filename: path.join(ROOT_DIR, 'src/controllers/badController.js'),
          code: "import AppHeader from '../views/layout/AppHeader';",
          errors: [{ message: /MVC boundary violation: layer "controllers" cannot import from layer "views"/ }],
        },
        {
          filename: path.join(ROOT_DIR, 'src/data/badData.js'),
          code: "import { search } from '../models/searchEngine';",
          errors: [{ message: /MVC boundary violation: layer "data" cannot import from layer "models"/ }],
        },
      ],
    });
  });

  test('pokesearch/no-ios-input-zoom requires >=16px mobile base font on text inputs/selects/textareas', () => {
    ruleTester.run('no-ios-input-zoom', pokesearchPlugin.rules['no-ios-input-zoom'], {
      valid: [
        '<input type="text" className="text-base sm:text-xs" />',
        '<select className="text-base sm:text-sm" />',
        '<textarea className="text-[16px] sm:text-xs" />',
        '<input type="checkbox" className="text-xs" />',
      ],
      invalid: [
        {
          code: '<input type="text" className="text-sm font-bold" />',
          errors: [{ message: /triggers iOS Safari auto-zoom/ }],
        },
        {
          code: '<select className="text-xs px-2" />',
          errors: [{ message: /triggers iOS Safari auto-zoom/ }],
        },
        {
          code: '<textarea className="text-[14px]" />',
          errors: [{ message: /triggers iOS Safari auto-zoom/ }],
        },
      ],
    });
  });

  test('pokesearch/no-outline-none-without-focus-ring preserves keyboard focus indicators', () => {
    ruleTester.run(
      'no-outline-none-without-focus-ring',
      pokesearchPlugin.rules['no-outline-none-without-focus-ring'],
      {
        valid: [
          '<input className="focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0d7da8]" />',
          '<button type="button" className="px-3 py-1" />',
        ],
        invalid: [
          {
            code: '<input className="w-full focus:outline-none" />',
            errors: [{ message: /Preserve WCAG 2\.4\.7 keyboard focus visibility/ }],
          },
          {
            code: '<button type="button" className="outline-none bg-white" />',
            errors: [{ message: /Preserve WCAG 2\.4\.7 keyboard focus visibility/ }],
          },
        ],
      }
    );
  });

  test('pokesearch/wcag-color-contrast catches low-contrast solid, hover, gradient, and banned colors', () => {
    ruleTester.run('wcag-color-contrast', pokesearchPlugin.rules['wcag-color-contrast'], {
      valid: [
        '<span className="bg-[#1d7a4d] text-white">Good</span>',
        '<button type="button" className="bg-amber-50 hover:bg-amber-700 text-amber-900 hover:text-white">Good</button>',
        '<button type="button" className="bg-gradient-to-b from-[#0d7da8] to-[#096083] text-white">Good</button>',
      ],
      invalid: [
        {
          code: '<span className="bg-[#2b9e66] text-white">Bad</span>',
          errors: [
            { message: /Banned low-contrast color #2b9e66/ },
            { message: /WCAG AA contrast violation/ },
          ],
        },
        {
          code: '<button type="button" className="bg-amber-50 hover:bg-amber-500 text-amber-900 hover:text-white">Bad</button>',
          errors: [{ message: /WCAG AA contrast violation.*hover:bg-amber-500/ }],
        },
        {
          code: '<button type="button" className="bg-gradient-to-b from-[#1189b8] to-[#0b749e] text-white">Bad</button>',
          errors: [{ message: /WCAG AA contrast violation.*from-\[#1189b8\]/ }],
        },
        {
          code: '<span className="bg-rose-50 text-rose-600">Bad</span>',
          errors: [{ message: /WCAG AA contrast violation.*bg-rose-50/ }],
        },
      ],
    });
  });

  test('pokesearch/no-offline-breaking-cdn blocks external runtime CDNs and non-CORS image hosts', () => {
    ruleTester.run('no-offline-breaking-cdn', pokesearchPlugin.rules['no-offline-breaking-cdn'], {
      valid: [
        "import QRCode from 'qrcode';",
        "const sprite = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/25.png';",
      ],
      invalid: [
        {
          code: "const url = 'https://esm.sh/qrcode@1.5.4';",
          errors: [{ message: /Offline PWA violation/ }],
        },
        {
          code: "const img = 'https://cdn.leekduck.com/assets/img/banner.jpg';",
          errors: [{ message: /Offline PWA violation/ }],
        },
      ],
    });
  });

  test('pokesearch/require-cors-anonymous-img enforces crossOrigin="anonymous" on external/dynamic images', () => {
    ruleTester.run(
      'require-cors-anonymous-img',
      pokesearchPlugin.rules['require-cors-anonymous-img'],
      {
        valid: [
          '<img src={spriteUrl} crossOrigin="anonymous" alt="Pikachu" />',
          '<img src={resolvedSrc} crossOrigin={resolvedSrc.startsWith("data:") ? undefined : "anonymous"} alt="" />',
          '<img src={resolvedSrc} crossOrigin={!resolvedSrc.startsWith("data:") ? "anonymous" : undefined} alt="" />',
          '<img src={qrState.dataUrl} alt="QR" />',
          '<img src="/pwa-192x192.png" alt="Icon" />',
        ],
        invalid: [
          {
            code: '<img src={spriteUrl} alt="Pikachu" />',
            errors: [{ message: /must specify crossOrigin="anonymous"/ }],
          },
          {
            code: '<img src="https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/25.png" alt="Pikachu" />',
            errors: [{ message: /must specify crossOrigin="anonymous"/ }],
          },
          {
            code: '<img src={resolvedSrc} crossOrigin={resolvedSrc.startsWith("data:") ? "anonymous" : undefined} alt="" />',
            errors: [{ message: /must specify crossOrigin="anonymous"/ }],
          },
          {
            code: '<img src="//cdn.example.com/sprite.png" alt="Pikachu" />',
            errors: [{ message: /must specify crossOrigin="anonymous"/ }],
          },
        ],
      }
    );
  });

  test('pokesearch/ui-integrity-and-no-dark-patterns blocks nested controls, unlabeled buttons, and clipboard lockouts', () => {
    ruleTester.run(
      'ui-integrity-and-no-dark-patterns',
      pokesearchPlugin.rules['ui-integrity-and-no-dark-patterns'],
      {
        valid: [
          '<button type="button" aria-label="Delete item"><svg /></button>',
          '<CopyActionButton text="shiny" ariaLabel="Copy shiny" idleContent="Copy" />',
          '<CopyActionButton text="shiny" idleContent={<span>Copy</span>} />',
        ],
        invalid: [
          {
            code: '<button type="button">Outer <button type="button">Inner</button></button>',
            errors: [{ message: /Nested interactive element <button> inside <button>/ }],
          },
          {
            code: '<button type="button"><svg /></button>',
            errors: [{ message: /Icon-only or symbol-only <button> must provide a real accessible name/ }],
          },
          {
            code: '<button type="button" aria-label=""><svg /></button>',
            errors: [{ message: /Icon-only or symbol-only <button> must provide a real accessible name/ }],
          },
          {
            code: '<CopyActionButton text="shiny" idleContent={<span aria-hidden="true">📋</span>} />',
            errors: [{ message: /<CopyActionButton> must expose an accessible name/ }],
          },
          {
            code: '<CopyActionButton text="shiny" ariaLabel="" idleContent={<span aria-hidden="true">📋</span>} />',
            errors: [{ message: /<CopyActionButton> must expose an accessible name/ }],
          },
          {
            code: '<input onPaste={(e) => e.preventDefault()} />',
            errors: [{ message: /Anti-dark-pattern violation/ }],
          },
          {
            code: 'const viewport = "width=device-width, initial-scale=1, user-scalable=no";',
            errors: [{ message: /never lock mobile pinch-to-zoom/ }],
          },
        ],
      }
    );
  });

  test('pokesearch/no-hardcoded-dex-or-year-ceilings enforces dynamic scaling', () => {
    ruleTester.run(
      'no-hardcoded-dex-or-year-ceilings',
      pokesearchPlugin.rules['no-hardcoded-dex-or-year-ceilings'],
      {
        valid: [
          {
            filename: path.join(ROOT_DIR, 'src/data/speciesConstants.js'),
            code: 'export const MAX = 1025;',
          },
          {
            filename: path.join(ROOT_DIR, 'src/models/example.js'),
            code: 'const years = getAvailableYears(events);',
          },
        ],
        invalid: [
          {
            filename: path.join(ROOT_DIR, 'src/models/bad.js'),
            code: 'const maxDex = 1025;',
            errors: [{ message: /Do not hardcode the 1025 Pokédex ceiling/ }],
          },
          {
            filename: path.join(ROOT_DIR, 'src/models/badRange.js'),
            code: "const allRange = '1-1025';",
            errors: [{ message: /Do not hardcode the 1025 Pokédex ceiling/ }],
          },
          {
            filename: path.join(ROOT_DIR, 'src/views/bad.jsx'),
            code: 'const YEARS = [2026, 2025, 2024, 2023];',
            errors: [{ message: /Do not hardcode year arrays/ }],
          },
          {
            filename: path.join(ROOT_DIR, 'src/views/badStrYears.jsx'),
            code: "const YEARS = ['2026', '2025', '2024'];",
            errors: [{ message: /Do not hardcode year arrays/ }],
          },
        ],
      }
    );
  });

  test('pokesearch/no-workaround-comments forbids workaround, changelog, and ESLint-rule-restatement comments', () => {
    ruleTester.run('no-workaround-comments', pokesearchPlugin.rules['no-workaround-comments'], {
      valid: [
        '// Precompute action strings once per filter change.',
        '/* Frosted Sky-Glass Bottom Dock */',
        '// One-off raid day events use single-day age windows.',
      ],
      invalid: [
        {
          code: '// HACK: temporary patch for broken state\nconst x = 1;',
          errors: [{ message: /Do not leave workaround\/hack\/one-off justification comments/ }],
        },
        {
          code: '// ONE-OFF FIX for broken state\nconst x = 1;',
          errors: [{ message: /Do not leave workaround\/hack\/one-off justification comments/ }],
        },
        {
          code: '// Zero-useEffect ref callback\nconst ref = () => {};',
          errors: [{ message: /Zero-useEffect is enforced mechanically by ESLint/ }],
        },
        {
          code: '/** Replaces the old brittle denylist */\nexport const count = 1;',
          errors: [{ message: /Avoid historical changelog comments/ }],
        },
        {
          code: '// text-base to prevent iOS Safari zoom\nconst cls = "text-base";',
          errors: [{ message: /enforced mechanically by ESLint/ }],
        },
      ],
    });
  });
});
