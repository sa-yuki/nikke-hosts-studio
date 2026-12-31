// 演示模式：当页面不在 Wails 中运行（window.go 不存在）时启用，
// 用一份逼真的模拟数据驱动界面，方便预览设计与离线体验。
import { isManagedHost, hostsLineHasManagedHost } from '../constants/domains.js';

const DOMAINS = [
  ['nikke-jp.com', '主域名', 'core', false],
  ['nikke-kr.com', '主域名', 'core', false],
  ['nikke-en.com', '主域名', 'core', false],
  ['cloud.nikke-kr.com', '资源下载', 'core', true],
  ['cos-dev.nikke-kr.com', '资源下载', 'core', true],
  ['pass.levelinfinite.com', '账号登录', 'core', false],
  ['api-pass.levelinfinite.com', '账号 API', 'core', false],
  ['content.levelinfinite.com', '账号内容', 'core', false],
  ['sg-act.playerinfinite.com', '账号活动', 'core', false],
  ['account.levelinfinite.com', '账号站点', 'core', false],
  ['li-sg.intlgame.com', '登录接口', 'core', false],
  ['global.captcha.gtimg.com', '验证码静态', 'core', false],
  ['sg.captcha.qcloud.com', '验证码接口', 'core', false],
  ['openapi.smartlink.intlgame.com', '账号链接', 'core', false],
  ['cdn-apac.onetrust.com', 'Cookie 配置', 'core', false],
  ['geolocation.onetrust.com', 'Cookie 定位', 'core', false],
  ['cdn.aihelp.net', '客服组件', 'core', false],
  ['iegg.aihelp.net', '客服接口', 'core', false],
  ['cdn-go.cn', '监控 SDK', 'core', false],
  ['sg-dr.intlgame.com', '账号上报', 'core', false],
  ['www.google-analytics.com', '账号统计', 'core', false],
  ['www.googletagmanager.com', '统计 SDK', 'core', false],
  ['global-lobby.nikke-kr.com', '国际服网关', 'global', false],
  ['global-match.nikke-kr.com', '国际服网关', 'global', false],
  ['jp-lobby.nikke-kr.com', '日服网关', 'jp', false],
  ['jp-match.nikke-kr.com', '日服网关', 'jp', false],
  ['us-lobby.nikke-kr.com', '北美网关', 'us', false],
  ['us-match.nikke-kr.com', '北美网关', 'us', false],
  ['kr-lobby.nikke-kr.com', '韩服网关', 'kr', false],
  ['kr-match.nikke-kr.com', '韩服网关', 'kr', false],
  ['sea-lobby.nikke-kr.com', '东南亚网关', 'sea', false],
  ['sea-match.nikke-kr.com', '东南亚网关', 'sea', false],
  ['hmt-lobby.nikke-kr.com', '港澳台网关', 'hmt', false],
  ['hmt-match.nikke-kr.com', '港澳台网关', 'hmt', false],
  ['www.blablalink.com', '论坛主站', 'forum', false],
  ['api.blablalink.com', '论坛 API', 'forum', false],
  ['sg-cdn.blablalink.com', '论坛图片', 'forum', false],
  ['sg-tools-cdn.blablalink.com', '论坛静态', 'forum', false],
  ['sg-lipcommunity.playerinfinite.com', '社区头像', 'forum', false],
  ['sg-lipcommunity-cdn.levelinfinite.com', '社区图片', 'forum', false],
  ['sg-community.playerinfinite.com', '社区内容', 'forum', false],
  ['sg-gpts.playerinfinite.com', '社区字体', 'forum', false],
  ['common-web.intlgame.com', '登录 SDK', 'forum', false],
  ['rumt-sg.com', '论坛性能上报', 'forum', false],
  ['na-report.playerinfinite.com', '论坛统计上报', 'forum', false],
  ['privacyportal-apac.onetrust.com', 'Cookie 回执', 'forum', false],
  ['aws-na.intlgame.com', '国际服登录', 'forum', false],
  ['aws-na-dr.intlgame.com', '国际服上报', 'forum', false],
  ['sg.intlgame.com', '港澳台登录', 'forum', false],
  ['www.youtube.com', '嵌入视频', 'forum', false],
].map(([domain, role, group, needSpeed]) => ({ domain, role, group, needSpeed }));

// 与后端 isNikkeHost 一致：含 nikke 的主机名及域名表中登记的账号 / 论坛依赖。
function isManagedHostsLine(line) {
  return hostsLineHasManagedHost(line);
}

const BASE = 'C:\\Tools\\nikke-hosts-studio';

function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

const V4_POOL = ['43.174.12.42', '43.132.85.192', '43.174.75.53', '175.99.198.179', '43.152.182.96', '108.156.144.16', '18.65.214.31', '18.155.202.10', '18.65.216.36', '43.174.250.69', '43.174.196.205', '43.152.186.225', '43.174.32.193', '43.174.52.35', '43.174.127.245', '101.32.174.59', '150.109.28.70'];
const V6_POOL = ['240d:c010:81:2:2c00::3c', '240d:c010:81:2:2c00::59', '2600:9000:20ef:fc00:b:7be6:e1c0:93a1', '2600:9000:20ea:3c00:1b:ef38:3680:21', '240d:c010:15c:1::158'];

const PASS_PREFERRED_IPS = {
  'api-pass.levelinfinite.com': '101.32.174.59',
  'content.levelinfinite.com': '150.109.28.70',
  'sg-act.playerinfinite.com': '43.134.152.232',
  'account.levelinfinite.com': '43.168.117.43',
  'li-sg.intlgame.com': '43.174.76.9',
  'global.captcha.gtimg.com': '211.97.81.105',
  'sg.captcha.qcloud.com': '157.255.202.214',
  'openapi.smartlink.intlgame.com': '34.160.93.202',
  'cdn-apac.onetrust.com': '104.18.32.137',
  'geolocation.onetrust.com': '104.18.32.137',
  'cdn.aihelp.net': '154.41.93.240',
  'iegg.aihelp.net': '124.156.173.70',
  'cdn-go.cn': '211.97.94.62',
  'sg-dr.intlgame.com': '101.32.113.182',
  'www.google-analytics.com': '58.254.137.225',
  'www.googletagmanager.com': '58.254.149.169',
  'rumt-sg.com': '43.156.86.55',
  'na-report.playerinfinite.com': '43.159.190.215',
  'privacyportal-apac.onetrust.com': '104.18.32.137',
  'aws-na.intlgame.com': '52.9.103.145',
  'aws-na-dr.intlgame.com': '54.67.42.177',
  'sg.intlgame.com': '43.153.253.165',
};

function preferredIP(domain) {
  if (domain === 'cloud.nikke-kr.com') return '13.249.231.3';
  if (domain === 'pass.levelinfinite.com') return '43.174.53.130';
  if (PASS_PREFERRED_IPS[domain]) return PASS_PREFERRED_IPS[domain];
  if (domain === 'api.blablalink.com') return '101.32.174.59';
  if (domain === 'sg-community.playerinfinite.com') return '150.109.28.70';
  if (domain === 'common-web.intlgame.com') return '43.174.127.245';
  if (/\.(blablalink|playerinfinite|levelinfinite)\.com$/.test(domain)) return '43.174.32.193';
  if (domain === 'cos-dev.nikke-kr.com' || domain.startsWith('us-')) return '43.174.196.205';
  if (domain.startsWith('hmt-')) return '240d:c010:81:2:2c00::3c';
  if (/^(jp|kr|global|sea)-/.test(domain)) return '43.174.250.69';
  return '43.174.12.42';
}

