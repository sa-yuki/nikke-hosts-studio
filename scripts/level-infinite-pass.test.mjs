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
const { selectDomains } = await import('../frontend/mobile/actions.js');
const { renderView: desktopConfig } = await import('../frontend/views/config.js');
const { renderView: mobileSettings } = await import('../frontend/mobile/views/settings.js');
const inventory = JSON.parse(await readFile(new URL('../internal/engine/testdata/level-infinite-pass-domains.json', import.meta.url), 'utf8'));
const passDomains = [...inventory.observed, ...inventory.productionSdk];
const expectedSelection = new Set(['nikke-jp.com', 'nikke-kr.com', 'nikke-en.com', 'cloud.nikke-kr.com', 'cos-dev.nikke-kr.com', ...passDomains]);

for (const platform of ['desktop', 'mobile']) {
  test(`${platform}: core and account shortcut selects every page dependency and renders the available count`, async () => {
    const st = await createDemoApi().getState();
    const state = platform === 'desktop' ? createInitialState() : createMobileState();
    state.st = st;
    state.subPage = 'config';
    const store = createStore(state);
    const selectCore = () => {
      if (platform === 'mobile') {
        selectDomains(store, 'core');
        return;
      }
      const listeners = new Map();
      globalThis.document = { addEventListener: (type, callback) => listeners.set(type, callback) };
      bindEvents(store);
      listeners.get('click')({ target: { closest: () => ({ dataset: { action: 'select-core' } }) } });
    };
    const render = platform === 'desktop' ? desktopConfig : mobileSettings;
    selectCore();
    assert.ok(state.scanReq.domains.has('pass.levelinfinite.com'), 'account portal must be selected');
    assert.deepEqual([...state.scanReq.domains].sort(), [...expectedSelection].sort(), 'shortcut includes every captured page and production SDK dependency');
    assert.ok(!state.scanReq.domains.has('www.blablalink.com'), 'shortcut includes shared resources without selecting the whole forum');
    let html = render(state);
    assert.match(html, /data-domain="pass\.levelinfinite\.com"/);
    assert.match(html, /账号登录/);
    assert.match(html, new RegExp(`核心与账号 ${expectedSelection.size} 项`));

    state.st = { ...st, domains: st.domains.filter((d) => d.domain === 'pass.levelinfinite.com') };
    selectCore();
    assert.equal(state.scanReq.domains.size, 1, 'shortcut selects only available domains');
    html = render(state);
    assert.match(html, /核心与账号 1 项/, 'label follows the available domains');

    state.st = { ...st, domains: st.domains.filter((d) => d.domain === 'common-web.intlgame.com') };
    selectCore();
    assert.deepEqual([...state.scanReq.domains], ['common-web.intlgame.com'], 'shared login SDK is included even when the core group is absent');
    assert.match(render(state), /核心与账号 1 项/);
  });
}

test('demo hosts clearing, backup preview and restore recognize every account dependency', async () => {
  const api = createDemoApi();
  await api.applyMapping(passDomains.map((domain) => ({ domain, ip: '43.174.32.193', family: 4 })));
  const before = await api.getState();
  for (const domain of passDomains) {
    assert.ok(before.current.some((r) => r.domain === domain), `${domain} must be displayed as managed`);
  }
  await api.clearHosts();
  const cleared = await api.getState();
  assert.equal(cleared.current.length, 0);
  for (const domain of passDomains) {
    assert.ok(!cleared.rawHostsLines.some((line) => line.includes(domain)), `${domain} must not remain after clearing`);
  }
  const name = cleared.backups[0].name;
  const backup = await api.previewBackup(name);
  for (const domain of passDomains) {
    assert.ok(backup.records.some((r) => r.domain === domain), `${domain} must appear in the backup preview`);
  }
  await api.restore(name);
  const restored = await api.getState();
  for (const domain of passDomains) {
    assert.ok(restored.current.some((r) => r.domain === domain), `${domain} must be restored`);
  }
});
