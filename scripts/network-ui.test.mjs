import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

globalThis.location = { search: '' };
globalThis.window = {};

const { fmtRate, ipRates, snapshotDiff } = await import('../frontend/src/shared/selectors/network.js');
const { createNetworkDemo } = await import('../frontend/src/shared/api/network-demo.js');

const entry = { domain: 'nikke-jp.com', ip: '43.174.12.42', family: 4 };

test('idle, missing processes and unavailable samples remain distinct', () => {
  assert.equal(fmtRate(null), '—');
  assert.equal(fmtRate(0), '0.00 MiB/s');
  assert.equal(fmtRate(NaN), '—');
  for (const status of ['stopped', 'warming', 'error', 'no_process', 'stale']) {
    assert.equal(ipRates({ running: true, status, rates: [{ ip: entry.ip, bps: 1024 }] }).size, 0);
  }
});

test('IP rows sum selected processes once without inventing domain attribution', () => {
  const m = {
    running: true,
    status: 'running',
    rates: [
      { pid: 7, name: 'game.exe', protocol: 'tcp', ip: entry.ip, bps: 1048576 },
      { pid: 8, name: 'launcher.exe', protocol: 'tcp', ip: entry.ip, bps: 524288 },
    ],
  };
  assert.equal(ipRates(m).get(entry.ip), 1572864);
});

test('share snapshot diff includes additions removals and changes', () => {
  const diff = snapshotDiff(
    { entries: [entry, { domain: 'nikke-kr.com', ip: '1.1.1.1' }] },
    { entries: [{ ...entry, ip: '8.8.8.8' }, { domain: 'cloud.nikke-kr.com', ip: '9.9.9.9' }] },
  );
  assert.equal(diff.length, 3);
  assert.deepEqual(diff.find((d) => d.domain === 'nikke-kr.com').after, []);
});

test('sharing UI source is explicit and contains offline recovery information', async () => {
  const src = await readFile(new URL('../frontend/src/desktop/views/network/LanDnsSharePanel.vue', import.meta.url), 'utf8');
  assert.match(src, /预览并开启/);
  assert.match(src, /睡眠/);
  assert.match(src, /DHCP/);
  assert.match(src, /iPhone/);
  assert.match(src, /私人 DNS/);
});

test('demo covers independent services and stale preview rejection', async () => {
  let entries = [entry];
  const api = createNetworkDemo(async () => ({ domains: [{ domain: entry.domain }], current: entries }));
  const preview = await api.previewSharing();
  entries = [{ ...entry, ip: '8.8.8.8' }];
  await assert.rejects(() => api.startSharing({ previewId: preview.snapshot.id }));
  const next = await api.previewSharing();
  await api.startSharing({ previewId: next.snapshot.id });
  await api.startMonitor({ processes: await api.getProcesses() });
  await api.stopMonitor();
  const s = await api.getDesktopState();
  assert.equal(s.sharing.running, true);
  assert.equal(s.monitor.running, false);
  await api.stopSharing();
  assert.equal((await api.getDesktopState()).sharing.running, false);

  // Recommended source, custom upstream, virtual adapter preview & self-test
  const recApi = createNetworkDemo(async () => ({
    domains: [{ domain: entry.domain }, { domain: 'cloud.nikke-kr.com' }],
    current: [entry],
    entries: [{ domain: 'cloud.nikke-kr.com', ip: '43.132.85.192', family: 4 }],
  }));
  const recPrev = await recApi.previewSharing({ source: 'recommended', includeVirtual: true });
  assert.equal(recPrev.source, 'recommended');
  assert.equal(recPrev.hasRecommended, true);
  assert.equal(recPrev.adapters.some((a) => a.virtual), true);
  await recApi.startSharing({
    adapterId: recPrev.adapters[0].id,
    previewId: recPrev.snapshot.id,
    source: 'recommended',
    customUpstream: ['223.5.5.5', '119.29.29.29'],
  });
  const live = await recApi.getDesktopState();
  assert.equal(live.sharing.source, 'recommended');
  assert.deepEqual(live.sharing.upstream, ['223.5.5.5', '119.29.29.29']);
  assert.ok(Array.isArray(live.sharing.recentHits) && live.sharing.recentHits.length > 0);
  const testRes = await recApi.testSharing();
  assert.equal(testRes.ok, true);
  assert.equal(testRes.upstreamOk, true);
  await recApi.stopSharing();
});

