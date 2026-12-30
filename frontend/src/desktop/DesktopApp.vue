<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, watch } from 'vue';
import { initTheme } from '@/shared/stores/themeStore';
import { engineStore } from '@/shared/stores/engineStore';
import { isDemo } from '@/shared/api';
import { bindScrollAffordances, syncScrollAffordances } from '@/shared/composables/useScrollAffordance';
import { desktopStore } from './stores/desktopStore';
import Titlebar from './shell/Titlebar.vue';
import Sidebar from './shell/Sidebar.vue';
import Topbar from './shell/Topbar.vue';
import ScanWorkspace from './views/ScanWorkspace.vue';
import ScanConfigDrawer from './views/ScanConfigDrawer.vue';
import RulesHostsWorkspace from './views/RulesHostsWorkspace.vue';
import NetworkWorkspace from './views/NetworkWorkspace.vue';
import DiagnosticsWorkspace from './views/DiagnosticsWorkspace.vue';
import SettingsWorkspace from './views/SettingsWorkspace.vue';
import DesktopModals from './modals/DesktopModals.vue';
import ToastContainer from '@/shared/components/ToastContainer.vue';

let unbindEvents: (() => void) | null = null;
let stopPolling: (() => void) | null = null;

watch(
  () => [desktopStore.state.page, desktopStore.state.hostsTab, desktopStore.state.networkTab, desktopStore.state.sharingMode, desktopStore.state.diagnosticsTab],
  async () => {
    await nextTick();
    syncScrollAffordances();
  },
);

onMounted(async () => {
  initTheme();
  bindScrollAffordances();
  unbindEvents = engineStore.bindEngineEvents();
  try {
    await engineStore.refreshState(true);
  } catch { /* toast handled */ }
  stopPolling = desktopStore.startDesktopPolling();

  if (isDemo) {
    const q = desktopStore.applyDemoQuery();
    if (q?.get('autoscan') === '1') {
      setTimeout(() => desktopStore.runScan(), 60);
    } else if (q?.get('auto') === 'defaults') {
      desktopStore.navTo('diagnostics', { diagnosticsTab: 'defaults' });
      setTimeout(() => desktopStore.runCheckDefaults(), 60);
    } else if (q?.get('modal') === 'apply') {
      setTimeout(() => desktopStore.openApplyModal(), 60);
    } else if (q?.get('modal') === 'restore') {
      const first = engineStore.state.st?.backups?.[0]?.name;
      if (first) setTimeout(() => desktopStore.openRestoreModal(first), 60);
    } else if (q?.get('modal') === 'preview') {
      const first = engineStore.state.st?.backups?.[0]?.name;
      if (first) setTimeout(() => desktopStore.openBackupPreview(first), 60);
    }
  }
  await nextTick();
  syncScrollAffordances();
});

onUnmounted(() => {
  unbindEvents?.();
  stopPolling?.();
});
</script>

<template>
  <div class="d-shell">
    <Titlebar />
    <div class="d-body">
      <Sidebar />
      <main class="d-main">
        <Topbar />
        <section class="d-view view" tabindex="-1">
          <ScanWorkspace v-if="desktopStore.state.page === 'scan'" />
          <RulesHostsWorkspace v-else-if="desktopStore.state.page === 'hosts'" />
          <NetworkWorkspace v-else-if="desktopStore.state.page === 'network'" />
          <DiagnosticsWorkspace v-else-if="desktopStore.state.page === 'diagnostics'" />
          <SettingsWorkspace v-else />
        </section>
      </main>
    </div>
    <ScanConfigDrawer />
    <DesktopModals />
    <ToastContainer />
  </div>
</template>
