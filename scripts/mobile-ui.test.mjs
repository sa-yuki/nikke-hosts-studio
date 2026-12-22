// 移动端界面渲染冒烟测试（Node，无第三方依赖）：
// 用纯函数视图在多种状态（待机 / 扫描中 / 结果 / 弹层 / 浅深主题数据）下渲染一遍，
// 确认不抛错、不出现 undefined / NaN / [object Object] 之类的脏输出，并校验移动端演示 API 的契约。
// 运行：node --test scripts/mobile-ui.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

// demo.js 在模块顶层会读 location.search 与 window（api.js 静态导入它），Node 里补最小桩。
globalThis.location = { search: '' };
globalThis.window = {};

const { createMobileState } = await import('../frontend/mobile/state.js');
const { renderPage } = await import('../frontend/mobile/views/index.js');
const { renderSheet } = await import('../frontend/mobile/views/sheets.js');
const { topbarHTML, tabbarHTML, busyHTML } = await import('../frontend/mobile/ui.js');
const { rulesCompare, entriesFromRules, entriesForAccel, pendingRuleCount, dnsStats } = await import('../frontend/mobile/selectors.js');
const { createDemoApi } = await import('../frontend/demo.js');

const DOMAINS = [
  ['nikke-jp.com', '主域名', 'core', false],
  ['nikke-kr.com', '主域名', 'core', false],
  ['cloud.nikke-kr.com', '资源下载', 'core', true],
  ['global-lobby.nikke-kr.com', '国际服网关', 'global', false],
  ['jp-lobby.nikke-kr.com', '日服网关', 'jp', false],
  ['hmt-lobby.nikke-kr.com', '港澳台网关', 'hmt', false],
].map(([domain, role, group, needSpeed]) => ({ domain, role, group, needSpeed }));

const ENTRIES = [
  { domain: 'nikke-jp.com', ip: '43.174.12.42', family: 4 },
  { domain: 'nikke-kr.com', ip: '43.174.12.42', family: 4 },
  { domain: 'cloud.nikke-kr.com', ip: '13.249.231.3', family: 4 },
  { domain: 'global-lobby.nikke-kr.com', ip: '43.174.250.69', family: 4 },
  { domain: 'jp-lobby.nikke-kr.com', ip: '43.174.250.69', family: 4 },
  { domain: 'hmt-lobby.nikke-kr.com', ip: '240d:c010:81:2:2c00::3c', family: 6 },
];

const ST = {
  version: '1.3.0', mode: 'auto', domains: DOMAINS,
  entries: ENTRIES,
  recommendedText: '# 注释行\n43.174.12.42 nikke-jp.com\n',
  recommendedTime: '2026-12-16 18:02:11', hasRecommended: true,
  ipv6Available: true,
  v6Seeds: [{ domain: 'nikke-jp.com', ip: '2408:8710:1040:2::9', builtin: false }],
  builtinV6: [{ domain: 'cloud.nikke-kr.com', ip: '2600:9000:20ef:fc00:b:7be6:e1c0:93a1', builtin: true }],
  speedCache: '', speedMeta: null,
  dnsIPv4Count: 24, dnsIPv6Count: 21, dohCount: 1,
  paths: { base: '/data/user/0/com.sayuki.nikkehosts/files' },
};

const RULES = {
  present: true, mode: 'auto', generatedAt: '2026-12-16 18:02:11',
  ruleCount: 6, ipCount: 6,
  rules: ENTRIES.map((e) => ({ domain: e.domain, ips: [e.ip], ttl: 60 })),
};

const DNS_LOG = [
  { at: '18:27:41', domain: 'cloud.nikke-kr.com', qtype: 'A', hit: true, ips: ['13.249.231.3'], source: '规则', note: '' },
  { at: '18:27:40', domain: 'cloud.nikke-kr.com', qtype: 'AAAA', hit: true, ips: [], source: '规则', note: '无 AAAA 记录，返回空应答' },
  { at: '18:27:39', domain: 'www.google.com', qtype: 'A', hit: false, ips: ['142.250.72.4'], source: '上游 DNS', note: '未命中规则，转发上游' },
];

