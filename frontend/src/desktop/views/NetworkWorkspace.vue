<script setup lang="ts">
import { computed, onMounted, watch } from 'vue';
import { desktopStore } from '../stores/desktopStore';
import { engineStore } from '@/shared/stores/engineStore';
import { groupByIP } from '@/shared/selectors/engine';
import {
  fmtRate,
  ipRates,
  RATE_STATES,
  SERVICE_STATUS_LABELS,
  snapshotDiff,
  timeLabel,
} from '@/shared/selectors/network';
import { copyText } from '@/shared/composables/useClipboard';
import type { ModuleClientArtifact, ModuleClientID, ModuleShareSource } from '@/shared/types';
import AppIcon from '@/shared/components/AppIcon.vue';
import StatusBadge from '@/shared/components/StatusBadge.vue';
import QrCodeCard from '@/shared/components/QrCodeCard.vue';

const monitor = computed(() => desktopStore.state.desktop?.monitor || { running: false, status: 'stopped' });
const sharing = computed(() => desktopStore.state.desktop?.sharing || { running: false, status: 'stopped' });
const moduleShare = computed(() => desktopStore.state.desktop?.moduleShare || { running: false, status: 'stopped' });

const monitorBusy = computed(() => desktopStore.state.monitorBusy || monitor.value.status === 'starting');
const monitorStopping = computed(() => desktopStore.state.monitorStopping || monitor.value.status === 'stopping');
const rateValid = computed(() => monitor.value.running && RATE_STATES.has(monitor.value.status));
const ratesByIp = computed(() => ipRates(monitor.value));
const hostGroups = computed(() => groupByIP(engineStore.state.st?.current || []));

const sparklinePoints = computed(() => {
  const hist = desktopStore.state.monitorHistory;
  if (hist.length < 2) return '';
  const values = hist.slice(-60).map((p) => Math.max(0, Number(p.bps) || 0));
  const max = Math.max(1048576, ...values);
  return values
    .map((n, i) => `${(i * 300) / Math.max(1, values.length - 1)},${44 - (n * 40) / max}`)
    .join(' ');
});

const sharingBusy = computed(() => desktopStore.state.sharingBusy || sharing.value.status === 'starting');
const sharingStopping = computed(() => desktopStore.state.sharingStopping || sharing.value.status === 'stopping');
const sharingChanged = computed(() => {
  const s = sharing.value;
  if (!s.running) return false;
  if (typeof s.sourceChanged === 'boolean') return s.sourceChanged;
  const registered = new Set((engineStore.state.st?.domains || []).map((d) => d.domain));
  const current = (engineStore.state.st?.current || []).filter((e) => registered.has(e.domain));
  return snapshotDiff(s.snapshot, { entries: current }).length > 0;
});

const moduleBusy = computed(() => desktopStore.state.moduleBusy || moduleShare.value.status === 'starting');
const moduleStopping = computed(() => desktopStore.state.moduleStopping || moduleShare.value.status === 'stopping');

const MODULE_CLIENT_OPTIONS: Array<{ id: ModuleClientID; label: string; group: string }> = [
  { id: 'shadowrocket', label: 'Shadowrocket', group: 'Surge 系' },
  { id: 'stash', label: 'Stash', group: 'Clash 内核' },
  { id: 'clash-profile', label: 'Clash 独立直连', group: 'Clash 内核' },
  { id: 'clash-override', label: 'Clash 覆写脚本', group: 'Clash 内核' },
  { id: 'surge', label: 'Surge', group: 'Surge 系' },
  { id: 'loon', label: 'Loon', group: 'Surge 系' },
  { id: 'egern', label: 'Egern', group: 'Egern' },
];

const activeModuleArtifacts = computed<ModuleClientArtifact[]>(() => {
  if (moduleShare.value.running && moduleShare.value.artifacts?.length) {
    return moduleShare.value.artifacts;
  }
  return desktopStore.state.modulePreview?.artifacts || [];
});

const selectedArtifact = computed<ModuleClientArtifact | null>(() => {
  const list = activeModuleArtifacts.value;
  if (!list.length) return null;
  return list.find((a) => a.id === desktopStore.state.moduleClientId) || list[0];
});

const hasRecommendedOption = computed(() => {
  if (typeof desktopStore.state.modulePreview?.hasRecommended === 'boolean') {
    return desktopStore.state.modulePreview.hasRecommended;
  }
  return !!(engineStore.state.st?.hasRecommended || engineStore.state.st?.entries?.length);
});

