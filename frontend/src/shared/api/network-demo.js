// Optional desktop service demo. Counters are synthetic and never start listeners.
const DIRECT_EXCLUDED = new Set([
  'www.youtube.com',
  'www.google-analytics.com',
  'www.googletagmanager.com',
]);

function yamlQuote(s) {
  return `'${String(s).replace(/'/g, "''")}'`;
}

function buildDemoYAMLHosts(indent, grouped) {
  let out = '';
  for (const { domain, ips } of grouped) {
    if (ips.length === 1) {
      out += `${indent}${yamlQuote(domain)}: ${yamlQuote(ips[0])}\n`;
    } else {
      out += `${indent}${yamlQuote(domain)}:\n`;
      for (const ip of ips) out += `${indent}  - ${yamlQuote(ip)}\n`;
    }
  }
  return out;
}

function buildDemoArtifacts(snap, source, includeDirect, baseUrl = '') {
  const map = new Map();
  for (const e of snap.entries || []) {
    const d = String(e.domain || '').trim().toLowerCase().replace(/\.$/, '');
    const ip = String(e.ip || '').trim();
    if (!d || !ip) continue;
    if (!map.has(d)) map.set(d, { v4: [], v6: [] });
    const rec = map.get(d);
    const list = ip.includes(':') ? rec.v6 : rec.v4;
    if (!list.includes(ip)) list.push(ip);
  }
  const domains = [...map.keys()].sort();
  const grouped = [];
  const directDomains = [];
  const excludedDirect = [];
  for (const d of domains) {
    const rec = map.get(d);
    rec.v4.sort();
    rec.v6.sort();
    grouped.push({ domain: d, ips: [...rec.v4, ...rec.v6] });
    if (DIRECT_EXCLUDED.has(d)) excludedDirect.push(d);
    else directDomains.push(d);
  }
  const shortId = String(snap.id || '').slice(0, 8);
  const srcLabel = source === 'recommended' ? '最近推荐清单' : '当前 hosts';
  const desc = `NIKKE 游戏/账号/论坛 hosts 加速（来源：${srcLabel}，${grouped.length} 个域名，版本 ${shortId}）`;

  const ini =
    `#!name=NIKKE Hosts Studio\n#!desc=${desc}\n#!system=ios\n\n[Host]\n` +
    grouped.map((g) => `${g.domain} = ${g.ips.join(', ')}`).join('\n') +
    '\n' +
    (includeDirect && directDomains.length
      ? `\n[Rule]\n${directDomains.map((d) => `DOMAIN,${d},DIRECT`).join('\n')}\n`
      : '');

  const stash =
    `name: NIKKE Hosts Studio\ndesc: ${desc}\nhosts:\n${buildDemoYAMLHosts('  ', grouped)}` +
    (includeDirect && directDomains.length
      ? `rules:\n${directDomains.map((d) => `  - DOMAIN,${d},DIRECT`).join('\n')}\n`
      : '');

  const jsHosts = grouped
    .map((g) => `    ${yamlQuote(g.domain)}: ${g.ips.length === 1 ? yamlQuote(g.ips[0]) : `[${g.ips.map(yamlQuote).join(', ')}]`},`)
    .join('\n');
  const clashOverride =
    `// NIKKE Hosts Studio · Clash / Mihomo 覆写脚本（${desc}）\n` +
    '// 适用于 Clash Mi（添加覆写 → JS）、Clash Verge Rev、Mihomo Party：合并 hosts 并前插 DIRECT，不覆盖原订阅规则\n' +
    'function main(config) {\n' +
    "  if (!config || typeof config !== 'object') config = {};\n" +
    "  if (!config.dns || typeof config.dns !== 'object') config.dns = {};\n" +
    "  config.dns['use-hosts'] = true;\n" +
    `  var extraHosts = {\n${jsHosts}\n  };\n` +
    "  if (!config.hosts || typeof config.hosts !== 'object') config.hosts = {};\n" +
    '  for (var host in extraHosts) {\n' +
    '    if (Object.prototype.hasOwnProperty.call(extraHosts, host)) {\n' +
    '      config.hosts[host] = extraHosts[host];\n' +
    '    }\n' +
    '  }\n' +
    (includeDirect && directDomains.length
      ? `  var directRules = [\n${directDomains.map((d) => `    ${yamlQuote(`DOMAIN,${d},DIRECT`)},`).join('\n')}\n  ];\n` +
        '  var existing = Array.isArray(config.rules) ? config.rules : [];\n' +
        '  var seen = {};\n' +
        '  for (var i = 0; i < directRules.length; i++) seen[directRules[i]] = true;\n' +
        '  var merged = directRules.slice();\n' +
        '  for (var j = 0; j < existing.length; j++) {\n' +
        '    if (!seen[existing[j]]) merged.push(existing[j]);\n' +
        '  }\n' +
        '  config.rules = merged;\n'
      : '') +
    '  return config;\n}\n';

  const clashProfile =
    `# NIKKE Hosts Studio · Clash / Mihomo 独立直连配置（无需代理节点）\n# ${desc}\nmode: rule\nipv6: true\ndns:\n  enable: true\n  ipv6: true\n  use-hosts: true\n  enhanced-mode: redir-host\n  nameserver:\n    - 223.5.5.5\n    - 119.29.29.29\nhosts:\n${buildDemoYAMLHosts('  ', grouped)}proxies: []\nproxy-groups: []\nrules:\n` +
    (includeDirect && directDomains.length
      ? `${directDomains.map((d) => `  - DOMAIN,${d},DIRECT`).join('\n')}\n`
      : '') +
    '  - MATCH,DIRECT\n';

  const egern =
    `name: NIKKE Hosts Studio\ndescription: ${desc}\ndns:\n  hosts:\n${buildDemoYAMLHosts('    ', grouped)}` +
    (includeDirect && directDomains.length
      ? `rules:\n${directDomains.map((d) => `  - domain:\n      match: ${yamlQuote(d)}\n      policy: DIRECT`).join('\n')}\n`
      : '');

  const base = [
    { id: 'shadowrocket', label: 'Shadowrocket', category: 'surge', filename: 'nikke-hosts.sgmodule', content: ini, hint: 'iPhone 相机或小火箭扫一扫即可安装模块；无需代理节点，开直连或配置模式均生效。' },
    { id: 'stash', label: 'Stash', category: 'clash', filename: 'nikke-hosts.stoverride', content: stash, hint: 'iPhone 相机扫码一键拉起 Stash 安装覆写，自动合并 hosts 并将直连规则置顶，不影响原有订阅。' },
    { id: 'clash-profile', label: 'Clash 独立直连', category: 'clash', filename: 'nikke-hosts-clash-profile.yaml', content: clashProfile, hint: '适合 Clash Mi 等未配机场订阅的场景：在 Clash Mi「添加配置 → 扫描二维码」扫配置链接码，或用 iPhone 相机扫通用网页引导码一键拉起。' },
    { id: 'clash-override', label: 'Clash 覆写脚本', category: 'clash', filename: 'nikke-hosts-clash-override.js', content: clashOverride, hint: '适合已有订阅的 Clash Mi（添加覆写 → JS）/ Clash Verge / Mihomo Party 用户，自动合并 hosts 并前插直连规则，不会覆盖原订阅分流。' },
    { id: 'surge', label: 'Surge', category: 'surge', filename: 'nikke-hosts.sgmodule', content: ini, hint: '用 iPhone 相机扫码一键拉起 Surge 安装模块，同名覆盖更新，不改动主配置。' },
    { id: 'loon', label: 'Loon', category: 'surge', filename: 'nikke-hosts.plugin', content: ini, hint: '用 iPhone 相机扫码一键拉起 Loon 安装插件，导入后开启插件即可生效。' },
    { id: 'egern', label: 'Egern', category: 'egern', filename: 'nikke-hosts-egern.yaml', content: egern, hint: '用 iPhone 相机扫码一键拉起 Egern 安装模块，通过 dns.hosts 与直连规则生效。' },
  ];

  const artifacts = base.map((a) => {
    if (!baseUrl) return a;
    const fileUrl = `${baseUrl}${a.filename}`;
    const enc = encodeURIComponent(fileUrl);
    let installUrl = '';
    if (a.id === 'shadowrocket') installUrl = `shadowrocket://install?module=${enc}`;
    else if (a.id === 'stash') installUrl = `stash://install-override?url=${enc}`;
    else if (a.id === 'clash-profile') installUrl = `clash://install-config?url=${enc}&name=${encodeURIComponent('NIKKE Hosts Studio')}`;
    else if (a.id === 'surge') installUrl = `surge:///install-module?url=${enc}`;
    else if (a.id === 'loon') installUrl = `loon://import?plugin=${enc}`;
    else if (a.id === 'egern') installUrl = `egern:/modules/new?name=${encodeURIComponent('NIKKE Hosts Studio')}&url=${enc}`;
    return { ...a, fileUrl, installUrl };
  });

  return {
    artifacts,
    directRuleCount: includeDirect ? directDomains.length : 0,
    excludedDirect,
  };
}