const MOBILE = {
  vpn: { running: true, available: true, targetPackage: 'com.proximabeta.nikke', perApp: true, startedAt: '2026-12-16 18:02:11', message: '' },
  rules: RULES,
  historyCount: 3,
  dnsLog: DNS_LOG,
  applyLogTail: ['=== 2026-12-16 18:02:11 ===', '启用加速：6 个域名 / 6 条地址（模式 auto）（快照 20261216-180211-004）'],
  paths: { base: '/data/user/0/com.sayuki.nikkehosts/files' },
};

const RESULT = {
  domain: 'cloud.nikke-kr.com', role: '资源下载', best: '13.249.231.3', bestV4: '13.249.231.3', bestV6: '',
  selected: ['13.249.231.3'], reason: '', totalCandidates: 6, aliveCandidates: 4, speedTested: true, triedSpeed: true,
  rows: [
    { ip: '13.249.231.3', family: 4, ms: 22, cert: 'ok', certText: 'OK', certNote: '', kbps: 9200, multiKbps: 31280, multiThreads: 4, sources: ['seed'], samples: [] },
    { ip: '18.65.214.31', family: 4, ms: 58, cert: 'ok', certText: 'OK', certNote: '', kbps: 5400, multiKbps: 14040, multiThreads: 4, sources: ['system_dns'], samples: [] },
    { ip: '43.174.12.42', family: 4, ms: 96, cert: 'mismatch', certText: '不符', certNote: '', kbps: null, multiKbps: null, multiThreads: 0, sources: ['seed'], samples: [] },
  ],
};

const HISTORY = {
  loading: false, loaded: true, max: 10,
  list: [
    { id: '20261216-180211-004', savedAt: '2026-12-16 18:02:11', generatedAt: '2026-12-16 18:02:11', mode: 'auto', ruleCount: 6, ipCount: 6 },
    { id: '20261215-221015-118', savedAt: '2026-12-15 22:10:15', generatedAt: '2026-12-15 22:10:15', mode: 'auto', ruleCount: 5, ipCount: 5 },
  ],
};

function baseState(extra = {}) {
  const s = createMobileState();
  s.st = ST;
  s.mobile = MOBILE;
  s.booted = true;
  s.scanReq = { mode: 'auto', speed: true, domains: new Set(DOMAINS.map((d) => d.domain)) };
  return { ...s, ...extra };
}

function assertClean(name, html) {
  assert.equal(typeof html, 'string', `${name} 应返回字符串`);
  assert.ok(html.length > 80, `${name} 渲染结果过短`);
  const bad = html.match(/.{0,30}(undefined|NaN|\[object Object\]).{0,30}/);
  assert.equal(bad, null, `${name} 出现脏输出：${bad && bad[0]}`);
}

test('顶栏 / 底部 Tab / 忙碌遮罩在各页面渲染正常', () => {
  for (const page of ['home', 'scan', 'rules', 'settings']) {
    const s = baseState({ page });
    assertClean(`topbar ${page}`, topbarHTML(s));
    assertClean(`tabbar ${page}`, tabbarHTML(s));
  }
  assert.match(topbarHTML(baseState({ page: 'scan', scanning: true })), /检测中/);
  assert.match(topbarHTML(baseState({ page: 'settings', subPage: 'config' })), /检测设置/);
  const noRules = baseState({ page: 'home', mobile: { ...MOBILE, rules: { present: false, ruleCount: 0, ipCount: 0, rules: [], mode: '', generatedAt: '' } } });
  assert.match(tabbarHTML(noRules), /m-tab-dot/, '推荐清单未应用时规则 Tab 应带提示点');
  assert.match(busyHTML({ title: '正在请求 VPN 授权…', message: '请点击允许' }), /VPN 授权/);
  assert.equal(busyHTML(null), '');
});

