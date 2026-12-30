// Shared domain constants, IP mode labels, and managed-host classifiers.
// Pure ESM with zero DOM dependencies so both Vite/Vue and Node contract tests can import directly.

export const MODE_DESC = {
  auto: '每个域名在 IPv4 / IPv6 中只选实测最优的一个地址',
  ipv4: '只使用 IPv4 地址，跳过没有 IPv4 节点的域名',
  ipv6: '只使用 IPv6 地址，需要本机具备 IPv6 出口',
  both: '每个域名同时写入一行 IPv4 与一行 IPv6（Windows 通常优先走 IPv6）',
};

export const MODE_LABEL = { auto: '自动', ipv4: '仅 IPv4', ipv6: '仅 IPv6', both: '双栈' };

export const MODE_SHORT = {
  auto: '每个域名选最优',
  ipv4: '只用 IPv4 地址',
  ipv6: '只用 IPv6 地址',
  both: 'A + AAAA 各一条',
};

export const LEVEL_INFINITE_PASS_DOMAINS = [
  'pass.levelinfinite.com', 'api-pass.levelinfinite.com', 'content.levelinfinite.com',
  'sg-act.playerinfinite.com', 'account.levelinfinite.com', 'li-sg.intlgame.com',
  'common-web.intlgame.com', 'global.captcha.gtimg.com', 'sg.captcha.qcloud.com',
  'openapi.smartlink.intlgame.com', 'cdn-apac.onetrust.com', 'geolocation.onetrust.com',
  'cdn.aihelp.net', 'iegg.aihelp.net', 'cdn-go.cn', 'sg-dr.intlgame.com',
  'www.google-analytics.com', 'www.googletagmanager.com',
  'sg-lipcommunity.playerinfinite.com', 'sg-lipcommunity-cdn.levelinfinite.com', 'rumt-sg.com',
];

export const CORE_DOMAINS = [
  'nikke-jp.com', 'nikke-kr.com', 'nikke-en.com', 'cloud.nikke-kr.com', 'cos-dev.nikke-kr.com',
  ...LEVEL_INFINITE_PASS_DOMAINS,
];

export const FORUM_DOMAINS = [
  'www.blablalink.com', 'api.blablalink.com', 'sg-cdn.blablalink.com',
  'sg-tools-cdn.blablalink.com', 'sg-lipcommunity.playerinfinite.com',
  'sg-lipcommunity-cdn.levelinfinite.com', 'sg-community.playerinfinite.com', 'sg-gpts.playerinfinite.com',
  'common-web.intlgame.com', 'rumt-sg.com', 'na-report.playerinfinite.com',
  'cdn-apac.onetrust.com', 'geolocation.onetrust.com', 'privacyportal-apac.onetrust.com',
  'aws-na.intlgame.com', 'aws-na-dr.intlgame.com', 'sg.intlgame.com', 'sg-dr.intlgame.com',
  'global.captcha.gtimg.com', 'www.youtube.com',
];

const MANAGED_HOSTS = new Set([...CORE_DOMAINS, ...FORUM_DOMAINS]);

// Consistent with backend isNikkeHost: host contains "nikke" or is registered in core/forum lists.
export function isManagedHost(host) {
  const domain = String(host || '').toLowerCase().replace(/\.$/, '');
  return domain.includes('nikke') || MANAGED_HOSTS.has(domain);
}

// Determines whether a raw hosts line contains any managed domain (ignoring comments & non-host lines).
export function hostsLineHasManagedHost(line) {
  const body = String(line || '').split('#')[0].trim();
  if (!body) return false;
  const parts = body.split(/\s+/);
  if (parts.length < 2) return false;
  const ip = parts[0].replace(/^\[|\]$/g, '');
  if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip) && !ip.includes(':')) return false;
  return parts.slice(1).some(isManagedHost);
}

export const DOMAIN_GROUPS = [
  { id: 'core', label: '核心', sub: '主域名 · 资源下载 · 账号与页面依赖' },
  { id: 'forum', label: '官方论坛', sub: 'blablalink · 登录与页面依赖' },
  { id: 'global', label: '国际服', sub: 'global 网关' },
  { id: 'jp', label: '日服', sub: 'jp 网关' },
  { id: 'us', label: '北美服', sub: 'us 网关' },
  { id: 'kr', label: '韩服', sub: 'kr 网关' },
  { id: 'sea', label: '东南亚服', sub: 'sea 网关' },
  { id: 'hmt', label: '港澳台服', sub: 'hmt 网关' },
];

const GROUP_BY_ROLE = {
  '主域名': 'core', '资源下载': 'core', '账号登录': 'core',
  '论坛主站': 'forum', '论坛 API': 'forum', '论坛图片': 'forum', '论坛静态': 'forum',
  '社区头像': 'forum', '社区图片': 'forum', '社区内容': 'forum', '社区字体': 'forum', '登录 SDK': 'forum',
  '国际服网关': 'global', '日服网关': 'jp', '北美网关': 'us',
  '韩服网关': 'kr', '东南亚网关': 'sea', '港澳台网关': 'hmt',
};

export function domainGroupId(d) {
  if (d.group) return d.group;
  if (GROUP_BY_ROLE[d.role]) return GROUP_BY_ROLE[d.role];
  const m = /^(global|jp|us|kr|sea|hmt)-/.exec(d.domain || '');
  return m ? m[1] : 'core';
}

export function groupedDomains(domains) {
  const map = new Map(DOMAIN_GROUPS.map((g) => [g.id, { ...g, domains: [] }]));
  const forumHosts = new Set(FORUM_DOMAINS);
  for (const d of domains || []) {
    const g = map.get(domainGroupId(d)) || map.get('core');
    g.domains.push(d);
    if (g.id !== 'forum' && forumHosts.has(d.domain)) map.get('forum').domains.push(d);
  }
  return [...map.values()].filter((g) => g.domains.length);
}

export const THEME_MODES = ['auto', 'light', 'dark'];

export const SOURCE_LABEL = {
  hosts: 'hosts',
  system_dns: '系统 DNS',
  seed: '内置 v4',
  sibling: '同族',
  v6seed: '手填 v6',
  dynamic_v6: '动态 v6',
  dynamic_v4: '动态 v4',
};
