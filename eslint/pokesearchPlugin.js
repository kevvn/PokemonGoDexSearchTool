import path from 'node:path';

const TAILWIND_COLORS = {
  white: '#ffffff',
  black: '#000000',
  slate: {
    50: '#f8fafc', 100: '#f1f5f9', 200: '#e2e8f0', 300: '#cbd5e1', 400: '#94a3b8',
    500: '#64748b', 600: '#475569', 700: '#334155', 800: '#1e293b', 900: '#0f172a', 950: '#020617',
  },
  gray: {
    50: '#f9fafb', 100: '#f3f4f6', 200: '#e5e7eb', 300: '#d1d5db', 400: '#9ca3af',
    500: '#6b7280', 600: '#4b5563', 700: '#374151', 800: '#1f2937', 900: '#111827', 950: '#030712',
  },
  zinc: {
    50: '#fafafa', 100: '#f4f4f5', 200: '#e4e4e7', 300: '#d4d4d8', 400: '#a1a1aa',
    500: '#71717a', 600: '#52525b', 700: '#3f3f46', 800: '#27272a', 900: '#18181b', 950: '#09090b',
  },
  red: {
    50: '#fef2f2', 100: '#fee2e2', 200: '#fecaca', 300: '#fca5a5', 400: '#f87171',
    500: '#ef4444', 600: '#dc2626', 700: '#b91c1c', 800: '#991b1b', 900: '#7f1d1d', 950: '#450a0a',
  },
  orange: {
    50: '#fff7ed', 100: '#ffedd5', 200: '#fed7aa', 300: '#fdba74', 400: '#fb923c',
    500: '#f97316', 600: '#ea580c', 700: '#c2410c', 800: '#9a3412', 900: '#7c2d12', 950: '#431407',
  },
  amber: {
    50: '#fffbeb', 100: '#fef3c7', 200: '#fde68a', 300: '#fcd34d', 400: '#fbbf24',
    500: '#f59e0b', 600: '#d97706', 700: '#b45309', 800: '#92400e', 900: '#78350f', 950: '#451a03',
  },
  yellow: {
    50: '#fefce8', 100: '#fef9c3', 200: '#fef08a', 300: '#fde047', 400: '#facc15',
    500: '#eab308', 600: '#ca8a04', 700: '#a16207', 800: '#854d0e', 900: '#713f12', 950: '#422006',
  },
  lime: {
    50: '#f7fee7', 100: '#ecfccb', 200: '#d9f99d', 300: '#bef264', 400: '#a3e635',
    500: '#84cc16', 600: '#65a30d', 700: '#4d7c0f', 800: '#3f6212', 900: '#365314', 950: '#1a2e05',
  },
  green: {
    50: '#f0fdf4', 100: '#dcfce7', 200: '#bbf7d0', 300: '#86efac', 400: '#4ade80',
    500: '#22c55e', 600: '#16a34a', 700: '#15803d', 800: '#166534', 900: '#14532d', 950: '#052e16',
  },
  emerald: {
    50: '#ecfdf5', 100: '#d1fae5', 200: '#a7f3d0', 300: '#6ee7b7', 400: '#34d399',
    500: '#10b981', 600: '#059669', 700: '#047857', 800: '#065f46', 900: '#064e3b', 950: '#022c22',
  },
  teal: {
    50: '#f0fdfa', 100: '#ccfbf1', 200: '#99f6e4', 300: '#5eead4', 400: '#2dd4bf',
    500: '#14b8a6', 600: '#0d9488', 700: '#0f766e', 800: '#115e59', 900: '#134e4a', 950: '#042f2e',
  },
  cyan: {
    50: '#ecfeff', 100: '#cffafe', 200: '#a5f3fc', 300: '#67e8f9', 400: '#22d3ee',
    500: '#06b6d4', 600: '#0891b2', 700: '#0e7490', 800: '#155e75', 900: '#164e63', 950: '#083344',
  },
  sky: {
    50: '#f0f9ff', 100: '#e0f2fe', 200: '#bae6fd', 300: '#7dd3fc', 400: '#38bdf8',
    500: '#0ea5e9', 600: '#0284c7', 700: '#0369a1', 800: '#075985', 900: '#0c4a6e', 950: '#082f49',
  },
  blue: {
    50: '#eff6ff', 100: '#dbeafe', 200: '#bfdbfe', 300: '#93c5fd', 400: '#60a5fa',
    500: '#3b82f6', 600: '#2563eb', 700: '#1d4ed8', 800: '#1e40af', 900: '#1e3a8a', 950: '#172554',
  },
  indigo: {
    50: '#eef2ff', 100: '#e0e7ff', 200: '#c7d2fe', 300: '#a5b4fc', 400: '#818cf8',
    500: '#6366f1', 600: '#4f46e5', 700: '#4338ca', 800: '#3730a3', 900: '#312e81', 950: '#1e1b4b',
  },
  violet: {
    50: '#f5f3ff', 100: '#ede9fe', 200: '#ddd6fe', 300: '#c4b5fd', 400: '#a78bfa',
    500: '#8b5cf6', 600: '#7c3aed', 700: '#6d28d9', 800: '#5b21b6', 900: '#4c1d95', 950: '#2e1065',
  },
  purple: {
    50: '#faf5ff', 100: '#f3e8ff', 200: '#e9d5ff', 300: '#d8b4fe', 400: '#c084fc',
    500: '#a855f7', 600: '#9333ea', 700: '#7e22ce', 800: '#6b21a8', 900: '#581c87', 950: '#3b0764',
  },
  fuchsia: {
    50: '#fdf4ff', 100: '#fae8ff', 200: '#f5d0fe', 300: '#f0abfc', 400: '#e879f9',
    500: '#d946ef', 600: '#c026d3', 700: '#a21caf', 800: '#86198f', 900: '#701a75', 950: '#4a044e',
  },
  pink: {
    50: '#fdf2f8', 100: '#fce7f3', 200: '#fbcfe8', 300: '#f9a8d4', 400: '#f472b6',
    500: '#ec4899', 600: '#db2777', 700: '#be185d', 800: '#9d174d', 900: '#831843', 950: '#500724',
  },
  rose: {
    50: '#fff1f2', 100: '#ffe4e6', 200: '#fecdd3', 300: '#fda4af', 400: '#fb7185',
    500: '#f43f5e', 600: '#e11d48', 700: '#be123c', 800: '#9f1239', 900: '#881337', 950: '#4c0519',
  },
};

