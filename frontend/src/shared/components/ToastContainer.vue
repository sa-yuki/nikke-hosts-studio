<script setup lang="ts">
import { useToast } from '../composables/useToast';
import AppIcon from './AppIcon.vue';

const { toasts, dismissToast } = useToast();

function iconOf(tone: string) {
  if (tone === 'ok') return 'checkCircle';
  if (tone === 'warn' || tone === 'error') return 'alert';
  return 'info';
}
</script>

<template>
  <div class="ui-toast-root" aria-live="polite">
    <div
      v-for="item in toasts"
      :key="item.id"
      class="ui-toast"
      :class="item.tone"
    >
      <AppIcon :name="iconOf(item.tone)" :size="16" />
      <span class="flex-1 min-w-0">{{ item.text }}</span>
      <button
        v-if="item.action"
        type="button"
        class="ui-toast-action px-2 py-1 rounded-md text-[12px] font-semibold cursor-pointer border-0 shrink-0"
        @click="item.action.onClick(); dismissToast(item.id)"
      >
        {{ item.action.label }}
      </button>
    </div>
  </div>
</template>
