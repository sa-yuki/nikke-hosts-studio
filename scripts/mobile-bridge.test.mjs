// WebView ↔ mobile 桥接契约测试（Node，无第三方依赖）：
// 用假的 window.NikkeNative 验证 frontend/api.js 的 method、reqJSON 载荷、错误回包与事件分发，
// 与 Go 端 mobile.Engine.Call 的约定逐项对齐。运行：node --test scripts/mobile-bridge.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

const calls = [];
let responders = new Map();

function reset() {
  calls.length = 0;
  responders = new Map();
}

function respondFor(method, fn) { responders.set(method, fn); }

// demo.js 在模块顶层会读 location.search（api.js 静态导入它），Node 里补一个最小桩。
globalThis.location = { search: '' };

// 模拟 Android 侧 EngineBridge：invoke 后异步（下一微任务）调用 __nikkeMobile.resolve。
globalThis.window = {
  NikkeNative: {
    invoke(id, method, reqJson) {
      calls.push({ id, method, reqJson });
      const responder = responders.get(method);
      queueMicrotask(() => {
        const send = (payload, error = '') => {
          const json = payload === undefined ? '' : JSON.stringify(payload);
          globalThis.window.__nikkeMobile.resolve(id, json, error);
        };
        if (!responder) { send({ ok: true }); return; }
        responder(reqJson, send);
      });
    },
  },
};

const { api, onEvent, isDemo, isMobile } = await import('../frontend/src/shared/api/bridge.js');

test('识别为移动端桥而非演示模式', () => {
  assert.equal(isMobile, true);
  assert.equal(isDemo, false);
  assert.equal(typeof globalThis.window.__nikkeMobile.resolve, 'function');
  assert.equal(typeof globalThis.window.__nikkeMobile.event, 'function');
});

test('getState / scan 的 method 与 JSON 入参', async () => {
  reset();
  respondFor('GetState', (json, send) => send({ version: '1.0.0', mode: 'auto' }));
  respondFor('Scan', (json, send) => send({ entries: [{ domain: 'nikke-jp.com', ip: '43.174.12.42', family: 4 }] }));

  const state = await api.getState();
  assert.deepEqual(state, { version: '1.0.0', mode: 'auto' });
  assert.equal(calls[0].method, 'GetState');
  assert.equal(calls[0].reqJson, '');

  const req = { domains: ['nikke-jp.com', 'nikke-kr.com'], mode: 'auto', speed: true };
  const res = await api.scan(req);
  assert.equal(calls[1].method, 'Scan');
  assert.deepEqual(JSON.parse(calls[1].reqJson), req);
  assert.deepEqual(res, { entries: [{ domain: 'nikke-jp.com', ip: '43.174.12.42', family: 4 }] });
  assert.ok(calls[1].id > calls[0].id);
});

test('方法参数整理成 mobile.Call 约定载荷', async () => {
  reset();
  await api.saveMode('ipv4');
  await api.cancel();
  await api.addV6Seed('nikke-jp.com', '240e:353:3002:c600::1');
  await api.removeV6Seed('nikke-jp.com', '240e:353:3002:c600::1');
  await api.setSpeedPath('/prdenv/154-b81bacd0d4/StandaloneWindows64/pck/core/154.8.b19/catalog.ndb');
  await api.setSpeedPath('0');
  await api.testDNS(4);
  await api.checkDefaults();

  assert.deepEqual(calls.map((c) => c.method), [
    'SaveMode', 'Cancel', 'AddV6Seed', 'RemoveV6Seed', 'SetSpeedPath', 'SetSpeedPath', 'TestDNS', 'CheckDefaults',
  ]);
  assert.deepEqual(JSON.parse(calls[0].reqJson), { mode: 'ipv4' });
  assert.deepEqual(JSON.parse(calls[1].reqJson), {});
  assert.deepEqual(JSON.parse(calls[2].reqJson), { domain: 'nikke-jp.com', ip: '240e:353:3002:c600::1' });
  assert.deepEqual(JSON.parse(calls[3].reqJson), { domain: 'nikke-jp.com', ip: '240e:353:3002:c600::1' });
  assert.deepEqual(JSON.parse(calls[4].reqJson), { path: '/prdenv/154-b81bacd0d4/StandaloneWindows64/pck/core/154.8.b19/catalog.ndb' });
  assert.deepEqual(JSON.parse(calls[5].reqJson), { path: '0' });
  assert.deepEqual(JSON.parse(calls[6].reqJson), { family: 4 });
  assert.equal(calls[7].reqJson, '');
});

