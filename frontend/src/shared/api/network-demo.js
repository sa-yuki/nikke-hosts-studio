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

  const clashOverride =
    `# NIKKE Hosts Studio · Clash / Mihomo 覆写片段（${desc}）\ndns:\n  use-hosts: true\nhosts:\n${buildDemoYAMLHosts('  ', grouped)}` +
    (includeDirect && directDomains.length
      ? `rules:\n${directDomains.map((d) => `  - DOMAIN,${d},DIRECT`).join('\n')}\n`
      : '');

  const clashProfile =
    `# NIKKE Hosts Studio · Clash / Mihomo 独立直连配置（无需代理节点）\n# ${desc}\nmode: rule\nipv6: true\ndns:\n  enable: true\n  ipv6: true\n  use-hosts: true\n  enhanced-mode: redir-host\n  nameserver:\n    - 223.5.5.5\n    - 119.29.29.29\nhosts:\n${buildDemoYAMLHosts('  ', grouped)}rules:\n` +
    (includeDirect && directDomains.length
      ? `${directDomains.map((d) => `  - DOMAIN,${d},DIRECT`).join('\n')}\n`
      : '') +
    '  - MATCH,DIRECT\n';

  const egern =
    `name: NIKKE Hosts Studio\ndescription: ${desc}\ndns:\n  hosts:\n${buildDemoYAMLHosts('    ', grouped)}` +
    (includeDirect && directDomains.length
      ? `rules:\n${directDomains.map((d) => `  - type: domain\n    match: ${d}\n    policy: DIRECT`).join('\n')}\n`
      : '');

  const base = [
    { id: 'shadowrocket', label: 'Shadowrocket', category: 'surge', filename: 'nikke-hosts.sgmodule', content: ini, hint: 'iPhone 相机或小火箭扫一扫即可安装模块；无需代理节点，开直连或配置模式均生效。' },
    { id: 'stash', label: 'Stash', category: 'clash', filename: 'nikke-hosts.stoverride', content: stash, hint: 'Clash 内核覆写模块，自动合并 hosts 并将直连规则置顶，不影响原有订阅。' },
    { id: 'clash-profile', label: 'Clash 独立直连', category: 'clash', filename: 'nikke-hosts-clash-profile.yaml', content: clashProfile, hint: '适合 Clash Mi 等未配机场订阅的场景，扫码直导后即可纯直连加速。' },
    { id: 'clash-override', label: 'Clash 覆写片段', category: 'clash', filename: 'nikke-hosts-clash-override.yaml', content: clashOverride, hint: '适合已有订阅的 Clash Mi / Mihomo 用户，复制覆写链接或 YAML 合并到现有配置。' },
    { id: 'surge', label: 'Surge', category: 'surge', filename: 'nikke-hosts.sgmodule', content: ini, hint: '扫码一键安装 Surge 模块，同名覆盖更新，不改动主配置。' },
    { id: 'loon', label: 'Loon', category: 'surge', filename: 'nikke-hosts.plugin', content: ini, hint: '扫码一键安装 Loon 插件，导入后开启插件即可生效。' },
    { id: 'egern', label: 'Egern', category: 'egern', filename: 'nikke-hosts-egern.yaml', content: egern, hint: '扫码一键安装 Egern 模块，通过 dns.hosts 与直连规则生效。' },
  ];

  const artifacts = base.map((a) => {
    if (!baseUrl) return a;
    const fileUrl = `${baseUrl}${a.filename}`;
    const enc = encodeURIComponent(fileUrl);
    let installUrl = '';
    if (a.id === 'shadowrocket') installUrl = `shadowrocket://install?module=${enc}`;
    else if (a.id === 'stash') installUrl = `stash://install-override?url=${enc}`;
    else if (a.id === 'clash-profile') installUrl = `clash://install-config?url=${enc}`;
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
  let sharing = { running: false, status: 'stopped', clients: [], snapshot: { id: '', entries: [], domains: 0 } };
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
  const adapter = { id: 'demo-lan', ip: '192.168.1.20', name: 'WLAN', private: true, prefix: '192.168.1.0/24', dns: ['192.168.1.1'] };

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
    previewSharing: async () => ({
      snapshot: await snapshot('hosts'),
      previous: structuredClone(sharing.snapshot),
      adapters: [adapter],
    }),
    startSharing: async (req) => {
      const snap = await snapshot('hosts');
      if (snap.id !== req.previewId) throw new Error('hosts 已改变，请重新预览');
      sharing = { running: true, status: 'running', adapter, snapshot: snap, clients: [], startedAt: Date.now() };
    },
    updateSharing: async (id) => {
      const snap = await snapshot('hosts');
      if (snap.id !== id) throw new Error('预览已失效');
      sharing.snapshot = snap;
    },
    stopSharing: async () => {
      sharing.running = false;
      sharing.status = 'stopped';
      sharing.message = '共享已停止，请将手机 Wi-Fi DNS 恢复原设置';
    },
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
        sharing.sourceChanged = (await snapshot('hosts')).id !== sharing.snapshot.id;
        sharing = {
          ...sharing,
          addressAnswers: 12,
          emptyAnswers: 3,
          forwarded: 20,
          failed: 0,
          clients: [{
            ip: '192.168.1.32',
            lastSeen: Date.now(),
            lastHit: Date.now(),
            lastDomain: 'cloud.nikke-kr.com.',
            addressAnswers: 12,
            emptyAnswers: 3,
            forwarded: 20,
            failed: 0,
          }],
        };
      }
      if (moduleShare.running) {
        moduleShare.sourceChanged = (await snapshot(moduleShare.source)).id !== moduleShare.snapshot.id;
        if (!moduleShare.downloads && Date.now() - (moduleShare.startedAt || 0) > 2500) {
          moduleShare = {
            ...moduleShare,
            downloads: 1,
            lastClientIp: '192.168.1.32',
            lastFormat: 'Shadowrocket / Surge',
            lastDownloadAt: Date.now(),
          };
        }
      }
      return structuredClone({ monitor, sharing, moduleShare });
    },
  };
}
