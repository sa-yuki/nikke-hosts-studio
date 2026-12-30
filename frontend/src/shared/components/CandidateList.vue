<script setup lang="ts">
import { computed } from 'vue';
import type { CandidateRow } from '../types';
import { SOURCE_LABEL } from '../constants/domains';
import { certInfo, fmtKbps, latTone, stabilityInfo } from '../utils/format';
import StatusBadge from './StatusBadge.vue';

const props = defineProps<{
  rows: CandidateRow[];
  selected?: string[];
}>();

function speedLabel(r: CandidateRow): string {
  if (r.multiKbps) {
    const base = `${fmtKbps(r.multiKbps)} ×${r.multiThreads || 4}`;
    return r.kbps ? `${base} (单 ${fmtKbps(r.kbps)})` : base;
  }
  return r.kbps ? `单线程 ${fmtKbps(r.kbps)}` : '';
}

const rowViews = computed(() => {
  const sel = new Set(props.selected || []);
  return props.rows.map((row) => ({
    row,
    isSelected: sel.has(row.ip),
    tone: latTone(row.ms),
    cert: certInfo(row),
    stability: stabilityInfo(row),
    speedText: speedLabel(row),
  }));
});
</script>

<template>
  <div class="space-y-1.5">
    <div
      v-for="{ row: r, isSelected, tone, cert, stability, speedText } in rowViews"
      :key="`${r.family}-${r.ip}`"
      class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-[12.5px]"
      :style="{
        background: isSelected ? 'var(--ui-ok-bg)' : 'var(--ui-surface-subtle)',
        borderColor: isSelected ? 'var(--ui-ok-border)' : 'var(--ui-border)',
      }"
    >
      <div class="flex flex-wrap items-center gap-1.5 min-w-0">
        <StatusBadge :tone="r.family === 6 ? 'v6' : 'v4'">IPv{{ r.family === 6 ? 6 : 4 }}</StatusBadge>
        <span class="font-mono font-semibold break-all" style="color: var(--ui-ink);">{{ r.ip }}</span>
        <span
          v-for="src in (r.sources || [])"
          :key="src"
          class="px-1.5 py-0.5 rounded text-[11px] font-medium"
          :style="{
            background: src === 'hosts' ? 'var(--ui-ok-bg)' : (src.startsWith('dynamic_v6') || src === 'v6seed' ? 'var(--ui-violet-bg)' : 'var(--ui-surface)'),
            color: src === 'hosts' ? 'var(--ui-ok-ink)' : (src.startsWith('dynamic_v6') || src === 'v6seed' ? 'var(--ui-violet-ink)' : 'var(--ui-muted)'),
            border: '1px solid var(--ui-border)',
          }"
        >
          {{ SOURCE_LABEL[src] || src }}
        </span>
      </div>

      <div class="flex flex-wrap items-center gap-1.5">
        <span class="font-mono text-[12px]" :class="tone ? `lat-${tone}` : ''">
          {{ r.ms != null ? `${r.ms}ms` : '—' }}
        </span>
        <StatusBadge :tone="cert.tone" :title="cert.title">
          {{ cert.label }}
        </StatusBadge>
        <StatusBadge
          v-if="stability"
          :tone="stability.tone"
          :title="stability.title"
        >
          {{ stability.label }}
        </StatusBadge>
        <StatusBadge v-if="speedText" tone="violet">
          {{ speedText }}
        </StatusBadge>
      </div>
    </div>
  </div>
</template>
