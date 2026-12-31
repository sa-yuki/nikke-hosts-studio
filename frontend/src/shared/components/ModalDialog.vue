<script setup lang="ts">
import { onUnmounted, nextTick, watch, ref } from 'vue';
import AppIcon, { type IconName } from './AppIcon.vue';
import { syncScrollAffordances } from '../composables/useScrollAffordance';

const props = withDefaults(defineProps<{
  open: boolean;
  icon?: IconName;
  tone?: 'default' | 'danger' | 'warn' | 'info';
  title: string;
  sub?: string;
  width?: 'md' | 'lg' | 'xl';
}>(), {
  icon: 'info',
  tone: 'default',
  sub: '',
  width: 'md',
});

const emit = defineEmits<{ close: [] }>();
const rootEl = ref<HTMLElement | null>(null);
const dialogEl = ref<HTMLElement | null>(null);
const titleId = `modal-title-${Math.random().toString(36).slice(2, 9)}`;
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
      dialogEl.value?.focus({ preventScroll: true });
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
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      ref="rootEl"
      class="fixed inset-0 z-50 flex items-center justify-center p-5"
      style="background: var(--ui-mask-bg); backdrop-filter: blur(4px);"
      @click.self="emit('close')"
    >
      <div
        ref="dialogEl"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="titleId"
        tabindex="-1"
        class="w-full max-h-[86vh] flex flex-col rounded-2xl border overflow-hidden outline-none"
        :class="{
          'max-w-[540px]': width === 'md',
          'max-w-[660px]': width === 'lg',
          'max-w-[780px]': width === 'xl',
        }"
        style="background: var(--ui-surface); border-color: var(--ui-border-strong); box-shadow: var(--ui-shadow-pop);"
      >
        <header class="flex items-start gap-3 px-5 py-4 border-b shrink-0" style="border-color: var(--ui-border);">
          <div
            class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            :style="{
              background: tone === 'danger' ? 'var(--ui-bad-bg)' : tone === 'warn' ? 'var(--ui-warn-bg)' : 'var(--ui-sky-bg)',
              color: tone === 'danger' ? 'var(--ui-bad-ink)' : tone === 'warn' ? 'var(--ui-warn-ink)' : 'var(--ui-sky-ink)',
            }"
          >
            <AppIcon :name="icon" :size="19" />
          </div>
          <div class="min-w-0 flex-1">
            <h2 :id="titleId" class="m-0 text-[15.5px] font-bold leading-snug" style="color: var(--ui-ink);">{{ title }}</h2>
            <p v-if="sub" class="m-0 mt-0.5 text-[12.5px]" style="color: var(--ui-muted);">{{ sub }}</p>
          </div>
          <button
            type="button"
            class="w-8 h-8 rounded-lg flex items-center justify-center border-0 bg-transparent cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
            style="color: var(--ui-muted);"
            aria-label="关闭"
            @click="emit('close')"
          >
            <AppIcon name="x" :size="16" />
          </button>
        </header>
        <div class="flex-1 min-h-0 overflow-y-auto px-5 py-4 scroll-pane space-y-3.5 text-[13.5px]">
          <slot />
        </div>
        <footer
          v-if="$slots.footer"
          class="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t shrink-0"
          style="border-color: var(--ui-border); background: var(--ui-surface-subtle);"
        >
          <slot name="footer" />
        </footer>
      </div>
    </div>
  </Teleport>
</template>
