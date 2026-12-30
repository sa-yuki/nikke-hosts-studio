<script setup lang="ts">
import { computed } from 'vue';
import { DESKTOP_NAV, desktopStore } from '../stores/desktopStore';
import { engineStore } from '@/shared/stores/engineStore';
import { useThemeStore } from '@/shared/stores/themeStore';
import { hostsStatus } from '@/shared/selectors/engine';
import type { ThemeMode } from '@/shared/types';
import AppIcon, { type IconName } from '@/shared/components/AppIcon.vue';

const { pref, setTheme } = useThemeStore();

const meta = computed(() => DESKTOP_NAV.find((n) => n.id === desktopStore.state.page) || DESKTOP_NAV[0]);
const hs = computed(() => hostsStatus(engineStore.state.st));

const themes: Array<{ mode: ThemeMode; icon: IconName; label: string }> = [
  { mode: 'auto', icon: 'monitor', label: '跟随系统主题' },
  { mode: 'light', icon: 'sun', label: '浅色主题' },
  { mode: 'dark', icon: 'moon', label: '深色主题' },
];
</script>

<template>
  <header class="d-topbar">
    <div class="min-w-0">
      <h1 class="m-0 text-[16px] font-bold leading-tight truncate" style="color: var(--ui-ink);">
        {{ meta.title }}
      </h1>
      <p class="m-0 mt-0.5 text-[12px] truncate" style="color: var(--ui-muted);">
        {{ meta.desc }}
      </p>
    </div>

    <div class="flex items-center gap-2.5 shrink-0">
      <button
        type="button"
        class="ui-badge cursor-pointer transition-opacity hover:opacity-85"
        :class="hs.tone"
        title="点击查看规则与 hosts"
        @click="desktopStore.navTo('hosts')"
      >
        <span class="w-1.5 h-1.5 rounded-full bg-current" />
        <span>{{ hs.text }}</span>
      </button>

      <div
        class="inline-flex items-center p-0.5 rounded-lg border"
        style="background: var(--ui-surface-subtle); border-color: var(--ui-border);"
        role="group"
        aria-label="界面主题"
      >
        <button
          v-for="t in themes"
          :key="t.mode"
          type="button"
          class="w-7 h-7 rounded-md flex items-center justify-center border-0 cursor-pointer transition-colors"
          :title="t.label"
          :aria-label="t.label"
          :aria-pressed="pref === t.mode ? 'true' : 'false'"
          :style="pref === t.mode
            ? { background: 'var(--ui-surface)', color: 'var(--ui-ink)', boxShadow: '0 1px 2px rgba(0,0,0,0.08)' }
            : { background: 'transparent', color: 'var(--ui-muted)' }"
          @click="setTheme(t.mode)"
        >
          <AppIcon :name="t.icon" :size="14" />
        </button>
      </div>

      <button
        type="button"
        class="w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer transition-colors"
        style="background: var(--ui-surface); border-color: var(--ui-border-strong); color: var(--ui-ink-2);"
        title="刷新本地状态"
        aria-label="刷新本地状态"
        @click="desktopStore.doRefresh()"
      >
        <AppIcon name="refresh" :size="15" :class="{ 'animate-spin': engineStore.state.refreshing }" />
      </button>
    </div>
  </header>
</template>
