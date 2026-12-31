<script setup lang="ts">
import { computed, watch } from 'vue';
import { desktopStore } from '../../stores/desktopStore';
import { engineStore } from '@/shared/stores/engineStore';
import { SERVICE_STATUS_LABELS, timeLabel } from '@/shared/selectors/network';
import { copyText } from '@/shared/composables/useClipboard';
import type { ModuleClientArtifact, ModuleClientID, ModuleShareSource } from '@/shared/types';
import AppIcon from '@/shared/components/AppIcon.vue';
import StatusBadge from '@/shared/components/StatusBadge.vue';
import QrCodeCard from '@/desktop/components/QrCodeCard.vue';

const moduleShare = computed(() => desktopStore.state.desktop?.moduleShare || { running: false, status: 'stopped' });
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
</script>

<template>
  <div class="space-y-3.5">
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

      <div class="space-y-1.5">
        <div class="text-[12px] font-semibold" style="color: var(--ui-ink-2);">选择目标 iOS 客户端（随时切换，无需重启分发）</div>
        <div class="flex flex-wrap gap-1.5" role="radiogroup" aria-label="目标 iOS 客户端">
          <button
            v-for="opt in MODULE_CLIENT_OPTIONS"
            :key="opt.id"
            type="button"
            role="radio"
            :aria-checked="desktopStore.state.moduleClientId === opt.id"
            class="ui-btn sm"
            :class="desktopStore.state.moduleClientId === opt.id ? 'primary' : 'secondary'"
            :data-module-client="opt.id"
            @click="desktopStore.setModuleClientId(opt.id)"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>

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
          <div v-if="(moduleShare.downloads || 0) > 0" class="ui-banner ok">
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
</template>
