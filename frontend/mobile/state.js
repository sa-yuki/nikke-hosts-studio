// 移动端初始 state 工厂：字段名尽量与桌面端保持一致（st / scanReq / scan / results / dns / seed / speed …），
// 以便直接复用 actions/settings.js 与 core/selectors.js；新增字段全部围绕 Android 本地能力（mobile / sheet / subPage）。

export function createMobileState(env = {}) {
  return {
    // ---- 外壳 ----
    theme: env.theme ?? 'auto',
    themeForcedByQuery: !!env.themeForcedByQuery,
    page: 'home',              // home | scan | rules | settings
    subPage: null,             // null | config | ipv6 | speed | dns
    renderedKey: null,
    booted: false,
    refreshing: false,

    // ---- 引擎状态 / 移动端本地状态 ----
    st: null,                  // GetState
    mobile: null,              // GetMobileState：{ vpn, rules, historyCount, dnsLog, applyLogTail, paths }
    mobileError: '',

    // ---- 检测 ----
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
    openServer: null,

    // ---- 规则页 ----
    rulesTab: 'recommend',     // recommend | active | history
    history: { loading: false, loaded: false, list: [], max: 10 },
    dnsLogFull: null,          // null = 未加载；[] = 已加载但为空
    showRaw: false,

    // ---- 设置子页（与 actions/settings.js 共用字段名） ----
    dns: { family: 4, busy: false, results: { 4: null, 6: null } },
    seed: { busy: false, result: null },
    speed: { busy: false, result: null },
    egress: null,
    egressBusy: false,
    showBuiltin: false,

    // ---- 覆盖层 ----
    sheet: null,               // { type: accel|apply|rollback|candidate|dnslog|scanlog|applylog, ... }
    busy: null,                // { title, message }
  };
}
