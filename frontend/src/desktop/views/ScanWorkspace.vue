<script setup lang="ts">
import { computed, watch } from 'vue';
import { desktopStore } from '../stores/desktopStore';
import { engineStore } from '@/shared/stores/engineStore';
import { MODE_LABEL } from '@/shared/constants/domains';
import { groupScanServers } from '@/shared/selectors/engine';
import { fmtKbps, latTone } from '@/shared/utils/format';
import { copyText } from '@/shared/composables/useClipboard';
import AppIcon from '@/shared/components/AppIcon.vue';
import StatusBadge from '@/shared/components/StatusBadge.vue';
import LogConsole from '@/shared/components/LogConsole.vue';
import CandidateList from '@/shared/components/CandidateList.vue';
import ActionBanner from '../shell/ActionBanner.vue';

const st = computed(() => engineStore.state.st);
const scanning = computed(() => engineStore.state.scanning);
const scan = computed(() => engineStore.state.scan);
const done = computed(() => !!scan.value && !scanning.value);
const mode = computed(() => engineStore.state.scanReq.mode);
const speed = computed(() => engineStore.state.scanReq.speed);
const selectedCount = computed(() => engineStore.state.scanReq.domains.size);
const totalDomains = computed(() => st.value?.domains?.length || 0);
const pct = computed(() => (scanning.value ? Math.max(0, Math.min(100, Math.round(engineStore.state.progress.percent || 0))) : 0));

const grouped = computed(() =>
  scanning.value
    ? { groups: [], unselected: [] }
    : groupScanServers(engineStore.state.results, engineStore.state.resultOrder),
);

watch(
  () => grouped.value.groups,
  (groups) => {
    if (!groups.length) {
      desktopStore.state.selectedServer = null;
      return;
    }
    if (!groups.some((g) => g.ip === desktopStore.state.selectedServer)) {
      desktopStore.state.selectedServer = groups[0].ip;
    }
  },
  { immediate: true },
);

const activeServer = computed(() =>
  grouped.value.groups.find((g) => g.ip === desktopStore.state.selectedServer) || grouped.value.groups[0] || null,
);

const resultStats = computed(() => {
  const res = scan.value;
  if (!res) return null;
  const entries = res.entries || [];
  const t = res.target;
  const speedTxt = t
    ? `${t.label || '测速样本'} · ${fmtKbps(t.kbps)}${t.reliable === false ? '（仅参考）' : ''}`
    : (res.speed ? (res.results.some((r) => r.triedSpeed) ? '无可用测速样本' : '未启用测速') : '快速检测未测速');
  return {
    recCount: entries.length,
    recDomains: new Set(entries.map((e) => e.domain)).size,
    recServers: new Set(entries.map((e) => e.ip)).size,
    secs: (res.durationMs / 1000).toFixed(1),
    modeTxt: MODE_LABEL[res.mode] || res.mode,
    speedTxt,
  };
});

function rangeLabel(minMs: number | null, maxMs: number | null): string {
  if (minMs == null) return '';
  return minMs === maxMs ? `${minMs}ms` : `${minMs}–${maxMs}ms`;
}
</script>

