<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import AppIcon from './AppIcon.vue';
import { logClass } from '../utils/format';
import { copyText } from '../composables/useClipboard';

const props = withDefaults(defineProps<{
  lines: string[];
  seq?: number;
  title?: string;
  bodyId?: string;
  emptyTitle?: string;
  emptyDesc?: string;
  emptyIcon?: 'terminal' | 'wifi' | 'pulse';
}>(), {
  seq: undefined,
  title: 'engine · 实时日志',
  bodyId: 'log-body',
  emptyTitle: '日志会实时显示在这里',
  emptyDesc: '',
  emptyIcon: 'terminal',
});

const bodyEl = ref<HTMLElement | null>(null);
const autoFollow = ref(true);

function onBodyScroll() {
  const el = bodyEl.value;
  if (!el) return;
  autoFollow.value = el.scrollHeight - el.scrollTop - el.clientHeight < 28;
}

watch(
  [() => props.seq, () => props.lines, () => props.lines.length],
  async () => {
    if (!props.lines.length) {
      autoFollow.value = true;
      return;
    }
    if (!autoFollow.value) return;
    await nextTick();
    const el = bodyEl.value;
    if (el && autoFollow.value) el.scrollTop = el.scrollHeight;
  },
);

function handleCopy() {
  if (!props.lines.length) return;
  copyText(props.lines.join('\n'), '日志已复制');
}
</script>

<template>
  <section class="ui-console">
    <header class="ui-console-head">
      <div class="flex items-center gap-2 min-w-0">
        <AppIcon name="terminal" :size="14" />
        <span class="font-mono font-medium text-[#cbd5e1] truncate">{{ title }}</span>
        <span class="px-1.5 py-0.5 rounded bg-white/10 text-[11px] font-mono text-[#cbd5e1]">
          {{ lines.length }} 行
        </span>
      </div>
      <button
        type="button"
        class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[12px] text-[#cbd5e1] hover:bg-white/10 disabled:opacity-40 cursor-pointer border-0 bg-transparent transition-colors"
        data-action="copy-log"
        :disabled="!lines.length"
        @click="handleCopy"
      >
        <AppIcon name="copy" :size="13" />
        <span>复制日志</span>
      </button>
    </header>
    <div
      :id="bodyId"
      ref="bodyEl"
      class="console-body"
      tabindex="0"
      role="region"
      :aria-label="title"
      @scroll="onBodyScroll"
    >
      <template v-if="lines.length">
        <div
          v-for="(line, idx) in lines"
          :key="idx"
          class="log-line"
          :class="logClass(line)"
        >{{ line || ' ' }}</div>
      </template>
      <div v-else class="flex flex-col items-center justify-center text-center h-full min-h-[160px] px-6 py-8 text-[#94a3b8] gap-2">
        <span class="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center text-[#94a3b8]">
          <AppIcon :name="emptyIcon" :size="20" />
        </span>
        <b class="text-[13.5px] font-semibold text-[#e2e8f0]">{{ emptyTitle }}</b>
        <span v-if="emptyDesc" class="text-[12.5px] max-w-[440px] leading-relaxed text-[#94a3b8]">{{ emptyDesc }}</span>
      </div>
    </div>
  </section>
</template>
