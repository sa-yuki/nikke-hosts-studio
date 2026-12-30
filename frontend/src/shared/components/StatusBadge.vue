<script setup lang="ts">
withDefaults(defineProps<{
  tone?: 'ok' | 'warn' | 'bad' | 'info' | 'v4' | 'v6' | 'violet' | 'muted';
  title?: string;
}>(), {
  tone: 'muted',
  title: '',
});
</script>

<template>
  <span class="ui-badge" :class="tone" :title="title || undefined">
    <slot />
  </span>
</template>
