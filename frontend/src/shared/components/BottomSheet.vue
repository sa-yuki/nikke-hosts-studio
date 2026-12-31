<script setup lang="ts">
import { onUnmounted, nextTick, watch, ref } from 'vue';
import AppIcon, { type IconName } from './AppIcon.vue';
import { syncScrollAffordances } from '../composables/useScrollAffordance';

const props = withDefaults(defineProps<{
  open: boolean;
  icon?: IconName;
  tone?: 'sky' | 'violet' | 'green' | 'amber' | 'muted';
  title: string;
  sub?: string;
  tall?: boolean;
}>(), {
  icon: 'info',
  tone: 'sky',
  sub: '',
  tall: false,
});

const emit = defineEmits<{ close: [] }>();
const rootEl = ref<HTMLElement | null>(null);
const sheetEl = ref<HTMLElement | null>(null);
const titleId = `sheet-title-${Math.random().toString(36).slice(2, 9)}`;
let listenerAttached = false;
let prevFocus: HTMLElement | null = null;

function onKeydown(e: KeyboardEvent) {
  if (props.open && e.key === 'Escape') emit('close');
}

function attachListener() {
  if (listenerAttached || typeof window === 'undefined') return;
  window.addEventListener('keydown', onKeydown);
  listenerAttached = true;
}

function detachListener() {
  if (!listenerAttached || typeof window === 'undefined') return;
  window.removeEventListener('keydown', onKeydown);
  listenerAttached = false;
}

watch(
  () => props.open,
  async (val) => {
    if (val) {
      prevFocus = typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
      attachListener();
      await nextTick();
      syncScrollAffordances(rootEl.value);
      sheetEl.value?.focus({ preventScroll: true });
    } else {
      detachListener();
      if (prevFocus && prevFocus.isConnected) {
        prevFocus.focus({ preventScroll: true });
      }
      prevFocus = null;
    }
  },
  { immediate: true },
);

onUnmounted(() => detachListener());

const toneStyles: Record<string, { bg: string; fg: string }> = {
  sky: { bg: 'var(--ui-sky-bg)', fg: 'var(--ui-sky-ink)' },
  violet: { bg: 'var(--ui-violet-bg)', fg: 'var(--ui-violet-ink)' },
  green: { bg: 'var(--ui-ok-bg)', fg: 'var(--ui-ok-ink)' },
  amber: { bg: 'var(--ui-warn-bg)', fg: 'var(--ui-warn-ink)' },
  muted: { bg: 'var(--ui-surface-subtle)', fg: 'var(--ui-muted)' },
};
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      ref="rootEl"
      class="fixed inset-0 z-50 flex items-end justify-center"
      style="background: var(--ui-mask-bg); backdrop-filter: blur(3px);"
      @click.self="emit('close')"
    >
      <section
        ref="sheetEl"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="titleId"
        tabindex="-1"
        class="w-full max-w-[540px] flex flex-col rounded-t-3xl border-t overflow-hidden outline-none"
        :class="tall ? 'ui-sheet-tall' : 'ui-sheet-auto'"
        style="background: var(--ui-surface); border-color: var(--ui-border-strong); box-shadow: var(--ui-shadow-pop); padding-bottom: env(safe-area-inset-bottom, 0px);"
      >
        <div class="flex justify-center pt-2.5 pb-1 shrink-0">
          <span class="w-10 h-1 rounded-full" style="background: var(--ui-border-strong);" />
        </div>
        <header class="flex items-start gap-3 px-4 pt-1 pb-3 border-b shrink-0" style="border-color: var(--ui-border);">
          <span
            class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            :style="{ background: toneStyles[tone].bg, color: toneStyles[tone].fg }"
          >
            <AppIcon :name="icon" :size="18" />
          </span>
          <div class="min-w-0 flex-1">
            <h2 :id="titleId" class="m-0 text-[15.5px] font-bold leading-snug" style="color: var(--ui-ink);">{{ title }}</h2>
            <p v-if="sub" class="m-0 mt-0.5 text-[12px]" style="color: var(--ui-muted);">{{ sub }}</p>
          </div>
          <button
            type="button"
            class="w-8 h-8 rounded-full flex items-center justify-center border-0 cursor-pointer shrink-0"
            style="background: var(--ui-surface-subtle); color: var(--ui-muted);"
            aria-label="关闭"
            @click="emit('close')"
          >
            <AppIcon name="x" :size="15" />
          </button>
        </header>
        <div class="m-sheet-body flex-1 min-h-0 overflow-y-auto px-4 py-3.5 space-y-3">
          <slot />
        </div>
        <footer
          v-if="$slots.footer"
          class="px-4 py-3 border-t flex flex-col gap-2 shrink-0"
          style="border-color: var(--ui-border); background: var(--ui-surface);"
        >
          <slot name="footer" />
        </footer>
      </section>
    </div>
  </Teleport>
</template>