test('module share demo supports multi-client iOS formats, sources, stale rejection and independence', async () => {
  let current = [
    entry,
    { domain: 'jp-lobby.nikke-kr.com', ip: '2402:4e00::1', family: 6 },
    { domain: 'www.youtube.com', ip: '142.250.66.78', family: 4 },
  ];
  const recommended = [{ domain: 'cloud.nikke-kr.com', ip: '43.132.85.192', family: 4 }];
  const api = createNetworkDemo(async () => ({
    domains: [
      { domain: entry.domain },
      { domain: 'jp-lobby.nikke-kr.com' },
      { domain: 'www.youtube.com' },
      { domain: 'cloud.nikke-kr.com' },
    ],
    current,
    entries: recommended,
  }));

  const prev = await api.previewModuleShare({ source: 'hosts', includeDirectRules: true });
  assert.equal(prev.artifacts.length, 7);
  assert.deepEqual(prev.excludedDirect, ['www.youtube.com']);
  const stash = prev.artifacts.find((a) => a.id === 'stash');
  assert.match(stash.content, /'jp-lobby\.nikke-kr\.com': '2402:4e00::1'/);
  assert.doesNotMatch(stash.content, /www\.youtube\.com,DIRECT/);
  const egern = prev.artifacts.find((a) => a.id === 'egern');
  assert.match(egern.content, /- domain:\n      match: 'nikke-jp\.com'\n      policy: DIRECT/);
  assert.doesNotMatch(egern.content, /type: domain/);
  const clashOverride = prev.artifacts.find((a) => a.id === 'clash-override');
  assert.equal(clashOverride.filename, 'nikke-hosts-clash-override.js');
  assert.match(clashOverride.content, /function main\(config\)/);
  assert.match(clashOverride.content, /'DOMAIN,nikke-jp\.com,DIRECT'/);
  assert.doesNotMatch(clashOverride.content, /www\.youtube\.com,DIRECT/);
  const runMain = new Function(`${clashOverride.content}; return main;`)();
  const merged = runMain({
    dns: { enable: true },
    hosts: { 'existing.example': '1.1.1.1' },
    rules: ['DOMAIN,nikke-jp.com,DIRECT', 'MATCH,PROXY'],
  });
  assert.equal(merged.dns.enable, true);
  assert.equal(merged.dns['use-hosts'], true);
  assert.equal(merged.hosts['existing.example'], '1.1.1.1');
  assert.equal(merged.hosts['nikke-jp.com'], '43.174.12.42');
  assert.deepEqual(merged.rules, [
    'DOMAIN,jp-lobby.nikke-kr.com,DIRECT',
    'DOMAIN,nikke-jp.com,DIRECT',
    'MATCH,PROXY',
  ]);

  const recPrev = await api.previewModuleShare({ source: 'recommended', includeDirectRules: false });
  assert.equal(recPrev.source, 'recommended');
  assert.equal(recPrev.directRuleCount, 0);
  const clashProfile = recPrev.artifacts.find((a) => a.id === 'clash-profile');
  assert.match(clashProfile.content, /proxies: \[\]/);
  assert.match(clashProfile.content, /proxy-groups: \[\]/);
  assert.match(clashProfile.content, /MATCH,DIRECT/);
  assert.doesNotMatch(clashProfile.content, /DOMAIN,cloud\.nikke-kr\.com,DIRECT/);

  current = [{ domain: entry.domain, ip: '8.8.8.8', family: 4 }];
  await assert.rejects(() => api.startModuleShare({ source: 'hosts', previewId: prev.snapshot.id, includeDirectRules: true }));

  const fresh = await api.previewModuleShare({ source: 'hosts', includeDirectRules: true });
  await api.startModuleShare({ source: 'hosts', previewId: fresh.snapshot.id, includeDirectRules: true });
  await api.startSharing({ previewId: (await api.previewSharing()).snapshot.id });
  const running = await api.getDesktopState();
  assert.equal(running.moduleShare.running, true);
  assert.equal(running.sharing.running, true);
  assert.ok(running.moduleShare.artifacts.find((a) => a.id === 'shadowrocket').installUrl.startsWith('shadowrocket://install?module='));
  assert.ok(running.moduleShare.artifacts.find((a) => a.id === 'stash').installUrl.startsWith('stash://install-override?url='));
  assert.ok(running.moduleShare.artifacts.find((a) => a.id === 'clash-profile').installUrl.startsWith('clash://install-config?url='));
  const netVue = await readFile(new URL('../frontend/src/desktop/views/network/ModuleSharePanel.vue', import.meta.url), 'utf8');
  assert.match(netVue, /art\?\.id === 'clash-profile'[\s\S]*?art\.fileUrl/);

  await api.stopModuleShare();
  const after = await api.getDesktopState();
  assert.equal(after.moduleShare.running, false);
  assert.equal(after.sharing.running, true);
  await api.stopSharing();
});
