<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import AppIcon from './AppIcon.vue';
import { logClass } from '../utils/format';
import { copyText } from '../composables/useClipboard';
import type { LogEntry } from '../stores/engineStore';

const props = withDefaults(defineProps<{
  lines?: string[];
  entries?: LogEntry[];
  seq?: number;
  title?: string;
  bodyId?: string;
  emptyTitle?: string;
  emptyDesc?: string;
  emptyIcon?: 'terminal' | 'wifi' | 'pulse';
}>(), {
  lines: () => [],
  entries: undefined,
  seq: undefined,
  title: 'engine · 实时日志',
  bodyId: 'log-body',
  emptyTitle: '日志会实时显示在这里',
  emptyDesc: '',
  emptyIcon: 'terminal',
});

const bodyEl = ref<HTMLElement | null>(null);
const autoFollow = ref(true);
const lineCount = computed(() => (props.entries ? props.entries.length : props.lines.length));

function onBodyScroll() {
  const el = bodyEl.value;
  if (!el) return;
  autoFollow.value = el.scrollHeight - el.scrollTop - el.clientHeight < 28;
}

watch(
  [() => props.seq, () => props.entries, () => props.lines, lineCount],
  async () => {
    if (!lineCount.value) {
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
  if (!lineCount.value) return;
  const text = props.entries
    ? props.entries.map((entry) => entry.text).join('\n')
    : props.lines.join('\n');
  copyText(text, '日志已复制');
}
</script>

<template>
  <section class="ui-console">
    <header class="ui-console-head">
      <div class="flex items-center gap-2 min-w-0">
        <AppIcon name="terminal" :size="14" />
        <span class="font-mono font-medium truncate" style="color: var(--ui-console-title);">{{ title }}</span>
        <span class="ui-console-chip px-1.5 py-0.5 rounded text-[11px] font-mono">
          {{ lineCount }} 行
        </span>
      </div>
      <button
        type="button"
        class="ui-console-btn inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[12px] disabled:opacity-40 cursor-pointer border-0 transition-colors"
        data-action="copy-log"
        :disabled="!lineCount"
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
      <template v-if="entries && entries.length">
        <div
          v-for="entry in entries"
          :key="entry.id"
          class="log-line"
          :class="entry.cls"
        >{{ entry.text || ' ' }}</div>
      </template>
      <template v-else-if="!entries && lines.length">
        <div
          v-for="(line, idx) in lines"
          :key="idx"
          class="log-line"
          :class="logClass(line)"
        >{{ line || ' ' }}</div>
      </template>
      <div v-else class="flex flex-col items-center justify-center text-center h-full min-h-[160px] px-6 py-8 gap-2" style="color: var(--ui-console-muted);">
        <span class="ui-console-chip w-10 h-10 rounded-xl flex items-center justify-center">
          <AppIcon :name="emptyIcon" :size="20" />
        </span>
        <b class="text-[13.5px] font-semibold" style="color: var(--ui-console-title);">{{ emptyTitle }}</b>
        <span v-if="emptyDesc" class="text-[12.5px] max-w-[440px] leading-relaxed" style="color: var(--ui-console-muted);">{{ emptyDesc }}</span>
      </div>
    </div>
  </section>
</template>