const moduleOptionDiffers = computed(() => {
  if (!moduleShare.value.running) return false;
  return (
    (moduleShare.value.source && moduleShare.value.source !== desktopStore.state.moduleSource) ||
    (typeof moduleShare.value.includeDirectRules === 'boolean' &&
      moduleShare.value.includeDirectRules !== desktopStore.state.moduleIncludeDirect)
  );
});

const moduleQrValue = computed(() => {
  if (!moduleShare.value.running) return '';
  if (desktopStore.state.moduleQrMode === 'landing') {
    return moduleShare.value.landingUrl || '';
  }
  const art = selectedArtifact.value;
  if (art?.id === 'clash-profile') {
    return art.fileUrl || moduleShare.value.landingUrl || '';
  }
  return art?.installUrl || art?.fileUrl || moduleShare.value.landingUrl || '';
});

const moduleQrModeClientLabel = computed(() => {
  const art = selectedArtifact.value;
  if (!art) return '文件链接码';
  if (art.id === 'clash-profile') return '配置链接码';
  return art.installUrl ? `${art.label} 直达码` : '文件链接码';
});

const moduleQrCaption = computed(() => {
  if (desktopStore.state.moduleQrMode === 'landing') {
    return 'iPhone 相机扫一扫打开局域网引导页，按已安装的代理软件一键导入';
  }
  const art = selectedArtifact.value;
  if (!art) return '';
  if (art.id === 'clash-profile') {
    return '请用 Clash Mi「添加配置 → 扫描二维码」扫此码（直接填入 HTTP 订阅链接）；若用 iPhone 系统相机扫码，请切换到「通用网页引导码」一键拉起';
  }
  if (art.id === 'shadowrocket') {
    return '使用 iPhone 系统相机或 Shadowrocket 首页左上角扫一扫直接拉起安装模块';
  }
  if (art.installUrl) {
    return `请使用 iPhone 系统相机扫一扫直接拉起 ${art.label} 安装（不要在 App 内部 URL 扫码框中扫描）`;
  }
  return '扫码获取 JS 覆写脚本链接，在 Clash Mi（添加覆写 → JS）/ Clash Verge / Mihomo Party 中添加远程覆写，自动合并 hosts 并前插直连规则而不覆盖原订阅';
});

const moduleDirectCount = computed(() => {
  if (moduleShare.value.running) return moduleShare.value.directRuleCount ?? 0;
  return desktopStore.state.modulePreview?.directRuleCount ?? 0;
});

const moduleExcludedDirect = computed(() => {
  if (moduleShare.value.running) return moduleShare.value.excludedDirect || [];
  return desktopStore.state.modulePreview?.excludedDirect || [];
});

function setSource(src: ModuleShareSource) {
  if (desktopStore.state.moduleSource === src) return;
  desktopStore.state.moduleSource = src;
  desktopStore.loadModulePreview(true);
}

function toggleIncludeDirect(ev: Event) {
  desktopStore.state.moduleIncludeDirect = (ev.target as HTMLInputElement).checked;
  desktopStore.loadModulePreview(true);
}

watch(
  () => [desktopStore.state.networkTab, desktopStore.state.sharingMode] as const,
  ([tab, mode]) => {
    if (tab === 'sharing' && mode === 'module' && !desktopStore.state.modulePreview && !desktopStore.state.modulePreviewLoading) {
      desktopStore.loadModulePreview(true);
    }
  },
  { immediate: true },
);

onMounted(() => {
  if (desktopStore.state.networkTab === 'sharing' && desktopStore.state.sharingMode === 'module') {
    desktopStore.loadModulePreview(true);
  }
});

