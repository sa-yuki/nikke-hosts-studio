// 环境探测与 API 入口：在 api.js 的「按桥选择 api」基础上，额外导出 isDemo / isMobile 供视图与动作模块使用。
// 不直接引用 window 桥，统一从 api.js 取，保证 Node 契约测试（scripts/mobile-bridge.test.mjs）行为不变。
export { api, onEvent, isDemo, isMobile } from '../api.js';
