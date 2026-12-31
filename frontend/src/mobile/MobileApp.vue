<script setup lang="ts">
import { defineAsyncComponent, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { initTheme } from '@/shared/stores/themeStore';
import { engineStore } from '@/shared/stores/engineStore';
import { isDemo } from '@/shared/api';
import { bindScrollAffordances, syncScrollAffordances } from '@/shared/composables/useScrollAffordance';
import { mobileStore } from './stores/mobileStore';
import MobileTopbar from './shell/MobileTopbar.vue';
import MobileTabbar from './shell/MobileTabbar.vue';
import BusyOverlay from './shell/BusyOverlay.vue';
import HomeView from './views/HomeView.vue';
import MobileSheets from './sheets/MobileSheets.vue';
import ToastContainer from '@/shared/components/ToastContainer.vue';

const ScanView = defineAsyncComponent(() => import('./views/ScanView.vue'));
const RulesView = defineAsyncComponent(() => import('./views/RulesView.vue'));
const SettingsRootView = defineAsyncComponent(() => import('./views/SettingsRootView.vue'));
const DefaultsCheckSubpage = defineAsyncComponent(() => import('./views/subpages/DefaultsCheckSubpage.vue'));
const DiagnosticsSubpages = defineAsyncComponent(() => import('./views/subpages/DiagnosticsSubpages.vue'));

const scrollEl = ref<HTMLElement | null>(null);
const scrolled = ref(false);

let unbindEvents: (() => void) | null = null;
let stopPolling: (() => void) | null = null;

function onScroll() {
  scrolled.value = !!scrollEl.value && scrollEl.value.scrollTop > 6;
}

function onVisibilityChange() {
  if (document.visibilityState !== 'visible') return;
  if (mobileStore.state.page === 'home' || mobileStore.state.page === 'rules') {
    mobileStore.refreshMobile();
  }
}

watch(
  () => [mobileStore.state.page, mobileStore.state.subPage, mobileStore.state.rulesTab],
  async () => {
    await nextTick();
    if (scrollEl.value) scrollEl.value.scrollTop = 0;
    scrolled.value = false;
    syncScrollAffordances();
  },
);

async function openDemoSheet(name: string) {
  if (name === 'scanConfig') { mobileStore.openSheet({ type: 'scanConfig' }); return; }
  if (name === 'accel') { mobileStore.openAccelSheet(); return; }
  if (name === 'apply') { mobileStore.openSheet({ type: 'apply' }); return; }
  if (name === 'rollback') {
    if (!mobileStore.state.history.loaded) await mobileStore.loadHistory(true);
    const first = mobileStore.state.history.list[0];
    if (first) mobileStore.openSheet({ type: 'rollback', id: first.id });
    return;
  }
  if (name === 'candidate') {
    const domain = engineStore.state.resultOrder[0] || engineStore.state.st?.domains?.[0]?.domain;
    if (domain) mobileStore.openSheet({ type: 'candidate', domain });
    return;
  }
  if (name === 'dnslog') { mobileStore.openDnsLog(); return; }
  if (name === 'scanlog') { mobileStore.openSheet({ type: 'scanlog' }); return; }
  if (name === 'applylog') { mobileStore.openSheet({ type: 'applylog' }); return; }
}

onMounted(async () => {
  initTheme();
  bindScrollAffordances();
  unbindEvents = engineStore.bindEngineEvents();

  // Android MainActivity onBackPressed hook
  window.__nikkeBack = () => mobileStore.handleHardwareBack();
  document.addEventListener('visibilitychange', onVisibilityChange);

  try {
    await mobileStore.refreshAll(true);
  } catch { /* toast handled */ }

  if (isDemo) {
    const q = mobileStore.applyDemoQuery();
    const sheet = q?.get('sheet');
    if (q?.get('autoscan') === '1') {
      setTimeout(async () => {
        await mobileStore.startScan();
        if (sheet) await openDemoSheet(sheet);
      }, 60);
    } else if (sheet) {
      setTimeout(() => openDemoSheet(sheet), 80);
    }
  }

  stopPolling = mobileStore.startPolling();
  await nextTick();
  syncScrollAffordances();
});

onUnmounted(() => {
  unbindEvents?.();
  stopPolling?.();
  document.removeEventListener('visibilitychange', onVisibilityChange);
});
</script>

<template>
  <div class="m-app">
    <MobileTopbar :scrolled="scrolled" />
    <main id="m-scroll" ref="scrollEl" class="m-scroll" @scroll.passive="onScroll">
      <template v-if="mobileStore.state.subPage === 'defaults'">
        <DefaultsCheckSubpage />
      </template>
      <template v-else-if="mobileStore.state.subPage === 'ipv6' || mobileStore.state.subPage === 'speed' || mobileStore.state.subPage === 'dns'">
        <DiagnosticsSubpages :kind="mobileStore.state.subPage" />
      </template>
      <template v-else>
        <HomeView v-if="mobileStore.state.page === 'home'" />
        <ScanView v-else-if="mobileStore.state.page === 'scan'" />
        <RulesView v-else-if="mobileStore.state.page === 'rules'" />
        <SettingsRootView v-else />
      </template>
    </main>
    <MobileTabbar />
    <MobileSheets />
    <BusyOverlay />
    <ToastContainer class="m-toast-root" />
  </div>
</template>
