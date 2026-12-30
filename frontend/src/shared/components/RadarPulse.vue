<script setup lang="ts">
import AppIcon from './AppIcon.vue';

withDefaults(defineProps<{
  active?: boolean;
  percent?: number;
  size?: number;
}>(), {
  active: false,
  percent: 0,
  size: 136,
});
</script>

<template>
  <div
    class="relative inline-flex items-center justify-center rounded-full select-none"
    :style="{ width: `${size}px`, height: `${size}px` }"
  >
    <span
      class="absolute inset-0 rounded-full border border-white/25"
      :class="{ 'animate-ping': active }"
      style="animation-duration: 2.4s;"
    />
    <span class="absolute inset-3 rounded-full border border-white/25" />
    <span class="absolute inset-6 rounded-full border border-white/20" />
    <div class="relative z-10 w-16 h-16 rounded-full bg-white/15 backdrop-blur-sm border border-white/30 flex items-center justify-center text-white font-bold">
      <span v-if="active" class="font-mono text-[18px]">
        {{ Math.max(0, Math.min(100, Math.round(percent))) }}<small class="text-[11px] opacity-80">%</small>
      </span>
      <AppIcon v-else name="target" :size="26" />
    </div>
  </div>
</template>
