import { pushToast } from './useToast';

interface WailsClipboardRuntime {
  ClipboardSetText?: (text: string) => Promise<boolean> | boolean;
}

function copyViaTextarea(text: string): boolean {
  if (typeof document === 'undefined') return false;
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '-9999px';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  try {
    ta.focus();
    ta.select();
    return document.execCommand('copy') === true;
  } catch {
    return false;
  } finally {
    ta.remove();
  }
}

export async function copyText(text: string, okMsg = '已复制到剪贴板'): Promise<boolean> {
  const wailsRt = (typeof window !== 'undefined'
    ? (window as unknown as { runtime?: WailsClipboardRuntime }).runtime
    : undefined);

  if (wailsRt && typeof wailsRt.ClipboardSetText === 'function') {
    try {
      const ok = await wailsRt.ClipboardSetText(text);
      if (ok !== false) {
        pushToast(okMsg, 'ok', 1800);
        return true;
      }
    } catch {
      /* fall through to browser clipboard APIs */
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      pushToast(okMsg, 'ok', 1800);
      return true;
    } catch {
      /* fall through to textarea fallback (common in WebView / unfocused window) */
    }
  }

  if (copyViaTextarea(text)) {
    pushToast(okMsg, 'ok', 1800);
    return true;
  }

  pushToast('复制失败，请手动选择文本复制', 'warn');
  return false;
}

export function useClipboard() {
  return { copyText };
}
