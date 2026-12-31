// Unified API adapter: prefers Wails desktop bindings, falls back to Android WebView NikkeNative bridge,
// and finally standalone browser demo mode (lazy-loaded so production desktop/mobile bundles never execute mock code).
// Pure ESM so both Vite/Vue and Node contract tests (`scripts/mobile-bridge.test.mjs`) can import directly.

const win = typeof window !== 'undefined' ? window : null;
const wailsBridge = win?.go?.main?.App || null;
const wailsRuntime = win?.runtime || null;
const nativeBridge = win?.NikkeNative || null;

export const isMobile = !wailsBridge && !!(nativeBridge && typeof nativeBridge.invoke === 'function');
export const isDemo = !wailsBridge && !isMobile;

function normalizeError(e) {
  if (e instanceof Error) return e;
  if (typeof e === 'string') return new Error(e);
  if (e && typeof e === 'object' && 'message' in e) return new Error(String(e.message));
  return new Error(String(e));
}

function wrapBridge(b) {
  const make = (name) => (...args) => {
    try {
      return Promise.resolve(b[name](...args)).catch((e) => { throw normalizeError(e); });
    } catch (e) {
      return Promise.reject(normalizeError(e));
    }
  };
  return {
    getState: make('GetState'),
    scan: make('Scan'),
    cancel: make('Cancel'),
    saveMode: make('SaveMode'),
    apply: make('Apply'),
    previewBackup: make('PreviewBackup'),
    restore: make('Restore'),
    clearHosts: make('ClearHosts'),
    checkDefaults: make('CheckDefaults'),
    applyMapping: make('ApplyMapping'),
    addV6Seed: make('AddV6Seed'),
    removeV6Seed: make('RemoveV6Seed'),
    setSpeedPath: make('SetSpeedPath'),
    testDNS: make('TestDNS'),
    testDOH: make('TestDOH'),
    testIPv6Egress: make('TestIPv6Egress'),
    checkUpdate: make('CheckUpdate'),
    openDataDir: make('OpenDataDir'),
    getDesktopState: make('GetDesktopState'),
    getProcesses: make('GetProcesses'),
    startMonitor: make('StartMonitor'),
    stopMonitor: make('StopMonitor'),
    previewSharing: make('PreviewSharing'),
    startSharing: make('StartSharing'),
    updateSharing: make('UpdateSharing'),
    testSharing: make('TestSharing'),
    stopSharing: make('StopSharing'),
    forceQuit: make('ForceQuit'),
    previewModuleShare: make('PreviewModuleShare'),
    startModuleShare: make('StartModuleShare'),
    updateModuleShare: make('UpdateModuleShare'),
    stopModuleShare: make('StopModuleShare'),
  };
}

const mobilePending = new Map();
const mobileListeners = new Map();
let mobileSeq = 0;

// 防止原生侧异常未回包时永久挂起 Promise（如 BusyOverlay 锁死）。
// 扫描/体检/DNS 探测/VPN 授权等待耗时较长，给予宽松超时；普通读写与状态查询 20 秒超时。
const MOBILE_CALL_TIMEOUT_MS = 20_000;
const MOBILE_LONG_CALL_TIMEOUT_MS = 5 * 60_000;
const MOBILE_LONG_METHODS = new Set([
  'Scan',
  'CheckDefaults',
  'TestDNS',
  'TestDOH',
  'TestIPv6Egress',
  'StartAccel',
]);

function dispatchMobileEvent(event, dataJSON) {
  const listeners = mobileListeners.get(event);
  if (!listeners || !listeners.size) return;
  let payload = dataJSON;
  if (typeof dataJSON === 'string') {
    try { payload = JSON.parse(dataJSON); } catch (_) { payload = dataJSON; }
  }
  for (const cb of [...listeners]) {
    try { cb(payload); } catch (err) { console.error(`[nikke] 事件 ${event} 处理异常`, err); }
  }
}

function installMobileHooks() {
  if (!win || win.__nikkeMobile) return;
  win.__nikkeMobile = {
    resolve(id, payloadJSON, errorMessage) {
      const pending = mobilePending.get(id);
      if (!pending) return;
      mobilePending.delete(id);
      if (pending.timer) clearTimeout(pending.timer);
      if (errorMessage) { pending.reject(new Error(String(errorMessage))); return; }
      pending.resolve(typeof payloadJSON === 'string' ? payloadJSON : '');
    },
    event(event, dataJSON) { dispatchMobileEvent(event, dataJSON); },
  };
}

function parsePayload(text) {
  if (typeof text !== 'string') return text;
  const trimmed = text.trim();
  if (!trimmed) return null;
  try { return JSON.parse(trimmed); } catch (_) { return trimmed; }
}

function callMobile(method, payload) {
  let reqJSON = '';
  if (typeof payload === 'string') reqJSON = payload;
  else if (payload !== undefined && payload !== null) reqJSON = JSON.stringify(payload);
  return new Promise((resolve, reject) => {
    const id = ++mobileSeq;
    const timeoutMs = MOBILE_LONG_METHODS.has(method) ? MOBILE_LONG_CALL_TIMEOUT_MS : MOBILE_CALL_TIMEOUT_MS;
    const timer = setTimeout(() => {
      if (!mobilePending.delete(id)) return;
      reject(new Error(`原生调用超时（${method}）`));
    }, timeoutMs);
    if (timer && typeof timer.unref === 'function') timer.unref();
    mobilePending.set(id, { resolve, reject, timer });
    try {
      nativeBridge.invoke(id, method, reqJSON);
    } catch (err) {
      clearTimeout(timer);
      mobilePending.delete(id);
      reject(normalizeError(err));
    }
  }).then(parsePayload);
}

