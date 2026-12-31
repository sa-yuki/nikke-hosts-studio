<script setup lang="ts">
import { computed, ref } from 'vue';
import { mobileStore } from '../stores/mobileStore';
import { engineStore } from '@/shared/stores/engineStore';
import { useThemeStore } from '@/shared/stores/themeStore';
import { MODE_LABEL } from '@/shared/constants/domains';
import { api } from '@/shared/api';
import { copyText } from '@/shared/composables/useClipboard';
import { pushToast } from '@/shared/composables/useToast';
import type { ThemeMode, UpdateInfo } from '@/shared/types';
import AppIcon, { type IconName } from '@/shared/components/AppIcon.vue';

const { pref, setTheme } = useThemeStore();
const st = computed(() => engineStore.state.st);
const mobile = computed(() => mobileStore.state.mobile);
const updateBusy = ref(false);
const updateInfo = ref<UpdateInfo | null>(null);

async function handleCheckUpdate() {
  if (updateBusy.value || !api.checkUpdate) return;
  updateBusy.value = true;
  try {
    updateInfo.value = await api.checkUpdate();
    pushToast(updateInfo.value.message, updateInfo.value.hasUpdate ? 'info' : 'ok');
  } catch (e) {
    pushToast(e instanceof Error ? e.message : String(e), 'warn');
  } finally {
    updateBusy.value = false;
  }
}

const v6On = computed(() => st.value?.ipv6Available !== false);
const fullDevice = computed(() => !!mobile.value?.vpn?.fullDevice);
const vpnAvailable = computed(() => mobile.value?.vpn?.available !== false);
const modeStale = computed(() => !!mobile.value?.vpn?.running && mobile.value?.vpn?.perApp !== !fullDevice.value);
const baseDir = computed(() => mobile.value?.paths?.base || st.value?.paths?.base || '—');

const themeBtns: Array<{ mode: ThemeMode; icon: IconName; label: string }> = [
  { mode: 'auto', icon: 'monitor', label: '跟随系统' },
  { mode: 'light', icon: 'sun', label: '浅色' },
  { mode: 'dark', icon: 'moon', label: '深色' },
];
</script>