function pickIPs(domain, needSpeed) {
  const r = rng(hash(domain));
  const n = domain === 'cloud.nikke-kr.com' ? 6 : 4 + Math.floor(r() * 3);
  const ips = new Set([preferredIP(domain)]);
  while (ips.size < n) {
    const useV6 = r() < 0.3;
    ips.add(useV6 ? V6_POOL[Math.floor(r() * V6_POOL.length)] : V4_POOL[Math.floor(r() * V4_POOL.length)]);
  }
  return [...ips];
}

function buildResult(domain, role, needSpeed, mode, speed, seedOffset = 0) {
  const r = rng(hash(domain) + seedOffset);
  const isGateway = /-(lobby|match)\.nikke-kr\.com$/.test(domain);
  const ips = domain === 'www.youtube.com' ? [] : pickIPs(domain, needSpeed).filter((ip) => demo.ipv6Available || !ip.includes(':'));
  if (!ips.length && domain !== 'www.youtube.com') ips.push('43.174.12.42');
  const rows = ips.map((ip, i) => {
    const family = ip.includes(':') ? 6 : 4;
    const ms = i === 0 ? 22 + Math.floor(r() * 14) : 58 + Math.floor(r() * (family === 6 ? 120 : 95));
    const bad = i > 0 && i === ips.length - 1 && r() < 0.5;
    const certStates = bad ? [['mismatch', '不符'], ['invalid', '过期']] : null;
    const cert = bad ? certStates[Math.floor(r() * 2)] : ['ok', 'OK'];
    const sources = i === 0
      ? (family === 6 ? ['dynamic_v6'] : (demo.current.some((c) => c.domain === domain && c.ip === ip) ? ['hosts'] : (isGateway ? ['sibling'] : ['seed'])))
      : (family === 6 ? ['dynamic_v6'] : (isGateway && i === 1 ? ['sibling'] : (r() < 0.5 ? ['system_dns'] : ['seed'])));
    let stats = null;
    if (isGateway && cert[0] === 'ok') {
      const spikes = i > 0 && r() < 0.35 ? 1 : 0;
      const jitter = 12 + Math.floor(r() * 22);
      const p50 = ms + 4;
      const p95 = p50 + jitter + spikes * 900;
      stats = {
        samples: 10, fails: 0, minMs: ms, avgMs: ms + 8, p50Ms: p50, p95Ms: p95,
        maxMs: p95 + 8 + Math.floor(r() * 16), jitterMs: p95 - p50, spikes,
      };
    }
    return {
      ip, family, ms, cert: cert[0], certText: cert[1], certNote: cert[0] === 'invalid' ? '有效期 2026-11-01 00:00 ~ 2026-12-01 00:00' : '',
      kbps: null, samples: [], multiKbps: null, multiThreads: 0, sources, quickMs: Math.max(8, ms - Math.floor(r() * 12)), stats,
    };
  });
  const good = rows.filter((x) => x.cert === 'ok');
  if (needSpeed && domain === 'cloud.nikke-kr.com' && speed && good.length) {
    good.forEach((row, i) => {
      if (i < 4) {
        const base = i === 0 ? 9200 + Math.floor(r() * 900) : 5400 + Math.floor(r() * 3200);
        row.kbps = base;
        row.samples = [base - 320, base];
        row.multiKbps = Math.floor(base * (i === 0 ? 3.4 : 2.6 + r() * 0.8));
        row.multiThreads = 4;
      }
    });
  }
  const score = (x) => (x.stats
    ? x.stats.p95Ms + x.stats.jitterMs + x.stats.spikes * 80 + x.stats.fails * 500
    : x.ms);
  const ranked = needSpeed && domain === 'cloud.nikke-kr.com' && speed
    ? [...good].sort((a, b) => (b.multiKbps || b.kbps || 0) - (a.multiKbps || a.kbps || 0) || a.ms - b.ms)
    : (isGateway ? [...good].sort((a, b) => score(a) - score(b) || a.ms - b.ms) : [...good].sort((a, b) => a.ms - b.ms));
  const best = ranked[0]?.ip || '';
  const bestV4 = ranked.find((x) => x.family === 4)?.ip || '';
  const bestV6 = ranked.find((x) => x.family === 6)?.ip || '';
  let selected = [];
  if (mode === 'ipv4') selected = bestV4 ? [bestV4] : [];
  else if (mode === 'ipv6') selected = bestV6 ? [bestV6] : [];
  else if (mode === 'both') selected = [bestV4, bestV6].filter(Boolean);
  else selected = best ? [best] : [];
  return {
    domain, role, best, bestV4, bestV6, rows, selected,
    rankedBySpeed: needSpeed && domain === 'cloud.nikke-kr.com' && speed,
    rankedByStability: isGateway,
    dynamicV6: domain === 'cloud.nikke-kr.com' ? 3 : (domain.startsWith('us-') || domain.endsWith('match.nikke-kr.com') ? 2 : 0),
    dynamicV4: domain === 'cloud.nikke-kr.com' ? 4 : 0,
    totalCandidates: rows.length + (r() < 0.5 ? 2 : 0),
    aliveCandidates: rows.length,
    reason: selected.length ? '' : (good.length ? '当前模式跳过' : '无可用'),
    speedTested: needSpeed && domain === 'cloud.nikke-kr.com' && speed,
    triedSpeed: needSpeed && domain === 'cloud.nikke-kr.com' && speed,
  };
}

const DEMO_CHANGED = new Set(['cloud.nikke-kr.com', 'jp-lobby.nikke-kr.com', 'hmt-lobby.nikke-kr.com']);

function buildEntries(mode) {
  const out = [];
  for (const d of DOMAINS) {
    const cur = demo.current.filter((c) => c.domain === d.domain);
    let ips;
    if (cur.length && !DEMO_CHANGED.has(d.domain)) {
      ips = cur.map((c) => c.ip);
    } else {
      ips = buildResult(d.domain, d.role, d.needSpeed, mode, true, 7).selected;
    }
    for (const ip of ips) out.push({ domain: d.domain, ip, family: ip.includes(':') ? 6 : 4 });
  }
  return out;
}

const HOSTS_HEADER = [
  '# Copyright (c) 1993-2009 Microsoft Corp.',
  '#',
  '# This is a sample HOSTS file used by Microsoft TCP/IP for Windows.',
  '#',
  '# 本文件由 NIKKE Hosts Studio 在写入 hosts 前自动备份',
];

const HOSTS_TAIL = [
  '',
  '# ---- 其它本地记录 ----',
  '192.0.2.10      nas.local # 家庭 NAS',
  '198.51.100.2    printer.lan',
];

function buildHostsText(nikkeLines) {
  return [
    ...HOSTS_HEADER,
    '',
    '127.0.0.1       localhost',
    '::1             localhost',
    '',
    '# ---- NIKKE Hosts Studio ----',
    ...nikkeLines,
    ...HOSTS_TAIL,
  ].join('\r\n') + '\r\n';
}