export function createNetworkDemo(readState) {
  let monitor = { running: false, status: 'stopped', rates: [], processes: [] };
  let sharing = {
    running: false,
    status: 'stopped',
    source: 'hosts',
    upstream: [],
    customUpstream: [],
    clients: [],
    recentHits: [],
    snapshot: { id: '', entries: [], domains: 0 },
  };
  let moduleShare = {
    running: false,
    status: 'stopped',
    source: 'hosts',
    includeDirectRules: true,
    artifacts: [],
    excludedDirect: [],
    snapshot: { id: '', entries: [], domains: 0 },
  };
  const processes = [
    { pid: 4096, name: 'nikke.exe', path: 'D:\\Games\\NIKKE\\nikke.exe', created: '10', role: 'game', candidate: true },
    { pid: 8192, name: 'nikke_launcher.exe', path: 'D:\\Games\\NIKKE\\nikke_launcher.exe', created: '20', role: 'launcher', candidate: true },
  ];
  const adapter = { id: 'demo-lan', ip: '10.111.222.20', name: 'WLAN', private: true, virtual: false, hasIpv6Dns: false, prefix: '10.111.222.0/24', dns: ['10.111.222.1'] };
  const hotspotAdapter = { id: 'demo-hotspot', ip: '10.111.222.137', name: '本地连接* 10 (移动热点)', private: true, virtual: true, hasIpv6Dns: false, prefix: '10.111.222.128/25', dns: ['223.5.5.5'] };

  const snapshot = async (source = 'hosts') => {
    const state = await readState();
    const registry = new Set((state.domains || []).map((d) => d.domain));
    const list = source === 'recommended' ? (state.entries || []) : (state.current || []);
    const entries = list.filter((e) => registry.has(e.domain));
    const keys = [...new Set(entries.map((e) => e.domain + '|' + e.ip))].sort();
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(keys.join('\n')));
    const id = [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
    return { id, entries, domains: new Set(entries.map((e) => e.domain)).size };
  };

  return {
    getProcesses: async () => structuredClone(processes),
    startMonitor: async (req) => {
      if (!req?.processes?.length) throw new Error('请选择进程');
      monitor = { running: true, status: 'running', processes: req.processes, rates: [] };
    },
    stopMonitor: async () => {
      monitor = { running: false, status: 'stopped', rates: [], processes: [] };
    },
    previewSharing: async (req = {}) => {
      const source = req?.source === 'recommended' ? 'recommended' : 'hosts';
      const snap = await snapshot(source);
      const recSnap = await snapshot('recommended');
      const adapters = req?.includeVirtual ? [adapter, hotspotAdapter] : [adapter];
      return {
        source,
        snapshot: snap,
        previous: structuredClone(sharing.snapshot),
        adapters,
        hasRecommended: recSnap.entries.length > 0,
      };
    },
    startSharing: async (req) => {
      const source = req?.source === 'recommended' ? 'recommended' : 'hosts';
      const snap = await snapshot(source);
      if (snap.id !== req.previewId) throw new Error('规则内容已改变，请重新预览后确认');
      const chosen = req?.adapterId === hotspotAdapter.id ? hotspotAdapter : adapter;
      const custom = Array.isArray(req?.customUpstream) ? req.customUpstream.filter(Boolean) : [];
      sharing = {
        running: true,
        status: 'running',
        source,
        adapter: chosen,
        upstream: custom.length ? custom : chosen.dns,
        customUpstream: custom,
        snapshot: snap,
        clients: [],
        recentHits: [],
        startedAt: Date.now(),
      };
    },
    updateSharing: async (reqOrId) => {
      const isObj = reqOrId && typeof reqOrId === 'object';
      const previewId = isObj ? reqOrId.previewId : reqOrId;
      const source = isObj && reqOrId.source ? (reqOrId.source === 'recommended' ? 'recommended' : 'hosts') : (sharing.source || 'hosts');
      const snap = await snapshot(source);
      if (snap.id !== previewId) throw new Error('预览已失效');
      const custom = isObj && Array.isArray(reqOrId.customUpstream) ? reqOrId.customUpstream.filter(Boolean) : (sharing.customUpstream || []);
      sharing.source = source;
      sharing.snapshot = snap;
      sharing.customUpstream = custom;
      sharing.upstream = custom.length ? custom : (sharing.adapter?.dns || adapter.dns);
    },
    testSharing: async () => {
      if (!sharing.running) throw new Error('局域网 DNS 尚未运行');
      const first = sharing.snapshot?.entries?.[0] || { domain: 'cloud.nikke-kr.com', ip: '43.174.12.42' };
      return {
        ok: true,
        domain: first.domain,
        udpMs: 1,
        tcpMs: 2,
        answers: [first.ip],
        upstreamOk: true,
        upstreamMs: 14,
        message: `UDP 1ms / TCP 2ms 命中 ${first.ip}（上游转发 14ms 正常）`,
      };
    },
    stopSharing: async () => {
      sharing.running = false;
      sharing.status = 'stopped';
      sharing.message = '共享已停止，请将手机 Wi-Fi DNS 恢复原设置';
    },
    forceQuit: async () => {},
    previewModuleShare: async (req = {}) => {
      const source = req.source === 'recommended' ? 'recommended' : 'hosts';
      const includeDirectRules = req.includeDirectRules !== false;
      const snap = await snapshot(source);
      const recSnap = await snapshot('recommended');
      if (!snap.entries.length) {
        throw new Error(source === 'recommended' ? '还没有可用的推荐清单，请先运行优选检测' : '当前 hosts 没有可共享的已登记域名，请先检测并写入地址');
      }
      const built = buildDemoArtifacts(snap, source, includeDirectRules);
      return {
        source,
        includeDirectRules,
        snapshot: snap,
        previous: structuredClone(moduleShare.snapshot),
        adapters: [adapter],
        artifacts: built.artifacts,
        directRuleCount: built.directRuleCount,
        excludedDirect: built.excludedDirect,
        hasRecommended: recSnap.entries.length > 0,
      };
    },
    startModuleShare: async (req) => {
      const source = req?.source === 'recommended' ? 'recommended' : 'hosts';
      const includeDirectRules = req?.includeDirectRules !== false;
      const snap = await snapshot(source);
      if (snap.id !== req?.previewId) throw new Error('规则内容已改变，请重新预览后确认');
      const port = 18923;
      const landingUrl = `http://${adapter.ip}:${port}/m/demo0123456789abcdef0123456789ab/`;
      const built = buildDemoArtifacts(snap, source, includeDirectRules, landingUrl);
      moduleShare = {
        running: true,
        status: 'running',
        message: '',
        source,
        includeDirectRules,
        adapter,
        port,
        landingUrl,
        artifacts: built.artifacts,
        snapshot: snap,
        directRuleCount: built.directRuleCount,
        excludedDirect: built.excludedDirect,
        startedAt: Date.now(),
        downloads: 0,
        lastClientIp: '',
        lastFormat: '',
        lastDownloadAt: 0,
        sourceChanged: false,
      };
    },
    updateModuleShare: async (req) => {
      const source = req?.source === 'recommended' ? 'recommended' : 'hosts';
      const includeDirectRules = req?.includeDirectRules !== false;
      const snap = await snapshot(source);
      if (snap.id !== req?.previewId) throw new Error('规则内容已改变，请重新预览后确认');
      const built = buildDemoArtifacts(snap, source, includeDirectRules, moduleShare.landingUrl);
      moduleShare = {
        ...moduleShare,
        source,
        includeDirectRules,
        snapshot: snap,
        artifacts: built.artifacts,
        directRuleCount: built.directRuleCount,
        excludedDirect: built.excludedDirect,
        sourceChanged: false,
      };
    },
    stopModuleShare: async () => {
      moduleShare = {
        ...moduleShare,
        running: false,
        status: 'stopped',
        port: 0,
        landingUrl: '',
        message: '模块分发已停止（已导入的手机不受影响）',
      };
    },
    getDesktopState: async () => {
      if (monitor.running) {
        const state = await readState();
        const ip = state.current?.[0]?.ip || '43.174.12.42';
        const rates = monitor.processes.map((p) => ({
          pid: p.pid,
          name: p.name,
          role: p.role,
          ip,
          protocol: 'tcp',
          bps: (p.role === 'game' ? 6 : 2) * 1048576 * (0.85 + Math.sin(Date.now() / 1700) * 0.1),
        }));
        const total = rates.reduce((n, r) => n + r.bps, 0);
        monitor = {
          ...monitor,
          rates,
          sampledAt: Date.now(),
          totalBps: total,
          configuredBps: total,
          otherBps: 0,
          gameBps: rates.filter((r) => r.role === 'game').reduce((n, r) => n + r.bps, 0),
          launcherBps: rates.filter((r) => r.role === 'launcher').reduce((n, r) => n + r.bps, 0),
        };
      }
      if (sharing.running) {
        const src = sharing.source || 'hosts';
        sharing.sourceChanged = (await snapshot(src)).id !== sharing.snapshot.id;
        const sampleEntry = sharing.snapshot?.entries?.[0] || { domain: 'cloud.nikke-kr.com', ip: '43.174.12.42' };
        sharing = {
          ...sharing,
          addressAnswers: 12,
          emptyAnswers: 3,
          forwarded: 20,
          cacheHits: 8,
          failed: 0,
          failedUpstream: 0,
          failedOverload: 0,
          failedReflected: 0,
          refusedSubnet: 0,
          clients: [{
            ip: '10.111.222.32',
            lastSeen: Date.now(),
            lastHit: Date.now(),
            lastDomain: sampleEntry.domain + '.',
            addressAnswers: 12,
            emptyAnswers: 3,
            forwarded: 20,
            failed: 0,
          }],
          recentHits: [{
            at: Date.now(),
            clientIp: '10.111.222.32',
            domain: sampleEntry.domain,
            qtype: 'A',
            answers: [sampleEntry.ip],
            kind: 'address',
          }],
        };
      }
      if (moduleShare.running) {
        moduleShare.sourceChanged = (await snapshot(moduleShare.source)).id !== moduleShare.snapshot.id;
        if (!moduleShare.downloads && Date.now() - (moduleShare.startedAt || 0) > 2500) {
          moduleShare = {
            ...moduleShare,
            downloads: 1,
            lastClientIp: '10.111.222.32',
            lastFormat: 'Shadowrocket / Surge',
            lastDownloadAt: Date.now(),
          };
        }
      }
      return structuredClone({ monitor, sharing, moduleShare });
    },
  };
}
