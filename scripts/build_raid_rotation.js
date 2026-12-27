import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const DEFAULT_MASTER_PATH = path.join(ROOT_DIR, 'scripts', 'data', 'raid_sim_master.json');
const DEFAULT_EVENTS_PATH = path.join(ROOT_DIR, 'src', 'data', 'live_events_snapshot.json');
const DEFAULT_OUT_DIR = path.join(ROOT_DIR, 'public', 'raid-sim');

const EVERGREEN_FALLBACK_KEYS = [
  'PRIMAL:PRIMAL_GROUDON',
  'PRIMAL:PRIMAL_KYOGRE',
  'T6:MEGA_RAYQUAZA',
  'T5:RAYQUAZA',
];

const FORM_HINTS = [
  { pattern: /\btherian\b/i, suffix: 'THERIAN' },
  { pattern: /\bincarnate\b/i, suffix: 'INCARNATE' },
  { pattern: /\borigin\b/i, suffix: 'ORIGIN' },
  { pattern: /\baltered\b/i, suffix: 'ALTERED' },
  { pattern: /\bdusk\s*mane\b/i, suffix: 'DUSK_MANE' },
  { pattern: /\bdawn\s*wings\b/i, suffix: 'DAWN_WINGS' },
  { pattern: /\bcrowned\s*sword\b/i, suffix: 'CROWNED_SWORD' },
  { pattern: /\bcrowned\s*shield\b/i, suffix: 'CROWNED_SHIELD' },
  { pattern: /\bblack\b/i, suffix: 'BLACK' },
  { pattern: /\bwhite\b/i, suffix: 'WHITE' },
  { pattern: /\bunbound\b/i, suffix: 'UNBOUND' },
  { pattern: /\bresolute\b/i, suffix: 'RESOLUTE' },
  { pattern: /\battack\b/i, suffix: 'ATTACK' },
  { pattern: /\bdefense\b/i, suffix: 'DEFENSE' },
  { pattern: /\bspeed\b/i, suffix: 'SPEED' },
  { pattern: /\bhero\b/i, suffix: 'HERO' },
];

