<script setup lang="ts">
import { computed } from 'vue';
import { desktopStore, type DesktopPage } from '../stores/desktopStore';
import AppIcon from '@/shared/components/AppIcon.vue';

const props = defineProps<{ page: DesktopPage }>();

const action = computed(() =>
  desktopStore.state.action?.page === props.page ? desktopStore.state.action : null,
);

const toneClass = computed(() => {
  const s = action.value?.status;
  if (s === 'ok') return 'ok';
  if (s === 'error') return 'danger';
  if (s === 'warn' || s === 'cancelled') return 'warn';
  return 'info';
});
</script>

<template>
  <section v-if="action" class="action-card ui-banner flex-col gap-2.5 shrink-0" :class="toneClass">
    <div class="flex items-start justify-between gap-3 w-full">
      <div class="flex items-start gap-2.5 min-w-0">
        <span v-if="action.status === 'running'" class="ui-spinner mt-1 shrink-0" />
        <AppIcon
          v-else
          :name="action.status === 'ok' ? 'checkCircle' : action.status === 'error' ? 'alert' : 'info'"
          :size="17"
          class="mt-0.5"
        />
        <div class="min-w-0">
          <div class="font-bold text-[13.5px]">{{ action.title }}</div>
          <div class="text-[12.5px] opacity-90 mt-0.5">{{ action.message }}</div>
        </div>
      </div>
      <button
        v-if="action.status !== 'running'"
        type="button"
        class="ui-btn ghost sm"
        @click="desktopStore.state.action = null"
      >
        <AppIcon name="x" :size="13" /> 关闭
      </button>
    </div>
    <div
      v-if="action.log?.length"
      class="action-log w-full max-h-36 overflow-y-auto rounded-lg px-3 py-2 font-mono text-[12px] leading-relaxed"
      style="background: var(--ui-console-bg); color: var(--ui-console-text); border: 1px solid var(--ui-console-border);"
    >
      <div v-for="(line, i) in action.log" :key="i" class="whitespace-pre-wrap break-all">{{ line }}</div>
    </div>
  </section>
</template>