const DEMO_BACKUP_HOSTS = {
  'hosts-20261215-114203-004512.bak': buildHostsText([
    '43.174.12.42   nikke-jp.com # UHE',
    '43.174.12.42   nikke-kr.com # UHE',
    '43.174.12.42   nikke-en.com # UHE',
    '13.249.231.3   cloud.nikke-kr.com #UHE_',
    '43.174.196.205 cos-dev.nikke-kr.com #UHE_',
    '43.174.250.69  jp-lobby.nikke-kr.com',
    '43.174.250.69  jp-match.nikke-kr.com kr-lobby.nikke-kr.com kr-match.nikke-kr.com',
    '43.174.250.69  global-lobby.nikke-kr.com global-match.nikke-kr.com',
    '43.174.250.69  sea-lobby.nikke-kr.com sea-match.nikke-kr.com',
    '240d:c010:81:2:2c00::3c hmt-lobby.nikke-kr.com',
    '240d:c010:81:2:2c00::3c hmt-match.nikke-kr.com',
  ]),
  'hosts-20261214-221015-118203.bak': buildHostsText([
    '43.174.12.42   nikke-jp.com # UHE',
    '43.174.12.42   nikke-kr.com # UHE',
    '43.174.12.42   nikke-en.com # UHE',
    '18.65.214.31   cloud.nikke-kr.com #UHE_',
    '43.174.196.205 cos-dev.nikke-kr.com #UHE_',
    '43.152.186.163 jp-lobby.nikke-kr.com',
    '43.174.250.69  jp-match.nikke-kr.com kr-lobby.nikke-kr.com kr-match.nikke-kr.com',
    '43.174.250.69  global-lobby.nikke-kr.com global-match.nikke-kr.com',
    '43.152.182.96  sea-lobby.nikke-kr.com sea-match.nikke-kr.com',
    '43.174.196.205 us-lobby.nikke-kr.com',
  ]),
  'hosts-20261213-193301-774021.bak': buildHostsText([
    '43.174.12.42   nikke-jp.com # UHE',
    '43.174.12.42   nikke-kr.com # UHE',
    '43.174.12.42   nikke-en.com # UHE',
    '108.156.144.16 cloud.nikke-kr.com #UHE_',
    '43.174.196.205 cos-dev.nikke-kr.com #UHE_',
    '43.152.186.163 jp-lobby.nikke-kr.com',
    '43.174.250.69  jp-match.nikke-kr.com kr-lobby.nikke-kr.com kr-match.nikke-kr.com',
    '43.174.250.69  global-lobby.nikke-kr.com global-match.nikke-kr.com',
    '43.174.250.69  sea-lobby.nikke-kr.com sea-match.nikke-kr.com',
    '43.174.250.69  hmt-lobby.nikke-kr.com',
  ]),
};

const demo = {
  mode: 'auto',
  listeners: new Map(),
  cancelled: false,
  busy: false,
  ipv6Available: new URLSearchParams(location.search).get('ipv6') !== '0',
  v6Seeds: [{ domain: 'nikke-jp.com', ip: '2408:8710:1040:2::9', builtin: false }],
  speedPath: '',
  speedMeta: { path: '/prdenv/154-b81bacd0d4/StandaloneWindows64/pck/core/154.8.b19/chunk/e96082245d6be914db81c23967d2fdbf.pak', version: '154.8.6', source: 'official', time: 1797300000 },
  entries: null,
  current: [
    { domain: 'nikke-jp.com', ip: '43.174.12.42', family: 4 },
    { domain: 'nikke-kr.com', ip: '43.174.12.42', family: 4 },
    { domain: 'nikke-en.com', ip: '43.174.12.42', family: 4 },
    { domain: 'cloud.nikke-kr.com', ip: '108.156.144.16', family: 4 },
    { domain: 'cos-dev.nikke-kr.com', ip: '43.174.196.205', family: 4 },
    { domain: 'jp-lobby.nikke-kr.com', ip: '43.152.186.163', family: 4 },
    { domain: 'jp-match.nikke-kr.com', ip: '43.174.250.69', family: 4 },
    { domain: 'kr-lobby.nikke-kr.com', ip: '43.174.250.69', family: 4 },
    { domain: 'kr-match.nikke-kr.com', ip: '43.174.250.69', family: 4 },
    { domain: 'global-lobby.nikke-kr.com', ip: '43.174.250.69', family: 4 },
    { domain: 'global-match.nikke-kr.com', ip: '43.174.250.69', family: 4 },
    { domain: 'sea-lobby.nikke-kr.com', ip: '43.174.250.69', family: 4 },
    { domain: 'sea-match.nikke-kr.com', ip: '43.174.250.69', family: 4 },
    { domain: 'hmt-lobby.nikke-kr.com', ip: '43.174.250.69', family: 4 },
    { domain: 'hmt-match.nikke-kr.com', ip: '240d:c010:81:2:2c00::3c', family: 6 },
    { domain: 'www.blablalink.com', ip: '43.174.32.193', family: 4 },
    { domain: 'api.blablalink.com', ip: '101.32.174.59', family: 4 },
  ],
  rawHostsLines: [
    '43.174.12.42   nikke-jp.com # UHE',
    '43.174.12.42   nikke-kr.com # UHE',
    '43.174.12.42   nikke-en.com # UHE',
    '108.156.144.16 cloud.nikke-kr.com #UHE_',
    '43.174.196.205 cos-dev.nikke-kr.com #UHE_',
    '43.152.186.163 jp-lobby.nikke-kr.com',
    '43.174.250.69  jp-match.nikke-kr.com kr-lobby.nikke-kr.com kr-match.nikke-kr.com',
    '43.174.250.69  global-lobby.nikke-kr.com global-match.nikke-kr.com',
    '43.174.250.69  sea-lobby.nikke-kr.com sea-match.nikke-kr.com',
    '43.174.250.69  hmt-lobby.nikke-kr.com',
    '240d:c010:81:2:2c00::3c hmt-match.nikke-kr.com',
    '43.174.32.193  www.blablalink.com',
    '101.32.174.59  api.blablalink.com',
  ],
  backups: [
    { name: 'hosts-20261215-114203-004512.bak', path: BASE + '\\backup\\hosts-20261215-114203-004512.bak', time: '2026-12-15 11:42', size: 2841, modTime: 1797306120 },
    { name: 'hosts-20261214-221015-118203.bak', path: BASE + '\\backup\\hosts-20261214-221015-118203.bak', time: '2026-12-14 22:10', size: 2716, modTime: 1797247800 },
    { name: 'hosts-20261213-193301-774021.bak', path: BASE + '\\backup\\hosts-20261213-193301-774021.bak', time: '2026-12-13 19:33', size: 2588, modTime: 1797161580 },
  ],
  applyLogTail: [
    '=== 2026-12-14 22:10:18 ===',
    '已备份: ' + BASE + '\\backup\\hosts-20261214-221015-118203.bak',
    '完成：替换 4 条，删除 2 条，新增 5 条，规范 0 条',
    '  改 cloud.nikke-kr.com          108.156.144.16 -> 18.65.214.31',
    '  删 hmt-lobby.nikke-kr.com      43.174.250.69',
    '  加 hmt-lobby.nikke-kr.com      240d:c010:81:2:2c00::3c',
    '已刷新 DNS 缓存',
    '--- 复核（按 hosts 解析）---',
    '  cloud.nikke-kr.com           -> 18.65.214.31  OK',
  ],
  builtinV6: [
    ['cloud.nikke-kr.com', '2600:9000:20ef:e200:b:7be6:e1c0:93a1'],
    ['cloud.nikke-kr.com', '2600:9000:20ef:f200:b:7be6:e1c0:93a1'],
    ['cloud.nikke-kr.com', '2600:9000:20ef:fc00:b:7be6:e1c0:93a1'],
    ['cloud.nikke-kr.com', '2600:9000:20ea:3c00:1b:ef38:3680:21'],
    ['cloud.nikke-kr.com', '2600:9000:20ea:4000:1b:ef38:3680:21'],
    ['cloud.nikke-kr.com', '2600:9000:20ea:8c00:1b:ef38:3680:21'],
    ['cos-dev.nikke-kr.com', '240d:c010:15c:1::158'],
    ['us-lobby.nikke-kr.com', '240d:c010:15c:1::158'],
    ['us-match.nikke-kr.com', '240d:c010:15c:1::158'],
    ['jp-lobby.nikke-kr.com', '240d:c010:81:2:2c00::3c'],
    ['jp-lobby.nikke-kr.com', '240d:c010:81:2:2c00::59'],
    ['jp-match.nikke-kr.com', '240d:c010:81:2:2c00::3c'],
    ['kr-lobby.nikke-kr.com', '240d:c010:81:2:2c00::3c'],
    ['global-lobby.nikke-kr.com', '240d:c010:81:2:2c00::3c'],
    ['sea-lobby.nikke-kr.com', '240d:c010:81:2:2c00::3c'],
    ['hmt-lobby.nikke-kr.com', '240d:c010:81:2:2c00::3c'],
  ].map(([domain, ip]) => ({ domain, ip, builtin: true })),
};

