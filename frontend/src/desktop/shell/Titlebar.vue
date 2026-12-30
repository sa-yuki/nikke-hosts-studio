<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { isDemo, isMobile } from '@/shared/api';

const show = !isDemo && !isMobile;
const maximised = ref(false);

function rt() {
  return (typeof window !== 'undefined'
    ? (window as unknown as { runtime?: Record<string, (...args: unknown[]) => unknown> }).runtime
    : null) || null;
}

async function syncMax() {
  const r = rt();
  if (!r?.WindowIsMaximised) return;
  try {
    maximised.value = Boolean(await r.WindowIsMaximised());
  } catch { /* ignore */ }
}

function minimise() { rt()?.WindowMinimise?.(); }
function toggleMax() {
  rt()?.WindowToggleMaximise?.();
  setTimeout(syncMax, 80);
}
function closeWin() { rt()?.Quit?.(); }

onMounted(() => {
  if (!show) return;
  window.addEventListener('resize', syncMax);
  syncMax();
});
onUnmounted(() => {
  if (show) window.removeEventListener('resize', syncMax);
});
</script>

<template>
  <header v-if="show" class="d-titlebar" aria-label="窗口标题栏">
    <div class="d-tb-drag" @dblclick="toggleMax">
      <img src="/logo.png" alt="" class="w-4 h-4 rounded" draggable="false" />
      <span class="text-[12.5px] font-semibold" style="color: var(--ui-ink);">NIKKE Hosts Studio</span>
      <span class="text-[11.5px]" style="color: var(--ui-muted);">国际服加速工作台</span>
    </div>
    <div class="d-tb-actions">
      <button type="button" class="d-tb-btn" title="最小化" aria-label="最小化" @click="minimise">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M3 8.5h10" /></svg>
      </button>
      <button
        type="button"
        class="d-tb-btn"
        :title="maximised ? '向下还原' : '最大化'"
        :aria-label="maximised ? '向下还原' : '最大化'"
        @click="toggleMax"
      >
        <svg v-if="maximised" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.1">
          <rect x="3" y="5.5" width="7.5" height="7.5" rx="1.2" />
          <path d="M5.5 5.5V4a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-1.5" />
        </svg>
        <svg v-else width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.1">
          <rect x="3.5" y="3.5" width="9" height="9" rx="1.4" />
        </svg>
      </button>
      <button type="button" class="d-tb-btn close" title="关闭" aria-label="关闭" @click="closeWin">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></svg>
      </button>
    </div>
  </header>
</template>
