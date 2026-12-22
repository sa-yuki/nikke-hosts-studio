// 初始 state 工厂：每次调用返回一份全新的 state 对象（Set 字段各自独立）。
// 字段按「外壳 / 检测 / 地址体检 / 高级设置 / 弹窗」分段，便于对照各模块查找。

export function createInitialState(env = {}) {
  return {
    // ---- 外壳 ----
    theme: env.theme ?? 'auto',
    themeForcedByQuery: !!env.themeForcedByQuery,
    page: 'scan',
    renderedPage: null,
    st: null,
    refreshing: false,

    // ---- 检测台 / 检测设置 ----
    scanning: false,
    cancelling: false,
    scanReq: { mode: 'auto', speed: true, domains: new Set() },
    scan: null,
    results: {},
    resultOrder: [],
    target: null,
    assetInfo: null,
    progress: { percent: 0, message: '', phase: '', domain: '' },
    log: [],
    action: null,
    expanded: new Set(),
    selectedServer: null,

    // ---- 地址体检 ----
    defaults: null,
    defaultsBusy: false,
    defaultsProgress: { percent: 0, message: '' },

    // ---- 高级设置 ----
    settingsTab: 'ipv6',
    dns: { family: 4, busy: false, results: { 4: null, 6: null, doh: null } },
    seed: { busy: false, result: null },
    speed: { busy: false, result: null },
    egress: null,
    egressBusy: false,

    // ---- 弹窗 / 备份预览 ----
    modalConfirm: null,
    backupPreview: null,
    previewTab: 'records',
    previewSeq: 0,
    previewBusy: null,
  };
}
