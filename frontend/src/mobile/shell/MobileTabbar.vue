<script setup lang="ts">
import { mobileStore, type MobilePage } from '../stores/mobileStore';
import AppIcon, { type IconName } from '@/shared/components/AppIcon.vue';

const tabs: Array<{ id: MobilePage; label: string; icon: IconName }> = [
  { id: 'home', label: '加速', icon: 'shield' },
  { id: 'scan', label: '检测', icon: 'target' },
  { id: 'rules', label: '规则', icon: 'list' },
  { id: 'settings', label: '设置', icon: 'gear' },
];
</script>

<template>
  <nav id="m-tabbar" class="m-tabbar" aria-label="主导航">
    <button
      v-for="t in tabs"
      :key="t.id"
      type="button"
      class="relative flex flex-col items-center justify-center gap-0.5 py-1 border-0 bg-transparent cursor-pointer"
      :data-tab="t.id"
      :aria-current="mobileStore.state.page === t.id && !mobileStore.state.subPage ? 'page' : undefined"
      :style="{ color: mobileStore.state.page === t.id ? 'var(--ui-sky-ink)' : 'var(--ui-muted)' }"
      @click="mobileStore.navTo(t.id)"
    >
      <span class="relative inline-flex items-center justify-center w-8 h-7 rounded-xl transition-colors" :style="mobileStore.state.page === t.id ? { background: 'var(--ui-sky-bg)' } : undefined">
        <AppIcon :name="t.icon" :size="18" />
        <span
          v-if="t.id === 'rules' && mobileStore.pendingRules.value > 0"
          class="m-tab-dot absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full"
          style="background: var(--ui-warn);"
          aria-label="有待更新规则"
        />
      </span>
      <span class="text-[11px] font-semibold">{{ t.label }}</span>
    </button>
  </nav>
</template>
