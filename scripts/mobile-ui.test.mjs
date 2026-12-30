// Mobile demo API contract test (Node, zero third-party deps).
// Full Vue component/sheet/back-stack rendering tests run in `npm --prefix frontend run test` (Vitest).
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { search: '' };
globalThis.window = { __demoFast: true };

const { createDemoApi } = await import('../frontend/src/shared/api/demo.js');

test('mobile demo API lifecycle: state -> startAccel -> applyRules -> history -> rollback -> setDnsMode -> stopAccel', async () => {
  const api = createDemoApi();
  const st = await api.getState();
  assert.ok(st.entries.length > 0, 'demo state has recommended entries');

  const m0 = await api.getMobileState();
  assert.equal(m0.vpn.running, false);
  assert.ok(Array.isArray(m0.applyLogTail));

  const started = await api.startAccel(st.entries, 'auto');
  assert.equal(started.ok, true);
  assert.equal(started.started, true);
  assert.equal(started.state.vpn.running, true);
  assert.ok(started.state.dnsLog.length > 0);

  const applied = await api.applyRules(st.entries.slice(0, 4), 'ipv4');
  assert.equal(applied.ok, true);
  assert.ok(applied.snapshotId);

  const hist = await api.getRuleHistory();
  assert.ok(hist.history.length >= 2);

  const rb = await api.rollbackRules(hist.history[1].id);
  assert.equal(rb.ok, true);

  const modeRes = await api.setDnsMode(true);
  assert.equal(modeRes.ok, true);
  assert.equal(modeRes.fullDevice, true);

  const dnsLog = await api.getDnsLog();
  assert.ok(Array.isArray(dnsLog.entries) && dnsLog.entries.length > 0);

  const stopped = await api.stopAccel();
  assert.equal(stopped.ok, true);
  assert.equal(stopped.state.vpn.running, false);
});