<template>
  <div class="space-y-3.5 pb-2">
    <!-- Brand -->
    <section class="ui-card p-3.5 flex items-center gap-3">
      <img src="/logo.png" alt="" class="w-11 h-11 rounded-2xl shrink-0" draggable="false" />
      <div class="min-w-0">
        <b class="block text-[15px]">NIKKE Hosts Studio</b>
        <span class="text-[12px]" style="color: var(--ui-muted);">Android · 本地 DNS 加速 · v{{ st?.version || '—' }}</span>
      </div>
    </section>

    <!-- System -->
    <div class="px-1 text-[12px] font-bold" style="color: var(--ui-muted);">系统与加速</div>
    <section class="ui-card divide-y overflow-hidden" style="border-color: var(--ui-border);">
      <div class="p-3.5 space-y-2.5">
        <div class="flex items-center gap-2.5">
          <span class="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style="background: var(--ui-sky-bg); color: var(--ui-sky-ink);">
            <AppIcon name="globe" :size="17" />
          </span>
          <div class="min-w-0">
            <b class="block text-[13.5px]">DNS 接管范围</b>
            <small class="block text-[11.5px]" style="color: var(--ui-muted);">
              {{ fullDevice ? '全机 DNS 模式：浏览器等 App 也可命中论坛加速规则' : '仅目标游戏：其它 App 完全不受影响' }}
            </small>
          </div>
        </div>
        <div class="m-seg" role="group" aria-label="DNS 接管范围">
          <button
            type="button"
            class="m-seg-btn inline-flex items-center justify-center gap-1.5"
            :class="{ active: !fullDevice }"
            :disabled="!vpnAvailable"
            :aria-pressed="!fullDevice ? 'true' : 'false'"
            @click="mobileStore.setDnsMode(false)"
          >
            <AppIcon name="smartphone" :size="14" /> 仅目标游戏
          </button>
          <button
            type="button"
            class="m-seg-btn inline-flex items-center justify-center gap-1.5"
            :class="{ active: fullDevice }"
            :disabled="!vpnAvailable"
            :aria-pressed="fullDevice ? 'true' : 'false'"
            @click="mobileStore.setDnsMode(true)"
          >
            <AppIcon name="globe" :size="14" /> 全机 DNS
          </button>
        </div>
        <p class="m-0 text-[11.5px] leading-relaxed" style="color: var(--ui-muted);">
          全机模式只改写规则内域名（NIKKE 与官方论坛）的解析，其它域名照常转发系统 DNS；切换后需重新启用加速生效。
          <b v-if="modeStale" style="color: var(--ui-warn-ink);">当前运行中的加速仍在使用旧范围，请先停止再重新启用。</b>
        </p>
      </div>

      <button type="button" class="w-full p-3.5 flex items-center gap-3 border-0 bg-transparent text-left cursor-pointer" @click="mobileStore.openVpnSettings()">
        <span class="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style="background: var(--ui-sky-bg); color: var(--ui-sky-ink);">
          <AppIcon name="shield" :size="17" />
        </span>
        <span class="min-w-0 flex-1">
          <b class="block text-[13.5px]">系统 VPN 设置</b>
          <small class="text-[11.5px]" style="color: var(--ui-muted);">始终开启 VPN、私人 DNS 等系统选项</small>
        </span>
        <AppIcon name="chevronRight" :size="15" style="color: var(--ui-faint);" />
      </button>

      <div class="p-3.5 space-y-2.5">
        <div class="flex items-center gap-2.5">
          <span class="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style="background: var(--ui-violet-bg); color: var(--ui-violet-ink);">
            <AppIcon name="sun" :size="17" />
          </span>
          <div>
            <b class="block text-[13.5px]">外观主题</b>
            <small class="text-[11.5px]" style="color: var(--ui-muted);">跟随系统，或固定浅色 / 深色</small>
          </div>
        </div>
        <div class="m-seg" role="group" aria-label="界面主题">
          <button
            v-for="t in themeBtns"
            :key="t.mode"
            type="button"
            class="m-seg-btn inline-flex items-center justify-center gap-1"
            :class="{ active: pref === t.mode }"
            :aria-pressed="pref === t.mode ? 'true' : 'false'"
            @click="setTheme(t.mode)"
          >
            <AppIcon :name="t.icon" :size="13" /> {{ t.label }}
          </button>
        </div>
      </div>
    </section>

    <!-- Diagnostics & Scan Tools -->
    <div class="px-1 text-[12px] font-bold" style="color: var(--ui-muted);">检测与网络诊断</div>
    <section class="ui-card divide-y overflow-hidden" style="border-color: var(--ui-border);">
      <button type="button" class="w-full p-3.5 flex items-center gap-3 border-0 bg-transparent text-left cursor-pointer" @click="mobileStore.openSheet({ type: 'scanConfig' })">
        <span class="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style="background: var(--ui-sky-bg); color: var(--ui-sky-ink);">
          <AppIcon name="sliders" :size="17" />
        </span>
        <span class="min-w-0 flex-1">
          <b class="block text-[13.5px]">检测参数与域名</b>
          <small class="text-[11.5px]" style="color: var(--ui-muted);">
            {{ MODE_LABEL[engineStore.state.scanReq.mode] }} · {{ engineStore.state.scanReq.speed ? '完整检测' : '快速检测' }} · {{ engineStore.state.scanReq.domains.size }}/{{ st?.domains?.length || 0 }} 域名
          </small>
        </span>
        <AppIcon name="chevronRight" :size="15" style="color: var(--ui-faint);" />
      </button>

      <button type="button" class="w-full p-3.5 flex items-center gap-3 border-0 bg-transparent text-left cursor-pointer" data-sub="defaults" @click="mobileStore.setSubPage('defaults')">
        <span class="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style="background: var(--ui-ok-bg); color: var(--ui-ok-ink);">
          <AppIcon name="pulse" :size="17" />
        </span>
        <span class="min-w-0 flex-1">
          <b class="block text-[13.5px]">默认地址体检</b>
          <small class="text-[11.5px]" style="color: var(--ui-muted);">只读检查内置默认地址延迟、TLS 证书与测速</small>
        </span>
        <AppIcon name="chevronRight" :size="15" style="color: var(--ui-faint);" />
      </button>

      <button type="button" class="w-full p-3.5 flex items-center gap-3 border-0 bg-transparent text-left cursor-pointer" data-sub="dns" @click="mobileStore.setSubPage('dns')">
        <span class="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style="background: var(--ui-ok-bg); color: var(--ui-ok-ink);">
          <AppIcon name="wifi" :size="17" />
        </span>
        <span class="min-w-0 flex-1">
          <b class="block text-[13.5px]">内置 DNS / DoH 诊断</b>
          <small class="text-[11.5px]" style="color: var(--ui-muted);">
            {{ st?.dnsIPv4Count ?? 0 }} IPv4 · {{ st?.dnsIPv6Count ?? 0 }} IPv6 · DoH × {{ st?.dohCount ?? 0 }}
          </small>
        </span>
        <AppIcon name="chevronRight" :size="15" style="color: var(--ui-faint);" />
      </button>

      <button type="button" class="w-full p-3.5 flex items-center gap-3 border-0 bg-transparent text-left cursor-pointer" data-sub="ipv6" @click="mobileStore.setSubPage('ipv6')">
        <span class="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style="background: var(--ui-violet-bg); color: var(--ui-violet-ink);">
          <AppIcon name="globe" :size="17" />
        </span>
        <span class="min-w-0 flex-1">
          <b class="block text-[13.5px]">IPv6 出口与候选</b>
          <small class="text-[11.5px]" style="color: var(--ui-muted);">
            {{ v6On ? 'IPv6 出口可用' : 'IPv6 出口不可用 · 已禁用' }} · {{ st?.v6Seeds?.length || 0 }} 条手填
          </small>
        </span>
        <AppIcon name="chevronRight" :size="15" style="color: var(--ui-faint);" />
      </button>

      <button type="button" class="w-full p-3.5 flex items-center gap-3 border-0 bg-transparent text-left cursor-pointer" data-sub="speed" @click="mobileStore.setSubPage('speed')">
        <span class="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style="background: var(--ui-warn-bg); color: var(--ui-warn-ink);">
          <AppIcon name="zap" :size="17" />
        </span>
        <span class="min-w-0 flex-1">
          <b class="block text-[13.5px]">cloud 测速路径</b>
          <small class="text-[11.5px]" style="color: var(--ui-muted);">
            {{ st?.speedCache ? '已手动设置 · 点击修改或清除' : '自动探测补包分片与官方清单' }}
          </small>
        </span>
        <AppIcon name="chevronRight" :size="15" style="color: var(--ui-faint);" />
      </button>
    </section>

    <!-- About -->
    <div class="px-1 text-[12px] font-bold" style="color: var(--ui-muted);">关于</div>
    <section class="ui-card divide-y overflow-hidden" style="border-color: var(--ui-border);">
      <button type="button" class="w-full p-3.5 flex items-center justify-between gap-2 border-0 bg-transparent text-left cursor-pointer text-[13px]" :disabled="updateBusy" data-action="mobile-check-update" @click="handleCheckUpdate">
        <span>
          检查更新
          <small class="block text-[11.5px]" :style="{ color: updateInfo?.hasUpdate ? 'var(--ui-sky-ink)' : 'var(--ui-muted)' }">
            {{ updateBusy ? '正在查询 GitHub Releases…' : updateInfo ? updateInfo.message : `当前版本 v${st?.version || '—'} · 点击手动检查` }}
          </small>
        </span>
        <span v-if="updateBusy" class="ui-spinner" />
        <AppIcon v-else name="refresh" :size="15" style="color: var(--ui-muted);" />
      </button>
      <a
        v-if="updateInfo?.hasUpdate && updateInfo.releaseUrl"
        :href="updateInfo.releaseUrl"
        class="w-full p-3.5 flex items-center justify-between gap-2 text-[13px] no-underline"
        style="color: var(--ui-sky-ink);"
      >
        <span>前往下载 v{{ updateInfo.latest }}</span>
        <AppIcon name="external" :size="14" />
      </a>
      <div class="p-3.5 flex items-center justify-between gap-2 text-[13px]">
        <span style="color: var(--ui-muted);">数据目录</span>
        <code class="flex-1 min-w-0 truncate text-[11.5px] text-right">{{ baseDir }}</code>
        <button type="button" class="ui-btn ghost sm shrink-0" @click="copyText(baseDir)">复制</button>
      </div>
      <button type="button" class="w-full p-3.5 flex items-center justify-between gap-2 border-0 bg-transparent text-left cursor-pointer text-[13px]" @click="copyText('https://github.com/sa-yuki/nikke-hosts-studio', '项目地址已复制')">
        <span>项目主页 <small class="block text-[11.5px]" style="color: var(--ui-muted);">github.com/sa-yuki/nikke-hosts-studio</small></span>
        <AppIcon name="copy" :size="14" style="color: var(--ui-muted);" />
      </button>
      <button type="button" class="w-full p-3.5 flex items-center justify-between gap-2 border-0 bg-transparent text-left cursor-pointer text-[13px]" @click="copyText('https://github.com/beijie318/nikke-hosts-tool', '设计来源地址已复制')">
        <span>设计来源 <small class="block text-[11.5px]" style="color: var(--ui-muted);">基于 beijie318/nikke-hosts-tool</small></span>
        <AppIcon name="copy" :size="14" style="color: var(--ui-muted);" />
      </button>
    </section>
  </div>
</template>
