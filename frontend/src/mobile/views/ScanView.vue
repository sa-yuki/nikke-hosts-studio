<script setup lang="ts">
import { computed, watch } from 'vue';
import { mobileStore } from '../stores/mobileStore';
import { engineStore } from '@/shared/stores/engineStore';
import { MODE_LABEL } from '@/shared/constants/domains';
import { groupScanServers } from '@/shared/selectors/engine';
import { fmtKbps, latTone, logClass } from '@/shared/utils/format';
import AppIcon from '@/shared/components/AppIcon.vue';
import StatusBadge from '@/shared/components/StatusBadge.vue';
import RadarPulse from '@/shared/components/RadarPulse.vue';

const st = computed(() => engineStore.state.st);
const scanning = computed(() => engineStore.state.scanning);
const scan = computed(() => engineStore.state.scan);
const mode = computed(() => engineStore.state.scanReq.mode);
const speed = computed(() => engineStore.state.scanReq.speed);
const domains = computed(() => st.value?.domains || []);
const selectedCount = computed(() => engineStore.state.scanReq.domains.size);
const pct = computed(() => Math.max(0, Math.min(100, Math.round(engineStore.state.progress.percent || 0))));
const logTail = computed(() => engineStore.logLines.value.filter((l) => l.trim()).slice(-4));

const grouped = computed(() =>
  scanning.value
    ? { groups: [], unselected: [] }
    : groupScanServers(engineStore.state.results, engineStore.state.resultOrder),
);

watch(
  () => grouped.value.groups,
  (groups) => {
    if (!groups.length) {
      mobileStore.state.openServer = null;
      return;
    }
    if (!groups.some((g) => g.ip === mobileStore.state.openServer)) {
      mobileStore.state.openServer = groups[0].ip;
    }
  },
  { immediate: true },
);

const resultSummary = computed(() => {
  const res = scan.value;
  if (!res) return null;
  const entries = res.entries || [];
  const t = res.target;
  const speedTxt = t
    ? `${t.label || '测速样本'} ${fmtKbps(t.kbps)}${t.reliable === false ? '（仅参考）' : ''}`
    : (res.speed ? (res.results.some((r) => r.triedSpeed) ? '无可用测速样本' : '未启用测速') : '快速检测未测速');
  return {
    recCount: entries.length,
    recDomains: new Set(entries.map((e) => e.domain)).size,
    recServers: new Set(entries.map((e) => e.ip)).size,
    secs: ((res.durationMs || 0) / 1000).toFixed(1),
    modeTxt: MODE_LABEL[res.mode] || res.mode || '自动',
    speedTxt,
  };
});
</script>