<template>
  <div class="flex flex-col gap-3.5 h-full min-h-0">
    <ActionBanner page="scan" />

    <!-- Result State -->
    <template v-if="done && scan && resultStats">
      <section class="ui-card px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div class="flex items-start gap-3 min-w-0">
          <span
            class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            :style="{
              background: scan.recommended ? 'var(--ui-ok-bg)' : 'var(--ui-warn-bg)',
              color: scan.recommended ? 'var(--ui-ok-ink)' : 'var(--ui-warn-ink)',
            }"
          >
            <AppIcon :name="scan.recommended ? 'checkCircle' : 'alert'" :size="19" />
          </span>
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <b class="text-[14.5px]" style="color: var(--ui-ink);">
                {{ scan.recommended ? '检测完成，推荐清单已生成' : '检测完成，但本轮没有可用地址' }}
              </b>
              <StatusBadge v-if="scan.recommended" tone="ok">{{ resultStats.recCount }} 条推荐</StatusBadge>
              <StatusBadge v-if="scan.recommended" tone="info">{{ resultStats.recDomains }} 域名 · {{ resultStats.recServers }} 服务器</StatusBadge>
              <StatusBadge tone="muted">{{ resultStats.modeTxt }} · {{ resultStats.secs }}s</StatusBadge>
            </div>
            <p class="m-0 mt-1 text-[12.5px]" style="color: var(--ui-muted);">
              {{ scan.recommended ? '前往「规则与 hosts」核对差异后写入，或直接写入 hosts。' : '已保留上次推荐；可打开参数抽屉切换「自动」模式或调整范围后重试。' }}
              <span class="ml-1.5 opacity-80">· {{ resultStats.speedTxt }}</span>
            </p>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2 shrink-0">
          <button
            v-if="scan.recommended"
            type="button"
            class="ui-btn primary"
            @click="desktopStore.navTo('hosts', { hostsTab: 'recommend' })"
          >
            <AppIcon name="list" :size="14" /> 核对并写入 hosts <AppIcon name="arrowRight" :size="13" />
          </button>
          <button
            v-if="scan.recommended"
            type="button"
            class="ui-btn secondary"
            @click="desktopStore.openApplyModal()"
          >
            <AppIcon name="save" :size="14" /> 直接写入
          </button>
          <button
            type="button"
            class="ui-btn ghost"
            @click="desktopStore.state.scanConfigOpen = true"
          >
            <AppIcon name="sliders" :size="14" /> 调整参数
          </button>
          <button
            type="button"
            class="ui-btn ghost"
            @click="desktopStore.runScan()"
          >
            <AppIcon name="refresh" :size="14" /> 重新检测
          </button>
        </div>
      </section>

      <!-- Master-Detail Server Workbench -->
      <section
        v-if="grouped.groups.length"
        class="ui-card flex-1 min-h-0 flex flex-col overflow-hidden"
      >
        <div class="flex items-center justify-between gap-3 px-4 py-2.5 border-b shrink-0" style="border-color: var(--ui-border);">
          <div class="flex items-center gap-2">
            <AppIcon name="server" :size="15" style="color: var(--ui-sky-ink);" />
            <b class="text-[13.5px]" style="color: var(--ui-ink);">推荐服务器</b>
            <StatusBadge tone="muted">{{ grouped.groups.length }} 个节点 · {{ resultStats.recDomains }} 个域名</StatusBadge>
          </div>
          <span class="inline-flex items-center gap-1 text-[12px]" style="color: var(--ui-muted);">
            <AppIcon name="zap" :size="13" /> {{ resultStats.speedTxt }}
          </span>
        </div>

        <div class="flex-1 min-h-0 grid grid-cols-[272px_minmax(0,1fr)] overflow-hidden">
          <!-- Server list -->
          <div class="border-r overflow-y-auto p-2.5 space-y-1.5 scroll-pane" style="border-color: var(--ui-border); background: var(--ui-surface-subtle);" role="tablist" aria-label="推荐服务器">
            <button
              v-for="g in grouped.groups"
              :key="g.ip"
              type="button"
              role="tab"
              :aria-selected="activeServer?.ip === g.ip"
              class="w-full flex items-center gap-2 px-2.5 py-2.5 rounded-xl border text-left cursor-pointer transition-all"
              :style="activeServer?.ip === g.ip
                ? { background: 'var(--ui-surface)', borderColor: 'var(--ui-sky-border)', boxShadow: '0 2px 8px rgba(37,99,235,0.12)' }
                : { background: 'transparent', borderColor: 'transparent' }"
              @click="desktopStore.state.selectedServer = g.ip"
            >
              <StatusBadge :tone="g.family === 6 ? 'v6' : 'v4'">v{{ g.family }}</StatusBadge>
              <div class="min-w-0 flex-1">
                <div class="font-mono text-[12.5px] font-semibold truncate" style="color: var(--ui-ink);">{{ g.ip }}</div>
                <div class="text-[11.5px]" style="color: var(--ui-muted);">
                  {{ g.members.length }} 个域名<template v-if="rangeLabel(g.minMs, g.maxMs)"> · {{ rangeLabel(g.minMs, g.maxMs) }}</template>
                </div>
              </div>
              <AppIcon name="chevronRight" :size="14" style="color: var(--ui-faint);" />
            </button>
          </div>

          <!-- Selected server detail -->
          <div v-if="activeServer" class="flex flex-col min-h-0 overflow-hidden" role="tabpanel">
            <div class="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b shrink-0" style="border-color: var(--ui-border);">
              <div class="flex items-center gap-2">
                <StatusBadge :tone="activeServer.family === 6 ? 'v6' : 'v4'">IPv{{ activeServer.family }}</StatusBadge>
                <span class="font-mono text-[14.5px] font-bold" style="color: var(--ui-ink);">{{ activeServer.ip }}</span>
                <button
                  type="button"
                  class="ui-btn ghost sm"
                  :aria-label="`复制 ${activeServer.ip}`"
                  @click="copyText(activeServer.ip, `已复制 ${activeServer.ip}`)"
                >
                  <AppIcon name="copy" :size="12" /> 复制 IP
                </button>
                <StatusBadge tone="ok">推荐节点</StatusBadge>
              </div>
              <div class="text-[12px]" style="color: var(--ui-muted);">
                {{ activeServer.members.length }} 个域名<template v-if="rangeLabel(activeServer.minMs, activeServer.maxMs)"> · 延迟 {{ rangeLabel(activeServer.minMs, activeServer.maxMs) }}</template> · 点击域名展开候选明细
              </div>
            </div>

            <div class="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-2 scroll-pane">
              <div
                v-for="{ res, row } in activeServer.members"
                :key="res.domain"
                class="rounded-xl border overflow-hidden"
                style="border-color: var(--ui-border); background: var(--ui-surface);"
              >
                <button
                  type="button"
                  class="w-full flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-0 bg-transparent text-left cursor-pointer hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
                  :aria-expanded="desktopStore.state.expandedDomains.has(res.domain)"
                  @click="desktopStore.toggleExpandedDomain(res.domain)"
                >
                  <div class="flex items-center gap-2 min-w-0">
                    <span class="font-mono text-[13px] font-semibold" style="color: var(--ui-ink);">{{ res.domain }}</span>
                    <StatusBadge tone="muted">{{ res.role }}</StatusBadge>
                  </div>
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span v-if="row?.ms != null" class="font-mono text-[12.5px]" :class="latTone(row.ms) ? `lat-${latTone(row.ms)}` : ''">
                      {{ row.ms }}ms
                    </span>
                    <StatusBadge v-if="row?.stats?.samples" tone="muted">
                      P95 {{ row.stats.p95Ms }}ms<template v-if="row.stats.spikes"> · 重传 {{ row.stats.spikes }}</template>
                    </StatusBadge>
                    <StatusBadge v-if="row?.kbps" tone="violet">单 {{ fmtKbps(row.kbps) }}</StatusBadge>
                    <StatusBadge v-if="row?.multiKbps" tone="violet">{{ row.multiThreads || 4 }} 线程 {{ fmtKbps(row.multiKbps) }}</StatusBadge>
                    <AppIcon
                      name="chevron"
                      :size="14"
                      class="transition-transform"
                      :class="{ 'rotate-180': desktopStore.state.expandedDomains.has(res.domain) }"
                      style="color: var(--ui-muted);"
                    />
                  </div>
                </button>
                <div
                  v-if="desktopStore.state.expandedDomains.has(res.domain) && res.rows?.length"
                  class="px-3.5 pb-3 pt-1 border-t"
                  style="border-color: var(--ui-border);"
                >
                  <CandidateList :rows="res.rows" :selected="res.selected" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Unselected & Collapsed Log -->
      <div class="space-y-2 shrink-0">
        <details v-if="grouped.unselected.length" class="builtin ui-card px-4 py-2.5">
          <summary class="cursor-pointer text-[13px] font-semibold flex items-center gap-2" style="color: var(--ui-warn-ink);">
            <AppIcon name="alert" :size="14" /> 未选出节点的域名（{{ grouped.unselected.length }} 个）
          </summary>
          <div class="builtin-body mt-2.5 max-h-48 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-2">
            <div
              v-for="u in grouped.unselected"
              :key="u.domain"
              class="p-2.5 rounded-lg border text-[12.5px] space-y-1.5"
              style="background: var(--ui-surface-subtle); border-color: var(--ui-border);"
            >
              <div class="flex items-center justify-between gap-2">
                <b class="font-mono">{{ u.domain }}</b>
                <StatusBadge :tone="u.reason === '当前模式跳过' ? 'warn' : 'bad'">
                  {{ u.reason === '当前模式跳过' ? '当前模式跳过' : '无可用' }}
                </StatusBadge>
              </div>
              <div class="text-[11.5px]" style="color: var(--ui-muted);">
                {{ u.role }} · 候选 {{ u.totalCandidates }} · 存活 {{ u.aliveCandidates }}
              </div>
            </div>
          </div>
        </details>

        <details class="builtin ui-card px-4 py-2.5">
          <summary class="cursor-pointer text-[13px] font-semibold flex items-center gap-2" style="color: var(--ui-ink-2);">
            <AppIcon name="terminal" :size="14" /> 查看本次检测日志（{{ engineStore.logEntries.value.length }} 行）
          </summary>
          <div class="builtin-body report-log mt-2.5 max-h-52 overflow-y-auto font-mono text-[12px] leading-relaxed">
            <div v-for="entry in engineStore.logEntries.value" :key="entry.id" class="whitespace-pre-wrap break-all" :class="entry.cls">
              {{ entry.text || ' ' }}
            </div>
          </div>
        </details>
      </div>
    </template>

    <!-- Idle / Scanning State -->
    <template v-else>
      <section class="ui-card px-5 py-4 space-y-3 shrink-0">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="space-y-1 min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-[15.5px] font-bold" style="color: var(--ui-ink);">
                {{ scanning ? '正在并行探测最优节点…' : '准备开始节点优选' }}
              </span>
              <StatusBadge tone="info">{{ MODE_LABEL[mode] }}模式</StatusBadge>
              <StatusBadge :tone="speed ? 'violet' : 'muted'">{{ speed ? '完整检测（含测速）' : '快速检测' }}</StatusBadge>
              <StatusBadge tone="muted">{{ selectedCount }}/{{ totalDomains }} 个域名</StatusBadge>
              <StatusBadge :tone="st?.ipv6Available !== false ? 'ok' : 'warn'">
                {{ st?.ipv6Available !== false ? 'IPv4 / IPv6 双栈' : '仅 IPv4' }}
              </StatusBadge>
            </div>
            <p class="m-0 text-[12.5px]" style="color: var(--ui-muted);">
              并行查询系统 DNS、公共 DNS 与 DoH，完成 TLS 证书链校验、延迟稳定性采样与补包分片测速。
            </p>
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <button
              type="button"
              class="ui-btn secondary"
              data-action="open-scan-config"
              @click="desktopStore.state.scanConfigOpen = true"
            >
              <AppIcon name="sliders" :size="15" /> 调整检测参数
            </button>
            <button
              v-if="scanning"
              type="button"
              class="ui-btn danger"
              :disabled="engineStore.state.cancelling"
              @click="engineStore.cancelScan()"
            >
              <AppIcon name="stop" :size="15" /> {{ engineStore.state.cancelling ? '正在取消…' : '取消检测' }}
            </button>
            <button
              v-else
              type="button"
              class="ui-btn primary"
              data-action="start-scan"
              :disabled="!selectedCount"
              @click="desktopStore.runScan()"
            >
              <AppIcon name="play" :size="15" /> 开始检测
            </button>
          </div>
        </div>

        <!-- Compact progress bar -->
        <div class="space-y-1.5">
          <div class="h-2 rounded-full overflow-hidden" style="background: var(--ui-surface-subtle);">
            <div
              class="h-full rounded-full transition-all duration-200"
              :style="{ width: `${pct}%`, background: 'var(--ui-hero-grad)' }"
            />
          </div>
          <div class="flex items-center justify-between text-[12px]">
            <span class="font-medium truncate" style="color: var(--ui-ink-2);">
              {{ scanning ? (engineStore.state.progress.message || '准备中…') : '点击「调整检测参数」修改模式与域名范围，或直接「开始检测」' }}
            </span>
            <span class="font-mono font-semibold shrink-0 ml-3" style="color: var(--ui-muted);">{{ pct }}%</span>
          </div>
        </div>
      </section>

      <LogConsole
        class="flex-1 min-h-0"
        :entries="engineStore.logEntries.value"
        :seq="engineStore.logSeq.value"
        title="engine · 检测日志"
        body-id="log-body"
        :empty-icon="scanning ? 'wifi' : 'terminal'"
        :empty-title="scanning ? '正在检测中…' : '检测日志会实时显示在这里'"
        :empty-desc="scanning ? '进度与日志会在上方与这里实时滚动更新，检测完成后自动切换为服务器工作台。' : '确认上方检测参数后点击「开始检测」。完成后按服务器归组展示推荐节点，并可一键核对写入 hosts。'"
      />
    </template>
  </div>
</template>
