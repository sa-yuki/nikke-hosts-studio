<script setup lang="ts">
import { computed } from 'vue';
import { desktopStore } from '../stores/desktopStore';
import { engineStore } from '@/shared/stores/engineStore';
import { MODE_DESC, MODE_LABEL } from '@/shared/constants/domains';
import type { IPMode } from '@/shared/types';
import SlideDrawer from '@/shared/components/SlideDrawer.vue';
import DomainGroupPicker from '@/shared/components/DomainGroupPicker.vue';
import AppIcon from '@/shared/components/AppIcon.vue';

const v6On = computed(() => engineStore.state.st?.ipv6Available !== false);
const domains = computed(() => engineStore.state.st?.domains || []);
const mode = computed(() => engineStore.state.scanReq.mode);
const speed = computed(() => engineStore.state.scanReq.speed);
const scanning = computed(() => engineStore.state.scanning);
const selected = computed(() => engineStore.state.scanReq.domains);
const downloadCount = computed(() =>
  domains.value.filter((d) => selected.value.has(d.domain) && d.needSpeed).length,
);

const modeDesc = computed(() =>
  !v6On.value && mode.value === 'auto'
    ? '本机没有可用的 IPv6 出口，自动模式仅使用 IPv4 地址'
    : MODE_DESC[mode.value],
);

const modes: IPMode[] = ['auto', 'ipv4', 'ipv6', 'both'];
</script>

<template>
  <SlideDrawer
    :open="desktopStore.state.scanConfigOpen"
    title="检测参数与域名范围"
    sub="调整 IP 写入模式、检测深度与目标域名，完成后可直接开始检测"
    icon="sliders"
    width="560px"
    @close="desktopStore.state.scanConfigOpen = false"
  >
    <!-- IP Mode -->
    <section class="space-y-2">
      <div class="flex items-center justify-between">
        <span class="text-[13px] font-bold" style="color: var(--ui-ink);">IP 写入模式</span>
        <span class="text-[11.5px]" style="color: var(--ui-muted);">切换后需重新检测</span>
      </div>
      <div class="grid grid-cols-4 gap-1.5 p-1 rounded-xl border" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
        <button
          v-for="m in modes"
          :key="m"
          type="button"
          class="py-2 rounded-lg text-[12.5px] font-semibold border-0 cursor-pointer transition-all disabled:opacity-40 disabled:cursor-not-allowed"
          :disabled="scanning || (!v6On && (m === 'ipv6' || m === 'both'))"
          :title="!v6On && (m === 'ipv6' || m === 'both') ? '本机没有可用的 IPv6 出口，已自动禁用' : undefined"
          :style="mode === m
            ? { background: 'var(--ui-surface)', color: 'var(--ui-ink)', boxShadow: '0 1px 3px rgba(0,0,0,0.1)' }
            : { background: 'transparent', color: 'var(--ui-muted)' }"
          @click="engineStore.saveMode(m)"
        >
          {{ MODE_LABEL[m] }}
        </button>
      </div>
      <p class="m-0 flex items-start gap-1.5 text-[12px]" style="color: var(--ui-muted);">
        <AppIcon name="info" :size="14" class="mt-0.5" />
        <span>{{ modeDesc }}</span>
      </p>
      <div v-if="!v6On" class="ui-banner warn text-[12px] py-2">
        <AppIcon name="alert" :size="14" class="mt-0.5" />
        <span>未检测到可用的 IPv6 出口，IPv6 模式与相关检测已自动禁用。</span>
      </div>
    </section>

    <!-- Depth -->
    <section class="space-y-2">
      <div class="text-[13px] font-bold" style="color: var(--ui-ink);">检测深度</div>
      <div class="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          class="flex items-start gap-2.5 p-3 rounded-xl border text-left cursor-pointer transition-all disabled:opacity-50"
          :disabled="scanning"
          :style="speed
            ? { background: 'var(--ui-sky-bg)', borderColor: 'var(--ui-sky-border)' }
            : { background: 'var(--ui-surface)', borderColor: 'var(--ui-border)' }"
          @click="engineStore.setDepth(true)"
        >
          <span class="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style="background: var(--ui-surface); color: var(--ui-sky-ink);">
            <AppIcon name="zap" :size="16" />
          </span>
          <span class="min-w-0">
            <b class="block text-[13px]" style="color: var(--ui-ink);">完整检测</b>
            <small class="block text-[11.5px] mt-0.5" style="color: var(--ui-muted);">延迟 + 证书 + 下载测速 · 约 1 分钟</small>
          </span>
        </button>
        <button
          type="button"
          class="flex items-start gap-2.5 p-3 rounded-xl border text-left cursor-pointer transition-all disabled:opacity-50"
          :disabled="scanning"
          :style="!speed
            ? { background: 'var(--ui-sky-bg)', borderColor: 'var(--ui-sky-border)' }
            : { background: 'var(--ui-surface)', borderColor: 'var(--ui-border)' }"
          @click="engineStore.setDepth(false)"
        >
          <span class="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style="background: var(--ui-surface); color: var(--ui-violet-ink);">
            <AppIcon name="pulse" :size="16" />
          </span>
          <span class="min-w-0">
            <b class="block text-[13px]" style="color: var(--ui-ink);">快速检测</b>
            <small class="block text-[11.5px] mt-0.5" style="color: var(--ui-muted);">只测延迟 + 证书 · 约 30 秒</small>
          </span>
        </button>
      </div>
    </section>

    <!-- Domain Groups -->
    <section class="space-y-2">
      <div class="text-[13px] font-bold" style="color: var(--ui-ink);">检测域名</div>
      <DomainGroupPicker
        :domains="domains"
        :selected="selected"
        :disabled="scanning"
        variant="desktop"
        @toggle-domain="engineStore.toggleDomain"
        @toggle-region="engineStore.toggleRegion"
        @select-all="engineStore.selectDomains('all')"
        @select-core="engineStore.selectDomains('core')"
        @select-none="engineStore.selectDomains('none')"
      />
    </section>

    <template #footer>
      <div class="text-[12px]" style="color: var(--ui-muted);">
        {{ selected.size }} 个域名 · {{ downloadCount }} 个下载测速 · 约 {{ speed ? '1 分钟' : '30 秒' }}
      </div>
      <div class="flex items-center gap-2">
        <button type="button" class="ui-btn ghost" @click="desktopStore.state.scanConfigOpen = false">
          完成设置
        </button>
        <button
          v-if="scanning"
          type="button"
          class="ui-btn danger"
          :disabled="engineStore.state.cancelling"
          @click="engineStore.cancelScan()"
        >
          <AppIcon name="stop" :size="14" /> {{ engineStore.state.cancelling ? '正在取消…' : '取消检测' }}
        </button>
        <button
          v-else
          type="button"
          class="ui-btn primary"
          :disabled="!selected.size"
          @click="desktopStore.runScan()"
        >
          <AppIcon name="play" :size="14" /> {{ engineStore.state.scan ? '重新检测' : '开始检测' }}
        </button>
      </div>
    </template>
  </SlideDrawer>
</template>
