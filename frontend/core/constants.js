// 前端常量：导航、写入模式、域名分组、核心域名、主题模式。纯数据，无 DOM 依赖。

export const NAV = [
  { id: 'scan', label: '检测台', sub: '扫描节点并生成推荐', icon: 'target', kicker: 'SCAN CONSOLE', title: '检测台', desc: '解析候选节点 · 校验 TLS 证书 · 实测延迟与下载吞吐' },
  { id: 'config', label: '检测设置', sub: '写入模式 · 深度 · 域名', icon: 'sliders', kicker: 'SCAN CONFIG', title: '检测设置', desc: '配置 IP 写入模式、检测深度与要探测的域名' },
  { id: 'recommend', label: '推荐清单', sub: '核对并写入 hosts', icon: 'list', kicker: 'RECOMMENDATIONS', title: '推荐清单', desc: '核对上次检测结果，一键写入系统 hosts' },
  { id: 'hosts', label: '当前 hosts', sub: '查看生效中的记录', icon: 'server', kicker: 'LIVE HOSTS', title: '当前 hosts', desc: 'hosts 文件中所有 NIKKE 与官方论坛相关记录与原始行' },
  { id: 'backups', label: '备份恢复', sub: '回滚到修改前', icon: 'archive', kicker: 'BACKUP & RESTORE', title: '备份与恢复', desc: '每次写入前自动备份，可随时恢复整个 hosts' },
  { id: 'defaults', label: '地址体检', sub: '检查默认与现有记录', icon: 'pulse', kicker: 'HEALTH CHECK', title: '默认地址体检', desc: '不依赖游戏日志，逐条检查延迟、证书与下载速度' },
  { id: 'settings', label: '高级设置', sub: 'IPv6 · 测速 · 诊断', icon: 'gear', kicker: 'ADVANCED', title: '高级设置', desc: 'IPv6 候选、cloud 测速路径、DNS 诊断与本地文件' },
];

export const MODE_DESC = {
  auto: '每个域名在 IPv4 / IPv6 中只选实测最优的一个地址',
  ipv4: '只使用 IPv4 地址，跳过没有 IPv4 节点的域名',
  ipv6: '只使用 IPv6 地址，需要本机具备 IPv6 出口',
  both: '每个域名同时写入一行 IPv4 与一行 IPv6（Windows 通常优先走 IPv6）',
};

export const MODE_LABEL = { auto: '自动', ipv4: '仅 IPv4', ipv6: '仅 IPv6', both: '双栈' };

export const CORE_DOMAINS = ['nikke-jp.com', 'nikke-kr.com', 'nikke-en.com', 'cloud.nikke-kr.com', 'cos-dev.nikke-kr.com'];

export const DOMAIN_GROUPS = [
  { id: 'core', label: '核心', sub: '主域名 · 资源下载' },
  { id: 'forum', label: '官方论坛', sub: 'blablalink 社区' },
  { id: 'global', label: '国际服', sub: 'global 网关' },
  { id: 'jp', label: '日服', sub: 'jp 网关' },
  { id: 'us', label: '北美服', sub: 'us 网关' },
  { id: 'kr', label: '韩服', sub: 'kr 网关' },
  { id: 'sea', label: '东南亚服', sub: 'sea 网关' },
  { id: 'hmt', label: '港澳台服', sub: 'hmt 网关' },
];

const GROUP_BY_ROLE = {
  '主域名': 'core', '资源下载': 'core',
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

// 把引擎返回的域名列表按分组（核心 / 官方论坛 / 各区服）归组，只保留有域名的分组
export function groupedDomains(domains) {
  const map = new Map(DOMAIN_GROUPS.map((g) => [g.id, { ...g, domains: [] }]));
  for (const d of domains || []) {
    const g = map.get(domainGroupId(d)) || map.get('core');
    g.domains.push(d);
  }
  return [...map.values()].filter((g) => g.domains.length);
}

export const THEME_MODES = ['auto', 'light', 'dark'];
