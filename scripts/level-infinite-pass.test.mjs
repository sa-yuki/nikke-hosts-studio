import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

globalThis.location = { search: '' };
globalThis.window = {};

const { createDemoApi } = await import('../frontend/src/shared/api/demo.js');
const { CORE_DOMAINS } = await import('../frontend/src/shared/constants/domains.js');
const inventory = JSON.parse(await readFile(new URL('../internal/engine/testdata/level-infinite-pass-domains.json', import.meta.url), 'utf8'));
const passDomains = [...inventory.observed, ...inventory.productionSdk];
const expectedSelection = new Set(['nikke-jp.com', 'nikke-kr.com', 'nikke-en.com', 'cloud.nikke-kr.com', 'cos-dev.nikke-kr.com', ...passDomains]);

test('core and account shortcut selects every page dependency without grabbing the entire forum', async () => {
  const st = await createDemoApi().getState();
  const available = st.domains.map((d) => d.domain);
  const selected = new Set(CORE_DOMAINS.filter((d) => available.includes(d)));
  assert.ok(selected.has('pass.levelinfinite.com'), 'account portal must be selected');
  assert.deepEqual([...selected].sort(), [...expectedSelection].sort(), 'shortcut includes every captured page and production SDK dependency');
  assert.ok(!selected.has('www.blablalink.com'), 'shortcut includes shared resources without selecting the whole forum');
});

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
