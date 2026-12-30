import { ref } from 'vue';

export type ToastTone = 'info' | 'ok' | 'warn' | 'error';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: number;
  text: string;
  tone: ToastTone;
  action?: ToastAction | null;
}

const toasts = ref<ToastItem[]>([]);
let seq = 0;

export function dismissToast(id: number): void {
  toasts.value = toasts.value.filter((t) => t.id !== id);
}

export function pushToast(
  text: string,
  tone: ToastTone = 'info',
  duration = 3200,
  action: ToastAction | null = null,
): number {
  const id = ++seq;
  toasts.value = [...toasts.value, { id, text, tone, action }];
  if (duration > 0) {
    setTimeout(() => dismissToast(id), duration);
  }
  return id;
}

export function useToast() {
  return {
    toasts,
    toast: pushToast,
    dismissToast,
  };
}
