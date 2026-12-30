<script setup lang="ts">
import { mobileStore } from '../stores/mobileStore';
</script>

<template>
  <Teleport to="body">
    <div
      v-if="mobileStore.state.busy"
      class="fixed inset-0 z-[70] flex items-center justify-center p-6"
      style="background: var(--ui-mask-bg); backdrop-filter: blur(4px);"
      role="status"
      aria-live="polite"
    >
      <div class="ui-card px-6 py-5 max-w-[300px] w-full flex flex-col items-center text-center gap-2.5">
        <span class="ui-spinner w-7 h-7" style="color: var(--ui-sky);" />
        <b class="text-[14.5px]" style="color: var(--ui-ink);">{{ mobileStore.state.busy.title }}</b>
        <p v-if="mobileStore.state.busy.message" class="m-0 text-[12.5px]" style="color: var(--ui-muted);">
          {{ mobileStore.state.busy.message }}
        </p>
      </div>
    </div>
  </Teleport>
</template>