/* ---------- 移动端（Android）演示数据 ----------
 * 与 Kotlin 侧 MobileLocalApi 的方法和返回结构保持一致，供 mobile.html 在浏览器里直接预览：
 * 默认未开启加速；URL 加 ?vpn=1 可预览「运行中」状态。
 */
const MOBILE_BASE = '/data/user/0/com.sayuki.nikkehosts/files';

function pad2(n) { return String(n).padStart(2, '0'); }
function stampOf(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}
function clockOf(offsetSec) {
  const d = new Date(Date.now() - offsetSec * 1000);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}
function stampId(d) {
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}-${String(d.getMilliseconds()).padStart(3, '0')}`;
}

function rulesFromEntries(entries) {
  const grouped = new Map();
  for (const e of entries || []) {
    if (!e || !e.domain || !e.ip) continue;
    if (!grouped.has(e.domain)) grouped.set(e.domain, []);
    const ips = grouped.get(e.domain);
    if (!ips.includes(e.ip)) ips.push(e.ip);
  }
  return [...grouped.entries()].map(([domain, ips]) => ({ domain, ips, ttl: 60 }));
}

function buildDnsLog(entries) {
  const byDomain = new Map();
  for (const e of entries || []) {
    if (!byDomain.has(e.domain)) byDomain.set(e.domain, []);
    byDomain.get(e.domain).push(e.ip);
  }
  const ipOf = (d, i = 0) => (byDomain.get(d) || [])[i] || '43.174.12.42';
  const rows = [
    ['cloud.nikke-kr.com', 'A', true, [ipOf('cloud.nikke-kr.com')], '规则', ''],
    ['cloud.nikke-kr.com', 'AAAA', true, [], '规则', '无 AAAA 记录，返回空应答'],
    ['cloud.nikke-kr.com', 'HTTPS', true, [], '规则', '返回 NODATA，防止 ipv4hint 绕过'],
    ['nikke-jp.com', 'A', true, [ipOf('nikke-jp.com')], '规则', ''],
    ['nikke-kr.com', 'A', true, [ipOf('nikke-kr.com')], '规则', ''],
    ['nikke-en.com', 'A', true, [ipOf('nikke-en.com')], '规则', ''],
    ['jp-lobby.nikke-kr.com', 'A', true, [ipOf('jp-lobby.nikke-kr.com')], '规则', ''],
    ['jp-match.nikke-kr.com', 'A', true, [ipOf('jp-match.nikke-kr.com')], '规则', ''],
    ['global-lobby.nikke-kr.com', 'A', true, [ipOf('global-lobby.nikke-kr.com')], '规则', ''],
    ['www.google.com', 'A', false, ['142.250.72.4'], '上游 DNS', '未命中规则，转发上游'],
    ['connectivitycheck.gstatic.com', 'A', false, ['142.250.72.99'], '上游 DNS', '未命中规则，转发上游'],
    ['kr-lobby.nikke-kr.com', 'A', true, [ipOf('kr-lobby.nikke-kr.com')], '规则', ''],
    ['sea-lobby.nikke-kr.com', 'A', true, [ipOf('sea-lobby.nikke-kr.com')], '规则', ''],
    ['hmt-lobby.nikke-kr.com', 'A', true, [ipOf('hmt-lobby.nikke-kr.com')], '规则', ''],
  ];
  const n = rows.length;
  return rows.map((r, i) => ({
    at: clockOf((n - i) * 7 + (i % 3) * 2),
    domain: r[0], qtype: r[1], hit: r[2], ips: r[3], source: r[4], note: r[5],
  }));
}

const demoMobile = {
  running: new URLSearchParams(location.search).get('vpn') === '1',
  available: true,
  targetPackage: 'com.proximabeta.nikke',
  perApp: true,
  fullDevice: false,
  startedAt: null,
  rules: null,
  history: [],
  historyRules: new Map(),
  log: [],
  dnsLog: [],
};

(function seedDemoMobile() {
  const entries = buildEntries(demo.mode);
  const now = new Date();
  const older = [
    { id: '20261215-221015-118', when: new Date(now.getTime() - 20 * 3600 * 1000), mode: 'auto' },
    { id: '20261214-193301-774', when: new Date(now.getTime() - 46 * 3600 * 1000), mode: 'ipv4' },
  ];
  for (const it of older) {
    const rules = rulesFromEntries(entries.slice(0, Math.max(6, entries.length - 4)));
    const meta = {
      id: it.id, savedAt: stampOf(it.when), generatedAt: stampOf(it.when), mode: it.mode,
      ruleCount: rules.length, ipCount: rules.reduce((a, r) => a + r.ips.length, 0), size: 640 + rules.length * 37,
    };
    demoMobile.history.push(meta);
    demoMobile.historyRules.set(meta.id, { rules, mode: it.mode, generatedAt: meta.generatedAt });
  }
  demoMobile.log = [
    `=== ${stampOf(new Date(now.getTime() - 46 * 3600 * 1000))} ===`,
    '启用加速：12 个域名 / 12 条地址（模式 ipv4）（快照 20261214-193301-774）',
    '目标应用：com.proximabeta.nikke；状态：运行中',
    `=== ${stampOf(new Date(now.getTime() - 20 * 3600 * 1000))} ===`,
    '规则已更新：14 个域名 / 15 条地址（模式 auto）（快照 20261215-221015-118）',
    '已热加载到运行中的加速服务',
    '已停止加速',
  ];
  if (demoMobile.running) {
    const set = { mode: demo.mode, generatedAt: stampOf(now), rules: rulesFromEntries(entries) };
    demoMobile.rules = set;
    demoMobile.startedAt = stampOf(now);
    const id = stampId(now);
    const meta = {
      id, savedAt: stampOf(now), generatedAt: set.generatedAt, mode: set.mode,
      ruleCount: set.rules.length, ipCount: set.rules.reduce((a, r) => a + r.ips.length, 0), size: 780 + set.rules.length * 41,
    };
    demoMobile.history.unshift(meta);
    demoMobile.historyRules.set(id, { rules: set.rules, mode: set.mode, generatedAt: set.generatedAt });
    demoMobile.dnsLog = buildDnsLog(entries);
    demoMobile.log.push(`=== ${stampOf(now)} ===`, `启用加速：${set.rules.length} 个域名 / ${meta.ipCount} 条地址（模式 ${set.mode}）（快照 ${id}）`, '目标应用：com.proximabeta.nikke；状态：运行中');
  }
})();

function mobileStateJson() {
  const set = demoMobile.rules;
  const ipCount = set ? set.rules.reduce((a, r) => a + r.ips.length, 0) : 0;
  return {
    vpn: {
      running: demoMobile.running,
      available: demoMobile.available,
      targetPackage: demoMobile.targetPackage,
      perApp: demoMobile.perApp,
      fullDevice: demoMobile.fullDevice,
      startedAt: demoMobile.startedAt,
      message: demoMobile.message || '',
    },
    rules: set
      ? { present: true, mode: set.mode, generatedAt: set.generatedAt, ruleCount: set.rules.length, ipCount, rules: set.rules }
      : { present: false, mode: '', generatedAt: '', ruleCount: 0, ipCount: 0, rules: [] },
    historyCount: demoMobile.history.length,
    dnsLog: demoMobile.dnsLog.slice(-20),
    applyLogTail: demoMobile.log.slice(-40),
    paths: { base: MOBILE_BASE },
  };
}

function saveMobileRules(entries, mode) {
  const set = { mode: mode || demo.mode, generatedAt: stampOf(new Date()), rules: rulesFromEntries(entries) };
  const d = new Date();
  const id = stampId(d);
  const ipCount = set.rules.reduce((a, r) => a + r.ips.length, 0);
  demoMobile.rules = set;
  demoMobile.history.unshift({
    id, savedAt: set.generatedAt, generatedAt: set.generatedAt, mode: set.mode,
    ruleCount: set.rules.length, ipCount, size: 780 + set.rules.length * 41,
  });
  demoMobile.historyRules.set(id, { rules: set.rules, mode: set.mode, generatedAt: set.generatedAt });
  while (demoMobile.history.length > 10) {
    const dropped = demoMobile.history.pop();
    demoMobile.historyRules.delete(dropped.id);
  }
  return { set, id, ipCount };
}

function emit(event, data) {
  const set = demo.listeners.get(event);
  if (set) for (const cb of [...set]) { try { cb(data); } catch (e) { console.error(e); } }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, window.__demoFast ? 4 : ms));

function recLog(line) { emit('engine:log', line); }
function progress(phase, domain, index, total, percent, message) { emit('engine:progress', { phase, domain, index, total, percent, message }); }

function recommendedText(entries) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  const modeLabel = { auto: '自动（每个域名在 IPv4 / IPv6 里选实测最优）', ipv4: '仅 IPv4', ipv6: '仅 IPv6', both: '双栈（同时写 A 和 AAAA 两行）' }[demo.mode];
  const doms = new Set(entries.map((e) => e.domain));
  const width = Math.max(16, ...entries.map((e) => e.ip.length));
  const lines = [
    `# NIKKE hosts 推荐配置  (生成于 ${stamp})`,
    '# 由 NIKKE Hosts Studio 自动生成；写入时只改动本文件列出的域名',
    `# IP 版本模式: ${modeLabel}`,
    '# 双栈模式下同一域名会有一行 IPv4、一行 IPv6；Windows 通常优先走 IPv6',
    `# 本次共 ${doms.size} 个域名 / ${entries.length} 条地址（没列出的域名不会被改动）`,
    '',
    ...entries.map((e) => `${e.ip.padEnd(width)} ${e.domain}`),
  ];
  return lines.join('\n') + '\n';
}