const RECOVERY_COPY = '恢复网络：iPhone 设置 → Wi-Fi → 当前网络详情 → 配置 DNS，恢复原自动或手动设置；Android 恢复原 IP/DNS（原用 DHCP 改回 DHCP）及私人 DNS。电脑关闭后也可在手机设置中完成。';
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

    <!-- Tab 1: Real-time Speed Monitor -->
    <div v-if="desktopStore.state.networkTab === 'monitor'" class="flex-1 min-h-0 overflow-y-auto space-y-3.5 scroll-pane pr-0.5">
      <section class="ui-card p-4 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2.5">
            <span class="w-9 h-9 rounded-xl flex items-center justify-center" style="background: var(--ui-sky-bg); color: var(--ui-sky-ink);">
              <AppIcon name="pulse" :size="18" />
            </span>
            <div>
              <div class="flex items-center gap-2">
                <b class="text-[14.5px]">游戏实时接收速度</b>
                <StatusBadge :tone="monitor.running ? 'ok' : 'muted'">
                  {{ SERVICE_STATUS_LABELS[monitor.status] || monitor.status }}
                </StatusBadge>
              </div>
              <div class="text-[12px]" style="color: var(--ui-muted);">
                按进程观察游戏与启动器的实时接收速率，并将流量归属到已配置服务器 IP
              </div>
            </div>
          </div>

          <div class="flex items-center gap-2">
            <button
              v-if="monitor.running || monitorBusy || monitorStopping"
              type="button"
              class="ui-btn secondary"
              :disabled="monitorStopping"
              @click="desktopStore.stopMonitor()"
            >
              <AppIcon name="stop" :size="14" />
              {{ monitorStopping ? '正在停止' : monitorBusy ? '取消开启' : '停止监测' }}
            </button>
            <button
              v-else
              type="button"
              class="ui-btn primary"
              data-action="monitor-config"
              @click="desktopStore.openMonitorConfig()"
            >
              <AppIcon name="play" :size="14" /> 开启实时监测
            </button>
          </div>
        </div>

        <!-- 5 KPI metrics -->
        <div class="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          <div
            v-for="[label, val] in [
              ['合计', monitor.totalBps],
              ['游戏', monitor.gameBps],
              ['启动器', monitor.launcherBps],
              ['已配置 IP', monitor.configuredBps],
              ['其他目标', monitor.otherBps],
            ]"
            :key="String(label)"
            class="p-3 rounded-xl border"
            style="background: var(--ui-surface-subtle); border-color: var(--ui-border);"
          >
            <div class="text-[11.5px]" style="color: var(--ui-muted);">{{ label }}</div>
            <div class="mt-1 font-mono text-[15px] font-bold" style="color: var(--ui-ink);">
              {{ fmtRate(rateValid ? (val as number | null | undefined) : null) }}
            </div>
          </div>
        </div>

        <!-- Sparkline -->
        <div class="flex flex-wrap items-center gap-4 p-3 rounded-xl border" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
          <svg
            v-if="sparklinePoints"
            class="w-full sm:w-[320px] h-12 shrink-0"
            style="color: var(--ui-sky);"
            viewBox="0 0 300 48"
            preserveAspectRatio="none"
            role="img"
            aria-label="最近 60 秒接收速率趋势"
          >
            <polyline :points="sparklinePoints" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" />
          </svg>
          <div v-else class="w-full sm:w-[320px] h-12 flex items-center justify-center rounded-lg border border-dashed text-[12px] shrink-0" style="border-color: var(--ui-border-strong); color: var(--ui-muted);">
            开启后显示最近 60 秒的接收趋势
          </div>
          <div class="text-[12px] space-y-0.5 min-w-0 flex-1" style="color: var(--ui-muted);">
            <div style="color: var(--ui-ink-2);">{{ monitor.message || '每秒刷新 · 平滑采样含少量延迟' }}</div>
            <div>最近采样 {{ timeLabel(monitor.sampledAt) }} · 网络接收量与文件写入速度可能不同</div>
          </div>
        </div>
      </section>

      <!-- Per-configured-IP live rates -->
      <section class="ui-card p-4 space-y-3">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <AppIcon name="server" :size="15" style="color: var(--ui-sky-ink);" />
            <b class="text-[13.5px]">已配置服务器实时速率</b>
          </div>
          <span class="text-[12px]" style="color: var(--ui-muted);">多域名共用 IP 时仅归属到服务器 IP，不臆造单域名占比</span>
        </div>

        <div v-if="hostGroups.length" class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          <div
            v-for="g in hostGroups"
            :key="g.ip"
            class="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border"
            style="background: var(--ui-surface-subtle); border-color: var(--ui-border);"
          >
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <StatusBadge :tone="g.family === 6 ? 'v6' : 'v4'">IPv{{ g.family }}</StatusBadge>
                <span class="font-mono font-semibold text-[13px]">{{ g.ip }}</span>
              </div>
              <div class="text-[11.5px] truncate mt-1" style="color: var(--ui-muted);" :title="g.domains.join('、')">
                {{ g.domains.length }} 个域名 · {{ g.domains.slice(0, 3).join('、') }}<template v-if="g.domains.length > 3"> 等</template>
              </div>
            </div>
            <strong class="font-mono text-[13.5px] shrink-0" :data-rate-ip="g.ip">
              {{ fmtRate(rateValid ? (ratesByIp.get(g.ip) || 0) : null) }}
            </strong>
          </div>
        </div>
        <div v-else class="text-[12.5px] py-3" style="color: var(--ui-muted);">
          hosts 中暂无已配置记录，开启监测后仍可观察总接收速率与远端地址明细。
        </div>
      </section>

      <!-- Process x Remote IP Details -->
      <details v-if="rateValid" class="ui-card px-4 py-3">
        <summary class="cursor-pointer text-[13px] font-semibold">
          进程与远端地址明细 · {{ (monitor.rates || []).slice(0, 64).length }} 项
        </summary>
        <div class="mt-3 space-y-1.5">
          <div
            v-for="(row, idx) in (monitor.rates || []).slice(0, 64)"
            :key="`${row.pid}-${row.ip}-${idx}`"
            class="flex items-center justify-between gap-3 px-3 py-2 rounded-lg border text-[12.5px]"
            style="background: var(--ui-surface-subtle); border-color: var(--ui-border);"
          >
            <span><b>{{ row.name }}</b> <small style="color: var(--ui-muted);">PID {{ row.pid }} · {{ row.protocol.toUpperCase() }}</small></span>
            <code class="font-mono">{{ row.ip }}</code>
            <b class="font-mono">{{ fmtRate(row.bps) }}</b>
          </div>
          <p v-if="!(monitor.rates || []).length" class="m-0 text-[12.5px]" style="color: var(--ui-muted);">当前没有已归属的流量</p>
          <p class="m-0 pt-1 text-[11.5px]" style="color: var(--ui-muted);">多个域名共用 IP 时，只能显示关联地址。系统服务代下载或其他代理进程的流量可能未覆盖。</p>
        </div>
      </details>
    </div>

    <!-- Tab 2: Share to Phone (iOS Proxy Module + LAN DNS Fallback) -->
    <div v-else class="flex-1 min-h-0 overflow-y-auto space-y-3.5 scroll-pane pr-0.5">
      <!-- Mode Switcher -->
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

      <!-- Mode A: Mainstream iOS Proxy Module / Override Sharing -->
      <div v-show="desktopStore.state.sharingMode === 'module'" class="space-y-3.5">
        <section class="ui-card p-4 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-2.5">
              <span class="w-9 h-9 rounded-xl flex items-center justify-center" style="background: var(--ui-sky-bg); color: var(--ui-sky-ink);">
                <AppIcon name="rocket" :size="18" />
              </span>
              <div>
                <div class="flex items-center gap-2">
                  <b class="text-[14.5px]">共享给 iOS 代理软件</b>
                  <StatusBadge :tone="moduleShare.running ? 'ok' : 'muted'">
                    {{ SERVICE_STATUS_LABELS[moduleShare.status] || moduleShare.status }}
                  </StatusBadge>
                </div>
                <div class="text-[12px]" style="color: var(--ui-muted);">
                  支持 Shadowrocket、Stash、Clash Mi / Mihomo、Surge、Loon、Egern；导入后即可关掉电脑，手机不断网
                </div>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <button v-if="moduleStopping" type="button" class="ui-btn secondary" disabled>正在停止</button>
              <template v-else-if="moduleShare.running">
                <button type="button" class="ui-btn secondary" @click="desktopStore.openModuleSharePreview()">
                  <AppIcon name="refresh" :size="13" /> 预览更新
                </button>
                <button type="button" class="ui-btn danger-soft" @click="desktopStore.stopModuleShare()">
                  <AppIcon name="stop" :size="13" /> 停止分发
                </button>
              </template>
              <button v-else-if="moduleBusy" type="button" class="ui-btn secondary" @click="desktopStore.stopModuleShare()">取消开启</button>
              <button
                v-else
                type="button"
                class="ui-btn primary"
                data-action="module-share-preview"
                @click="desktopStore.openModuleSharePreview()"
              >
                <AppIcon name="rocket" :size="14" /> 预览并开启扫码分发
              </button>
            </div>
          </div>

          <!-- Client Selector Pills -->
          <div class="space-y-1.5">
            <div class="text-[12px] font-semibold" style="color: var(--ui-ink-2);">选择目标 iOS 客户端（随时切换，无需重启分发）</div>
            <div class="flex flex-wrap gap-1.5" role="radiogroup" aria-label="目标 iOS 客户端">
              <button
                v-for="opt in MODULE_CLIENT_OPTIONS"
                :key="opt.id"
                type="button"
                class="ui-btn sm"
                :class="desktopStore.state.moduleClientId === opt.id ? 'primary' : 'secondary'"
                :data-module-client="opt.id"
                @click="desktopStore.setModuleClientId(opt.id)"
              >
                {{ opt.label }}
              </button>
            </div>
          </div>

          <!-- Source & DIRECT Options + Offline Export -->
          <div class="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl border" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
            <div class="flex flex-wrap items-center gap-3">
              <div class="flex items-center gap-1.5 text-[12.5px]">
                <span style="color: var(--ui-muted);">规则来源</span>
                <div class="d-tabs">
                  <button
                    type="button"
                    class="d-tab"
                    data-module-source="hosts"
                    :class="{ active: desktopStore.state.moduleSource === 'hosts' }"
                    @click="setSource('hosts')"
                  >
                    当前 hosts
                  </button>
                  <button
                    type="button"
                    class="d-tab"
                    data-module-source="recommended"
                    :class="{ active: desktopStore.state.moduleSource === 'recommended' }"
                    :disabled="!hasRecommendedOption"
                    :title="hasRecommendedOption ? '无需写入电脑 hosts 也可分享给手机' : '请先运行一次优选检测生成推荐清单'"
                    @click="setSource('recommended')"
                  >
                    最近推荐清单
                  </button>
                </div>
              </div>

              <label class="inline-flex items-center gap-1.5 text-[12.5px] cursor-pointer select-none">
                <input
                  type="checkbox"
                  :checked="desktopStore.state.moduleIncludeDirect"
                  @change="toggleIncludeDirect"
                />
                <span>附带 DIRECT 直连规则</span>
              </label>
            </div>

            <div class="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                class="ui-btn secondary sm"
                :disabled="!selectedArtifact?.content"
                @click="copyText(selectedArtifact?.content || '', `${selectedArtifact?.label || '模块'} 内容已复制`)"
              >
                <AppIcon name="copy" :size="13" /> 复制原文
              </button>
              <button
                type="button"
                class="ui-btn secondary sm"
                :disabled="!selectedArtifact?.content"
                @click="desktopStore.downloadModuleFile(selectedArtifact)"
              >
                <AppIcon name="save" :size="13" /> 保存 {{ selectedArtifact?.filename || '文件' }}
              </button>
            </div>
          </div>

          <div v-if="desktopStore.state.modulePreviewError && !moduleShare.running" class="ui-banner warn">
            <AppIcon name="alert" :size="15" />
            <span>{{ desktopStore.state.modulePreviewError }}</span>
          </div>
          <p v-if="moduleShare.message" class="m-0 text-[12.5px]" style="color: var(--ui-ink-2);">{{ moduleShare.message }}</p>
          <div v-if="moduleShare.sourceError" class="ui-banner warn">{{ moduleShare.sourceError }}</div>
          <div v-if="moduleShare.running && (moduleShare.sourceChanged || moduleOptionDiffers)" class="ui-banner info">
            <AppIcon name="info" :size="15" />
            <span>
              {{ moduleShare.sourceChanged ? '规则源文件已变化' : '规则来源或 DIRECT 选项已调整' }}，点击右上角「预览更新」确认后才会热更新手机拉取的内容。
            </span>
          </div>

          <!-- Running QR Card & Live Download Feedback -->
          <div v-if="moduleShare.running" class="flex flex-col md:flex-row items-start gap-4 p-4 rounded-2xl border" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
            <div class="flex flex-col items-center gap-2.5 shrink-0">
              <QrCodeCard
                :value="moduleQrValue"
                :size="172"
                :label="`${selectedArtifact?.label || 'iOS 代理模块'} 导入二维码`"
              />
              <div class="d-tabs">
                <button
                  type="button"
                  class="d-tab"
                  data-qr-mode="client"
                  :class="{ active: desktopStore.state.moduleQrMode === 'client' }"
                  @click="desktopStore.state.moduleQrMode = 'client'"
                >
                  {{ moduleQrModeClientLabel }}
                </button>
                <button
                  type="button"
                  class="d-tab"
                  data-qr-mode="landing"
                  :class="{ active: desktopStore.state.moduleQrMode === 'landing' }"
                  @click="desktopStore.state.moduleQrMode = 'landing'"
                >
                  通用网页引导码
                </button>
              </div>
            </div>

            <div class="flex-1 min-w-0 space-y-3">
              <div
                v-if="(moduleShare.downloads || 0) > 0"
                class="ui-banner ok"
              >
                <AppIcon name="checkCircle" :size="16" class="mt-0.5" />
                <span>
                  <b>手机已拉取配置（共 {{ moduleShare.downloads }} 次）</b> · 最近：{{ moduleShare.lastFormat || '模块' }} ← {{ moduleShare.lastClientIp }}（{{ timeLabel(moduleShare.lastDownloadAt) }}）。导入完成后可以随时停止分发或关闭电脑，手机不会断网。
                </span>
              </div>
              <div v-else class="ui-banner info">
                <AppIcon name="smartphone" :size="15" class="mt-0.5" />
                <span>{{ moduleQrCaption }}</span>
              </div>

              <div class="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[12px]">
                <div class="p-2.5 rounded-xl border" style="background: var(--ui-surface); border-color: var(--ui-border);">
                  <div style="color: var(--ui-muted);">局域网服务</div>
                  <div class="font-mono font-semibold mt-0.5 truncate">{{ moduleShare.adapter?.ip }}:{{ moduleShare.port }}</div>
                </div>
                <div class="p-2.5 rounded-xl border" style="background: var(--ui-surface); border-color: var(--ui-border);">
                  <div style="color: var(--ui-muted);">规则快照</div>
                  <div class="font-mono font-semibold mt-0.5">
                    {{ moduleShare.snapshot?.domains || 0 }} 域名 · {{ (moduleShare.snapshot?.id || '').slice(0, 8) }}
                  </div>
                </div>
                <div class="p-2.5 rounded-xl border" style="background: var(--ui-surface); border-color: var(--ui-border);">
                  <div style="color: var(--ui-muted);">DIRECT 直连规则</div>
                  <div class="font-mono font-semibold mt-0.5">
                    {{ moduleShare.includeDirectRules ? `${moduleDirectCount} 条` : '未启用' }}
                  </div>
                </div>
              </div>

              <p v-if="selectedArtifact?.hint" class="m-0 text-[12.5px]" style="color: var(--ui-ink-2);">
                {{ selectedArtifact.hint }}
              </p>

              <div class="flex flex-wrap items-center gap-2">
                <button
                  v-if="selectedArtifact?.fileUrl"
                  type="button"
                  class="ui-btn secondary sm"
                  @click="copyText(selectedArtifact.fileUrl, '模块链接已复制')"
                >
                  <AppIcon name="copy" :size="13" /> 复制 {{ selectedArtifact.filename }} 链接
                </button>
                <button
                  v-if="moduleShare.landingUrl"
                  type="button"
                  class="ui-btn ghost sm"
                  @click="copyText(moduleShare.landingUrl, '通用引导页链接已复制')"
                >
                  <AppIcon name="external" :size="13" /> 复制引导页链接
                </button>
              </div>
            </div>
          </div>

          <div v-else-if="selectedArtifact" class="text-[12.5px] space-y-1" style="color: var(--ui-muted);">
            <div>
              <b style="color: var(--ui-ink-2);">{{ selectedArtifact.label }}</b>（<code>{{ selectedArtifact.filename }}</code>）：{{ selectedArtifact.hint }}
            </div>
            <div v-if="desktopStore.state.moduleIncludeDirect && moduleExcludedDirect.length">
              已自动排除第三方域名不加 DIRECT：{{ moduleExcludedDirect.join('、') }}
            </div>
          </div>
        </section>

        <!-- Collapsible Generated File Preview -->
        <details v-if="selectedArtifact?.content" class="ui-card px-4 py-3">
          <summary class="cursor-pointer text-[13px] font-semibold">
            查看生成的 {{ selectedArtifact.filename }} 原文（{{ moduleShare.running ? (moduleShare.snapshot?.domains || 0) : (desktopStore.state.modulePreview?.snapshot.domains || 0) }} 个域名）
          </summary>
          <div class="mt-3 space-y-2">
            <div class="flex items-center justify-between gap-2 text-[12px]" style="color: var(--ui-muted);">
              <span>离线复制或保存文件无需管理员权限；导入手机后可随时更新。</span>
              <button
                type="button"
                class="ui-btn secondary sm"
                @click="copyText(selectedArtifact.content, '模块原文已复制')"
              >
                <AppIcon name="copy" :size="13" /> 复制全部
              </button>
            </div>
            <pre
              class="m-0 p-3 rounded-xl border font-mono text-[12px] leading-relaxed max-h-64 overflow-y-auto whitespace-pre-wrap break-all"
              style="background: var(--ui-surface-subtle); border-color: var(--ui-border); color: var(--ui-ink);"
            >{{ selectedArtifact.content }}</pre>
          </div>
        </details>

        <!-- Collapsible Multi-Client Guide -->
        <details class="ui-card px-4 py-3">
          <summary class="cursor-pointer text-[13px] font-semibold">主流 iOS 客户端导入与使用说明（展开查看）</summary>
          <div class="mt-3 grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[12.5px]">
            <div class="p-3 rounded-xl border space-y-1" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
              <b>Shadowrocket / Surge / Loon</b>
              <p class="m-0" style="color: var(--ui-muted);">用 iPhone 系统相机扫直达码或通用引导码一键拉起安装（Shadowrocket 也支持首页左上角扫一扫）。即使没有外网代理节点，在小火箭开启「直连」或「配置」模式即可仅按 hosts 加速；下次重扫会自动覆盖同名模块。</p>
            </div>
            <div class="p-3 rounded-xl border space-y-1" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
              <b>Stash / Clash Mi（Clash / Mihomo 内核）</b>
              <p class="m-0" style="color: var(--ui-muted);">Stash 用 iPhone 系统相机扫码一键安装 .stoverride 覆写，自动合并 hosts 不破坏原订阅。Clash Mi 无订阅时选「Clash 独立直连」，用 Clash Mi「添加配置 → 扫描二维码」扫配置链接码（或用 iPhone 相机扫「通用网页引导码」一键拉起）；已有订阅时选「Clash 覆写脚本」（.js）添加到覆写，自动合并 hosts 并前插直连规则而不覆盖原分流。</p>
            </div>
            <div class="p-3 rounded-xl border space-y-1" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
              <b>Egern</b>
              <p class="m-0" style="color: var(--ui-muted);">用 iPhone 系统相机扫码一键拉起安装 .yaml 模块，通过 dns.hosts 映射与直连规则生效，不影响其它分流策略。</p>
            </div>
            <div class="p-3 rounded-xl border space-y-1" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
              <b>安全与离线说明</b>
              <p class="m-0" style="color: var(--ui-muted);">局域网服务仅在所选专用网络子网内可访问，使用随机一次性令牌；停止分发或关闭电脑后手机规则仍保留在本地，完全不断网，外出使用 5G 同样有效。</p>
            </div>
          </div>
        </details>
      </div>

      <!-- Mode B: Existing LAN DNS Sharing (No-App Fallback) -->
      <div v-show="desktopStore.state.sharingMode === 'dns'" class="space-y-3.5">
        <section class="ui-card p-4 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-2.5">
              <span class="w-9 h-9 rounded-xl flex items-center justify-center" style="background: var(--ui-violet-bg); color: var(--ui-violet-ink);">
                <AppIcon name="wifi" :size="18" />
              </span>
              <div>
                <div class="flex items-center gap-2">
                  <b class="text-[14.5px]">共享给局域网设备（DNS 模式）</b>
                  <StatusBadge :tone="sharing.running ? 'ok' : 'muted'">
                    {{ SERVICE_STATUS_LABELS[sharing.status] || sharing.status }}
                  </StatusBadge>
                </div>
                <div class="text-[12px]" style="color: var(--ui-muted);">
                  免装 App 备选：同局域网手机把 Wi-Fi DNS 指向本机后，直接复用当前电脑 hosts 加速规则
                </div>
              </div>
            </div>

            <div class="flex items-center gap-2">
              <button v-if="sharingStopping" type="button" class="ui-btn secondary" disabled>正在停止</button>
              <template v-else-if="sharing.running">
                <button type="button" class="ui-btn secondary" @click="desktopStore.openSharingPreview()">预览更新</button>
                <button type="button" class="ui-btn danger-soft" @click="desktopStore.requestStopSharing()">停止共享</button>
              </template>
              <button v-else-if="sharingBusy" type="button" class="ui-btn secondary" @click="desktopStore.requestStopSharing()">取消开启</button>
              <button v-else type="button" class="ui-btn primary" data-action="sharing-preview" @click="desktopStore.openSharingPreview()">
                预览并开启
              </button>
            </div>
          </div>

          <div v-if="sharing.running && sharing.adapter" class="flex flex-wrap items-center gap-3 px-3.5 py-2.5 rounded-xl border" style="background: var(--ui-ok-bg); border-color: var(--ui-ok-border);">
            <span class="text-[12.5px] font-semibold" style="color: var(--ui-ok-ink);">手机 DNS 地址</span>
            <strong class="font-mono text-[15px]" style="color: var(--ui-ink);">{{ sharing.adapter.ip }}</strong>
            <button type="button" class="ui-btn secondary sm" @click="copyText(sharing.adapter.ip, 'DNS 地址已复制')">
              <AppIcon name="copy" :size="13" /> 复制 DNS 地址
            </button>
            <span v-if="sharing.snapshot" class="text-[12px] ml-auto" style="color: var(--ui-ok-ink);">
              {{ sharing.snapshot.domains }} 个域名 · 版本 {{ sharing.snapshot.id.slice(0, 8) }}
            </span>
          </div>

          <p v-if="sharing.message" class="m-0 text-[12.5px]" style="color: var(--ui-ink-2);">{{ sharing.message }}</p>
          <div v-if="sharing.sourceError" class="ui-banner warn">{{ sharing.sourceError }}</div>
          <div v-if="sharingChanged" class="ui-banner info">
            <AppIcon name="info" :size="15" />
            <span>当前 hosts 与共享快照存在差异，预览并确认后才会更新手机规则。</span>
          </div>

          <!-- 4 Counters -->
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div
              v-for="[label, val] in [
                ['返回映射', sharing.addressAnswers || 0],
                ['命中空答', sharing.emptyAnswers || 0],
                ['普通转发', sharing.forwarded || 0],
                ['失败', sharing.failed || 0],
              ]"
              :key="String(label)"
              class="p-3 rounded-xl border"
              style="background: var(--ui-surface-subtle); border-color: var(--ui-border);"
            >
              <div class="text-[11.5px]" style="color: var(--ui-muted);">{{ label }}</div>
              <div class="mt-1 font-mono text-[16px] font-bold" style="color: var(--ui-ink);">{{ val }}</div>
            </div>
          </div>

          <!-- Clients -->
          <div class="space-y-2">
            <div class="text-[13px] font-semibold">接入设备活动</div>
            <div v-if="sharing.clients?.length" class="space-y-1.5">
              <div
                v-for="c in sharing.clients"
                :key="c.ip"
                class="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-[12.5px]"
                style="background: var(--ui-surface-subtle); border-color: var(--ui-border);"
              >
                <div>
                  <b class="font-mono">{{ c.ip }}</b>
                  <div class="text-[11.5px]" style="color: var(--ui-muted);">
                    {{ c.lastDomain ? `${timeLabel(c.lastHit || c.lastSeen)} 命中 · ${c.lastDomain}` : `${timeLabel(c.lastSeen)} 普通查询` }}
                  </div>
                </div>
                <div class="text-right font-mono text-[12px]">
                  <div>映射 {{ c.addressAnswers }} · 空答 {{ c.emptyAnswers }}</div>
                  <div class="text-[11.5px]" style="color: var(--ui-muted);">转发 {{ c.forwarded }} · 失败 {{ c.failed }}</div>
                </div>
              </div>
            </div>
            <p v-else class="m-0 text-[12.5px]" style="color: var(--ui-muted);">
              等待设备查询。DNS 命中只表示解析了地址，手机下载直接连接服务器。
            </p>
          </div>
        </section>

        <!-- Collapsible Setup & Offline Recovery Guide (preserves full contract text in DOM) -->
        <details class="ui-card px-4 py-3 net-details">
          <summary class="cursor-pointer text-[13px] font-semibold">手机设置与恢复网络指引（展开查看）</summary>
          <div class="mt-3 space-y-3 text-[12.5px]">
            <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <div class="p-3 rounded-xl border space-y-1" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
                <b>iPhone</b>
                <p class="m-0" style="color: var(--ui-muted);">设置 → Wi-Fi → 当前网络详情 → 配置 DNS → 手动。先保存原设置，再填电脑显示的 DNS 地址。</p>
              </div>
              <div class="p-3 rounded-xl border space-y-1" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
                <b>Android</b>
                <p class="m-0" style="color: var(--ui-muted);">当前 Wi-Fi 详情 → 修改网络 → 高级 / DNS。部分机型需要静态 IP，先记录原地址、网关和 DNS，确认地址可用。私人 DNS、VPN 或浏览器加密 DNS 可能绕过共享。</p>
              </div>
              <div class="p-3 rounded-xl border space-y-1" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
                <b>验证</b>
                <p class="m-0" style="color: var(--ui-muted);">手机重新打开游戏或网页，查看此处的映射计数。同一网络的访客隔离、防火墙或其他 IPv6 DNS 可能影响命中。</p>
              </div>
              <div class="p-3 rounded-xl border space-y-1" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
                <b>恢复</b>
                <p class="m-0" style="color: var(--ui-muted);">iPhone 改回原自动或手动 DNS；Android 恢复原 IP/DNS，原用 DHCP 的改回 DHCP，并恢复改过的私人 DNS。</p>
              </div>
            </div>
            <div class="ui-banner warn">
              <AppIcon name="alert" :size="15" class="mt-0.5" />
              <span>电脑退出、睡眠、关机或换 IP 后，手机可能无法解析普通网站。请先保存恢复步骤，停止共享前恢复手机 DNS。</span>
            </div>
            <div>
              <button type="button" class="ui-btn secondary sm" @click="copyText(RECOVERY_COPY, '恢复步骤已复制')">
                <AppIcon name="copy" :size="13" /> 复制恢复步骤
              </button>
            </div>
          </div>
        </details>
      </div>
    </div>
  </div>
</template>