test('testIPv6Egress 解包为布尔值', async () => {
  reset();
  respondFor('TestIPv6Egress', (json, send) => send({ ipv6: true }));
  assert.equal(await api.testIPv6Egress(), true);
  respondFor('TestIPv6Egress', (json, send) => send({ ipv6: false }));
  assert.equal(await api.testIPv6Egress(), false);
  assert.equal(calls[0].method, 'TestIPv6Egress');
  assert.equal(calls[0].reqJson, '');
});

test('原生错误回包 reject 且保留错误信息', async () => {
  reset();
  respondFor('SaveMode', (json, send) => send('', '未知的 IP 模式'));
  await assert.rejects(() => api.saveMode('bogus'), /未知的 IP 模式/);
});

test('桌面专属方法经桥转发并透传移动端错误', async () => {
  reset();
  const msg = '移动端不支持直接写入系统 hosts，请使用加速规则';
  for (const m of ['Apply', 'Restore', 'ClearHosts', 'PreviewBackup', 'ApplyMapping']) {
    respondFor(m, (json, send) => send('', msg));
  }
  await assert.rejects(() => api.apply([]), /请使用加速规则/);
  await assert.rejects(() => api.restore('hosts-1.bak'), /请使用加速规则/);
  await assert.rejects(() => api.clearHosts(), /请使用加速规则/);
  await assert.rejects(() => api.previewBackup('hosts-1.bak'), /请使用加速规则/);
  await assert.rejects(() => api.applyMapping([]), /请使用加速规则/);

  assert.deepEqual(calls.map((c) => c.method), ['Apply', 'Restore', 'ClearHosts', 'PreviewBackup', 'ApplyMapping']);
  assert.deepEqual(JSON.parse(calls[1].reqJson), { name: 'hosts-1.bak' });
  assert.deepEqual(JSON.parse(calls[3].reqJson), { name: 'hosts-1.bak' });
});

test('事件分发、JSON 解析、多监听与退订', () => {
  const got = [];
  const off1 = onEvent('engine:log', (p) => got.push(['a', p]));
  const off2 = onEvent('engine:log', (p) => got.push(['b', p]));
  const offProgress = onEvent('engine:progress', (p) => got.push(['p', p]));

  window.__nikkeMobile.event('engine:log', JSON.stringify('第一行'));
  window.__nikkeMobile.event('engine:progress', JSON.stringify({ percent: 40, phase: 'dns' }));
  window.__nikkeMobile.event('unknown:event', '{}');
  assert.deepEqual(got, [['a', '第一行'], ['b', '第一行'], ['p', { percent: 40, phase: 'dns' }]]);

  off1();
  window.__nikkeMobile.event('engine:log', JSON.stringify('第二行'));
  assert.deepEqual(got.at(-1), ['b', '第二行']);

  off2();
  window.__nikkeMobile.event('engine:log', JSON.stringify('第三行'));
  assert.equal(got.length, 4);

  window.__nikkeMobile.event('engine:progress', 'not-json');
  assert.deepEqual(got.at(-1), ['p', 'not-json']);
  offProgress();
});

