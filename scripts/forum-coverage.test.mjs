import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

globalThis.location = { search: '' };
globalThis.window = {};

const { createDemoApi } = await import('../frontend/src/shared/api/demo.js');
const { groupedDomains, isManagedHost, hostsLineHasManagedHost } = await import('../frontend/src/shared/constants/domains.js');
const inventory = JSON.parse(await readFile(new URL('../internal/engine/testdata/blablalink-domains.json', import.meta.url), 'utf8'));
const passInventory = JSON.parse(await readFile(new URL('../internal/engine/testdata/level-infinite-pass-domains.json', import.meta.url), 'utf8'));
const expectedForum = new Set([...inventory.observed, ...inventory.retained]);

test('forum group includes every captured dependency while keeping core membership intact', async () => {
  const st = await createDemoApi().getState();
  const groups = groupedDomains(st.domains);
  const forum = groups.find((g) => g.id === 'forum');
  assert.deepEqual(forum.domains.map((d) => d.domain).sort(), [...expectedForum].sort(), 'forum group must match the captured inventory');
  assert.equal(new Set(forum.domains.map((d) => d.domain)).size, forum.domains.length, 'shared dependencies appear once per group');

  const core = groups.find((g) => g.id === 'core');
  for (const domain of ['cdn-apac.onetrust.com', 'geolocation.onetrust.com', 'global.captcha.gtimg.com', 'sg-dr.intlgame.com']) {
    assert.ok(core.domains.some((d) => d.domain === domain), `${domain} keeps its original core membership`);
  }

  // Simulate region toggle semantics shared across desktop and mobile stores
  const selected = new Set();
  const toggleGroup = (list) => {
    const allOn = list.every((d) => selected.has(d.domain));
    for (const d of list) {
      if (allOn) selected.delete(d.domain);
      else selected.add(d.domain);
    }
  };
  toggleGroup(forum.domains);
  assert.deepEqual([...selected].sort(), [...expectedForum].sort());
  toggleGroup(forum.domains);
  assert.equal(selected.size, 0);
});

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