test('加速首页：运行中 / 未开启 / 空状态 / 服务未接入', () => {
  const running = renderPage(baseState({ page: 'home' }));
  assertClean('home running', running);
  assert.match(running, /加速运行中/);
  assert.match(running, /已接管 6 个加速域名/);
  assert.match(running, /m-dns-row/);
  assert.match(running, /生效规则/);

  const stopped = renderPage(baseState({ page: 'home', mobile: { ...MOBILE, vpn: { ...MOBILE.vpn, running: false, startedAt: null } } }));
  assertClean('home stopped', stopped);
  assert.match(stopped, /点击开启加速/);
  assert.match(stopped, /已有 6 个域名的规则就绪/);

  const empty = renderPage(baseState({
    page: 'home',
    st: { ...ST, entries: [], recommendedText: '', hasRecommended: false },
    mobile: { vpn: { running: false, available: true, perApp: true, targetPackage: null, startedAt: null, message: '' }, rules: { present: false, ruleCount: 0, ipCount: 0, rules: [], mode: '', generatedAt: '' }, historyCount: 0, dnsLog: [], applyLogTail: [], paths: { base: '/x' } },
  }));
  assertClean('home empty', empty);
  assert.match(empty, /三步开始加速/);
  assert.match(empty, /还没有加速规则/);

  const unavailable = renderPage(baseState({ page: 'home', mobile: { ...MOBILE, vpn: { ...MOBILE.vpn, running: false, available: false, message: 'VPN 加速服务尚未接入' } } }));
  assertClean('home unavailable', unavailable);
  assert.match(unavailable, /VPN 加速服务尚未接入/);
});

test('检测页：待机 / 扫描中 / 结果视图', () => {
  const idle = renderPage(baseState({ page: 'scan' }));
  assertClean('scan idle', idle);
  assert.match(idle, /开始检测/);
  assert.match(idle, /让每一次登录与更新/);

  const scanning = renderPage(baseState({
    page: 'scan', scanning: true,
    progress: { percent: 42, message: '正在检测 cloud.nikke-kr.com', phase: 'scan', domain: 'cloud.nikke-kr.com', index: 4, total: 6 },
    log: ['[4/6] cloud.nikke-kr.com (资源下载)', '  v4 13.249.231.3 22ms 证书OK', '  → 选中 v4 13.249.231.3'],
  }));
  assertClean('scan scanning', scanning);
  assert.match(scanning, /id="m-scan-bar" style="width:42%"/);
  assert.match(scanning, /m-radar is-active/);
  assert.match(scanning, /取消检测/);
  assert.match(scanning, /m-log-line/);

  const done = renderPage(baseState({
    page: 'scan',
    scan: { mode: 'auto', startedAt: '2026-12-16 18:20:00', durationMs: 31200, recommended: true, entries: ENTRIES, results: [RESULT], target: { label: '当前补包分片', kbps: 8642, reliable: true }, speed: true },
    results: { 'cloud.nikke-kr.com': RESULT }, resultOrder: ['cloud.nikke-kr.com'], log: ['line1', 'line2'],
  }));
  assertClean('scan done', done);
  assert.match(done, /检测完成，推荐清单已生成/);
  assert.match(done, /推荐服务器/);
  assert.match(done, /m-srv open/);
  assert.match(done, /查看规则并启用/);

  const failed = renderPage(baseState({
    page: 'scan',
    scan: { mode: 'auto', startedAt: '2026-12-16 18:20:00', durationMs: 1200, recommended: false, entries: [], results: [], speed: true },
    results: {}, resultOrder: [],
  }));
  assertClean('scan no result', failed);
  assert.match(failed, /本轮没有可用地址/);
});

test('规则页：推荐清单 / 生效规则 / 规则历史', () => {
  const rec = renderPage(baseState({ page: 'rules', rulesTab: 'recommend' }));
  assertClean('rules recommend', rec);
  assert.match(rec, /已与生效规则一致/);
  assert.match(rec, /重新应用当前规则/);
  assert.match(rec, /m-rgroup/);

  const recStopped = renderPage(baseState({ page: 'rules', rulesTab: 'recommend', mobile: { ...MOBILE, vpn: { ...MOBILE.vpn, running: false }, rules: { ...RULES, rules: RULES.rules.slice(0, 3), ruleCount: 3, ipCount: 3 } } }));
  assertClean('rules recommend pending', recStopped);
  assert.match(recStopped, /3 个域名可更新/);
  assert.match(recStopped, /应用并启用加速/);

  const active = renderPage(baseState({ page: 'rules', rulesTab: 'active' }));
  assertClean('rules active', active);
  assert.match(active, /加速运行中/);
  assert.match(active, /TTL 60s|规则 TTL/);
  assert.match(active, /m-rule-row/);

  const history = renderPage(baseState({ page: 'rules', rulesTab: 'history', history: HISTORY }));
  assertClean('rules history', history);
  assert.match(history, /当前生效/);
  assert.match(history, /回滚/);
  assert.match(history, /操作记录/);

  const emptyRec = renderPage(baseState({ page: 'rules', rulesTab: 'recommend', st: { ...ST, entries: [] } }));
  assertClean('rules recommend empty', emptyRec);
  assert.match(emptyRec, /还没有推荐清单/);
});