function normalizeId(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function toLeanCatalog(cat) {
  const counters = Array.isArray(cat.counters) ? cat.counters : [];
  let pctSummary = Array.isArray(cat.pct_summary) ? cat.pct_summary : null;
  if (!pctSummary) {
    const grid = Array.isArray(cat.pct_grid) ? cat.pct_grid : [];
    pctSummary = grid.slice(0, counters.length * 4);
  }
  return {
    boss: cat.boss,
    weathers: cat.weathers || ['NONE'],
    levels: cat.levels || [30, 40, 50],
    counters,
    pct_summary: pctSummary,
  };
}

function buildLookupIndex(catalogs) {
  const byTierAndSpecies = new Map();
  const bySpecies = new Map();
  for (const key of Object.keys(catalogs)) {
    const cat = catalogs[key];
    const sp = cat?.boss?.species || key.split(':')[1] || '';
    const tier = cat?.boss?.tier || key.split(':')[0] || 'T5';
    byTierAndSpecies.set(`${tier}:${sp}`, key);
    if (!bySpecies.has(sp)) bySpecies.set(sp, []);
    bySpecies.get(sp).push(key);
  }
  return { byTierAndSpecies, bySpecies };
}

function pickPreferredMegaKeys(catalogs, megaSpecies, preferSuperMega = false) {
  const candidates = [];
  if (preferSuperMega && catalogs[`SUPER_MEGA:${megaSpecies}`]) {
    candidates.push(`SUPER_MEGA:${megaSpecies}`);
  }
  if (catalogs[`SUPER_MEGA:${megaSpecies}`] && !candidates.includes(`SUPER_MEGA:${megaSpecies}`)) {
    candidates.push(`SUPER_MEGA:${megaSpecies}`);
  }
  if (catalogs[`T6:${megaSpecies}`]) candidates.push(`T6:${megaSpecies}`);
  if (catalogs[`MEGA:${megaSpecies}`]) candidates.push(`MEGA:${megaSpecies}`);
  return candidates;
}

function matchBossKeysFromText(rawText, tierHint, catalogs, lookup) {
  const text = String(rawText || '').trim();
  if (!text) return [];
  const lower = text.toLowerCase();
  const matches = [];

  const isShadow = lower.includes('shadow') || tierHint === 'SHADOW_T5';
  const isSuperMega = lower.includes('super mega') || tierHint === 'SUPER_MEGA';
  const isPrimal = lower.includes('primal') || tierHint === 'PRIMAL';
  const isElite = lower.includes('elite') || tierHint === 'ELITE';

  // Extract explicit form hints from the full title (e.g. "(Therian Formes)")
  const activeSuffixes = FORM_HINTS.filter((h) => h.pattern.test(text)).map((h) => h.suffix);

  // Strip event suffixes so species tokens stand out cleanly
  const cleaned = text
    .replace(/\b(in\s+)?(5-star|4-star|3-star|1-star|mega|super mega|primal|shadow|elite)?\s*raids?\s*(battles|hour|day|weekends?)?\b/gi, ' ')
    .replace(/\b(forme|formes)\b/gi, ' ')
    .replace(/shadow/gi, ' ')
    .trim();

  const segments = cleaned
    .split(/[,&/]|\band\b/i)
    .map((s) => s.replace(/[()]/g, ' ').trim())
    .filter(Boolean);

  for (const seg of segments) {
    const norm = normalizeId(seg);
    if (!norm) continue;

    // Direct Mega / Primal match
    if (norm.startsWith('PRIMAL_')) {
      const k = `PRIMAL:${norm}`;
      if (catalogs[k]) matches.push(k);
      continue;
    }
    if (norm.startsWith('MEGA_')) {
      const megaKeys = pickPreferredMegaKeys(catalogs, norm, isSuperMega);
      if (megaKeys.length) matches.push(megaKeys[0]);
      continue;
    }

    // Check Mega/Primal when tierHint indicates Mega/Primal without prefix
    if (isPrimal && catalogs[`PRIMAL:PRIMAL_${norm}`]) {
      matches.push(`PRIMAL:PRIMAL_${norm}`);
      continue;
    }
    if ((tierHint === 'MEGA' || isSuperMega) && pickPreferredMegaKeys(catalogs, `MEGA_${norm}`, isSuperMega).length) {
      matches.push(pickPreferredMegaKeys(catalogs, `MEGA_${norm}`, isSuperMega)[0]);
      continue;
    }

    const candidates = [norm];
    for (const sfx of activeSuffixes) {
      if (!norm.endsWith(`_${sfx}`)) candidates.unshift(`${norm}_${sfx}`);
    }
    if (norm === 'GIRATINA') candidates.push('GIRATINA_ALTERED');
    if (norm === 'LANDORUS') candidates.push('LANDORUS_INCARNATE');
    if (norm === 'TORNADUS') candidates.push('TORNADUS_INCARNATE');
    if (norm === 'THUNDURUS') candidates.push('THUNDURUS_INCARNATE');
    if (norm === 'ENAMORUS') candidates.push('ENAMORUS_INCARNATE');
    if (norm === 'DEOXYS') candidates.push('DEOXYS_NORMAL', 'DEOXYS_ATTACK');

    let foundForSeg = false;
    for (const spCand of candidates) {
      if (isShadow && catalogs[`SHADOW_T5:${spCand}`]) {
        matches.push(`SHADOW_T5:${spCand}`);
        foundForSeg = true;
        break;
      }
      if (isElite && catalogs[`ELITE:${spCand}`]) {
        matches.push(`ELITE:${spCand}`);
        foundForSeg = true;
        break;
      }
      if (catalogs[`T5:${spCand}`]) {
        matches.push(`T5:${spCand}`);
        foundForSeg = true;
        break;
      }
      const anyKeys = lookup.bySpecies.get(spCand);
      if (anyKeys && anyKeys.length) {
        matches.push(anyKeys[0]);
        foundForSeg = true;
        break;
      }
    }
    if (foundForSeg) continue;
  }

  // Fallback token scan over known species names in cleaned phrase
  if (!matches.length) {
    const padded = `_${normalizeId(text)}_`;
    for (const [sp, keys] of lookup.bySpecies.entries()) {
      if (sp.length < 4) continue;
      if (padded.includes(`_${sp}_`)) {
        if (isShadow && catalogs[`SHADOW_T5:${sp}`]) matches.push(`SHADOW_T5:${sp}`);
        else if (sp.startsWith('MEGA_')) {
          const mk = pickPreferredMegaKeys(catalogs, sp, isSuperMega);
          if (mk.length) matches.push(mk[0]);
        } else {
          matches.push(keys[0]);
        }
      }
    }
  }

  return [...new Set(matches)];
}

export function buildRaidRotation(masterBundle, liveEventsSnapshot, options = {}) {
  const catalogs = masterBundle?.catalogs || {};
  const gmCompact = masterBundle?.gm_compact || null;
  const bossIndex = Array.isArray(masterBundle?.boss_index)
    ? masterBundle.boss_index
    : Object.entries(catalogs).map(([key, cat]) => [
        key,
        cat.boss.species,
        cat.boss.tier,
        cat.boss.hp,
        cat.boss.shields || 0,
        cat.boss.types || [],
        cat.boss.min_p_pp || 0,
      ]);

  const lookup = buildLookupIndex(catalogs);
  const windowDays = Number.isFinite(options.windowDays) ? options.windowDays : 35;
  const events = Array.isArray(liveEventsSnapshot?.events) ? liveEventsSnapshot.events : [];
  const raids = Array.isArray(liveEventsSnapshot?.raids) ? liveEventsSnapshot.raids : [];

  let refMs = Number.isFinite(options.now) ? options.now : Date.now();
  const raidEvents = events.filter((ev) =>
    ['raid-battles', 'raid-hour', 'raid-day'].includes(String(ev?.eventType || '').toLowerCase())
  );
  const hasCurrentOrFuture = raidEvents.some((ev) => {
    const endMs = Date.parse(ev?.end || ev?.start || '');
    return Number.isFinite(endMs) && endMs >= refMs - 86400_000;
  });
  if (!hasCurrentOrFuture && liveEventsSnapshot?.generatedAt) {
    const genMs = Date.parse(liveEventsSnapshot.generatedAt);
    if (Number.isFinite(genMs)) refMs = genMs;
  }

  const minEndMs = refMs - 86400_000;
  const maxStartMs = refMs + windowDays * 86400_000;

  const matchedKeys = [];
  const unmatchedNames = [];
  const addKey = (k) => {
    if (k && catalogs[k] && !matchedKeys.includes(k)) matchedKeys.push(k);
  };

  const genMs = liveEventsSnapshot?.generatedAt ? Date.parse(liveEventsSnapshot.generatedAt) : NaN;
  const snapshotIsStale = Number.isFinite(genMs) && genMs < minEndMs;
  const expiredEventKeys = new Set();
  const activeEventKeys = new Set();
  for (const ev of raidEvents) {
    const startMs = Date.parse(ev?.start || '');
    const endMs = Date.parse(ev?.end || ev?.start || '');
    const name = String(ev?.name || '').trim();
    if (!name || /unannounced/i.test(name)) continue;
    const found = matchBossKeysFromText(name, '', catalogs, lookup);
    if (Number.isFinite(endMs) && endMs < minEndMs) {
      found.forEach((k) => expiredEventKeys.add(k));
    } else if (!Number.isFinite(startMs) || startMs <= maxStartMs) {
      found.forEach((k) => activeEventKeys.add(k));
    }
  }

  // 1. Active raid bosses from raids[] (5-Star, Mega, Primal, Super Mega, Elite, Shadow 5-Star)
  for (const r of raids) {
    const tierRaw = String(r?.tier || '').toLowerCase();
    const name = String(r?.name || '').trim();
    if (!name) continue;
    if (tierRaw.includes('1-star') || tierRaw.includes('3-star')) continue;
    let tierHint = 'T5';
    if (name.toLowerCase().startsWith('shadow') || tierRaw.includes('shadow')) tierHint = 'SHADOW_T5';
    else if (tierRaw.includes('super mega')) tierHint = 'SUPER_MEGA';
    else if (tierRaw.includes('mega')) tierHint = 'MEGA';
    else if (tierRaw.includes('primal')) tierHint = 'PRIMAL';
    else if (tierRaw.includes('elite')) tierHint = 'ELITE';

    const found = matchBossKeysFromText(name, tierHint, catalogs, lookup);
    if (found.length) {
      for (const k of found) {
        if (snapshotIsStale && expiredEventKeys.has(k) && !activeEventKeys.has(k)) continue;
        addKey(k);
      }
    } else {
      unmatchedNames.push(`[raid] ${name}`);
    }
  }

  // 2. Upcoming & active raid events from events[]
  for (const ev of raidEvents) {
    const startMs = Date.parse(ev?.start || '');
    const endMs = Date.parse(ev?.end || ev?.start || '');
    if (Number.isFinite(endMs) && endMs < minEndMs) continue;
    if (Number.isFinite(startMs) && startMs > maxStartMs) continue;

    const name = String(ev?.name || '').trim();
    if (!name || /unannounced/i.test(name)) continue;

    const found = matchBossKeysFromText(name, '', catalogs, lookup);
    if (found.length) found.forEach(addKey);
    else unmatchedNames.push(`[event] ${name}`);
  }

  // 3. Ensure evergreen meta anchors only when no active/upcoming bosses matched
  if (matchedKeys.length === 0) {
    for (const fb of EVERGREEN_FALLBACK_KEYS) addKey(fb);
  }
  if (matchedKeys.length === 0) {
    for (const k of Object.keys(catalogs).slice(0, 6)) addKey(k);
  }

  const rotationCatalogs = {};
  for (const k of matchedKeys) {
    rotationCatalogs[k] = toLeanCatalog(catalogs[k]);
  }

  const bossFiles = {};
  for (const cat of Object.values(catalogs)) {
    const fname = `${cat.boss.tier}_${cat.boss.species}.json`;
    bossFiles[fname] = toLeanCatalog(cat);
  }

  return {
    rotationBundle: {
      schema_version: 4,
      generated_at: new Date(refMs).toISOString(),
      rotation_keys: matchedKeys,
      boss_index: bossIndex,
      gm_compact: gmCompact,
      catalogs: rotationCatalogs,
    },
    bossFiles,
    unmatchedNames,
  };
}

function runCli() {
  const masterPath = process.argv[2] || DEFAULT_MASTER_PATH;
  const eventsPath = process.argv[3] || DEFAULT_EVENTS_PATH;
  const outDir = process.argv[4] || DEFAULT_OUT_DIR;

  if (!fs.existsSync(masterPath)) {
    throw new Error(`Missing raid master bundle at ${masterPath}`);
  }
  const master = JSON.parse(fs.readFileSync(masterPath, 'utf8'));
  const events = fs.existsSync(eventsPath)
    ? JSON.parse(fs.readFileSync(eventsPath, 'utf8'))
    : { events: [], raids: [] };

  const { rotationBundle, bossFiles, unmatchedNames } = buildRaidRotation(master, events);

  fs.mkdirSync(outDir, { recursive: true });
  const rotPath = path.join(outDir, 'rotation_bundle.json');
  fs.writeFileSync(rotPath, JSON.stringify(rotationBundle));

  const bossesDir = path.join(outDir, 'bosses');
  fs.mkdirSync(bossesDir, { recursive: true });
  for (const [fname, payload] of Object.entries(bossFiles)) {
    fs.writeFileSync(path.join(bossesDir, fname), JSON.stringify(payload));
  }

  const rotBytes = fs.statSync(rotPath).size;
  console.log(
    `Built raid rotation: ${rotationBundle.rotation_keys.length} upcoming bosses (${(rotBytes / 1024).toFixed(1)} KB raw) + ${Object.keys(bossFiles).length} lazy boss files.`
  );
  if (unmatchedNames.length) {
    console.log(`Unmatched event titles (skipped): ${unmatchedNames.join(' | ')}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runCli();
}