const FORBIDDEN_LOW_CONTRAST_HEX = new Map([
  ['#2b9e66', 'WCAG AA contrast failure (3.40:1 on white). Use #1d7a4d (5.33:1) instead.'],
]);

function hexToRgb(hex) {
  let clean = hex.replace('#', '');
  if (clean.length === 3) {
    clean = clean
      .split('')
      .map((ch) => ch + ch)
      .join('');
  }
  if (clean.length !== 6) return null;
  const num = Number.parseInt(clean, 16);
  if (Number.isNaN(num)) return null;
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function relativeLuminance([r, g, b]) {
  const channel = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function getContrastRatio(hexA, hexB) {
  const rgbA = hexToRgb(hexA);
  const rgbB = hexToRgb(hexB);
  if (!rgbA || !rgbB) return null;
  const l1 = relativeLuminance(rgbA);
  const l2 = relativeLuminance(rgbB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function resolveTailwindColor(token) {
  if (!token) return null;
  const [baseToken, opacityPart] = token.split('/');
  if (opacityPart !== undefined) {
    const opacityNum = Number(opacityPart);
    if (Number.isNaN(opacityNum) || opacityNum < 90) {
      return null;
    }
  }
  const arbMatch = baseToken.match(/^\[#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})\]$/);
  if (arbMatch) return `#${arbMatch[1].toLowerCase()}`;
  if (baseToken === 'white' || baseToken === 'black') return TAILWIND_COLORS[baseToken];
  const paletteMatch = baseToken.match(/^([a-z]+)-(\d{2,3})$/);
  if (!paletteMatch) return null;
  const palette = TAILWIND_COLORS[paletteMatch[1]];
  if (!palette || typeof palette !== 'object') return null;
  return palette[Number(paletteMatch[2])] || null;
}

function extractClassStringFragments(node) {
  if (!node) return [];
  if (node.type === 'Literal' && typeof node.value === 'string') {
    return [node.value];
  }
  if (node.type === 'JSXExpressionContainer') {
    return extractClassStringFragments(node.expression);
  }
  if (node.type === 'TemplateLiteral') {
    const baseText = node.quasis.map((q) => q.value.cooked ?? q.value.raw).join(' ');
    const exprStrings = node.expressions.flatMap((expr) => extractClassStringFragments(expr));
    if (exprStrings.length === 0) return [baseText];
    return exprStrings.map((frag) => `${baseText} ${frag}`.trim());
  }
  if (node.type === 'ConditionalExpression') {
    return [
      ...extractClassStringFragments(node.consequent),
      ...extractClassStringFragments(node.alternate),
    ];
  }
  if (node.type === 'LogicalExpression') {
    return [
      ...extractClassStringFragments(node.left),
      ...extractClassStringFragments(node.right),
    ];
  }
  return [];
}

function getJsxAttribute(openingElement, attrName) {
  return openingElement.attributes.find(
    (attr) => attr.type === 'JSXAttribute' && attr.name?.name === attrName
  );
}

function getStaticAttrString(attr) {
  if (!attr || !attr.value) return null;
  if (attr.value.type === 'Literal' && typeof attr.value.value === 'string') {
    return attr.value.value;
  }
  if (
    attr.value.type === 'JSXExpressionContainer' &&
    attr.value.expression.type === 'Literal' &&
    typeof attr.value.expression.value === 'string'
  ) {
    return attr.value.expression.value;
  }
  return null;
}

function isTruthyAttr(attr) {
  if (!attr) return false;
  if (attr.value === null) return true;
  if (attr.value.type === 'Literal') {
    return attr.value.value === true || attr.value.value === 'true';
  }
  if (
    attr.value.type === 'JSXExpressionContainer' &&
    attr.value.expression.type === 'Literal'
  ) {
    return attr.value.expression.value === true || attr.value.expression.value === 'true';
  }
  return false;
}

function getJsxTagName(nameNode) {
  if (!nameNode) return '';
  if (nameNode.type === 'JSXIdentifier') return nameNode.name;
  if (nameNode.type === 'JSXMemberExpression') {
    return `${getJsxTagName(nameNode.object)}.${getJsxTagName(nameNode.property)}`;
  }
  return '';
}

function hasVisibleAccessibleContent(children) {
  if (!Array.isArray(children) || children.length === 0) return false;
  for (const child of children) {
    if (child.type === 'JSXText') {
      const text = child.value.replace(/[\s\u200b-\u200d\ufeff]/g, '');
      // Require at least one alphanumeric character; standalone symbols like ✕ or ✏️ need aria-label
      if (/[a-zA-Z0-9\p{L}\p{N}]/u.test(text)) {
        return true;
      }
      continue;
    }
    if (child.type === 'JSXExpressionContainer') {
      const expr = child.expression;
      if (expr.type === 'JSXEmptyExpression') continue;
      if (expr.type === 'Literal' && typeof expr.value === 'string') {
        if (/[a-zA-Z0-9\p{L}\p{N}]/u.test(expr.value)) return true;
        continue;
      }
      // Dynamic JSX expression (variables, ternaries, calls) may render text
      return true;
    }
    if (child.type === 'JSXElement') {
      const ariaHidden = getJsxAttribute(child.openingElement, 'aria-hidden');
      if (isTruthyAttr(ariaHidden)) continue;
      const tagName = getJsxTagName(child.openingElement.name);
      if (tagName === 'svg') {
        if (getJsxAttribute(child.openingElement, 'aria-label')) return true;
        if (child.children.some((c) => c.type === 'JSXElement' && getJsxTagName(c.openingElement.name) === 'title')) {
          return true;
        }
        continue;
      }
      if (tagName === 'img') {
        const alt = getStaticAttrString(getJsxAttribute(child.openingElement, 'alt'));
        if (alt && alt.trim().length > 0) return true;
        continue;
      }
      if (hasVisibleAccessibleContent(child.children)) return true;
    }
    if (child.type === 'JSXFragment') {
      if (hasVisibleAccessibleContent(child.children)) return true;
    }
  }
  return false;
}

const MVC_FORBIDDEN_BY_LAYER = {
  data: {
    layers: new Set(['models', 'services', 'controllers', 'views']),
    packages: new Set(['react', 'react-dom']),
  },
  models: {
    layers: new Set(['services', 'controllers', 'views']),
    packages: new Set(['react', 'react-dom']),
  },
  services: {
    layers: new Set(['controllers', 'views']),
    packages: new Set(['react', 'react-dom']),
  },
  controllers: {
    layers: new Set(['views']),
    packages: new Set([]),
  },
  views: {
    layers: new Set(['services']),
    packages: new Set([]),
  },
};

function getSrcLayerInfo(filename) {
  const normalized = path.resolve(filename).replaceAll('\\', '/');
  const marker = '/src/';
  const idx = normalized.lastIndexOf(marker);
  if (idx === -1) return null;
  const srcRoot = normalized.slice(0, idx + 4);
  const relFromSrc = normalized.slice(idx + marker.length);
  const layer = relFromSrc.split('/')[0];
  return { srcRoot, layer, relFromSrc };
}

const BANNED_EFFECT_NAMES = new Set(['useEffect', 'useLayoutEffect']);
const INTERACTIVE_TAGS = new Set(['button', 'a', 'input', 'select', 'textarea', 'summary']);
const NON_TEXT_INPUT_TYPES = new Set([
  'checkbox',
  'radio',
  'hidden',
  'file',
  'range',
  'button',
  'submit',
  'reset',
  'color',
]);
const OFFLINE_BREAKING_CDN_RE =
  /https?:\/\/(?:esm\.sh|unpkg\.com|cdn\.jsdelivr\.net|cdn\.skypack\.dev|cdn\.leekduck\.com)/i;
const VIEWPORT_ZOOM_LOCK_RE = /(?:user-scalable\s*=\s*(?:no|0)|maximum-scale\s*=\s*1(?:\.0+)?(?:\D|$))/i;
const WORKAROUND_COMMENT_PATTERNS = [
  {
    regex:
      /\b(?:HACK|KLUDGE|WORKAROUND|FIXME|XXX|TEMP\s+FIX|QUICK\s+FIX|ONE-OFF\s+(?:FIX|HACK|PATCH|WORKAROUND|EXCEPTION|OVERRIDE|COMMENT)|BAND-?AID)\b/i,
    message:
      'Do not leave workaround/hack/one-off justification comments in production code. Fix the underlying code or encode the invariant in tests/ESLint.',
  },
  {
    regex:
      /\b(?:zero[- ]`?useEffect|without\s+`?useEffect|no\s+`?useEffect|eliminates\b[^.\n]*`?useEffect)\b/i,
    message:
      'Zero-useEffect is enforced mechanically by ESLint (`pokesearch/no-use-effect`). Describe what the code does instead of justifying the absence of useEffect.',
  },
  {
    regex: /\breplaces\s+(?:the\s+)?(?:old|brittle|duplicated|component-local)\b/i,
    message:
      'Avoid historical changelog comments justifying prior refactors. Document current behavior only.',
  },
  {
    regex:
      /\b(?:prevent\s+iOS\s+Safari\s+zoom|React\s+Compiler\s+compatibility|zero\s+hardcoded\s+year\s+arrays|avoids\s+nested\s+interactive\s+controls)\b/i,
    message:
      'This invariant is enforced mechanically by ESLint rather than one-off inline comments. Remove the rule-restatement comment.',
  },
];

function getStaticPropertyName(node) {
  if (!node) return null;
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return node.quasis[0]?.value?.cooked ?? null;
  }
  return null;
}

const rules = {
  'no-use-effect': {
    meta: {
      type: 'problem',
      docs: {
        description:
          'Forbid all usages of React useEffect and useLayoutEffect (imports, member expressions, destructuring, and calls).',
      },
      schema: [],
    },
    create(context) {
      const message =
        'useEffect and useLayoutEffect are forbidden in this codebase. Use useSyncExternalStore for external state, React 19 ref cleanup callbacks for DOM observers/dialogs, or explicit FSMs / event handlers.';
      return {
        ImportDeclaration(node) {
          if (node.source.value !== 'react') return;
          for (const spec of node.specifiers) {
            if (spec.type !== 'ImportSpecifier') continue;
            const importedName = getStaticPropertyName(spec.imported);
            if (importedName && BANNED_EFFECT_NAMES.has(importedName)) {
              context.report({ node: spec, message });
            }
          }
        },
        MemberExpression(node) {
          const propName = node.computed
            ? node.property.type === 'Literal' || node.property.type === 'TemplateLiteral'
              ? getStaticPropertyName(node.property)
              : null
            : node.property.type === 'Identifier'
              ? node.property.name
              : null;
          if (propName && BANNED_EFFECT_NAMES.has(propName)) {
            context.report({ node: node.property, message });
          }
        },
        CallExpression(node) {
          if (
            node.callee.type === 'Identifier' &&
            BANNED_EFFECT_NAMES.has(node.callee.name)
          ) {
            context.report({ node: node.callee, message });
          }
        },
        ObjectPattern(node) {
          for (const prop of node.properties) {
            if (prop.type !== 'Property') continue;
            const keyName = prop.computed
              ? prop.key.type === 'Literal' || prop.key.type === 'TemplateLiteral'
                ? getStaticPropertyName(prop.key)
                : null
              : getStaticPropertyName(prop.key);
            if (keyName && BANNED_EFFECT_NAMES.has(keyName)) {
              context.report({ node: prop.key, message });
            }
          }
        },
      };
    },
  },

  'enforce-mvc-boundaries': {
    meta: {
      type: 'problem',
      docs: {
        description:
          'Enforce strict acyclic MVC layer boundaries across src/{data,models,services,controllers,views}.',
      },
      schema: [],
    },
    create(context) {
      const filename = context.filename || context.getFilename?.();
      if (!filename || filename === '<input>') return {};
      const resolvedFilename = path.resolve(filename);
      const layerInfo = getSrcLayerInfo(resolvedFilename);
      if (!layerInfo || !MVC_FORBIDDEN_BY_LAYER[layerInfo.layer]) return {};
      const policy = MVC_FORBIDDEN_BY_LAYER[layerInfo.layer];

      function checkSpecifier(node, specifier) {
        if (typeof specifier !== 'string') return;
        if (!specifier.startsWith('.')) {
          const pkgRoot = specifier.startsWith('@')
            ? specifier.split('/').slice(0, 2).join('/')
            : specifier.split('/')[0];
          if (policy.packages.has(pkgRoot)) {
            context.report({
              node,
              message: `MVC boundary violation: layer "${layerInfo.layer}" cannot import package "${specifier}".`,
            });
          }
          return;
        }

        const resolved = path
          .resolve(path.dirname(resolvedFilename), specifier)
          .replaceAll('\\', '/');
        const rel = path.relative(layerInfo.srcRoot, resolved).replaceAll('\\', '/');
        if (rel.startsWith('..')) return;
        const targetLayer = rel.split('/')[0];
        if (policy.layers.has(targetLayer)) {
          context.report({
            node,
            message: `MVC boundary violation: layer "${layerInfo.layer}" cannot import from layer "${targetLayer}" ("${specifier}").`,
          });
        }
      }

      return {
        ImportDeclaration(node) {
          checkSpecifier(node.source, node.source.value);
        },
        ExportNamedDeclaration(node) {
          if (node.source) checkSpecifier(node.source, node.source.value);
        },
        ExportAllDeclaration(node) {
          if (node.source) checkSpecifier(node.source, node.source.value);
        },
        ImportExpression(node) {
          const spec = getStaticPropertyName(node.source);
          if (spec) {
            checkSpecifier(node.source, spec);
          }
        },
      };
    },
  },

  'no-ios-input-zoom': {
    meta: {
      type: 'problem',
      docs: {
        description:
          'Ensure mobile text inputs, selects, and textareas use >= 16px base font size to prevent iOS Safari auto-zoom.',
      },
      schema: [],
    },
    create(context) {
      function isSub16pxMobileFontToken(token) {
        if (token.includes(':')) return false;
        if (token === 'text-xs' || token === 'text-sm') return true;
        const pxMatch = token.match(/^text-\[(\d+(?:\.\d+)?)px\]$/);
        if (pxMatch) return Number(pxMatch[1]) < 16;
        const remMatch = token.match(/^text-\[(\d+(?:\.\d+)?)rem\]$/);
        if (remMatch) return Number(remMatch[1]) < 1;
        return false;
      }

      function isAtLeast16pxMobileFontToken(token) {
        if (token.includes(':')) return false;
        if (['text-base', 'text-lg', 'text-xl', 'text-2xl', 'text-3xl', 'text-4xl'].includes(token)) {
          return true;
        }
        const pxMatch = token.match(/^text-\[(\d+(?:\.\d+)?)px\]$/);
        if (pxMatch) return Number(pxMatch[1]) >= 16;
        const remMatch = token.match(/^text-\[(\d+(?:\.\d+)?)rem\]$/);
        if (remMatch) return Number(remMatch[1]) >= 1;
        return false;
      }

      return {
        JSXOpeningElement(node) {
          const tag = getJsxTagName(node.name);
          if (tag !== 'input' && tag !== 'select' && tag !== 'textarea') return;

          if (tag === 'input') {
            const typeVal = getStaticAttrString(getJsxAttribute(node, 'type'));
            if (typeVal && NON_TEXT_INPUT_TYPES.has(typeVal.toLowerCase())) return;
          }

          const classAttr = getJsxAttribute(node, 'className');
          if (!classAttr || !classAttr.value) return;

          const fragments = extractClassStringFragments(classAttr.value);
          for (const frag of fragments) {
            const tokens = frag.split(/\s+/).filter(Boolean);
            const offending = tokens.find(isSub16pxMobileFontToken);
            const hasSafeBase = tokens.some(isAtLeast16pxMobileFontToken);
            if (offending && !hasSafeBase) {
              context.report({
                node: classAttr,
                message: `<${tag}> uses mobile font size "${offending}" (< 16px), which triggers iOS Safari auto-zoom. Add "text-base" for mobile (e.g., "text-base sm:text-xs").`,
              });
              return;
            }
          }
        },
      };
    },
  },

  'no-outline-none-without-focus-ring': {
    meta: {
      type: 'problem',
      docs: {
        description:
          'Forbid stripping focus outlines (outline-none / focus:outline-none) without an explicit visible focus replacement.',
      },
      schema: [],
    },
    create(context) {
      const STRIP_OUTLINE_RE = /^(?:(?:focus|focus-visible):)?outline-none$/;
      const VISIBLE_FOCUS_RE =
        /^(?:focus|focus-visible):(?:ring(?:-\S+)?|outline(?!-none)(?:-\S+)?|border-\S+)$/;

      return {
        JSXAttribute(node) {
          if (node.name?.name !== 'className' || !node.value) return;
          const fragments = extractClassStringFragments(node.value);
          for (const frag of fragments) {
            const tokens = frag.split(/\s+/).filter(Boolean);
            const stripped = tokens.find((t) => STRIP_OUTLINE_RE.test(t));
            if (stripped && !tokens.some((t) => VISIBLE_FOCUS_RE.test(t))) {
              context.report({
                node,
                message: `Do not use "${stripped}" without a visible focus indicator (e.g. focus-visible:ring-2) or container :focus-within CSS rule. Preserve WCAG 2.4.7 keyboard focus visibility.`,
              });
              return;
            }
          }
        },
      };
    },
  },

  'wcag-color-contrast': {
    meta: {
      type: 'problem',
      docs: {
        description:
          'Enforce WCAG 2.1 AA contrast ratios (>= 4.5:1 normal text, >= 3.0:1 large text) for background/foreground Tailwind & hex color pairings.',
      },
      schema: [],
    },
    create(context) {
      function inspectClassFragment(node, frag) {
        const lower = frag.toLowerCase();
        for (const [bannedHex, reason] of FORBIDDEN_LOW_CONTRAST_HEX) {
          if (lower.includes(bannedHex)) {
            context.report({
              node,
              message: `Banned low-contrast color ${bannedHex}: ${reason}`,
            });
          }
        }

        const tokens = frag.split(/\s+/).filter(Boolean);
        const isBoldText = tokens.some((t) =>
          /^font-(?:semibold|bold|extrabold|black)$/.test(t)
        );
        const isLargeText =
          tokens.some((t) => /^(?:text-(?:2xl|3xl|4xl|5xl)|text-\[(?:2[4-9]|[3-9]\d)px\])$/.test(t)) ||
          (isBoldText &&
            tokens.some((t) => /^(?:text-(?:lg|xl)|text-\[(?:19|2[0-3])px\])$/.test(t)));
        const minRatio = isLargeText ? 3.0 : 4.5;

        const states = ['', 'hover:'];
        let baseBg = null;
        let baseText = null;
        const baseGradientStops = [];

        for (const token of tokens) {
          if (token.startsWith('bg-')) {
            const c = resolveTailwindColor(token.slice(3));
            if (c) baseBg = { token, hex: c };
          } else if (token.startsWith('from-') || token.startsWith('to-')) {
            const prefixLen = token.startsWith('from-') ? 5 : 3;
            const c = resolveTailwindColor(token.slice(prefixLen));
            if (c) baseGradientStops.push({ token, hex: c });
          } else if (token.startsWith('text-')) {
            const c = resolveTailwindColor(token.slice(5));
            if (c) baseText = { token, hex: c };
          }
        }

        if (baseText && baseGradientStops.length > 0) {
          for (const stop of baseGradientStops) {
            const ratio = getContrastRatio(stop.hex, baseText.hex);
            if (ratio !== null && ratio < minRatio) {
              context.report({
                node,
                message: `WCAG AA contrast violation: "${baseText.token}" (${baseText.hex}) on gradient stop "${stop.token}" (${stop.hex}) has ratio ${ratio.toFixed(2)}:1 (minimum ${minRatio.toFixed(1)}:1).`,
              });
            }
          }
        }

        for (const prefix of states) {
          let bg = baseBg;
          let text = baseText;
          let stateChanged = prefix === '';

          if (prefix !== '') {
            for (const token of tokens) {
              if (token.startsWith(`${prefix}bg-`)) {
                const c = resolveTailwindColor(token.slice(prefix.length + 3));
                if (c) {
                  bg = { token, hex: c };
                  stateChanged = true;
                }
              } else if (token.startsWith(`${prefix}text-`)) {
                const c = resolveTailwindColor(token.slice(prefix.length + 5));
                if (c) {
                  text = { token, hex: c };
                  stateChanged = true;
                }
              }
            }
          }

          if (stateChanged && bg && text) {
            const ratio = getContrastRatio(bg.hex, text.hex);
            if (ratio !== null && ratio < minRatio) {
              context.report({
                node,
                message: `WCAG AA contrast violation: "${text.token}" (${text.hex}) on "${bg.token}" (${bg.hex}) has ratio ${ratio.toFixed(2)}:1 (minimum ${minRatio.toFixed(1)}:1).`,
              });
            }
          }
        }
      }

      return {
        JSXAttribute(node) {
          if (node.name?.name !== 'className' || !node.value) return;
          for (const frag of extractClassStringFragments(node.value)) {
            inspectClassFragment(node, frag);
          }
        },
        Property(node) {
          if (
            node.value?.type === 'Literal' &&
            typeof node.value.value === 'string' &&
            /\b(?:bg-|text-|from-|to-)/.test(node.value.value)
          ) {
            inspectClassFragment(node.value, node.value.value);
          }
        },
      };
    },
  },

  'no-offline-breaking-cdn': {
    meta: {
      type: 'problem',
      docs: {
        description:
          'Forbid external CDN runtime imports and non-CORS-safe image hosts in src/ production code for offline PWA reliability.',
      },
      schema: [],
    },
    create(context) {
      function checkValue(node, value) {
        if (typeof value !== 'string') return;
        if (OFFLINE_BREAKING_CDN_RE.test(value)) {
          context.report({
            node,
            message: `Offline PWA violation: external CDN / unsafe host URL "${value}" is forbidden in production source code. Bundle dependencies locally via npm or use verified CORS-safe assets.`,
          });
        }
      }

      return {
        Literal(node) {
          checkValue(node, node.value);
        },
        TemplateElement(node) {
          checkValue(node, node.value.raw);
        },
      };
    },
  },

  'require-cors-anonymous-img': {
    meta: {
      type: 'problem',
      docs: {
        description:
          'Require crossOrigin="anonymous" on JSX <img> elements loading dynamic or external URLs so Workbox caches verified 200 responses.',
      },
      schema: [],
    },
    create(context) {
      function isLocalDataUrlExpression(srcAttr) {
        if (!srcAttr?.value || srcAttr.value.type !== 'JSXExpressionContainer') return false;
        const expr = srcAttr.value.expression;
        if (expr.type === 'Identifier' && /dataUrl$/i.test(expr.name)) return true;
        if (
          expr.type === 'MemberExpression' &&
          !expr.computed &&
          expr.property.type === 'Identifier' &&
          /dataUrl$/i.test(expr.property.name)
        ) {
          return true;
        }
        return false;
      }

      function hasSafeCrossOrigin(crossOriginAttr) {
        if (!crossOriginAttr) return false;
        if (getStaticAttrString(crossOriginAttr) === 'anonymous') return true;
        if (crossOriginAttr.value?.type === 'JSXExpressionContainer') {
          const expr = crossOriginAttr.value.expression;
          if (expr.type === 'ConditionalExpression') {
            const testText = context.sourceCode.getText(expr.test).trim();
            const consequentIsAnonymous =
              expr.consequent.type === 'Literal' && expr.consequent.value === 'anonymous';
            const alternateIsAnonymous =
              expr.alternate.type === 'Literal' && expr.alternate.value === 'anonymous';
            if (/startsWith\(\s*['"]data:/.test(testText)) {
              const isNegated = testText.startsWith('!');
              if (isNegated ? consequentIsAnonymous : alternateIsAnonymous) {
                return true;
              }
            }
          }
        }
        return false;
      }

      return {
        JSXOpeningElement(node) {
          if (getJsxTagName(node.name) !== 'img') return;
          const srcAttr = getJsxAttribute(node, 'src');
          if (!srcAttr) return;
          const staticSrc = getStaticAttrString(srcAttr);
          if (
            staticSrc &&
            (staticSrc.startsWith('data:') || (staticSrc.startsWith('/') && !staticSrc.startsWith('//')))
          ) {
            return;
          }
          if (isLocalDataUrlExpression(srcAttr)) return;
          if (!hasSafeCrossOrigin(getJsxAttribute(node, 'crossOrigin'))) {
            context.report({
              node,
              message:
                '<img> with external or dynamic src must specify crossOrigin="anonymous" so Workbox CacheFirst stores verified CORS 200 responses instead of opaque iOS quota-bloating entries.',
            });
          }
        },
      };
    },
  },

  'ui-integrity-and-no-dark-patterns': {
    meta: {
      type: 'problem',
      docs: {
        description:
          'Enforce accessible interactive controls, non-nested interactive elements, accessible CopyActionButton names, and anti-dark-pattern UX guardrails.',
      },
      schema: [],
    },
    create(context) {
      const interactiveAncestorStack = [];

      function hasNonEmptyAttr(openingElement, attrName) {
        const attr = getJsxAttribute(openingElement, attrName);
        if (!attr || !attr.value) return false;
        const staticStr = getStaticAttrString(attr);
        if (staticStr !== null) {
          return staticStr.trim().length > 0;
        }
        return true;
      }

      return {
        JSXElement(node) {
          const tag = getJsxTagName(node.openingElement.name);
          const isInteractiveContainer = tag === 'button' || tag === 'a';

          if (INTERACTIVE_TAGS.has(tag) && interactiveAncestorStack.length > 0) {
            const parentTag = interactiveAncestorStack[interactiveAncestorStack.length - 1];
            context.report({
              node: node.openingElement,
              message: `Nested interactive element <${tag}> inside <${parentTag}> breaks screen readers and mobile touch targets.`,
            });
          }

          if (tag === 'button') {
            const hasAriaName =
              hasNonEmptyAttr(node.openingElement, 'aria-label') ||
              hasNonEmptyAttr(node.openingElement, 'aria-labelledby');
            const hasVisibleText = hasVisibleAccessibleContent(node.children);
            if (!hasAriaName && !hasVisibleText) {
              context.report({
                node: node.openingElement,
                message:
                  'Icon-only or symbol-only <button> must provide a real accessible name via aria-label or visible non-hidden text.',
              });
            }
          }

          if (tag === 'CopyActionButton') {
            const hasAriaLabel = hasNonEmptyAttr(node.openingElement, 'ariaLabel');
            const idleAttr = getJsxAttribute(node.openingElement, 'idleContent');
            let hasIdleText = false;
            if (idleAttr?.value) {
              if (idleAttr.value.type === 'Literal' && typeof idleAttr.value.value === 'string') {
                hasIdleText = /[a-zA-Z0-9\p{L}\p{N}]/u.test(idleAttr.value.value);
              } else if (idleAttr.value.type === 'JSXExpressionContainer') {
                const expr = idleAttr.value.expression;
                if (expr.type === 'JSXElement' || expr.type === 'JSXFragment') {
                  hasIdleText = hasVisibleAccessibleContent([expr]);
                } else {
                  hasIdleText = true;
                }
              }
            }
            if (!hasAriaLabel && !hasIdleText) {
              context.report({
                node: node.openingElement,
                message:
                  '<CopyActionButton> must expose an accessible name via ariaLabel or non-hidden visible text in idleContent.',
              });
            }
          }

          if (isInteractiveContainer) {
            interactiveAncestorStack.push(tag);
          }
        },
        'JSXElement:exit'(node) {
          const tag = getJsxTagName(node.openingElement.name);
          if (tag === 'button' || tag === 'a') {
            interactiveAncestorStack.pop();
          }
        },
        JSXAttribute(node) {
          const attrName = node.name?.name;
          if (!['onPaste', 'onCopy', 'onCut', 'onContextMenu'].includes(attrName)) return;
          const text = context.sourceCode.getText(node);
          if (/preventDefault\s*\(/.test(text)) {
            context.report({
              node,
              message: `Anti-dark-pattern violation: do not block native user clipboard/context-menu actions in "${attrName}".`,
            });
          }
        },
        Literal(node) {
          if (typeof node.value === 'string' && VIEWPORT_ZOOM_LOCK_RE.test(node.value)) {
            context.report({
              node,
              message:
                'Accessibility violation: never lock mobile pinch-to-zoom (user-scalable=no or maximum-scale=1).',
            });
          }
        },
      };
    },
  },

  'no-hardcoded-dex-or-year-ceilings': {
    meta: {
      type: 'problem',
      docs: {
        description:
          'Forbid hardcoded 1025 Dex ceilings outside speciesConstants.js and hardcoded multi-year arrays (e.g. [2026, 2025, 2024]).',
      },
      schema: [],
    },
    create(context) {
      const filename = (context.filename || context.getFilename?.() || '').replaceAll('\\', '/');
      if (filename.endsWith('/src/data/speciesConstants.js')) return {};

      function isYearLiteral(el) {
        if (!el || el.type !== 'Literal') return false;
        if (typeof el.value === 'number') {
          return Number.isInteger(el.value) && el.value >= 2016 && el.value <= 2035;
        }
        if (typeof el.value === 'string' && /^\d{4}$/.test(el.value)) {
          const n = Number(el.value);
          return n >= 2016 && n <= 2035;
        }
        return false;
      }

      return {
        Literal(node) {
          if (
            node.value === 1025 ||
            (typeof node.value === 'string' && /(?:^|[^\d])1-1025(?=$|[^\d])/.test(node.value))
          ) {
            context.report({
              node,
              message:
                'Do not hardcode the 1025 Pokédex ceiling. Derive max Dex IDs dynamically from pokedex.json or REGIONS_CONFIG in speciesConstants.js.',
            });
          }
        },
        ArrayExpression(node) {
          if (node.elements.length < 3) return;
          const yearLiterals = node.elements.filter(isYearLiteral);
          if (yearLiterals.length >= 3 && yearLiterals.length === node.elements.length) {
            context.report({
              node,
              message:
                'Do not hardcode year arrays. Derive available years dynamically from bundled/custom datasets or currentYear.',
            });
          }
        },
      };
    },
  },

  'no-workaround-comments': {
    meta: {
      type: 'suggestion',
      docs: {
        description:
          'Forbid workaround/hack/one-off/historical-diff/rule-restatement comments in production source code.',
      },
      schema: [],
    },
    create(context) {
      return {
        Program() {
          for (const comment of context.sourceCode.getAllComments()) {
            for (const { regex, message } of WORKAROUND_COMMENT_PATTERNS) {
              if (regex.test(comment.value)) {
                context.report({ loc: comment.loc, message });
                break;
              }
            }
          }
        },
      };
    },
  },
};

export default {
  meta: {
    name: 'eslint-plugin-pokesearch',
    version: '1.0.0',
  },
  rules,
};