test('设置页与四个子页', () => {
  const root = renderPage(baseState({ page: 'settings' }));
  assertClean('settings', root);
  assert.match(root, /检测设置/);
  assert.match(root, /系统 VPN 设置/);
  assert.match(root, /DNS 接管范围/);
  assert.match(root, /data-action="dns-mode" data-full="1"/);
  assert.match(root, /外观主题/);
  assert.match(root, /data-action="theme" data-theme="dark"/);

  const fullDns = renderPage(baseState({ page: 'settings', mobile: { ...MOBILE, vpn: { ...MOBILE.vpn, fullDevice: true, perApp: true } } }));
  assertClean('settings full dns', fullDns);
  assert.match(fullDns, /全机 DNS 模式：浏览器等 App 也可命中论坛加速规则/);
  assert.match(fullDns, /当前运行中的加速仍在使用旧范围/);

  const config = renderPage(baseState({ page: 'settings', subPage: 'config' }));
  assertClean('settings config', config);
  assert.match(config, /IP 写入模式/);
  assert.match(config, /开始检测（6 个域名）/);
  assert.match(config, /m-dgroup/);

  const ipv6 = renderPage(baseState({ page: 'settings', subPage: 'ipv6' }));
  assertClean('settings ipv6', ipv6);
  assert.match(ipv6, /添加手填候选/);
  assert.match(ipv6, /id="seed-domain"/);

  const ipv6Off = renderPage(baseState({ page: 'settings', subPage: 'ipv6', st: { ...ST, ipv6Available: false } }));
  assertClean('settings ipv6 off', ipv6Off);
  assert.match(ipv6Off, /没有检测到可用的 IPv6 出口/);

  const speed = renderPage(baseState({ page: 'settings', subPage: 'speed' }));
  assertClean('settings speed', speed);
  assert.match(speed, /id="speed-path"/);

  const dns = renderPage(baseState({
    page: 'settings', subPage: 'dns',
    dns: { family: 4, busy: false, results: { 4: [{ server: '223.5.5.5', ok: true, ms: 12, ips: ['223.5.5.5'] }, { server: '8.8.8.8', ok: false, ms: 0, ips: [] }], 6: null } },
  }));
  assertClean('settings dns', dns);
  assert.match(dns, /m-dns-res/);
  assert.match(dns, /超时 \/ 失败/);
});

test('底部弹层：启用加速 / 更新规则 / 回滚 / 候选明细 / 解析日志 / 检测日志', () => {
  const state = baseState({
    page: 'scan', history: HISTORY,
    scan: { mode: 'auto', startedAt: '2026-12-16 18:20:00', durationMs: 31200, recommended: true, entries: ENTRIES, results: [RESULT], speed: true },
    results: { 'cloud.nikke-kr.com': RESULT }, resultOrder: ['cloud.nikke-kr.com'], log: ['line1', 'line2'],
    dnsLogFull: DNS_LOG,
  });
  const cases = [
    [{ type: 'accel' }, [/启用本地 DNS 加速/, /确认启用加速/, /仅保存规则/]],
    [{ type: 'apply' }, [/更新生效规则/, /热加载/, /确认更新规则/]],
    [{ type: 'rollback', id: '20261215-221015-118' }, [/回滚到这份快照/, /确认回滚/, /20261215-221015-118/]],
    [{ type: 'candidate', domain: 'cloud.nikke-kr.com' }, [/cloud\.nikke-kr\.com/, /已选节点/, /cand-row/]],
    [{ type: 'dnslog' }, [/解析日志/, /m-dns-row/]],
    [{ type: 'scanlog' }, [/检测日志/, /m-sheet-log-body/]],
    [{ type: 'applylog' }, [/操作记录/, /m-sheet-log-body/]],
  ];
  for (const [sheet, expects] of cases) {
    const html = renderSheet({ ...state, sheet });
    assertClean(`sheet ${sheet.type}`, html);
    for (const re of expects) assert.match(html, re, `sheet ${sheet.type} 缺少 ${re}`);
  }
  assert.equal(renderSheet({ ...state, sheet: null }), '');
});

