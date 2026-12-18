// API 适配层：优先 Wails 桌面绑定，其次 Android WebView 的 NikkeNative 桥，独立浏览器退回演示模式。
//
// 移动端桥协议（与 android/app/src/main/java/com/sayuki/nikkehosts/EngineBridge.kt 一一对应）：
//   JS → Native：window.NikkeNative.invoke(requestId, method, reqJSON)
//   Native → JS：window.__nikkeMobile.resolve(requestId, payloadJSON, errorMessage)
//   Native → JS：window.__nikkeMobile.event(event, dataJSON)
// method / reqJSON 与 Go 端 mobile.Engine.Call(method, reqJSON) 完全一致。
import { createDemoApi } from './demo.js';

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

/* ---------- 桌面端（Wails 绑定） ---------- */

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
    openDataDir: make('OpenDataDir'),
  };
}

/* ---------- 移动端（Android WebView ↔ mobile.Engine） ---------- */

const mobilePending = new Map();
const mobileListeners = new Map();
let mobileSeq = 0;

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

// 发送一次 JSON 调用；payload 为对象时序列化，为字符串时原样发送（供无参数方法用 ""）。
function callMobile(method, payload) {
  let reqJSON = '';
  if (typeof payload === 'string') reqJSON = payload;
  else if (payload !== undefined && payload !== null) reqJSON = JSON.stringify(payload);
  return new Promise((resolve, reject) => {
    const id = ++mobileSeq;
    mobilePending.set(id, { resolve, reject });
    try {
      nativeBridge.invoke(id, method, reqJSON);
    } catch (err) {
      mobilePending.delete(id);
      reject(normalizeError(err));
    }
  }).then(parsePayload);
}

// 把 JS 侧方法名/参数整理成 mobile.Engine.Call 的 method + reqJSON。
function wrapMobileBridge() {
  return {
    // 引擎方法（与 app.go / mobile.Call 对齐）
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
    // 移动端本地方法（Kotlin 侧 MobileLocalApi 实现，EngineBridge 本地分发，不经 Go 引擎）
    getMobileState: () => callMobile('GetMobileState', ''),
    startAccel: (entries, mode) => callMobile('StartAccel', { entries: entries ?? [], mode }),
    stopAccel: () => callMobile('StopAccel', {}),
    applyRules: (entries, mode) => callMobile('ApplyRules', { entries: entries ?? [], mode }),
    getRuleHistory: () => callMobile('GetRuleHistory', {}),
    rollbackRules: (id) => callMobile('RollbackRules', { id }),
    getDnsLog: () => callMobile('GetDnsLog', {}),
    openVpnSettings: () => callMobile('OpenVpnSettings', {}),
    setDnsMode: (fullDevice) => callMobile('SetDnsMode', { fullDevice: !!fullDevice }),
    // 桌面专属方法：原样转发，由 mobile.Engine.Call 返回明确错误提示（后续由移动端本地方法接管）
    apply: (entries) => callMobile('Apply', entries ?? []),
    previewBackup: (name) => callMobile('PreviewBackup', { name }),
    restore: (name) => callMobile('Restore', { name }),
    clearHosts: () => callMobile('ClearHosts', {}),
    applyMapping: (entries) => callMobile('ApplyMapping', entries ?? []),
    openDataDir: () => callMobile('OpenDataDir', ''),
    // 预留扩展：移动端本地方法（GetMobileState / StartAccel 等）也走同一条桥
    invoke: (method, payload) => callMobile(method, payload),
  };
}

if (isMobile) installMobileHooks();

const demoApi = createDemoApi();

export const api = wailsBridge ? wrapBridge(wailsBridge) : (isMobile ? wrapMobileBridge() : demoApi);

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
  if (isDemo) return demoApi.on(event, cb);
  if (!wailsRuntime) return () => {};
  wailsRuntime.EventsOn(event, (payload) => cb(payload));
  return () => { try { wailsRuntime.EventsOff(event); } catch (_) { /* ignore */ } };
}
