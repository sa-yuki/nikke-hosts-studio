// API 适配层：优先使用 Wails 注入的 window.go 绑定，独立浏览器中退回演示模式。
import { createDemoApi } from './demo.js';

const bridge = typeof window !== 'undefined' ? window.go?.main?.App : null;
const runtime = typeof window !== 'undefined' ? window.runtime : null;

export const isDemo = !bridge;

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
    openDataDir: make('OpenDataDir'),
  };
}

const demoApi = createDemoApi();

export const api = bridge ? wrapBridge(bridge) : demoApi;

export function onEvent(event, cb) {
  if (isDemo) return demoApi.on(event, cb);
  if (!runtime) return () => {};
  runtime.EventsOn(event, (payload) => cb(payload));
  return () => { try { runtime.EventsOff(event); } catch (_) { /* ignore */ } };
}
