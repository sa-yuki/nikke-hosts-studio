<script setup lang="ts">
import { computed } from 'vue';
import { MOBILE_SUB_TITLE, mobileStore } from '../stores/mobileStore';
import { engineStore } from '@/shared/stores/engineStore';
import AppIcon from '@/shared/components/AppIcon.vue';
import StatusBadge from '@/shared/components/StatusBadge.vue';

defineProps<{ scrolled?: boolean }>();

const PAGE_TITLES: Record<string, string> = {
  home: 'NIKKE 加速',
  scan: '优选检测',
  rules: '加速规则',
  settings: '工具与设置',
};

const title = computed(() =>
  mobileStore.state.subPage
    ? MOBILE_SUB_TITLE[mobileStore.state.subPage]
    : (PAGE_TITLES[mobileStore.state.page] || 'NIKKE Hosts Studio'),
);
</script>

<template>
  <header class="m-topbar" :class="{ 'is-scrolled': scrolled }">
    <div class="flex items-center gap-2.5 min-w-0">
      <button
        v-if="mobileStore.state.subPage"
        type="button"
        class="w-8 h-8 rounded-full flex items-center justify-center border-0 cursor-pointer shrink-0"
        style="background: var(--ui-surface-subtle); color: var(--ui-ink);"
        aria-label="返回"
        @click="mobileStore.setSubPage(null)"
      >
        <AppIcon name="chevronLeft" :size="18" />
      </button>
      <img v-else src="/logo.png" alt="" class="w-7 h-7 rounded-lg shrink-0" draggable="false" />
      <h1 class="m-0 text-[16px] font-bold truncate" style="color: var(--ui-ink);">{{ title }}</h1>
      <StatusBadge v-if="engineStore.state.scanning" tone="info">检测中</StatusBadge>
    </div>

    <button
      type="button"
      class="w-8 h-8 rounded-full border flex items-center justify-center cursor-pointer shrink-0"
      style="background: var(--ui-surface); border-color: var(--ui-border-strong); color: var(--ui-ink-2);"
      aria-label="刷新状态"
      @click="mobileStore.doRefresh()"
    >
      <AppIcon name="refresh" :size="15" :class="{ 'animate-spin': engineStore.state.refreshing }" />
    </button>
  </header>
</template>
