import { describe, expect, test } from 'vitest';
import { buildRaidRotation } from './build_raid_rotation.js';

const MOCK_MASTER = {
  schema_version: 3,
  gm_compact: { type_names: ['Normal'], cp_multipliers: [0.7903], pokemon: {}, moves: {} },
  catalogs: {
    'T5:HO_OH': {
      boss: { species: 'HO_OH', tier: 'T5', hp: 15000, shields: 0, types: ['Fire', 'Flying'], min_p_pp: 2 },
      weathers: ['NONE', 'PARTLY_CLOUDY'],
      levels: [30, 40, 50],
      counters: [{ id: 'C1', species: 'RAMPARDOS' }],
      pct_grid: [412, 526, 634, 789, 500, 600, 700, 850],
    },
    'T5:LUGIA': {
      boss: { species: 'LUGIA', tier: 'T5', hp: 15000, shields: 0, types: ['Psychic', 'Flying'], min_p_pp: 3 },
      weathers: ['NONE'],
      levels: [30, 40, 50],
      counters: [{ id: 'C1', species: 'DAWN_WINGS' }],
      pct_grid: [310, 390, 470, 580],
    },
    'T5:TORNADUS_THERIAN': {
      boss: { species: 'TORNADUS_THERIAN', tier: 'T5', hp: 15000, shields: 0, types: ['Flying'], min_p_pp: 2 },
      weathers: ['NONE'],
      levels: [30, 40, 50],
      counters: [{ id: 'C1', species: 'ZEKROM' }],
      pct_grid: [420, 530, 640, 790],
    },
    'T5:THUNDURUS_THERIAN': {
      boss: { species: 'THUNDURUS_THERIAN', tier: 'T5', hp: 15000, shields: 0, types: ['Electric', 'Flying'], min_p_pp: 2 },
      weathers: ['NONE'],
      levels: [30, 40, 50],
      counters: [{ id: 'C1', species: 'MAMOSWINE' }],
      pct_grid: [410, 510, 610, 760],
    },
    'T5:LANDORUS_THERIAN': {
      boss: { species: 'LANDORUS_THERIAN', tier: 'T5', hp: 15000, shields: 0, types: ['Ground', 'Flying'], min_p_pp: 2 },
      weathers: ['NONE'],
      levels: [30, 40, 50],
      counters: [{ id: 'C1', species: 'MAMOSWINE' }],
      pct_grid: [550, 680, 810, 960],
    },
    'SUPER_MEGA:MEGA_SKARMORY': {
      boss: { species: 'MEGA_SKARMORY', tier: 'SUPER_MEGA', hp: 25000, shields: 8, types: ['Steel', 'Flying'], min_p_pp: 4 },
      weathers: ['NONE'],
      levels: [30, 40, 50],
      counters: [{ id: 'C1', species: 'BLACEPHALON' }],
      pct_grid: [210, 270, 330, 440],
    },
    'SHADOW_T5:DIALGA': {
      boss: { species: 'DIALGA', tier: 'SHADOW_T5', hp: 15000, shields: 0, types: ['Steel', 'Dragon'], min_p_pp: 3 },
      weathers: ['NONE'],
      levels: [30, 40, 50],
      counters: [{ id: 'C1', species: 'PRIMAL_GROUDON' }],
      pct_grid: [350, 440, 530, 670],
    },
    'PRIMAL:PRIMAL_GROUDON': {
      boss: { species: 'PRIMAL_GROUDON', tier: 'PRIMAL', hp: 22500, shields: 0, types: ['Ground', 'Fire'], min_p_pp: 3 },
      weathers: ['NONE'],
      levels: [30, 40, 50],
      counters: [{ id: 'C1', species: 'PRIMAL_KYOGRE' }],
      pct_grid: [380, 480, 580, 710],
    },
  },
};