async function demoScan(req) {
  if (demo.busy) throw new Error('已有任务在运行');
  demo.busy = true; demo.cancelled = false;
  const targets = DOMAINS.filter((d) => req.domains.includes(d.domain));
  const mode = req.mode || demo.mode;
  const speed = !!req.speed;
  const speedDomains = targets.filter((d) => d.needSpeed);
  const started = performance.now();
  try {
    await sleep(120);
    if (speed && speedDomains.length) {
      progress('target', '', 0, targets.length, 3, '正在定位游戏补速样本…');
      recLog('');
      recLog('  官方启动器游戏版本 154.8.6');
      recLog('  官方 CDN 清单 latest-662.txt，core 154.8.b19（目录来自客户端日志）');
      recLog('  测速路径: cloud.nikke-kr.com  [/prdenv/154-b81bacd0d4/StandaloneWindows64/pck/core/154.8.b19/chun…]');
      recLog('            实测 8642 KB/s —— 当前实际补包分片，用它给 cloud 候选排速度');
      recLog('');
      recLog('  参考信息: 游戏资源实际走 [cloud.nikke-kr.com]');
      recLog('            实测 7913 KB/s（样本 14.2 MB）—— 这条由游戏自己解析，改 hosts 影响不到');
      recLog('');
      recLog('  说明: cloud.nikke-kr.com 是启动必需（第 4/7 步要靠它拿资源清单）。');
      emit('engine:target', {
        target: { host: 'cloud.nikke-kr.com', path: '/prdenv/154-b81bacd0d4/StandaloneWindows64/pck/core/154.8.b19/chunk/e96082245d6be914db81c23967d2fdbf.pak', kind: 'cloud', reliable: true, source: 'local', kbps: 8642, label: '当前补包分片', note: '实测 8642 KB/s —— 当前实际补包分片，用它给 cloud 候选排速度' },
        assetInfo: { host: 'cloud.nikke-kr.com', kbps: 7913, size: 14889779 },
      });
      await sleep(500);
    }
    if (demo.cancelled) throw new Error('检测已取消');
    progress('prepare', '', 0, targets.length, 8, `正在解析 ${targets.length} 个域名的候选地址…`);
    recLog('');
    recLog(`  正在解析 ${targets.length} 个域名的候选地址（系统 DNS + ${37 + 35} 台公共 DNS + DoH）…`);
    await sleep(700);
    if (demo.cancelled) throw new Error('检测已取消');
    const results = [];
    for (let i = 0; i < targets.length; i++) {
      if (demo.cancelled) throw new Error('检测已取消');
      const d = targets[i];
      const pct = 20 + (75 * i) / targets.length;
      progress('scan', d.domain, i + 1, targets.length, pct, `正在检测 ${d.domain}`);
      recLog('');
      recLog(`[${i + 1}/${targets.length}] ${d.domain}  (${d.role})`);
      await sleep(140 + Math.random() * 180);
      if (demo.cancelled) throw new Error('检测已取消');
      const res = buildResult(d.domain, d.role, d.needSpeed, mode, speed, 7);
      const familyLabel = d.domain === 'cloud.nikke-kr.com' ? 'CloudFront' : 'EdgeOne';
      const edgeOne = !['api.blablalink.com', 'sg-community.playerinfinite.com'].includes(d.domain);
      if (res.dynamicV6) recLog(`      动态发现 ${res.dynamicV6} 条 ${familyLabel} IPv6（已过证书校验）`);
      else if (edgeOne && d.role !== '主域名') recLog('      没有匹配该域名的 EdgeOne IPv6 候选，仍按 IPv4 检测');
      if (res.dynamicV4) recLog(`      动态发现 ${res.dynamicV4} 条 AWS CloudFront IPv4（已过证书校验）`);
      for (const row of res.rows) {
        const mark = row.sources.includes('hosts') ? ' ← hosts' : (row.sources.includes('dynamic_v6') ? ' ← 动态发现' : '');
        if (row.stats) {
          recLog(`      v${row.family} ${row.ip.padEnd(20)} 最小 ${String(row.stats.minMs).padStart(4)}ms 平均 ${row.stats.avgMs}ms P95 ${row.stats.p95Ms}ms 抖动 ${row.stats.jitterMs}ms 重传 ${row.stats.spikes}/${row.stats.samples + row.stats.fails}  证书${row.certText}${mark}`);
        } else {
          recLog(`      v${row.family} ${row.ip.padEnd(20)} ${String(row.ms).padStart(4)}ms  证书${row.certText}${row.certNote ? '  ← ' + row.certNote : ''}${mark}`);
        }
      }
      if (res.speedTested) {
        for (const row of res.rows.filter((r) => r.multiKbps)) {
          recLog(`      v${row.family} ${row.ip.padEnd(20)}  单线程 ${row.kbps} KB/s / 4线程 ${row.multiKbps} KB/s`);
        }
      }
      if (res.selected.length) {
        recLog(`      → 选中 ${res.selected.map((ip) => `v${ip.includes(':') ? 6 : 4} ${ip}`).join(' + ')}`);
        if (res.rankedBySpeed) recLog('        （按多线程聚合吞吐排序，单线程作次关键字）');
        if (res.rankedByStability) recLog('        （联机网关按稳定性排序：P95 + 抖动 + 重传尖峰，失败额外惩罚）');
      } else if (res.reason === '当前模式跳过') {
        recLog(`      → 当前模式（${mode}）下没有可用地址`);
      } else {
        recLog('      → 没有可用 IP（证书全不符或连不上）');
      }
      results.push(res);
      emit('engine:domain', res);
      progress('scan', d.domain, i + 1, targets.length, 20 + (75 * (i + 1)) / targets.length, `${d.domain} 检测完成`);
    }
    const entries = [];
    for (const res of results) for (const ip of res.selected) entries.push({ domain: res.domain, ip, family: ip.includes(':') ? 6 : 4 });
    const skipped = results.filter((r) => !r.selected.length).map((r) => r.domain);
    const recommended = entries.length > 0;
    if (recommended) {
      demo.entries = entries;
      recLog('');
      recLog('════ 推荐 hosts 清单 ════');
      for (const line of recommendedText(entries).trim().split('\n')) recLog(line);
      recLog(`已保存到: ${BASE}\\hosts-recommended.txt`);
    }
    progress('done', '', targets.length, targets.length, 100, recommended ? '检测完成' : '无可用地址，保留上次清单');
    return {
      mode, modeLabel: mode, startedAt: new Date().toLocaleString('zh-CN'), durationMs: Math.round(performance.now() - started),
      results, entries, skipped, target: speed && speedDomains.length ? { reliable: true, label: '当前补包分片', kbps: 8642, path: '/prdenv/154-b81bacd0d4/StandaloneWindows64/pck/core/154.8.b19/chunk/e96082245d6be914db81c23967d2fdbf.pak' } : null,
      assetInfo: speed && speedDomains.length ? { host: 'cloud.nikke-kr.com', kbps: 7913, size: 14889779 } : null,
      recommended, recommendedPath: BASE + '\\hosts-recommended.txt',
      message: recommended ? '检测完成' : '无可用地址，保留上次清单',
    };
  } finally {
    demo.busy = false;
  }
}

