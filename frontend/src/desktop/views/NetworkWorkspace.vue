<script setup lang="ts">
import { computed } from 'vue';
import { desktopStore } from '../stores/desktopStore';
import AppIcon from '@/shared/components/AppIcon.vue';
import MonitorPanel from './network/MonitorPanel.vue';
import ModuleSharePanel from './network/ModuleSharePanel.vue';
import LanDnsSharePanel from './network/LanDnsSharePanel.vue';

const monitor = computed(() => desktopStore.state.desktop?.monitor || { running: false, status: 'stopped' });
const sharing = computed(() => desktopStore.state.desktop?.sharing || { running: false, status: 'stopped' });
const moduleShare = computed(() => desktopStore.state.desktop?.moduleShare || { running: false, status: 'stopped' });
</script>

<template>
  <div class="flex flex-col gap-3.5 h-full min-h-0">
    <!-- Top Tabs & Status Strip -->
    <section class="ui-card px-4 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
      <div class="d-tabs" role="tablist" aria-label="后台网络服务">
        <button
          type="button"
          role="tab"
          class="d-tab"
          :class="{ active: desktopStore.state.networkTab === 'monitor' }"
          :aria-selected="desktopStore.state.networkTab === 'monitor'"
          @click="desktopStore.state.networkTab = 'monitor'"
        >
          <AppIcon name="pulse" :size="14" />
          <span>游戏实时接收速度</span>
          <span v-if="monitor.running" class="w-2 h-2 rounded-full" style="background: var(--ui-ok);" />
        </button>
        <button
          type="button"
          role="tab"
          class="d-tab"
          :class="{ active: desktopStore.state.networkTab === 'sharing' }"
          :aria-selected="desktopStore.state.networkTab === 'sharing'"
          @click="desktopStore.state.networkTab = 'sharing'"
        >
          <AppIcon name="smartphone" :size="14" />
          <span>共享给手机</span>
          <span v-if="moduleShare.running || sharing.running" class="w-2 h-2 rounded-full" style="background: var(--ui-ok);" />
        </button>
      </div>

      <div class="text-[12px]" style="color: var(--ui-muted);">
        各项 Windows 后台服务独立运行，退出应用或停止后自动清理
      </div>
    </section>

    <div v-if="desktopStore.state.desktopError" class="ui-banner warn shrink-0">
      <AppIcon name="alert" :size="16" />
      <span>{{ desktopStore.state.desktopError }}</span>
    </div>

    <MonitorPanel v-if="desktopStore.state.networkTab === 'monitor'" />

    <div v-else class="flex-1 min-h-0 overflow-y-auto space-y-3.5 scroll-pane pr-0.5">
      <section class="ui-card px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div class="d-tabs" role="tablist" aria-label="手机共享方式">
          <button
            type="button"
            role="tab"
            class="d-tab"
            data-sharing-mode="module"
            :class="{ active: desktopStore.state.sharingMode === 'module' }"
            :aria-selected="desktopStore.state.sharingMode === 'module'"
            @click="desktopStore.state.sharingMode = 'module'"
          >
            <AppIcon name="rocket" :size="14" />
            <span>iOS 代理模块（推荐）</span>
            <span v-if="moduleShare.running" class="w-2 h-2 rounded-full" style="background: var(--ui-ok);" />
          </button>
          <button
            type="button"
            role="tab"
            class="d-tab"
            data-sharing-mode="dns"
            :class="{ active: desktopStore.state.sharingMode === 'dns' }"
            :aria-selected="desktopStore.state.sharingMode === 'dns'"
            @click="desktopStore.state.sharingMode = 'dns'"
          >
            <AppIcon name="wifi" :size="14" />
            <span>局域网 DNS（免 App）</span>
            <span v-if="sharing.running" class="w-2 h-2 rounded-full" style="background: var(--ui-ok);" />
          </button>
        </div>
        <span class="text-[12px]" style="color: var(--ui-muted);">
          Android 可直接使用独立 APK；iOS 推荐代理模块扫码导入，免改 DNS 且关电脑不断网
        </span>
      </section>

      <ModuleSharePanel v-show="desktopStore.state.sharingMode === 'module'" />
      <LanDnsSharePanel v-show="desktopStore.state.sharingMode === 'dns'" />
    </div>
  </div>
</template>
