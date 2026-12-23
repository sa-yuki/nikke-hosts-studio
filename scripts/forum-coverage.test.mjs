import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

globalThis.location = { search: '' };
globalThis.window = {};

const { createDemoApi } = await import('../frontend/demo.js');
const { createStore } = await import('../frontend/core/store.js');
const { createInitialState } = await import('../frontend/core/state.js');
const { createMobileState } = await import('../frontend/mobile/state.js');
const { bindEvents } = await import('../frontend/actions/events.js');
const { toggleRegion } = await import('../frontend/mobile/actions.js');
const { groupedDomains, isManagedHost, hostsLineHasManagedHost } = await import('../frontend/core/constants.js');
const { renderView: desktopConfig } = await import('../frontend/views/config.js');
const { renderView: mobileSettings } = await import('../frontend/mobile/views/settings.js');
const inventory = JSON.parse(await readFile(new URL('../internal/engine/testdata/blablalink-domains.json', import.meta.url), 'utf8'));
const passInventory = JSON.parse(await readFile(new URL('../internal/engine/testdata/level-infinite-pass-domains.json', import.meta.url), 'utf8'));
const expectedForum = new Set([...inventory.observed, ...inventory.retained]);

for (const platform of ['desktop', 'mobile']) {
  test(`${platform}: forum group selects all captured dependencies and toggles them off`, async () => {
    const st = await createDemoApi().getState();
    const state = platform === 'desktop' ? createInitialState() : createMobileState();
    state.st = st;
    state.subPage = 'config';
    const store = createStore(state);
    const clickForum = () => {
      if (platform === 'mobile') {
        toggleRegion(store, 'forum');
        return;
      }
      const listeners = new Map();
      globalThis.document = { addEventListener: (type, callback) => listeners.set(type, callback) };
      bindEvents(store);
      listeners.get('click')({ target: { closest: () => ({ dataset: { action: 'toggle-region', group: 'forum' } }) } });
    };
    const render = platform === 'desktop' ? desktopConfig : mobileSettings;
    const groups = groupedDomains(st.domains);
    const forum = groups.find((g) => g.id === 'forum');
    assert.deepEqual(forum.domains.map((d) => d.domain).sort(), [...expectedForum].sort(), 'forum group must match the captured inventory');
    assert.equal(new Set(forum.domains.map((d) => d.domain)).size, forum.domains.length, 'shared dependencies appear once per group');
    const core = groups.find((g) => g.id === 'core');
    for (const domain of ['cdn-apac.onetrust.com', 'geolocation.onetrust.com', 'global.captcha.gtimg.com', 'sg-dr.intlgame.com']) {
      assert.ok(core.domains.some((d) => d.domain === domain), `${domain} keeps its original core membership`);
    }

    clickForum();
    assert.deepEqual([...state.scanReq.domains].sort(), [...expectedForum].sort(), 'actual forum action selects every dependency');
    assert.match(render(state), /data-group="forum" aria-pressed="true"/);
    clickForum();
    assert.equal(state.scanReq.domains.size, 0, 'second click deselects the complete group');
    assert.match(render(state), /data-group="forum" aria-pressed="false"/);

    state.st = { ...st, domains: st.domains.filter((d) => ['cdn-apac.onetrust.com', 'aws-na.intlgame.com', 'www.youtube.com'].includes(d.domain)) };
    state.scanReq.domains = new Set(['nikke-jp.com']);
    clickForum();
    assert.deepEqual([...state.scanReq.domains].sort(), ['cdn-apac.onetrust.com', 'aws-na.intlgame.com', 'www.youtube.com', 'nikke-jp.com'].sort(), 'only available dependencies are added while an unrelated selection survives');
    clickForum();
    assert.deepEqual([...state.scanReq.domains], ['nikke-jp.com'], 'deselecting forum leaves unrelated domains selected');
  });
}

test('managed-host helpers cover every account and forum dependency for preview highlighting', () => {
  const managed = [...expectedForum, ...passInventory.observed, ...passInventory.productionSdk];
  for (const domain of managed) {
    assert.ok(isManagedHost(domain), `${domain} must be recognized as managed`);
    assert.ok(hostsLineHasManagedHost(`43.174.32.193 ${domain} # keep`), `${domain} hosts line must be highlighted`);
  }
  assert.equal(hostsLineHasManagedHost('127.0.0.1 localhost'), false);
  assert.equal(hostsLineHasManagedHost('# 43.174.32.193 rumt-sg.com'), false);
  assert.equal(hostsLineHasManagedHost('43.174.32.193 unrelated.example.com'), false);
  assert.ok(hostsLineHasManagedHost('43.174.32.193 unrelated.example.com nikke-jp.com'), 'multi-host line with a managed alias must be highlighted');
});