function demoState() {
  const entries = demo.entries || buildEntries(demo.mode);
  const current = demo.current;
  const hasRec = !!demo.entries;
  return {
    version: '1.0.0-demo', isAdmin: false, hostsExists: true,
    mode: demo.mode,
    modeLabel: { auto: '自动（每个域名在 IPv4 / IPv6 里选实测最优）', ipv4: '仅 IPv4', ipv6: '仅 IPv6', both: '双栈（同时写 A 和 AAAA 两行）' }[demo.mode],
    domains: DOMAINS,
    current, rawHostsLines: demo.rawHostsLines,
    entries, recommendedText: recommendedText(entries), recommendedTime: '2026-12-15 11:42:03', hasRecommended: true,
    backups: demo.backups,
    v6Seeds: demo.v6Seeds, builtinV6: demo.builtinV6,
    speedCache: demo.speedPath, speedMeta: demo.speedMeta,
    applyLogTail: demo.applyLogTail,
    dnsIPv4Count: 50, dnsIPv6Count: 41, dohCount: 2,
    ipv6Available: demo.ipv6Available,
    paths: {
      base: BASE, hosts: 'C:\\Windows\\System32\\drivers\\etc\\hosts', backupDir: BASE + '\\backup',
      recommended: BASE + '\\hosts-recommended.txt', configFile: BASE + '\\config.json',
      ipv6SeedsFile: BASE + '\\ipv6-seeds.txt', speedCache: BASE + '\\speed_path.txt',
      applyLog: BASE + '\\apply-log.txt', defaultReport: BASE + '\\default-check.txt',
    },
  };
}

let actionLog = [];

function parseBackupText(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/);
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  const records = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const body = line.split('#')[0];
    const m = body.match(/^(\s*)(\S+)(\s+)(.+?)\s*$/);
    if (!m) continue;
    const ip = m[2].replace(/^\[|\]$/g, '');
    const isV6 = ip.includes(':');
    const isV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip);
    if (!isV4 && !isV6) continue;
    for (const host of m[4].trim().split(/\s+/)) {
      const domain = host.toLowerCase().replace(/\.$/, '');
      if (isManagedHost(domain)) records.push({ domain, ip, family: isV6 ? 6 : 4 });
    }
  }
  return { lines, records };
}

function ipMapOf(records) {
  const map = new Map();
  for (const r of records) {
    if (!map.has(r.domain)) map.set(r.domain, []);
    const list = map.get(r.domain);
    if (!list.includes(r.ip)) list.push(r.ip);
  }
  for (const list of map.values()) list.sort();
  return map;
}

function diffRecords(beforeRecords, afterRecords) {
  const before = ipMapOf(beforeRecords);
  const after = ipMapOf(afterRecords);
  const diff = { added: [], removed: [], changed: [], same: [] };
  const domains = [...new Set([...before.keys(), ...after.keys()])].sort();
  for (const d of domains) {
    const b = before.get(d) || [];
    const a = after.get(d) || [];
    if (!b.length) diff.added.push({ domain: d, before: [], after: a });
    else if (!a.length) diff.removed.push({ domain: d, before: b, after: [] });
    else if (b.length === a.length && b.every((x, i) => x === a[i])) diff.same.push(d);
    else diff.changed.push({ domain: d, before: b, after: a });
  }
  return diff;
}

