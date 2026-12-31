<script setup lang="ts">
import { computed } from 'vue';
import { desktopStore } from '../../stores/desktopStore';
import { engineStore } from '@/shared/stores/engineStore';
import { groupByIP } from '@/shared/selectors/engine';
import { fmtRate, ipRates, RATE_STATES, SERVICE_STATUS_LABELS, timeLabel } from '@/shared/selectors/network';
import AppIcon from '@/shared/components/AppIcon.vue';
import StatusBadge from '@/shared/components/StatusBadge.vue';

const monitor = computed(() => desktopStore.state.desktop?.monitor || { running: false, status: 'stopped' });
const monitorBusy = computed(() => desktopStore.state.monitorBusy || monitor.value.status === 'starting');
const monitorStopping = computed(() => desktopStore.state.monitorStopping || monitor.value.status === 'stopping');
const rateValid = computed(() => monitor.value.running && RATE_STATES.has(monitor.value.status));
const ratesByIp = computed(() => ipRates(monitor.value));
const hostGroups = computed(() => groupByIP(engineStore.state.st?.current || []));

const kpiMetrics = computed<Array<[string, number | null | undefined]>>(() => [
  ['合计', monitor.value.totalBps],
  ['游戏', monitor.value.gameBps],
  ['启动器', monitor.value.launcherBps],
  ['已配置 IP', monitor.value.configuredBps],
  ['其他目标', monitor.value.otherBps],
]);

const sparklinePoints = computed(() => {
  const hist = desktopStore.state.monitorHistory;
  if (hist.length < 2) return '';
  const values = hist.slice(-60).map((p) => Math.max(0, Number(p.bps) || 0));
  const max = Math.max(1048576, ...values);
  return values
    .map((n, i) => `${(i * 300) / Math.max(1, values.length - 1)},${44 - (n * 40) / max}`)
    .join(' ');
});
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto space-y-3.5 scroll-pane pr-0.5">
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

      <div class="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
        <div
          v-for="[label, val] in kpiMetrics"
          :key="label"
          class="p-3 rounded-xl border"
          style="background: var(--ui-surface-subtle); border-color: var(--ui-border);"
        >
          <div class="text-[11.5px]" style="color: var(--ui-muted);">{{ label }}</div>
          <div class="mt-1 font-mono text-[15px] font-bold" style="color: var(--ui-ink);">
            {{ fmtRate(rateValid ? val : null) }}
          </div>
        </div>
      </div>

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
</template>