<template>
  <div class="space-y-3.5 pb-2">
    <!-- Top Compact Config Bar -> opens in-place slide-up ScanConfigDrawer -->
    <button
      v-if="!scanning"
      type="button"
      class="ui-card w-full p-3 flex items-center gap-3 text-left cursor-pointer border"
      data-action="open-scan-config"
      @click="mobileStore.openSheet({ type: 'scanConfig' })"
    >
      <span class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style="background: var(--ui-sky-bg); color: var(--ui-sky-ink);">
        <AppIcon name="sliders" :size="18" />
      </span>
      <span class="min-w-0 flex-1">
        <b class="block text-[13.5px]" style="color: var(--ui-ink);">
          {{ MODE_LABEL[mode] }}模式 · {{ speed ? '完整检测' : '快速检测' }}
        </b>
        <small class="block text-[11.5px] truncate mt-0.5" style="color: var(--ui-muted);">
          已选 {{ selectedCount }}/{{ domains.length }} 个域名{{ speed ? ' · 含下载测速' : ' · 不消耗测速流量' }}
        </small>
      </span>
      <span class="inline-flex items-center gap-0.5 text-[12px] font-semibold shrink-0" style="color: var(--ui-sky-ink);">
        调整 <AppIcon name="chevronRight" :size="14" />
      </span>
    </button>

    <!-- Scanning View -->
    <template v-if="scanning">
      <section class="rounded-3xl p-5 text-white text-center space-y-4" style="background: var(--ui-hero-grad); box-shadow: var(--ui-shadow-anchor);">
        <div class="inline-flex items-center gap-1.5 text-[12px] font-semibold opacity-90">
          <span class="w-2 h-2 rounded-full bg-white animate-pulse" />
          正在检测当前网络
        </div>
        <div class="flex justify-center">
          <RadarPulse :active="true" :percent="pct" :size="152" />
        </div>
        <div class="text-[13.5px] font-semibold">{{ engineStore.state.progress.message || '准备中…' }}</div>
        <div class="space-y-1">
          <div class="h-2 rounded-full bg-white/20 overflow-hidden">
            <div class="h-full rounded-full bg-white transition-all duration-200" :style="{ width: `${pct}%` }" />
          </div>
          <div class="flex justify-between text-[11.5px] font-mono opacity-85">
            <span>{{ engineStore.state.progress.total ? `${engineStore.state.progress.index || 0} / ${engineStore.state.progress.total}` : '' }}</span>
            <b>{{ pct }}%</b>
          </div>
        </div>
        <button
          type="button"
          class="ui-btn danger lg block"
          :disabled="engineStore.state.cancelling"
          @click="engineStore.cancelScan()"
        >
          <AppIcon name="stop" :size="15" /> {{ engineStore.state.cancelling ? '正在取消…' : '取消检测' }}
        </button>
        <div class="text-[11.5px] opacity-80">检测期间请保持屏幕常亮；切到后台可能会被系统暂停</div>
      </section>
    </template>

    <!-- Result View -->
    <template v-else-if="scan && resultSummary">
      <section class="ui-card p-4 space-y-3">
        <div class="flex items-start gap-3">
          <span
            class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            :style="{
              background: scan.recommended ? 'var(--ui-ok-bg)' : 'var(--ui-warn-bg)',
              color: scan.recommended ? 'var(--ui-ok-ink)' : 'var(--ui-warn-ink)',
            }"
          >
            <AppIcon :name="scan.recommended ? 'checkCircle' : 'alert'" :size="20" />
          </span>
          <div class="min-w-0">
            <b class="block text-[14.5px]">{{ scan.recommended ? '检测完成，推荐清单已生成' : '检测完成，但本轮没有可用地址' }}</b>
            <span class="block text-[12px] mt-0.5" style="color: var(--ui-muted);">
              {{ scan.recommended ? '到「规则」页核对推荐节点，然后启用本地 DNS 加速。' : '已保留上次推荐；可点上方「调整」修改设置后重试。' }}
            </span>
          </div>
        </div>

        <div v-if="scan.recommended" class="grid grid-cols-4 gap-2 p-2.5 rounded-xl text-center" style="background: var(--ui-surface-subtle);">
          <div><b class="block font-mono text-[15px]">{{ resultSummary.recCount }}</b><span class="text-[11px]" style="color: var(--ui-muted);">条推荐</span></div>
          <div><b class="block font-mono text-[15px]">{{ resultSummary.recDomains }}</b><span class="text-[11px]" style="color: var(--ui-muted);">个域名</span></div>
          <div><b class="block font-mono text-[15px]">{{ resultSummary.recServers }}</b><span class="text-[11px]" style="color: var(--ui-muted);">服务器</span></div>
          <div><b class="block font-mono text-[15px]">{{ resultSummary.secs }}s</b><span class="text-[11px]" style="color: var(--ui-muted);">耗时</span></div>
        </div>

        <div class="text-[11.5px]" style="color: var(--ui-muted);">
          写入模式 {{ resultSummary.modeTxt }} · {{ resultSummary.speedTxt }}
        </div>

        <div class="grid grid-cols-2 gap-2">
          <button
            v-if="scan.recommended"
            type="button"
            class="ui-btn brand"
            @click="mobileStore.openRules('recommend')"
          >
            <AppIcon name="list" :size="15" /> 查看规则启用
          </button>
          <button
            v-else
            type="button"
            class="ui-btn brand"
            @click="mobileStore.openSheet({ type: 'scanConfig' })"
          >
            <AppIcon name="sliders" :size="15" /> 调整设置
          </button>
          <button type="button" class="ui-btn secondary" @click="mobileStore.startScan()">
            <AppIcon name="refresh" :size="15" /> 重新检测
          </button>
        </div>
      </section>

      <!-- Recommended Servers Accordion -->
      <template v-if="grouped.groups.length">
        <div class="flex items-center justify-between px-1 text-[12.5px]">
          <b>推荐服务器</b>
          <span style="color: var(--ui-muted);">{{ grouped.groups.length }} 个节点 · {{ resultSummary.recDomains }} 个域名</span>
        </div>
        <div class="space-y-2.5">
          <article v-for="g in grouped.groups" :key="g.ip" class="ui-card overflow-hidden">
            <button
              type="button"
              class="w-full flex items-center gap-2.5 px-3.5 py-3 border-0 bg-transparent text-left cursor-pointer"
              :aria-expanded="mobileStore.state.openServer === g.ip"
              @click="mobileStore.state.openServer = mobileStore.state.openServer === g.ip ? null : g.ip"
            >
              <StatusBadge :tone="g.family === 6 ? 'v6' : 'v4'">IPv{{ g.family }}</StatusBadge>
              <div class="min-w-0 flex-1">
                <b class="block font-mono text-[13.5px] truncate">{{ g.ip }}</b>
                <small class="text-[11.5px]" style="color: var(--ui-muted);">
                  {{ g.members.length }} 个域名<template v-if="g.minMs != null"> · {{ g.minMs === g.maxMs ? `${g.minMs} ms` : `${g.minMs}–${g.maxMs} ms` }}</template>
                </small>
              </div>
              <AppIcon
                name="chevron"
                :size="16"
                class="transition-transform"
                :class="{ 'rotate-180': mobileStore.state.openServer === g.ip }"
                style="color: var(--ui-muted);"
              />
            </button>

            <div v-if="mobileStore.state.openServer === g.ip" class="border-t divide-y" style="border-color: var(--ui-border);">
              <button
                v-for="{ res, row } in g.members"
                :key="res.domain"
                type="button"
                class="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 border-0 bg-transparent text-left cursor-pointer"
                @click="mobileStore.openSheet({ type: 'candidate', domain: res.domain })"
              >
                <div class="min-w-0">
                  <div class="font-mono text-[12.5px] font-semibold truncate">{{ res.domain }}</div>
                  <div class="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px]" style="color: var(--ui-muted);">
                    <span>{{ res.role }}</span>
                    <span v-if="row?.ms != null" class="font-mono" :class="latTone(row.ms) ? `lat-${latTone(row.ms)}` : ''">{{ row.ms }} ms</span>
                    <span v-if="row?.multiKbps" style="color: var(--ui-violet-ink);">{{ row.multiThreads || 4 }}线程 {{ fmtKbps(row.multiKbps) }}</span>
                    <span v-else-if="row?.kbps" style="color: var(--ui-violet-ink);">单线程 {{ fmtKbps(row.kbps) }}</span>
                  </div>
                </div>
                <AppIcon name="chevronRight" :size="15" style="color: var(--ui-faint);" />
              </button>
            </div>
          </article>
        </div>
      </template>

      <!-- Unselected Domains -->
      <template v-if="grouped.unselected.length">
        <div class="flex items-center justify-between px-1 text-[12.5px]">
          <b>未选出节点的域名</b>
          <span style="color: var(--ui-muted);">{{ grouped.unselected.length }} 个</span>
        </div>
        <div class="ui-card divide-y overflow-hidden" style="border-color: var(--ui-border);">
          <button
            v-for="u in grouped.unselected"
            :key="u.domain"
            type="button"
            class="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 border-0 bg-transparent text-left cursor-pointer"
            @click="mobileStore.openSheet({ type: 'candidate', domain: u.domain })"
          >
            <div class="min-w-0">
              <div class="font-mono text-[12.5px] font-semibold truncate">{{ u.domain }}</div>
              <div class="text-[11px]" style="color: var(--ui-muted);">{{ u.role }} · 候选 {{ u.totalCandidates }} · 存活 {{ u.aliveCandidates }}</div>
            </div>
            <StatusBadge :tone="u.reason === '当前模式跳过' ? 'warn' : 'bad'">
              {{ u.reason === '当前模式跳过' ? '模式跳过' : '无可用' }}
            </StatusBadge>
          </button>
        </div>
      </template>

      <!-- Full Scan Log Entry -->
      <button type="button" class="ui-card w-full p-3 flex items-center gap-3 text-left cursor-pointer border" @click="mobileStore.openSheet({ type: 'scanlog' })">
        <span class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style="background: var(--ui-surface-subtle); color: var(--ui-muted);">
          <AppIcon name="terminal" :size="17" />
        </span>
        <span class="min-w-0 flex-1">
          <b class="block text-[13.5px]">检测日志</b>
          <small class="text-[11.5px]" style="color: var(--ui-muted);">{{ engineStore.logLines.value.length }} 行 · 查看完整输出</small>
        </span>
        <AppIcon name="chevronRight" :size="16" style="color: var(--ui-faint);" />
      </button>
    </template>

    <!-- Idle View -->
    <template v-else>
      <section class="rounded-3xl p-5 text-white text-center space-y-3.5" style="background: var(--ui-hero-grad); box-shadow: var(--ui-shadow-anchor);">
        <div class="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider opacity-85">
          <AppIcon name="sparkles" :size="13" /> NIKKE GLOBAL · CDN ROUTE OPTIMIZER
        </div>
        <h2 class="m-0 text-[20px] font-extrabold leading-snug">让每一次登录与更新，<br />都走最快的节点。</h2>
        <p class="m-0 text-[12.5px] opacity-90 leading-relaxed">
          并行查询系统 DNS、公共 DNS 与 DoH，逐一校验 TLS 证书、延迟与真实下载吞吐，生成推荐节点。
        </p>
        <div class="flex justify-center py-1">
          <RadarPulse :active="false" :size="140" />
        </div>
        <div class="flex flex-wrap justify-center gap-1.5 text-[11.5px]">
          <span class="px-2.5 py-1 rounded-full bg-white/15">{{ domains.length }} 个加速域名</span>
          <span class="px-2.5 py-1 rounded-full bg-white/15">TLS 证书校验</span>
          <span class="px-2.5 py-1 rounded-full bg-white/15">{{ st?.ipv6Available !== false ? 'IPv4 / IPv6 双栈' : '仅 IPv4' }}</span>
        </div>
        <button
          type="button"
          class="w-full py-2.5 px-4 rounded-xl font-bold text-[14px] border-0 cursor-pointer flex items-center justify-center gap-2 bg-white text-[#1d4ed8] disabled:opacity-50"
          :disabled="!selectedCount"
          @click="mobileStore.startScan()"
        >
          <AppIcon name="play" :size="16" /> 开始检测
        </button>
        <div class="text-[11.5px] opacity-80">预计 {{ speed ? '约 1 分钟' : '约 30 秒' }} · 检测期间请保持屏幕常亮</div>
      </section>
    </template>

    <!-- Live Log Preview (Idle / Scanning) -->
    <section v-if="scanning || !scan" class="ui-card p-3.5 space-y-2">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 font-bold text-[13px]">
          <AppIcon name="terminal" :size="15" style="color: var(--ui-sky-ink);" />
          <span>实时日志</span>
          <span class="text-[11.5px] font-mono font-normal" style="color: var(--ui-muted);">{{ engineStore.logLines.value.length }} 行</span>
        </div>
        <button
          type="button"
          class="inline-flex items-center gap-0.5 text-[12px] font-semibold border-0 bg-transparent cursor-pointer"
          style="color: var(--ui-sky-ink);"
          @click="mobileStore.openSheet({ type: 'scanlog' })"
        >
          展开 <AppIcon name="chevronRight" :size="13" />
        </button>
      </div>
      <div class="ui-log-dark rounded-xl p-2.5 font-mono text-[11.5px] leading-relaxed" style="background: var(--ui-console-bg); color: var(--ui-console-text); border: 1px solid var(--ui-console-border);">
        <template v-if="logTail.length">
          <div v-for="(line, i) in logTail" :key="i" class="truncate" :class="logClass(line)">{{ line }}</div>
        </template>
        <div v-else class="text-center py-3" style="color: var(--ui-console-muted);">
          {{ scanning ? '正在检测中，日志会实时滚动显示' : '检测日志会实时显示在这里' }}
        </div>
      </div>
    </section>
  </div>
</template>
