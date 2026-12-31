<script setup lang="ts">
import { computed } from 'vue';
import QRCode from 'qrcode';

const props = withDefaults(defineProps<{
  value: string;
  size?: number;
  label?: string;
}>(), {
  size: 176,
  label: '扫描二维码导入配置',
});

const qr = computed(() => {
  const text = (props.value || '').trim();
  if (!text) return null;
  try {
    const model = QRCode.create(text, { errorCorrectionLevel: 'M' });
    const n = model.modules.size;
    const data = model.modules.data;
    const margin = 2;
    let d = '';
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (data[y * n + x]) {
          d += `M${x + margin},${y + margin}h1v1h-1z`;
        }
      }
    }
    return {
      viewBox: `0 0 ${n + margin * 2} ${n + margin * 2}`,
      path: d,
    };
  } catch {
    return null;
  }
});
</script>

<template>
  <div
    class="inline-flex items-center justify-center rounded-2xl border p-2.5 shadow-sm shrink-0"
    style="background: #ffffff; border-color: var(--ui-border-strong);"
  >
    <svg
      v-if="qr"
      :width="size"
      :height="size"
      :viewBox="qr.viewBox"
      shape-rendering="crispEdges"
      role="img"
      :aria-label="label"
    >
      <rect width="100%" height="100%" fill="#ffffff" />
      <path :d="qr.path" fill="#111827" />
    </svg>
    <div
      v-else
      class="flex items-center justify-center text-[12px] text-center px-3"
      :style="{ width: `${size}px`, height: `${size}px`, color: '#6b7280' }"
    >
      暂无可编码内容
    </div>
  </div>
</template>
