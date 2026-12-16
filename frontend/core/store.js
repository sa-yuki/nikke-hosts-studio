// 轻量全局 store：单一 state 对象 + setState / update 写入口 + 订阅通知。
//
// 约定：
//   - 视图 / 动作模块只读 `store.state`，写一律走 `store.update(patch)` 或 `store.setState(fn)`；
//   - `setState(fn)` 传函数，fn 直接修改传入的 state（用于 Set 增删、清空字段等非浅合并场景），写完后自动通知订阅者；
//   - 订阅者（render 调度器）在微任务里合并同一轮多次 update，避免一次事件触发多次整页重绘。
// 本模块无 DOM 依赖，Node 测试可直接导入。

export function createStore(initial) {
  const state = initial;
  const listeners = new Set();

  function notify() {
    for (const cb of [...listeners]) {
      try { cb(state); } catch (err) { console.error('[store] 订阅回调异常', err); }
    }
  }

  // 浅合并：只替换 patch 里出现的顶层字段
  function update(patch) {
    if (!patch) return state;
    Object.assign(state, patch);
    notify();
    return state;
  }

  // 函数式更新：fn 直接修改 state，用于嵌套字段 / Set / 数组
  function setState(fn) {
    if (typeof fn === 'function') fn(state);
    else if (fn) Object.assign(state, fn);
    notify();
    return state;
  }

  // 只订阅不立即触发；返回取消订阅函数
  function subscribe(cb) {
    listeners.add(cb);
    return () => listeners.delete(cb);
  }

  return { state, update, setState, subscribe };
}

// 把订阅回调合并到微任务里执行：同一轮事件循环内的多次 update 只触发一次
export function batched(cb) {
  let queued = false;
  return () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; cb(); });
  };
}