export function createDemoApi() {
  return {
    getState: async () => demoState(),
    scan: demoScan,
    cancel: async () => { demo.cancelled = true; },
    saveMode: async (mode) => { demo.mode = mode; demo.entries = null; },
    apply: async (entries) => {
      actionLog = [];
      const snapshot = buildHostsText(demo.rawHostsLines);
      const log = (s) => actionLog.push(s);
      log(`=== ${new Date().toLocaleString('zh-CN')} ===`);
      log(`已备份: ${BASE}\\backup\\hosts-${Date.now()}.bak`);
      const desired = new Map();
      for (const e of entries) { if (!desired.has(e.domain)) desired.set(e.domain, []); desired.get(e.domain).push(e.ip); }
      const added = [], changed = [], dropped = [];
      const next = [];
      const satisfied = new Set();
      for (const en of entries) {
        const cur = demo.current.find((c) => c.domain === en.domain);
        if (cur && cur.ip === en.ip) { satisfied.add(en.domain + en.ip); next.push(cur); }
      }
      for (const [domain, ips] of desired) {
        for (const ip of ips) {
          if (satisfied.has(domain + ip)) continue;
          const old = demo.current.find((c) => c.domain === domain);
          next.push({ domain, ip, family: ip.includes(':') ? 6 : 4 });
          satisfied.add(domain + ip);
          if (old) changed.push([domain, old.ip, ip]); else added.push([domain, ip]);
        }
      }
      for (const c of demo.current) if (!desired.has(c.domain)) next.push(c);
      if (!changed.length && !added.length) {
        log('没有需要修改的条目（当前 hosts 已与推荐一致）');
        return { ok: true, cancelled: false, message: '当前 hosts 已与推荐一致，无需修改', log: actionLog };
      }
      log(`完成：替换 ${changed.length} 条，删除 ${dropped.length} 条，新增 ${added.length} 条，规范 0 条`);
      for (const [d, o, n] of changed) log(`  改 ${d.padEnd(28)} ${o} -> ${n}`);
      for (const [d, ip] of added) log(`  加 ${d.padEnd(28)} ${ip}`);
      log('已刷新 DNS 缓存');
      log('--- 复核（按 hosts 解析）---');
      for (const [domain, ips] of desired) log(`  ${domain.padEnd(28)} -> ${ips.join(', ')}  OK`);
      demo.current = next;
      demo.rawHostsLines = next.map((c) => `${c.ip} ${c.domain} #UHE_`);
      demo.applyLogTail = [...demo.applyLogTail, ...actionLog.slice(1, 6)];
      demo.backups = [{ name: `hosts-${Date.now()}.bak`, path: '', time: new Date().toLocaleString('zh-CN'), size: 2841, modTime: Date.now(), content: snapshot }, ...demo.backups];
      return { ok: true, cancelled: false, message: '请核对写入日志和当前记录', log: actionLog };
    },
    previewBackup: async (name) => {
      const b = demo.backups.find((x) => x.name === name);
      if (!b) throw new Error('备份不存在，请刷新');
      const text = b.content || DEMO_BACKUP_HOSTS[name] || buildHostsText(demo.rawHostsLines);
      const parsed = parseBackupText(text);
      return {
        ...b,
        lines: parsed.lines,
        totalLines: parsed.lines.length,
        records: parsed.records,
        truncated: false,
        diff: diffRecords(demo.current, parsed.records),
      };
    },
    restore: async (name) => {
      const b = demo.backups.find((x) => x.name === name);
      if (!b) throw new Error('备份不存在，请刷新');
      const text = b.content || DEMO_BACKUP_HOSTS[name] || buildHostsText(demo.rawHostsLines);
      const parsed = parseBackupText(text);
      demo.current = parsed.records;
      demo.rawHostsLines = parsed.lines.filter(isManagedHostsLine);
      const log = [`=== ${new Date().toLocaleString('zh-CN')} ===`, `已恢复: ${BASE}\\backup\\${name}`, '已刷新 DNS 缓存'];
      demo.applyLogTail = [...demo.applyLogTail, ...log.slice(1)];
      return { ok: true, cancelled: false, message: '已用该备份替换整个 hosts 文件，并刷新 DNS 缓存', log };
    },
    clearHosts: async () => {
      if (!demo.current.length) {
        return { ok: true, cancelled: false, message: 'hosts 中没有需要清空的 NIKKE 配置', log: ['hosts 中没有 NIKKE 相关记录，未做任何修改'] };
      }
      const snapshot = buildHostsText(demo.rawHostsLines);
      const log = [`=== ${new Date().toLocaleString('zh-CN')} ===`];
      const bakName = `hosts-${Date.now()}.bak`;
      log.push(`已备份: ${BASE}\\backup\\${bakName}`);
      const removed = demo.current.map((c) => ({ ...c }));
      const domains = new Set(removed.map((r) => r.domain));
      log.push(`完成：清空 NIKKE 记录 ${removed.length} 条（涉及 ${domains.size} 个域名），其它记录保持不变`);
      for (const r of removed) log.push(`  删 ${r.domain.padEnd(28)} ${r.ip}`);
      log.push('已刷新 DNS 缓存');
      demo.current = [];
      demo.rawHostsLines = (demo.rawHostsLines || []).filter((l) => !isManagedHostsLine(l));
      demo.applyLogTail = [...demo.applyLogTail, ...log.slice(1, 6)];
      demo.backups = [{ name: bakName, path: '', time: new Date().toLocaleString('zh-CN'), size: snapshot.length, modTime: Date.now(), content: snapshot }, ...demo.backups];
      return { ok: true, cancelled: false, message: `已清空 ${removed.length} 条 NIKKE 配置并刷新 DNS 缓存`, log };
    },
    applyMapping: async (entries) => {
      const log = [`=== ${new Date().toLocaleString('zh-CN')} ===`, `已备份: ${BASE}\\backup\\hosts-${Date.now()}.bak`];
      for (const e of entries) {
        log.push(`  加 ${e.domain.padEnd(28)} ${e.ip}`);
        if (!demo.current.some((c) => c.domain === e.domain && c.ip === e.ip)) {
          demo.current.push({ domain: e.domain, ip: e.ip, family: e.ip.includes(':') ? 6 : 4 });
          demo.rawHostsLines.push(`${e.ip} ${e.domain} #UHE_`);
        }
      }
      log.push(`完成：替换 0 条，删除 0 条，新增 ${entries.length} 条，规范 0 条`, '已刷新 DNS 缓存');
      return { ok: true, cancelled: false, message: '已把通过检查的内置记录补入 hosts', log };
    },
    checkDefaults: async () => {
      const rows = [];
      const targets = [
        ...demo.current.map((c) => ({ domain: c.domain, ip: c.ip, source: 'hosts' })),
        { domain: 'us-lobby.nikke-kr.com', ip: '43.174.196.205', source: '内置' },
        { domain: 'us-match.nikke-kr.com', ip: '43.174.196.205', source: '内置' },
      ];
      recLog('');
      recLog('════ 按默认地址检测（hosts 现有记录 + 内置默认，不读日志）════');
      recLog('其中 2 条用的是内置默认地址（hosts 里没有）');
      recLog('');
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        progress('defaults', t.domain, i + 1, targets.length, Math.round(((i + 1) * 100) / targets.length), '正在体检默认地址…');
        const r = rng(hash(t.domain + t.ip));
        const dead = i === 6;
        const bad = i === 11;
        const time = 120 + Math.floor(r() * 60);
        rows.push({
          domain: t.domain, ip: t.ip, family: t.ip.includes(':') ? 6 : 4, source: t.source,
          ms: dead ? null : 22 + Math.floor(r() * 90),
          cert: dead ? '不通' : (bad ? '过期' : 'OK'),
          certState: dead ? 'dead' : (bad ? 'invalid' : 'ok'),
          note: bad ? '有效期 2026-10-01 00:00 ~ 2026-11-30 00:00' : '',
          kbps: t.domain === 'cloud.nikke-kr.com' && !dead ? 5210 : null,
        });
        const last = rows[rows.length - 1];
        recLog(`${last.domain.padEnd(26)} v${last.family} ${last.ip.padEnd(20)} ${last.source.padEnd(4)} ${last.ms != null ? String(last.ms + 'ms').padStart(6) : '   不通'} ${last.cert} ${last.kbps ? last.kbps + ' KB/s' : '-'}`);
        await sleep(90);
      }
      recLog('');
      recLog('结论：可用 ' + rows.filter((r) => r.certState === 'ok').length + ' 条，异常 1 条，连不上 1 条，取证书超时 0 条');
      recLog('建议：到「检测台」重新检测生成推荐清单，再到「推荐清单」核对并写入 hosts，这些记录该换了。');
      const ok = rows.filter((r) => r.certState === 'ok').length;
      const bad = rows.filter((r) => ['invalid', 'mismatch', 'fail'].includes(r.certState)).length;
      const dead = rows.filter((r) => r.certState === 'dead').length;
      const timeout = rows.filter((r) => r.certState === 'timeout').length;
      const missing = rows.filter((r) => r.source === '内置' && r.certState === 'ok').map((r) => ({ domain: r.domain, ip: r.ip, family: r.family }));
      progress('done', '', targets.length, targets.length, 100, '体检完成');
      return {
        rows, ok, bad, dead, timeout, missing, speedPath: demo.speedMeta.path,
        summary: `可用 ${ok} 条 · 异常 ${bad} 条 · 连不上 ${dead} 条 · 超时 ${timeout} 条`,
        advice: bad || dead || timeout
          ? '现有记录有异常：请到「检测台」重新检测生成推荐清单，再到「推荐清单」核对并写入 hosts。'
          : (missing.length ? `其中 ${missing.length} 条 hosts 里没有（用内置默认测的），到「推荐清单」核对并写入 hosts 后长期生效。` : '这套默认地址目前都正常。'),
        generatedAt: new Date().toLocaleString('zh-CN'), reportPath: BASE + '\\default-check.txt',
      };
    },
    addV6Seed: async (domain, ipRaw) => {
      const ip = ipRaw.trim().replace(/^\[|\]$/g, '');
      if (!/^[0-9a-fA-F:]+$/.test(ip) || !ip.includes(':')) throw new Error('不是合法的 IPv6 地址');
      if (/^(fe80|fc|fd|::1)/i.test(ip)) throw new Error('这个地址不是全局单播（回环/链路本地/内网/保留段），不写入');
      const already = demo.v6Seeds.some((s) => s.domain === domain && s.ip === ip) || demo.builtinV6.some((s) => s.domain === domain && s.ip === ip);
      let added = false;
      if (!already) { demo.v6Seeds.push({ domain, ip, builtin: false }); added = true; }
      const ok = !ip.endsWith('::9');
      await sleep(350);
      return {
        domain, ip, added, already,
        message: (added ? `已追加到: ${BASE}\\ipv6-seeds.txt` : '这个候选已经在内置列表/文件里了，直接测试。') + (ok ? ' · 证书校验通过，这条地址可用' : ' · 证书域名不符，游戏会拒绝这个地址，建议换一个'),
        tcpOk: true, latencyMs: 38 + Math.floor(Math.random() * 40), cert: ok ? 'OK' : '域名不符', certNote: '', usable: ok,
      };
    },
    removeV6Seed: async (domain, ip) => { demo.v6Seeds = demo.v6Seeds.filter((s) => !(s.domain === domain && s.ip === ip)); },
    setSpeedPath: async (raw) => {
      raw = raw.trim();
      if (!raw) throw new Error('已取消');
      if (raw === '0') { demo.speedPath = ''; return { action: 'cleared', message: '已清除测速路径缓存' }; }
      const m = raw.match(/cloud\.nikke-kr\.com(\/[^\s"']+)|^(\/[^\s"']+)$/);
      if (!m) throw new Error('没认出格式：需要以 / 开头的路径，或含 cloud.nikke-kr.com 的完整 URL');
      await sleep(400);
      const p = m[1] || m[2];
      demo.speedPath = p;
      return { action: 'set', path: p, kbps: 7320, cached: true, message: '有效！实测 7320 KB/s。 已缓存，下次测速会自动使用。' };
    },
    testDNS: async (family) => {
      const servers = family === 6
        ? ['2400:3200::1', '2400:3200:baba::1', '2402:4e00::', '2402:4e00:1::', '240c::6666', '2606:4700:4700::1111', '2001:4860:4860::8888', '2620:fe::fe', '2a10:50c0::1:ff', '2610:a1:1018::1']
        : ['223.5.5.5', '223.6.6.6', '119.29.29.29', '180.184.1.1', '114.114.114.114', '8.8.8.8', '1.1.1.1', '168.126.63.1', '210.220.163.82', '94.140.14.140'];
      await sleep(450);
      return servers.map((s, i) => ({
        server: s, ok: i !== 5, ms: 12 + Math.floor(Math.random() * 70), ips: i === 5 ? [] : (family === 6 ? ['2400:3200::1', '2400:3200:baba::1'] : ['223.5.5.5', '223.6.6.6']),
      }));
    },
    testDOH: async () => {
      const servers = ['https://doh.pub/dns-query', 'https://223.5.5.5/dns-query'];
      await sleep(450);
      return servers.map((s) => ({
        server: s, ok: true, ms: 120 + Math.floor(Math.random() * 180), ips: ['223.5.5.5', '223.6.6.6'],
      }));
    },
    testIPv6Egress: async () => { await sleep(450); return demo.ipv6Available; },
    openDataDir: async () => {},
    // ---- 移动端本地方法（对应 Kotlin MobileLocalApi） ----
    getMobileState: async () => mobileStateJson(),
    startAccel: async (entries, mode) => {
      await sleep(420);
      const { set, id, ipCount } = saveMobileRules(entries, mode);
      demoMobile.running = true;
      demoMobile.perApp = !demoMobile.fullDevice;
      demoMobile.startedAt = set.generatedAt;
      demoMobile.message = '';
      demoMobile.dnsLog = buildDnsLog(entries);
      const targetLabel = demoMobile.perApp ? demoMobile.targetPackage : '全机 DNS 模式';
      demoMobile.log.push(
        `=== ${set.generatedAt} ===`,
        `启用加速：${set.rules.length} 个域名 / ${ipCount} 条地址（模式 ${set.mode}）（快照 ${id}）`,
        `目标应用：${targetLabel}；状态：运行中`,
      );
      return { ok: true, started: true, snapshotId: id, message: '加速已启用', state: mobileStateJson() };
    },
    setDnsMode: async (fullDevice) => {
      await sleep(180);
      demoMobile.fullDevice = !!fullDevice;
      const label = demoMobile.fullDevice ? '全机 DNS 模式（已排除本应用）' : '仅目标游戏';
      const runningNote = demoMobile.running ? '；当前加速运行中，需停止后重新启用生效' : '';
      demoMobile.log.push(`=== ${stampOf(new Date())} ===`, `DNS 接管范围已切换为：${label}${runningNote}`);
      return {
        ok: true,
        fullDevice: demoMobile.fullDevice,
        message: `已切换为「${label}」` + (demoMobile.running ? '，重新启用加速后生效' : ''),
        state: mobileStateJson(),
      };
    },
    stopAccel: async () => {
      await sleep(220);
      const wasRunning = demoMobile.running;
      demoMobile.running = false;
      demoMobile.startedAt = null;
      if (wasRunning) demoMobile.log.push(`=== ${stampOf(new Date())} ===`, '已停止加速');
      return { ok: true, message: wasRunning ? '已停止加速' : '加速未运行', state: mobileStateJson() };
    },
    applyRules: async (entries, mode) => {
      await sleep(320);
      const { set, id, ipCount } = saveMobileRules(entries, mode);
      const reload = demoMobile.running ? '已热加载到运行中的加速服务' : '加速未运行，启用后生效';
      demoMobile.log.push(
        `=== ${set.generatedAt} ===`,
        `规则已更新：${set.rules.length} 个域名 / ${ipCount} 条地址（模式 ${set.mode}）（快照 ${id}）`,
        reload,
      );
      return { ok: true, snapshotId: id, message: `已更新 ${set.rules.length} 个域名的规则`, reload, state: mobileStateJson() };
    },
    getRuleHistory: async () => ({ history: demoMobile.history, max: 10 }),
    rollbackRules: async (id) => {
      await sleep(260);
      const snap = demoMobile.historyRules.get(id);
      if (!snap) throw new Error('规则快照不存在，请刷新');
      demoMobile.rules = { mode: snap.mode, generatedAt: snap.generatedAt, rules: snap.rules };
      const reload = demoMobile.running ? '已热加载到运行中的加速服务' : '加速未运行，启用后生效';
      demoMobile.log.push(`=== ${stampOf(new Date())} ===`, `规则已回滚到快照 ${id}（${snap.rules.length} 个域名，模式 ${snap.mode}）`, reload);
      return { ok: true, snapshotId: id, message: `已回滚到 ${id}`, reload, state: mobileStateJson() };
    },
    getDnsLog: async () => ({ entries: demoMobile.dnsLog }),
    openVpnSettings: async () => ({ ok: true }),
    checkUpdate: async () => {
      await sleep(160);
      return {
        current: demo.version,
        latest: demo.version,
        hasUpdate: false,
        releaseUrl: 'https://github.com/sa-yuki/nikke-hosts-studio/releases',
        message: `当前已是最新版本 v${demo.version}`,
      };
    },
    on: (event, cb) => {
      if (!demo.listeners.has(event)) demo.listeners.set(event, new Set());
      demo.listeners.get(event).add(cb);
      return () => demo.listeners.get(event)?.delete(cb);
    },
  };
}