test('选择器：推荐清单与生效规则对比', () => {
  const cmp = rulesCompare(ST, MOBILE);
  assert.equal(cmp.total, 6);
  assert.equal(cmp.same, 6);
  assert.equal(cmp.pending, 0);

  const partial = rulesCompare(ST, { rules: { present: true, rules: [{ domain: 'nikke-jp.com', ips: ['43.174.12.42'] }, { domain: 'cloud.nikke-kr.com', ips: ['18.65.214.31'] }] } });
  assert.equal(partial.status.get('nikke-jp.com'), 'same');
  assert.equal(partial.status.get('cloud.nikke-kr.com'), 'diff');
  assert.equal(partial.status.get('nikke-kr.com'), 'missing');
  assert.equal(partial.pending, 5);

  assert.equal(pendingRuleCount({ st: ST, mobile: MOBILE }), 0);
  assert.deepEqual(entriesFromRules(RULES).length, 6);
  assert.equal(entriesForAccel({ entries: [] }, { rules: RULES }).length, 6);
  assert.equal(entriesForAccel(ST, MOBILE).length, 6);
  assert.deepEqual(dnsStats(DNS_LOG), { total: 3, hits: 2, misses: 1 });
});

test('候选列表：联机网关稳定性徽标与同族来源', async () => {
  const { candidateListHTML } = await import('../frontend/views/scan.js');
  const html = candidateListHTML([
    { ip: '43.152.43.101', family: 4, ms: 190, cert: 'ok', certText: 'OK', sources: ['seed', 'sibling'], stats: { samples: 10, fails: 0, minMs: 185, avgMs: 196, p50Ms: 190, p95Ms: 230, maxMs: 250, jitterMs: 40, spikes: 1 } },
    { ip: '43.152.134.184', family: 4, ms: 370, cert: 'ok', certText: 'OK', sources: ['system_dns'], stats: { samples: 10, fails: 0, minMs: 368, avgMs: 372, p50Ms: 371, p95Ms: 393, maxMs: 400, jitterMs: 22, spikes: 0 } },
  ], ['43.152.43.101']);
  assert.match(html, /同族/);
  assert.match(html, /P95 230ms/);
  assert.match(html, /抖动 40ms/);
  assert.match(html, /重传 1/);
  assert.doesNotMatch(html, /undefined|NaN|\[object Object\]/);
  const plain = candidateListHTML([{ ip: '1.1.1.1', family: 4, ms: 10, cert: 'ok', certText: 'OK', sources: ['seed'] }], []);
  assert.doesNotMatch(plain, /P95/);
});

test('演示 API：移动端本地方法（加速 / 规则 / 历史 / 回滚 / 日志）', async () => {
  globalThis.window.__demoFast = true;
  const demo = createDemoApi();
  const entries = [{ domain: 'nikke-jp.com', ip: '43.174.12.42', family: 4 }, { domain: 'cloud.nikke-kr.com', ip: '13.249.231.3', family: 4 }];

  const s0 = await demo.getMobileState();
  assert.equal(s0.vpn.available, true);
  assert.equal(s0.rules.present, false);
  assert.ok(Array.isArray(s0.dnsLog));

  const started = await demo.startAccel(entries, 'auto');
  assert.equal(started.ok, true);
  assert.equal(started.started, true);
  assert.equal(started.state.vpn.running, true);
  assert.equal(started.state.rules.present, true);
  assert.equal(started.state.rules.ruleCount, 2);
  assert.ok(started.state.dnsLog.length > 0, '启用加速后应生成模拟解析日志');

  const applied = await demo.applyRules([...entries, { domain: 'nikke-kr.com', ip: '43.132.85.192', family: 4 }], 'ipv4');
  assert.equal(applied.ok, true);
  assert.equal(applied.state.rules.ruleCount, 3);
  assert.match(applied.reload, /热加载/);

  const hist = await demo.getRuleHistory();
  assert.ok(hist.history.length >= 3);
  assert.ok(hist.max >= 10);

  const older = hist.history[hist.history.length - 1];
  const rolled = await demo.rollbackRules(older.id);
  assert.equal(rolled.ok, true);
  assert.equal(rolled.snapshotId, older.id);
  assert.equal(rolled.state.rules.ruleCount, older.ruleCount);

  const log = await demo.getDnsLog();
  assert.ok(log.entries.length > 0);

  const stopped = await demo.stopAccel();
  assert.equal(stopped.ok, true);
  assert.equal(stopped.state.vpn.running, false);
});