describe('buildRaidRotation', () => {
  test('extracts upcoming T5, multi-boss Therian trio, Super Mega, and Shadow T5 bosses and compacts pct_summary', () => {
    const snapshot = {
      generatedAt: '2026-12-14T00:00:00.000Z',
      raids: [
        { name: 'Pyukumuku', tier: '3-Star Raids' },
        { name: 'Shadow Dialga', tier: '5-Star Raids' },
      ],
      events: [
        {
          name: 'Ho-Oh in 5-star Raid Battles',
          eventType: 'raid-battles',
          start: '2026-12-16T06:00:00.000',
          end: '2026-12-22T22:00:00.000',
        },
        {
          name: 'Mega Skarmory in Mega Raids',
          eventType: 'raid-battles',
          start: '2026-12-16T06:00:00.000',
          end: '2026-12-22T22:00:00.000',
        },
        {
          name: 'Tornadus, Thundurus, and Landorus (Therian Formes) in 5-star Raid Battles',
          eventType: 'raid-battles',
          start: '2026-12-30T06:00:00.000',
          end: '2027-01-05T22:00:00.000',
        },
        {
          name: 'Old Boss Raid Day',
          eventType: 'raid-day',
          start: '2025-01-01T14:00:00.000',
          end: '2025-01-01T17:00:00.000',
        },
      ],
    };

    const { rotationBundle, bossFiles } = buildRaidRotation(MOCK_MASTER, snapshot, {
      now: Date.parse('2026-12-15T12:00:00.000Z'),
      windowDays: 35,
    });

    expect(rotationBundle.schema_version).toBe(4);
    expect(rotationBundle.rotation_keys).toEqual(
      expect.arrayContaining([
        'SHADOW_T5:DIALGA',
        'T5:HO_OH',
        'SUPER_MEGA:MEGA_SKARMORY',
        'T5:TORNADUS_THERIAN',
        'T5:THUNDURUS_THERIAN',
        'T5:LANDORUS_THERIAN',
      ])
    );
    expect(rotationBundle.catalogs['PRIMAL:PRIMAL_GROUDON']).toBeUndefined();
    expect(rotationBundle.boss_index).toHaveLength(Object.keys(MOCK_MASTER.catalogs).length);

    // Lean pct_summary takes only first moveset x NONE weather slice (4 ints per counter)
    expect(rotationBundle.catalogs['T5:HO_OH'].pct_summary).toEqual([412, 526, 634, 789]);
    expect(rotationBundle.catalogs['T5:HO_OH'].pct_grid).toBeUndefined();

    // Per-boss files emitted for all bosses including historical ones
    expect(bossFiles['PRIMAL_PRIMAL_GROUDON.json']).toBeDefined();
    expect(bossFiles['T5_LUGIA.json'].pct_summary).toEqual([310, 390, 470, 580]);
  });

  test('falls back to evergreen anchors when snapshot has no matching raid events', () => {
    const { rotationBundle } = buildRaidRotation(MOCK_MASTER, { events: [], raids: [] });
    expect(rotationBundle.rotation_keys).toContain('PRIMAL:PRIMAL_GROUDON');
    expect(Object.keys(rotationBundle.catalogs).length).toBeGreaterThanOrEqual(1);
  });

  test('prunes stale raids[] entries whose event window ended after snapshot generatedAt and avoids Primal fallback on non-empty rotations', () => {
    const snapshot = {
      generatedAt: '2026-12-21T14:00:00.000Z',
      raids: [
        { name: 'Ho-Oh', tier: '5-Star Raids' },
        { name: 'Shadow Dialga', tier: '5-Star Raids' },
      ],
      events: [
        {
          name: 'Ho-Oh in 5-star Raid Battles',
          eventType: 'raid-battles',
          start: '2026-12-16T06:00:00.000',
          end: '2026-12-22T22:00:00.000',
        },
        {
          name: 'Lugia in 5-star Raid Battles',
          eventType: 'raid-battles',
          start: '2026-12-23T06:00:00.000',
          end: '2026-12-29T22:00:00.000',
        },
      ],
    };
    const { rotationBundle } = buildRaidRotation(MOCK_MASTER, snapshot, {
      now: Date.parse('2026-12-27T12:00:00.000Z'),
      windowDays: 35,
    });
    expect(rotationBundle.rotation_keys).toEqual(['SHADOW_T5:DIALGA', 'T5:LUGIA']);
    expect(rotationBundle.rotation_keys).not.toContain('T5:HO_OH');
    expect(rotationBundle.rotation_keys).not.toContain('PRIMAL:PRIMAL_GROUDON');
  });
});
