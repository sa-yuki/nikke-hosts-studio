<script setup lang="ts">
import { computed } from 'vue';
import { DESKTOP_NAV, desktopStore, type DesktopPage } from '../stores/desktopStore';
import { engineStore } from '@/shared/stores/engineStore';
import { recCompare } from '@/shared/selectors/engine';
import { api, isDemo } from '@/shared/api';
import AppIcon from '@/shared/components/AppIcon.vue';

const coreItems = DESKTOP_NAV.filter((n) => n.group === 'core');
const toolItems = DESKTOP_NAV.filter((n) => n.group === 'tools');

const pendingDiffCount = computed(() => {
  const st = engineStore.state.st;
  if (!st?.entries?.length) return 0;
  return [...recCompare(st).values()].filter((v) => v !== 'same').length;
});

function badgeOf(id: DesktopPage): string {
  if (id === 'hosts' && pendingDiffCount.value > 0) return String(pendingDiffCount.value);
  return '';
}

function openDir() {
  api.openDataDir?.().catch(() => { /* ignore */ });
}
</script>

<template>
  <aside class="d-sidebar sidebar">
    <!-- Brand -->
    <div class="flex items-center gap-2.5 px-2 pb-4 mb-2 border-b" style="border-color: var(--ui-border);">
      <img src="/logo.png" alt="" class="w-8 h-8 rounded-lg shadow-xs shrink-0" draggable="false" />
      <div class="min-w-0">
        <div class="text-[13.5px] font-extrabold tracking-tight leading-tight" style="color: var(--ui-ink);">
          HOSTS <span style="color: var(--ui-sky-ink);">STUDIO</span>
        </div>
        <div class="text-[11px] truncate" style="color: var(--ui-muted);">NIKKE 国际服加速</div>
      </div>
    </div>

    <!-- Group 1: Core -->
    <div class="px-2 pt-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wider" style="color: var(--ui-faint);">
      核心加速
    </div>
    <nav class="space-y-1 mb-4" aria-label="核心加速">
      <button
        v-for="item in coreItems"
        :key="item.id"
        type="button"
        class="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl border text-left cursor-pointer transition-all"
        :data-nav="item.id"
        :aria-current="desktopStore.state.page === item.id ? 'page' : undefined"
        :style="desktopStore.state.page === item.id
          ? { background: 'var(--ui-solid)', color: 'var(--ui-on-solid)', borderColor: 'transparent', boxShadow: 'var(--ui-nav-active-shadow)' }
          : { background: 'transparent', color: 'var(--ui-ink-2)', borderColor: 'transparent' }"
        @click="desktopStore.navTo(item.id)"
      >
        <span class="w-7 h-7 rounded-lg flex items-center justify-center shrink-0" :style="{ background: desktopStore.state.page === item.id ? 'var(--ui-on-solid-soft)' : 'var(--ui-surface-subtle)' }">
          <AppIcon :name="item.icon" :size="16" />
        </span>
        <span class="min-w-0 flex-1">
          <b class="block text-[13px] font-semibold leading-tight">{{ item.label }}</b>
          <small class="block text-[11px] truncate mt-0.5" :style="{ color: desktopStore.state.page === item.id ? 'var(--ui-on-solid-muted)' : 'var(--ui-muted)' }">{{ item.sub }}</small>
        </span>
        <span
          v-if="badgeOf(item.id)"
          class="px-1.5 py-0.5 rounded-full text-[11px] font-mono font-bold shrink-0"
          :style="desktopStore.state.page === item.id
            ? { background: 'var(--ui-on-solid-soft)', color: 'var(--ui-on-solid)' }
            : { background: 'var(--ui-warn-bg)', color: 'var(--ui-warn-ink)' }"
        >
          {{ badgeOf(item.id) }}
        </span>
      </button>
    </nav>

    <!-- Group 2: Services & Tools -->
    <div class="px-2 pt-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wider" style="color: var(--ui-faint);">
      服务与工具
    </div>
    <nav class="space-y-1 flex-1" aria-label="服务与工具">
      <button
        v-for="item in toolItems"
        :key="item.id"
        type="button"
        class="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl border text-left cursor-pointer transition-all"
        :data-nav="item.id"
        :aria-current="desktopStore.state.page === item.id ? 'page' : undefined"
        :style="desktopStore.state.page === item.id
          ? { background: 'var(--ui-solid)', color: 'var(--ui-on-solid)', borderColor: 'transparent', boxShadow: 'var(--ui-nav-active-shadow)' }
          : { background: 'transparent', color: 'var(--ui-ink-2)', borderColor: 'transparent' }"
        @click="desktopStore.navTo(item.id)"
      >
        <span class="relative w-7 h-7 rounded-lg flex items-center justify-center shrink-0" :style="{ background: desktopStore.state.page === item.id ? 'var(--ui-on-solid-soft)' : 'var(--ui-surface-subtle)' }">
          <AppIcon :name="item.icon" :size="16" />
          <span
            v-if="item.id === 'network' && desktopStore.anyServiceRunning.value"
            class="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2"
            style="background: var(--ui-ok); border-color: var(--ui-surface);"
            title="后台服务运行中"
          />
        </span>
        <span class="min-w-0 flex-1">
          <b class="block text-[13px] font-semibold leading-tight">{{ item.label }}</b>
          <small class="block text-[11px] truncate mt-0.5" :style="{ color: desktopStore.state.page === item.id ? 'var(--ui-on-solid-muted)' : 'var(--ui-muted)' }">{{ item.sub }}</small>
        </span>
      </button>
    </nav>

    <!-- Footer -->
    <div class="pt-3 mt-3 space-y-2 border-t" style="border-color: var(--ui-border);">
      <div
        v-if="isDemo"
        class="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium"
        style="background: var(--ui-violet-bg); color: var(--ui-violet-ink); border: 1px solid var(--ui-violet-border);"
      >
        <AppIcon name="sparkles" :size="13" />
        <span>演示模式 · 模拟数据</span>
      </div>
      <div class="p-2.5 rounded-xl border space-y-1.5 text-[11.5px]" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
        <div class="flex items-center justify-between gap-2">
          <span style="color: var(--ui-muted);">权限</span>
          <span
            class="inline-flex items-center gap-1 font-semibold"
            :style="{ color: engineStore.state.st?.isAdmin ? 'var(--ui-ok-ink)' : 'var(--ui-ink-2)' }"
          >
            <AppIcon :name="engineStore.state.st?.isAdmin ? 'shield' : 'lock'" :size="11" />
            {{ engineStore.state.st?.isAdmin ? '管理员权限' : '普通 · 需 UAC' }}
          </span>
        </div>
        <div class="flex items-center justify-between gap-2">
          <span style="color: var(--ui-muted);">版本</span>
          <b class="font-mono" style="color: var(--ui-ink);">v{{ engineStore.state.st?.version || '—' }}</b>
        </div>
        <div class="flex items-center justify-between gap-2 pt-1 border-t" style="border-color: var(--ui-border);">
          <code class="truncate text-[11px]" style="color: var(--ui-muted);" :title="engineStore.state.st?.paths?.base || ''">
            {{ engineStore.state.st?.paths?.base || '—' }}
          </code>
          <button
            type="button"
            class="inline-flex items-center gap-1 text-[11px] font-semibold border-0 bg-transparent cursor-pointer shrink-0"
            style="color: var(--ui-sky-ink);"
            title="打开数据目录"
            @click="openDir"
          >
            <AppIcon name="folder" :size="12" /> 打开
          </button>
        </div>
      </div>
    </div>
  </aside>
</template>
