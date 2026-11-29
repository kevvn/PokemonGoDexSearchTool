import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..'
);

const moduleCache = new Map();

export function resolveRepoPath(relPathFromRoot) {
  return path.resolve(REPO_ROOT, relPathFromRoot);
}

export function fileExists(relPathFromRoot) {
  return fs.existsSync(resolveRepoPath(relPathFromRoot));
}

export function readRepoFile(relPathFromRoot) {
  const absPath = resolveRepoPath(relPathFromRoot);
  if (!fs.existsSync(absPath)) {
    throw new Error(
      `[E2E Contract Missing] File "${relPathFromRoot}" does not exist yet (expected at ${absPath})`
    );
  }
  return fs.readFileSync(absPath, 'utf8');
}

export function readRepoJson(relPathFromRoot) {
  return JSON.parse(readRepoFile(relPathFromRoot));
}

/**
 * Dynamically loads a project module by repo-relative path.
 * Uses a runtime variable specifier (without @vite-ignore) so Vite skips
 * static transform-time import analysis for not-yet-implemented M2-M4 modules,
 * while still applying @vitejs/plugin-react once JSX view modules land.
 */
export async function loadProjectModule(relPathFromRoot, { fresh = false } = {}) {
  const absPath = resolveRepoPath(relPathFromRoot);
  if (!fs.existsSync(absPath)) {
    throw new Error(
      `[E2E Contract Missing] Module "${relPathFromRoot}" does not exist yet (expected at ${absPath})`
    );
  }
  if (!fresh && moduleCache.has(absPath)) {
    return moduleCache.get(absPath);
  }
  const specifier = fresh ? `${absPath}?t=${Date.now()}-${Math.random()}` : absPath;
  const mod = await import(specifier);
  if (!fresh) {
    moduleCache.set(absPath, mod);
  }
  return mod;
}