test('移动端本地方法走同一桥（规则 / 加速 / 历史 / 日志 / 设置）', async () => {
  reset();
  respondFor('GetMobileState', (json, send) => send({ vpn: { running: false, available: false } }));
  respondFor('StartAccel', (json, send) => send({ ok: true, started: true }));
  respondFor('ApplyRules', (json, send) => send({ ok: true, snapshotId: '20261216-102000-001' }));
  respondFor('GetRuleHistory', (json, send) => send({ history: [] }));
  respondFor('RollbackRules', (json, send) => send({ ok: true }));
  respondFor('GetDnsLog', (json, send) => send({ entries: [] }));

  const entries = [{ domain: 'nikke-jp.com', ip: '43.174.12.42', family: 4 }];
  const state = await api.getMobileState();
  assert.deepEqual(state, { vpn: { running: false, available: false } });

  const started = await api.startAccel(entries, 'auto');
  assert.equal(started.started, true);

  const stopped = await api.stopAccel();
  assert.deepEqual(stopped, { ok: true });

  const applied = await api.applyRules(entries, 'ipv4');
  assert.equal(applied.snapshotId, '20261216-102000-001');

  await api.getRuleHistory();
  await api.rollbackRules('20261216-102000-001');
  await api.getDnsLog();
  await api.openVpnSettings();

  assert.deepEqual(calls.map((c) => c.method), [
    'GetMobileState', 'StartAccel', 'StopAccel', 'ApplyRules',
    'GetRuleHistory', 'RollbackRules', 'GetDnsLog', 'OpenVpnSettings',
  ]);
  assert.equal(calls[0].reqJson, '');
  assert.deepEqual(JSON.parse(calls[1].reqJson), { entries, mode: 'auto' });
  assert.deepEqual(JSON.parse(calls[2].reqJson), {});
  assert.deepEqual(JSON.parse(calls[3].reqJson), { entries, mode: 'ipv4' });
  assert.deepEqual(JSON.parse(calls[4].reqJson), {});
  assert.deepEqual(JSON.parse(calls[5].reqJson), { id: '20261216-102000-001' });
  assert.deepEqual(JSON.parse(calls[6].reqJson), {});
  assert.deepEqual(JSON.parse(calls[7].reqJson), {});
});

test('未传 mode 时 startAccel / applyRules 不发送 mode 字段', async () => {
  reset();
  const entries = [{ domain: 'nikke-kr.com', ip: '43.132.85.192', family: 4 }];
  await api.startAccel(entries);
  await api.applyRules(entries);
  assert.deepEqual(JSON.parse(calls[0].reqJson), { entries });
  assert.deepEqual(JSON.parse(calls[1].reqJson), { entries });
});

test('本地方法错误（如 VPN 未接入）原样 reject', async () => {
  reset();
  respondFor('StartAccel', (json, send) => send('', 'VPN 加速服务尚未接入'));
  await assert.rejects(() => api.startAccel([]), /VPN 加速服务尚未接入/);
});

test('setDnsMode 走 SetDnsMode 本地方法并携带 fullDevice', async () => {
  reset();
  respondFor('SetDnsMode', (json, send) => send({ ok: true, fullDevice: true }));
  const res = await api.setDnsMode(true);
  assert.equal(calls[0].method, 'SetDnsMode');
  assert.deepEqual(JSON.parse(calls[0].reqJson), { fullDevice: true });
  assert.equal(res.fullDevice, true);

  reset();
  respondFor('SetDnsMode', (json, send) => send({ ok: true, fullDevice: false }));
  await api.setDnsMode(0);
  assert.deepEqual(JSON.parse(calls[0].reqJson), { fullDevice: false });
});

test('保留 invoke 扩展入口（供移动端本地方法使用）', async () => {
  reset();
  respondFor('GetMobileState', (json, send) => send({ vpn: null }));
  const res = await api.invoke('GetMobileState', {});
  assert.deepEqual(res, { vpn: null });
  assert.equal(calls[0].method, 'GetMobileState');
  assert.equal(calls[0].reqJson, '{}');
});

test('原生 invoke 同步抛错时 reject', async () => {
  reset();
  const original = window.NikkeNative.invoke;
  window.NikkeNative.invoke = () => { throw new Error('bridge gone'); };
  try {
    await assert.rejects(() => api.cancel(), /bridge gone/);
  } finally {
    window.NikkeNative.invoke = original;
  }
});
