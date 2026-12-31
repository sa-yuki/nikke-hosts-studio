<script setup lang="ts">
import { computed } from 'vue';
import { mobileStore } from '../../stores/mobileStore';
import { engineStore } from '@/shared/stores/engineStore';
import { certInfo, fmtKbps, latTone } from '@/shared/utils/format';
import AppIcon from '@/shared/components/AppIcon.vue';
import StatusBadge from '@/shared/components/StatusBadge.vue';

const res = computed(() => engineStore.state.defaults);
const busy = computed(() => engineStore.state.defaultsBusy);
const prog = computed(() => engineStore.state.defaultsProgress);
const abnormal = computed(() => (res.value?.bad || 0) + (res.value?.dead || 0) + (res.value?.timeout || 0));

async function runReadOnlyCheck() {
  await engineStore.runCheckDefaults({
    completeMessage: (r) => `${r.summary || '体检完成'}`,
    onCompleteToastAction: (r) =>
      r.bad || r.dead || r.timeout
        ? { label: '去检测优选', onClick: () => mobileStore.navTo('scan') }
        : null,
  });
}
</script>

<template>
  <div class="space-y-3.5 pb-2">
    <section class="ui-card p-4 space-y-3">
      <div class="flex items-start justify-between gap-2">
        <div>
          <b class="block text-[14.5px]">默认地址体检（只读）</b>
          <p class="m-0 mt-0.5 text-[12px]" style="color: var(--ui-muted);">
            检查内置默认地址的 TCP 443 延迟、TLS 证书链与下载速度；移动端不修改系统 hosts，发现异常可去「检测」页生成新规则。
          </p>
        </div>
        <StatusBadge tone="info">只读</StatusBadge>
      </div>

      <div v-if="busy" class="space-y-1">
        <div class="h-1.5 rounded-full overflow-hidden" style="background: var(--ui-surface-subtle);">
          <div class="h-full rounded-full transition-all" :style="{ width: `${Math.round(prog.percent || 0)}%`, background: 'var(--ui-hero-grad)' }" />
        </div>
        <div class="flex justify-between text-[11.5px]" style="color: var(--ui-muted);">
          <span>{{ prog.message || '正在体检默认地址…' }}</span>
          <span class="font-mono">{{ Math.round(prog.percent || 0) }}%</span>
        </div>
      </div>

      <button
        v-if="busy"
        type="button"
        class="ui-btn danger block"
        @click="engineStore.cancelScan()"
      >
        <AppIcon name="stop" :size="15" /> 取消体检
      </button>
      <button
        v-else
        type="button"
        class="ui-btn brand block"
        data-action="mobile-check-defaults"
        @click="runReadOnlyCheck"
      >
        <AppIcon :name="res ? 'refresh' : 'play'" :size="15" />
        {{ res ? '重新体检' : '开始默认地址体检' }}
      </button>
    </section>

    <template v-if="res">
      <section class="ui-card p-4 space-y-2.5">
        <div class="flex flex-wrap items-center gap-1.5">
          <StatusBadge tone="ok">可用 {{ res.ok }}</StatusBadge>
          <StatusBadge v-if="res.bad" tone="bad">异常 {{ res.bad }}</StatusBadge>
          <StatusBadge v-if="res.dead" tone="muted">不通 {{ res.dead }}</StatusBadge>
          <StatusBadge v-if="res.timeout" tone="warn">超时 {{ res.timeout }}</StatusBadge>
        </div>
        <div class="ui-banner text-[12px]" :class="abnormal ? 'warn' : 'ok'">
          <AppIcon :name="abnormal ? 'alert' : 'checkCircle'" :size="15" class="mt-0.5" />
          <span>{{ abnormal ? '部分默认节点存在异常，建议前往「检测」页重新优选并应用本地 DNS 规则。' : '当前内置默认地址连接与证书状态均正常。' }}</span>
        </div>
        <button v-if="abnormal" type="button" class="ui-btn secondary block sm" @click="mobileStore.navTo('scan')">
          <AppIcon name="target" :size="14" /> 前往「检测」页重新优选
        </button>
      </section>

      <div class="ui-card divide-y overflow-hidden" style="border-color: var(--ui-border);">
        <div v-for="(row, idx) in (res.rows || [])" :key="`${row.domain}-${row.ip}-${idx}`" class="p-3 space-y-1 text-[12.5px]">
          <div class="flex items-center justify-between gap-2">
            <span class="font-mono font-semibold truncate">{{ row.domain }}</span>
            <StatusBadge :tone="certInfo(row).tone">{{ certInfo(row).label }}</StatusBadge>
          </div>
          <div class="flex flex-wrap items-center gap-2 font-mono text-[11.5px]" style="color: var(--ui-muted);">
            <span>{{ row.ip }}</span>
            <span :class="latTone(row.ms) ? `lat-${latTone(row.ms)}` : ''">{{ row.ms != null ? `${row.ms}ms` : '不通' }}</span>
            <span v-if="row.kbps" style="color: var(--ui-violet-ink);">{{ fmtKbps(row.kbps) }}</span>
          </div>
          <div v-if="row.note" class="text-[11px]" style="color: var(--ui-warn-ink);">{{ row.note }}</div>
        </div>
      </div>

      <button type="button" class="ui-card w-full p-3 flex items-center justify-between border cursor-pointer" @click="mobileStore.openSheet({ type: 'scanlog', source: 'defaults' })">
        <span class="inline-flex items-center gap-2 text-[13px] font-semibold">
          <AppIcon name="terminal" :size="15" /> 查看体检日志（{{ engineStore.defaultsLogLines.value.length }} 行）
        </span>
        <AppIcon name="chevronRight" :size="15" style="color: var(--ui-faint);" />
      </button>
    </template>
  </div>
</template>