function wrapMobileBridge() {
  return {
    getState: () => callMobile('GetState', ''),
    scan: (req) => callMobile('Scan', req ?? {}),
    cancel: () => callMobile('Cancel', {}),
    saveMode: (mode) => callMobile('SaveMode', { mode }),
    checkDefaults: () => callMobile('CheckDefaults', ''),
    addV6Seed: (domain, ip) => callMobile('AddV6Seed', { domain, ip }),
    removeV6Seed: (domain, ip) => callMobile('RemoveV6Seed', { domain, ip }),
    setSpeedPath: (raw) => callMobile('SetSpeedPath', { path: raw }),
    testDNS: (family) => callMobile('TestDNS', { family }),
    testDOH: () => callMobile('TestDOH', ''),
    testIPv6Egress: async () => {
      const res = await callMobile('TestIPv6Egress', '');
      return typeof res === 'boolean' ? res : !!(res && res.ipv6);
    },
    checkUpdate: () => callMobile('CheckUpdate', ''),
    getMobileState: () => callMobile('GetMobileState', ''),
    startAccel: (entries, mode) => callMobile('StartAccel', mode === undefined ? { entries: entries ?? [] } : { entries: entries ?? [], mode }),
    stopAccel: () => callMobile('StopAccel', {}),
    applyRules: (entries, mode) => callMobile('ApplyRules', mode === undefined ? { entries: entries ?? [] } : { entries: entries ?? [], mode }),
    getRuleHistory: () => callMobile('GetRuleHistory', {}),
    rollbackRules: (id) => callMobile('RollbackRules', { id }),
    getDnsLog: () => callMobile('GetDnsLog', {}),
    openVpnSettings: () => callMobile('OpenVpnSettings', {}),
    setDnsMode: (fullDevice) => callMobile('SetDnsMode', { fullDevice: !!fullDevice }),
    apply: (entries) => callMobile('Apply', entries ?? []),
    previewBackup: (name) => callMobile('PreviewBackup', { name }),
    restore: (name) => callMobile('Restore', { name }),
    clearHosts: () => callMobile('ClearHosts', {}),
    applyMapping: (entries) => callMobile('ApplyMapping', entries ?? []),
    openDataDir: () => callMobile('OpenDataDir', ''),
    invoke: (method, payload) => callMobile(method, payload),
  };
}

if (isMobile) installMobileHooks();

let demoApiPromise = null;
function loadDemoApi() {
  if (!demoApiPromise) {
    demoApiPromise = Promise.all([
      import('./demo.js'),
      import('./network-demo.js'),
    ]).then(([{ createDemoApi }, { createNetworkDemo }]) => {
      const d = createDemoApi();
      Object.assign(d, createNetworkDemo(d.getState));
      return d;
    });
  }
  return demoApiPromise;
}

function createLazyDemoProxy() {
  const methods = [
    'getState', 'scan', 'cancel', 'saveMode', 'apply', 'previewBackup', 'restore',
    'clearHosts', 'checkDefaults', 'applyMapping', 'addV6Seed', 'removeV6Seed',
    'setSpeedPath', 'testDNS', 'testDOH', 'testIPv6Egress', 'checkUpdate', 'openDataDir',
    'getDesktopState', 'getProcesses', 'startMonitor', 'stopMonitor',
    'previewSharing', 'startSharing', 'updateSharing', 'testSharing', 'stopSharing', 'forceQuit',
    'previewModuleShare', 'startModuleShare', 'updateModuleShare', 'stopModuleShare',
    'getMobileState', 'startAccel', 'stopAccel', 'applyRules',
    'getRuleHistory', 'rollbackRules', 'getDnsLog', 'openVpnSettings', 'setDnsMode',
  ];
  const proxy = {};
  for (const name of methods) {
    proxy[name] = (...args) => loadDemoApi().then((d) => {
      if (typeof d[name] !== 'function') throw new Error(`演示模式未实现方法: ${name}`);
      return d[name](...args);
    });
  }
  return proxy;
}

export const api = wailsBridge
  ? wrapBridge(wailsBridge)
  : (isMobile ? wrapMobileBridge() : createLazyDemoProxy());

export function onEvent(event, cb) {
  if (isMobile) {
    let listeners = mobileListeners.get(event);
    if (!listeners) { listeners = new Set(); mobileListeners.set(event, listeners); }
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
      if (!listeners.size && mobileListeners.get(event) === listeners) mobileListeners.delete(event);
    };
  }
  if (isDemo) {
    let active = true;
    let off = null;
    loadDemoApi().then((d) => {
      if (!active) return;
      off = d.on(event, cb);
    });
    return () => {
      active = false;
      if (typeof off === 'function') off();
    };
  }
  if (!wailsRuntime) return () => {};
  const off = wailsRuntime.EventsOn(event, (payload) => cb(payload));
  return () => {
    try {
      if (typeof off === 'function') off();
      else wailsRuntime.EventsOff(event);
    } catch (_) { /* ignore */ }
  };
}
