<script setup lang="ts">
import { onMounted, onUnmounted, nextTick, watch, ref } from 'vue';
import AppIcon, { type IconName } from './AppIcon.vue';
import { syncScrollAffordances } from '../composables/useScrollAffordance';

const props = withDefaults(defineProps<{
  open: boolean;
  title: string;
  sub?: string;
  icon?: IconName;
  width?: string;
}>(), {
  sub: '',
  icon: 'sliders',
  width: '480px',
});

const emit = defineEmits<{ close: [] }>();
const rootEl = ref<HTMLElement | null>(null);

function onKeydown(e: KeyboardEvent) {
  if (props.open && e.key === 'Escape') emit('close');
}

watch(() => props.open, async (val) => {
  if (val) {
    await nextTick();
    syncScrollAffordances(rootEl.value);
  }
});

onMounted(() => window.addEventListener('keydown', onKeydown));
onUnmounted(() => window.removeEventListener('keydown', onKeydown));
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      ref="rootEl"
      class="fixed inset-0 z-50 flex justify-end"
      style="background: var(--ui-mask-bg); backdrop-filter: blur(3px);"
      @click.self="emit('close')"
    >
      <aside
        role="dialog"
        aria-modal="true"
        class="h-full max-w-[92vw] flex flex-col border-l"
        :style="{ width, background: 'var(--ui-surface)', borderColor: 'var(--ui-border-strong)', boxShadow: 'var(--ui-shadow-pop)' }"
      >
        <header class="flex items-start gap-3 px-5 py-4 border-b shrink-0" style="border-color: var(--ui-border);">
          <div class="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style="background: var(--ui-sky-bg); color: var(--ui-sky-ink);">
            <AppIcon :name="icon" :size="17" />
          </div>
          <div class="min-w-0 flex-1">
            <h2 class="m-0 text-[15px] font-bold leading-snug" style="color: var(--ui-ink);">{{ title }}</h2>
            <p v-if="sub" class="m-0 mt-0.5 text-[12px]" style="color: var(--ui-muted);">{{ sub }}</p>
          </div>
          <button
            type="button"
            class="w-8 h-8 rounded-lg flex items-center justify-center border-0 bg-transparent cursor-pointer"
            style="color: var(--ui-muted);"
            aria-label="关闭抽屉"
            @click="emit('close')"
          >
            <AppIcon name="x" :size="16" />
          </button>
        </header>
        <div class="flex-1 min-h-0 overflow-y-auto px-5 py-4 scroll-pane space-y-4">
          <slot />
        </div>
        <footer
          v-if="$slots.footer"
          class="flex items-center justify-between gap-3 px-5 py-3.5 border-t shrink-0"
          style="border-color: var(--ui-border); background: var(--ui-surface-subtle);"
        >
          <slot name="footer" />
        </footer>
      </aside>
    </div>
  </Teleport>
</template>
