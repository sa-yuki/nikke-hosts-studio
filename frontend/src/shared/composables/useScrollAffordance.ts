// Scroll affordance helper: tags overflowing scroll containers with
// data-scrollable / data-scroll-top / data-scroll-bottom for CSS edge-fade cues
// and updates #m-tabbar.has-more for sticky-safe mobile bottom overflow shadow.

const SCROLL_SELECTOR = [
  '.scroll-pane',
  '.domain-groups',
  '.sidebar',
  '.view',
  '.table-wrap',
  '.raw-box',
  '.action-log',
  '.bp-pane',
  '.bp-diff-list',
  '.confirm-box',
  '.process-picker',
  '.share-preview',
  'details.builtin .builtin-body',
  '.console-body',
  '.m-scroll',
  '.m-sheet-body',
  '.m-preview-box',
  '.m-raw',
  '.m-log-body',
].join(', ');

const boundElements = new WeakSet<Element>();
let globalBound = false;
let resizeObserver: ResizeObserver | null = null;
let rafId = 0;

function setFlag(el: Element, attr: string, on: boolean) {
  const cur = el.getAttribute(attr) === '1';
  if (cur === on) return;
  if (on) el.setAttribute(attr, '1');
  else el.removeAttribute(attr);
}

export function updateScrollAffordance(el: Element | null) {
  if (!el || !(el instanceof HTMLElement)) return;
  const maxScroll = el.scrollHeight - el.clientHeight;
  const scrollable = maxScroll > 6;
  const hasTop = scrollable && el.scrollTop > 4;
  const hasBottom = scrollable && el.scrollTop + el.clientHeight < el.scrollHeight - 4;
  setFlag(el, 'data-scrollable', scrollable);
  setFlag(el, 'data-scroll-top', hasTop);
  setFlag(el, 'data-scroll-bottom', hasBottom);

  if (el.id === 'm-scroll' && typeof document !== 'undefined') {
    document.getElementById('m-tabbar')?.classList.toggle('has-more', hasBottom);
  }
}

function attachElement(el: Element) {
  if (boundElements.has(el)) return;
  boundElements.add(el);
  el.addEventListener('scroll', () => updateScrollAffordance(el), { passive: true });
  resizeObserver?.observe(el);
}

function scanAll(root: ParentNode) {
  const nodes = root.querySelectorAll(SCROLL_SELECTOR);
  for (const el of nodes) {
    attachElement(el);
    updateScrollAffordance(el);
  }
}

export function syncScrollAffordances(root?: ParentNode | null) {
  if (typeof document === 'undefined') return;
  scanAll(root || document);
  if (typeof requestAnimationFrame === 'function') {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      scanAll(document);
    });
  }
}

export function bindScrollAffordances() {
  if (globalBound || typeof window === 'undefined' || typeof document === 'undefined') return;
  globalBound = true;
  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) updateScrollAffordance(entry.target);
    });
  }
  window.addEventListener('resize', () => syncScrollAffordances(document), { passive: true });
  document.addEventListener('toggle', () => syncScrollAffordances(document), true);
}
