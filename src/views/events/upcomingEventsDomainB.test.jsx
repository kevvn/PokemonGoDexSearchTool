import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test, vi } from 'vitest';
import {
  EVENT_HUB_TABS,
  useEventsHubController,
} from '../../controllers/useEventsHubController';
import { FALLBACK_SPRITE } from '../../models/spriteUrls';
import SearchRecipeCard from '../shared/SearchRecipeCard';
import PokemonSprite from '../shared/PokemonSprite';
import UpcomingEventCard from './UpcomingEventCard';
import EventsHubView from './EventsHubView';

function renderHookOnce(useHook, ...args) {
  let result;
  function Probe() {
    result = useHook(...args);
    return null;
  }
  renderToStaticMarkup(React.createElement(Probe));
  return result;
}

describe('Domain B Tier-5 hardening — controllers & shared/event views', () => {
  test('Bug B1: useEventsHubController safely handles prototype keys, null options, non-focusable refs, and keyboard nav', () => {
    const hub = renderHookOnce(useEventsHubController, {});
    expect(hub.activeSubTab).toBe('upcoming');
    expect(Object.getPrototypeOf(hub.tabRefHandlers)).toBeNull();

    // Prototype keys must never resolve Object.prototype methods or throw
    for (const key of ['toString', 'constructor', 'valueOf', 'hasOwnProperty', '__proto__']) {
      expect(() => hub.selectSubTab(key, { focus: true })).not.toThrow();
    }

    // Null options and malformed refs must not throw
    expect(() => hub.selectSubTab('upcoming', null)).not.toThrow();
    hub.tabRefHandlers.upcoming({ notFocusable: true });
    expect(() => hub.selectSubTab('upcoming', { focus: true })).not.toThrow();
    hub.tabRefHandlers.upcoming({ focus: () => {}, scrollIntoView: true });
    expect(() => hub.selectSubTab('upcoming', { focus: true })).not.toThrow();

    // Valid focusable ref receives focus() and scrollIntoView()
    const focusSpy = vi.fn();
    const scrollSpy = vi.fn();
    hub.tabRefHandlers['events-db']({ focus: focusSpy, scrollIntoView: scrollSpy });
    hub.selectSubTab('events-db', { focus: true });
    expect(focusSpy).toHaveBeenCalledTimes(1);
    expect(scrollSpy).toHaveBeenCalledTimes(1);

    // Keyboard navigation wraps cleanly across EVENT_HUB_TABS
    const lastTabId = EVENT_HUB_TABS[EVENT_HUB_TABS.length - 1].id;
    const lastFocusSpy = vi.fn();
    hub.tabRefHandlers[lastTabId]({ focus: lastFocusSpy, scrollIntoView: vi.fn() });
    const preventDefault = vi.fn();
    hub.handleTabKeyDown({ key: 'ArrowLeft', preventDefault }, 0);
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(lastFocusSpy).toHaveBeenCalledTimes(1);

    const endFocusSpy = vi.fn();
    hub.tabRefHandlers[lastTabId]({ focus: endFocusSpy, scrollIntoView: vi.fn() });
    hub.handleTabKeyDown({ key: 'End', preventDefault }, 1);
    expect(endFocusSpy).toHaveBeenCalledTimes(1);

    const homeFocusSpy = vi.fn();
    hub.tabRefHandlers.upcoming({ focus: homeFocusSpy, scrollIntoView: vi.fn() });
    hub.handleTabKeyDown({ key: 'Home', preventDefault }, 3);
    expect(homeFocusSpy).toHaveBeenCalledTimes(1);
  });

  test('Bug B2: SearchRecipeCard blocks prototype-key accent CSS injection, null speciesIds, and ## double-hash', () => {
    for (const accent of ['toString', 'constructor', 'valueOf', 'hasOwnProperty', '__proto__', 'unknown']) {
      const html = renderToStaticMarkup(
        React.createElement(SearchRecipeCard, {
          badge: 'Test',
          title: 'Prototype Accent Test',
          searchString: 'shiny',
          accent,
        })
      );
      expect(html).toContain('pogo-glass-card');
      expect(html).toContain('bg-[#0d7da8] text-white');
      expect(html).not.toContain('[native code]');
      expect(html).not.toContain('[object Object]');
    }

    const nullSpeciesHtml = renderToStaticMarkup(
      React.createElement(SearchRecipeCard, {
        badge: 'Test',
        title: 'Null Species',
        searchString: 'shiny',
        speciesIds: null,
        onSelectSpeciesInGrid: () => {},
      })
    );
    expect(nullSpeciesHtml).toContain('Null Species');
    expect(nullSpeciesHtml).not.toContain('Open species in Pokédex Grid');

    const hashedTagHtml = renderToStaticMarkup(
      React.createElement(SearchRecipeCard, {
        badge: 'Test',
        title: 'Hashed Tag',
        tagSuggestion: '##OP-2xXfer',
        searchString: 'shiny',
      })
    );
    expect(hashedTagHtml).toContain('#OP-2xXfer');
    expect(hashedTagHtml).not.toContain('##');
  });

  test('Bug B3: EventsHubView panel ref applies hidden="until-found" for inactive panels, removes it for active panel, and wires beforematch', () => {
    let capturedTree = null;
    function HubProbe() {
      capturedTree = EventsHubView.type({
        pokemonList: [],
        customTagMap: null,
        onLoadSearchString: () => {},
        onSelectSpeciesInGrid: () => {},
      });
      return capturedTree;
    }

    const html = renderToStaticMarkup(React.createElement(HubProbe));
    expect(html).toContain('24h Rolling Safe');
    expect(html).toContain('data-tab-id="events-db"');

    // Walk rendered tree to locate the real panel elements and their attachPanelBeforeMatch ref callback
    const panelRefs = new Map();
    const walk = (node) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        for (const item of node) walk(item);
        return;
      }
      if (node.props?.['data-tab-id'] && typeof node.props?.ref === 'function') {
        panelRefs.set(node.props['data-tab-id'], node.props.ref);
      }
      if (node.props?.children) walk(node.props.children);
    };
    walk(capturedTree);

    expect(panelRefs.has('upcoming')).toBe(true);
    expect(panelRefs.has('events-db')).toBe(true);

    const makeMockPanel = (tabId) => {
      const attrs = new Map();
      const listeners = new Map();
      return {
        dataset: { tabId },
        attrs,
        listeners,
        setAttribute: (k, v) => attrs.set(k, String(v)),
        removeAttribute: (k) => attrs.delete(k),
        getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
        addEventListener: (evt, fn) => listeners.set(evt, fn),
        removeEventListener: (evt, fn) => {
          if (listeners.get(evt) === fn) listeners.delete(evt);
        },
      };
    };

    const inactivePanel = makeMockPanel('events-db');
    const cleanupInactive = panelRefs.get('events-db')(inactivePanel);
    expect(inactivePanel.getAttribute('hidden')).toBe('until-found');
    expect(typeof inactivePanel.listeners.get('beforematch')).toBe('function');
    expect(() => inactivePanel.listeners.get('beforematch')()).not.toThrow();
    expect(typeof cleanupInactive).toBe('function');
    cleanupInactive();
    expect(inactivePanel.listeners.has('beforematch')).toBe(false);

    const activePanel = makeMockPanel('upcoming');
    activePanel.setAttribute('hidden', 'until-found');
    const cleanupActive = panelRefs.get('upcoming')(activePanel);
    expect(activePanel.getAttribute('hidden')).toBeNull();
    expect(typeof cleanupActive).toBe('function');
    cleanupActive();
  });

  test('Bug B4: UpcomingEventCard.formatEventSchedule aligns with filterUpcomingEventsWindow on inverted unscheduled dates and dateKey-only events', () => {
    const invertedEvent = {
      id: 'inverted-unscheduled',
      name: 'Inverted Schedule Event',
      eventType: 'event',
      heading: 'Event',
      startRaw: '2026-12-10T18:00:00.000',
      endRaw: '2026-12-09T18:00:00.000',
      startDateKey: '2026-12-10',
      endDateKey: '2026-12-09',
      status: 'unscheduled',
      countdownLabel: 'Schedule TBA',
      featuredPokemon: [],
      bonuses: [],
      specialMoves: [],
      promoCodes: [],
    };
    const invertedHtml = renderToStaticMarkup(
      React.createElement(UpcomingEventCard, {
        event: invertedEvent,
        tagSuggestions: null,
        searchRecipes: [],
      })
    );
    expect(invertedHtml).toContain('Schedule TBA');
    expect(invertedHtml).toContain('Dates pending official announcement');
    expect(invertedHtml).not.toContain('Dec 10');

    const dateKeyOnlyEvent = {
      id: 'datekey-only-upcoming',
      name: 'DateKey Only Upcoming Event',
      eventType: 'event',
      heading: 'Event',
      startRaw: null,
      endRaw: null,
      startDateKey: '2026-12-10',
      endDateKey: '2026-12-12',
      status: 'upcoming',
      countdownLabel: 'Starts in 2d',
      featuredPokemon: [],
      bonuses: [],
      specialMoves: [],
      promoCodes: [],
    };
    const dateKeyHtml = renderToStaticMarkup(
      React.createElement(UpcomingEventCard, {
        event: dateKeyOnlyEvent,
        tagSuggestions: null,
        searchRecipes: [],
      })
    );
    expect(dateKeyHtml).toContain('Dec 10');
    expect(dateKeyHtml).toContain('Dec 12');
    expect(dateKeyHtml).not.toContain('Schedule TBA');
  });

  test('Bug B6: PokemonSprite tolerates non-string truthy src and fallbackSrc without throwing TypeError', () => {
    expect(FALLBACK_SPRITE.startsWith('data:image/svg+xml,')).toBe(true);
    for (const badSrc of [12345, {}, [], true]) {
      const html = renderToStaticMarkup(
        React.createElement(PokemonSprite, {
          src: badSrc,
          fallbackSrc: 999,
          alt: 'Pikachu',
        })
      );
      expect(html).toContain('src="data:image/svg+xml,');
      expect(html).not.toContain('crossorigin');
      expect(html).toContain('alt="Pikachu"');
    }
  });
});
