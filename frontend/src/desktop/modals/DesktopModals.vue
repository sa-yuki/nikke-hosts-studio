<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { desktopStore } from '../stores/desktopStore';
import { engineStore } from '@/shared/stores/engineStore';
import { hostsLineHasManagedHost } from '@/shared/constants/domains';
import { groupByIP } from '@/shared/selectors/engine';
import { snapshotDiff } from '@/shared/selectors/network';
import { fmtSize } from '@/shared/utils/format';
import { copyText } from '@/shared/composables/useClipboard';
import { pushToast } from '@/shared/composables/useToast';
import type { HostEntry, ModuleClientArtifact, ProcessInfo } from '@/shared/types';
import ModalDialog from '@/shared/components/ModalDialog.vue';
import StatusBadge from '@/shared/components/StatusBadge.vue';
import AppIcon from '@/shared/components/AppIcon.vue';

const modal = computed(() => desktopStore.state.modal);
const st = computed(() => engineStore.state.st);

function summarize(entries: HostEntry[]) {
  const groups = groupByIP(entries);
  return {
    total: entries.length,
    domains: new Set(entries.map((e) => e.domain)).size,
    servers: groups.length,
    groups: groups.slice(0, 14),
    extra: Math.max(0, groups.length - 14),
  };
}

const applySummary = computed(() => summarize(st.value?.entries || []));
const clearSummary = computed(() => summarize(st.value?.current || []));
const missingEntries = computed(() => engineStore.state.defaults?.missing || []);
const missingSummary = computed(() => summarize(missingEntries.value));

const restoreTarget = computed(() => {
  const m = modal.value;
  if (m?.type !== 'restore') return null;
  return (st.value?.backups || []).find((b) => b.name === m.name) || null;
});

// Monitor process selection local state
const selectedPids = ref<Set<number>>(new Set());
const processRoles = ref<Record<number, string>>({});
const processQuery = ref('');

const filteredProcesses = computed(() => {
  if (modal.value?.type !== 'monitorProcess') return [];
  const q = processQuery.value.trim().toLowerCase();
  if (!q) return modal.value.processes;
  return modal.value.processes.filter((p) =>
    p.name.toLowerCase().includes(q)
    || String(p.pid).includes(q)
    || (p.path || '').toLowerCase().includes(q),
  );
});

// Sharing adapter local state
const selectedAdapterId = ref('');
const selectedModuleAdapterId = ref('');
const sharingUpstreamInput = ref('');

const selectedSharingAdapter = computed(() => {
  if (modal.value?.type !== 'sharingPreview') return null;
  return (modal.value.preview.adapters || []).find((a) => a.id === selectedAdapterId.value) || null;
});

function isLoopbackDNS(list?: string[]): boolean {
  if (!list?.length) return false;
  return list.some((ip) => ip === '127.0.0.1' || ip === '::1' || ip.startsWith('127.'));
}

function adapterDnsHint(a: { dns?: string[]; private: boolean; virtual?: boolean; hasIpv6Dns?: boolean }): string {
  const tags: string[] = [];
  if (a.virtual) tags.push('虚拟/热点');
  if (!a.private) {
    tags.push('公共网络，无法共享');
  } else if (!a.dns?.length) {
    tags.push('无默认上游 DNS');
  } else if (isLoopbackDNS(a.dns)) {
    tags.push(`上游指向本机(${a.dns[0]})，请设自定义上游`);
  } else {
    tags.push(`专用网络 · 上游 ${a.dns.slice(0, 2).join(', ')}`);
  }
  if (a.hasIpv6Dns) tags.push('含 IPv6 DNS');
  return tags.join(' · ');
}

watch(modal, (m) => {
  if (m?.type === 'monitorProcess') {
    const activePaths = new Set(
      (desktopStore.state.desktop?.monitor?.processes || []).map((p) => p.path?.toLowerCase()),
    );
    const nextPids = new Set<number>();
    const roles: Record<number, string> = {};
    for (const p of m.processes) {
      roles[p.pid] = p.role === 'launcher' ? 'launcher' : 'game';
      if (activePaths.has(p.path?.toLowerCase()) || (!activePaths.size && p.candidate)) {
        nextPids.add(p.pid);
      }
    }
    selectedPids.value = nextPids;
    processRoles.value = roles;
    processQuery.value = '';
  } else if (m?.type === 'sharingPreview') {
    const adapters = m.preview.adapters || [];
    const keepCurrent = adapters.some((a) => a.id === selectedAdapterId.value);
    if (!keepCurrent) {
      const firstReady = adapters.find((a) => a.private && a.dns?.length && !isLoopbackDNS(a.dns));
      const firstPrivate = adapters.find((a) => a.private);
      selectedAdapterId.value = firstReady?.id || firstPrivate?.id || adapters[0]?.id || '';
    }
    sharingUpstreamInput.value = desktopStore.state.sharingCustomUpstream;
  } else if (m?.type === 'moduleSharePreview') {
    const firstPrivate = (m.preview.adapters || []).find((a) => a.private);
    selectedModuleAdapterId.value = firstPrivate?.id || m.preview.adapters?.[0]?.id || '';
  }
});

function togglePid(pid: number) {
  const next = new Set(selectedPids.value);
  if (next.has(pid)) next.delete(pid);
  else next.add(pid);
  selectedPids.value = next;
}

function submitMonitor() {
  if (modal.value?.type !== 'monitorProcess') return;
  const list: ProcessInfo[] = modal.value.processes
    .filter((p) => selectedPids.value.has(p.pid))
    .map((p) => ({ ...p, role: processRoles.value[p.pid] || 'game' }));
  desktopStore.startMonitor(list);
}

const sharingDiff = computed(() => {
  if (modal.value?.type !== 'sharingPreview') return [];
  const prev = modal.value.running ? modal.value.preview.previous : { entries: [] };
  return snapshotDiff(prev, modal.value.preview.snapshot);
});

const moduleShareDiff = computed(() => {
  if (modal.value?.type !== 'moduleSharePreview') return [];
  const prev = modal.value.running ? (modal.value.preview.previous || { entries: [] }) : { entries: [] };
  return snapshotDiff(prev, modal.value.preview.snapshot);
});

function switchSharingSource(source: 'hosts' | 'recommended') {
  desktopStore.state.sharingCustomUpstream = sharingUpstreamInput.value;
  desktopStore.openSharingPreview({ source });
}

function toggleSharingVirtual(ev: Event) {
  const checked = Boolean((ev.target as HTMLInputElement)?.checked);
  desktopStore.state.sharingCustomUpstream = sharingUpstreamInput.value;
  desktopStore.openSharingPreview({ includeVirtual: checked });
}

function submitSharing() {
  if (modal.value?.type !== 'sharingPreview') return;
  const adapters = modal.value.preview.adapters || [];
  const hasCustom = sharingUpstreamInput.value.trim().length > 0;
  if (!modal.value.running) {
    const chosen = adapters.find((a) => a.id === selectedAdapterId.value);
    if (!chosen || !chosen.private) {
      pushToast('请选择可信的专用网络，或先修改 Windows 网络类别', 'warn');
      return;
    }
    if (!hasCustom && (!chosen.dns?.length || isLoopbackDNS(chosen.dns))) {
      pushToast('当前网卡缺少可用的外部上游 DNS，请在下方填写自定义上游 DNS（如 223.5.5.5）', 'warn');
      return;
    }
  }
  desktopStore.confirmSharing(selectedAdapterId.value, modal.value.preview.snapshot.id, modal.value.running, {
    source: modal.value.preview.source || desktopStore.state.sharingSource,
    customUpstreamText: sharingUpstreamInput.value,
    includeVirtual: desktopStore.state.sharingIncludeVirtual,
  });
}

function submitModuleShare() {
  if (modal.value?.type !== 'moduleSharePreview') return;
  const adapters = modal.value.preview.adapters || [];
  if (!modal.value.running && !adapters.some((a) => a.id === selectedModuleAdapterId.value && a.private)) {
    pushToast('请选择可信的专用网络，或先修改 Windows 网络类别', 'warn');
    return;
  }
  desktopStore.confirmModuleShare(selectedModuleAdapterId.value, modal.value.preview, modal.value.running);
}

function moduleModalArtifact(artifacts: ModuleClientArtifact[]): ModuleClientArtifact | null {
  return artifacts.find((a) => a.id === desktopStore.state.moduleClientId) || artifacts[0] || null;
}

const backupDiffStats = computed(() => {
  if (modal.value?.type !== 'backupPreview') return null;
  const d = modal.value.data.diff || {};
  const added = d.added || [];
  const removed = d.removed || [];
  const changed = d.changed || [];
  const same = d.same || [];
  return { added, removed, changed, same, total: added.length + removed.length + changed.length };
});
</script>

<template>
  <!-- 1. Apply Recommended Hosts -->
  <ModalDialog
    :open="modal?.type === 'apply'"
    icon="save"
    title="写入推荐清单到 hosts？"
    sub="需要管理员权限 · 修改前自动备份"
    @close="desktopStore.closeModal()"
  >
    <p class="m-0">
      将把推荐清单中的 <b>{{ applySummary.total }}</b> 条地址（集中在 <b>{{ applySummary.servers }}</b> 个服务器）写入 hosts，涉及 <b>{{ applySummary.domains }}</b> 个域名：
    </p>
    <div class="confirm-box max-h-56 overflow-y-auto rounded-xl border divide-y" style="border-color: var(--ui-border); background: var(--ui-surface-subtle);">
      <div v-for="g in applySummary.groups" :key="g.ip" class="flex items-start gap-2 px-3 py-2 text-[12.5px]">
        <StatusBadge :tone="g.family === 6 ? 'v6' : 'v4'">IPv{{ g.family }}</StatusBadge>
        <span class="font-mono font-semibold shrink-0">{{ g.ip }}</span>
        <span class="text-[12px] break-all" style="color: var(--ui-muted);">{{ g.domains.join('、') }}</span>
      </div>
      <div v-if="applySummary.extra" class="px-3 py-2 text-[12px]" style="color: var(--ui-muted);">
        … 以及另外 {{ applySummary.extra }} 个服务器
      </div>
    </div>
    <div class="ui-banner info">
      <AppIcon name="lock" :size="15" class="mt-0.5" />
      <span>点击确认后会弹出 Windows「用户账户控制」，请点 <b>是</b>。写入前会自动备份整个 hosts 文件，只改动清单中列出的域名。</span>
    </div>
    <template #footer>
      <button type="button" class="ui-btn ghost" @click="desktopStore.closeModal()">取消</button>
      <button type="button" class="ui-btn primary" @click="desktopStore.confirmApplyHosts()">确认写入 hosts</button>
    </template>
  </ModalDialog>

  <!-- 2. Clear Hosts -->
  <ModalDialog
    :open="modal?.type === 'clearHosts'"
    icon="trash"
    tone="danger"
    title="一键清空 NIKKE / 官方论坛 hosts 配置？"
    sub="删除通过本工具写入的 hosts 记录 · 修改前自动备份"
    @close="desktopStore.closeModal()"
  >
    <p class="m-0">
      将删除 hosts 中 <b>{{ clearSummary.total }}</b> 条 NIKKE / 官方论坛记录（涉及 <b>{{ clearSummary.domains }}</b> 个域名、<b>{{ clearSummary.servers }}</b> 个服务器 IP）：
    </p>
    <div class="confirm-box max-h-52 overflow-y-auto rounded-xl border divide-y" style="border-color: var(--ui-border); background: var(--ui-surface-subtle);">
      <div v-for="g in clearSummary.groups" :key="g.ip" class="flex items-start gap-2 px-3 py-2 text-[12.5px]">
        <StatusBadge :tone="g.family === 6 ? 'v6' : 'v4'">IPv{{ g.family }}</StatusBadge>
        <span class="font-mono font-semibold shrink-0">{{ g.ip }}</span>
        <span class="text-[12px] break-all" style="color: var(--ui-muted);">{{ g.domains.join('、') }}</span>
      </div>
      <div v-if="clearSummary.extra" class="px-3 py-2 text-[12px]" style="color: var(--ui-muted);">
        … 以及另外 {{ clearSummary.extra }} 个服务器
      </div>
    </div>
    <div class="ui-banner danger">
      <AppIcon name="alert" :size="15" class="mt-0.5" />
      <span>只移除本工具管理的域名记录，其它网站 / 系统记录保持原样。清空前会自动完整备份 hosts，之后可在「备份恢复」找回。</span>
    </div>
    <template #footer>
      <button type="button" class="ui-btn ghost" @click="desktopStore.closeModal()">取消</button>
      <button type="button" class="ui-btn danger" @click="desktopStore.confirmClearHosts()">确认清空 {{ clearSummary.total }} 条记录</button>
    </template>
  </ModalDialog>

  <!-- 3. Backup Preview -->
  <ModalDialog
    :open="modal?.type === 'backupPreview'"
    icon="eye"
    width="xl"
    title="备份预览"
    :sub="modal?.type === 'backupPreview' ? `${modal.data.time || ''} · ${modal.data.name || ''}` : ''"
    @close="desktopStore.closeModal()"
  >
    <template v-if="modal?.type === 'backupPreview'">
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div class="p-2.5 rounded-xl border" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
          <div class="text-[11.5px]" style="color: var(--ui-muted);">备份大小</div>
          <b class="font-mono text-[13.5px]">{{ fmtSize(modal.data.size) }}</b>
        </div>
        <div class="p-2.5 rounded-xl border" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
          <div class="text-[11.5px]" style="color: var(--ui-muted);">内容行数</div>
          <b class="font-mono text-[13.5px]">{{ modal.data.totalLines || 0 }} 行</b>
        </div>
        <div class="p-2.5 rounded-xl border" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
          <div class="text-[11.5px]" style="color: var(--ui-muted);">托管记录</div>
          <b class="font-mono text-[13.5px]">{{ modal.data.records?.length || 0 }} 条</b>
        </div>
        <div class="p-2.5 rounded-xl border" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
          <div class="text-[11.5px]" style="color: var(--ui-muted);">相对当前 hosts</div>
          <b class="text-[13px]" :style="{ color: backupDiffStats?.total ? 'var(--ui-warn-ink)' : 'var(--ui-ok-ink)' }">
            {{ backupDiffStats?.total ? `${backupDiffStats.total} 项差异` : '与当前一致' }}
          </b>
        </div>
      </div>

      <div v-if="modal.data.path" class="flex items-center gap-2 text-[12px] px-3 py-2 rounded-lg border" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
        <AppIcon name="folder" :size="13" style="color: var(--ui-muted);" />
        <code class="flex-1 min-w-0 truncate">{{ modal.data.path }}</code>
        <button type="button" class="ui-btn ghost sm" @click="copyText(modal.data.path!)">复制路径</button>
      </div>

      <div v-if="backupDiffStats?.total" class="rounded-xl border p-3 space-y-2" style="border-color: var(--ui-border);">
        <div class="flex flex-wrap items-center justify-between gap-2 text-[12.5px] font-semibold">
          <span>恢复后相对当前 hosts 的变化</span>
          <div class="flex gap-1.5">
            <StatusBadge v-if="backupDiffStats.changed.length" tone="warn">变更 {{ backupDiffStats.changed.length }}</StatusBadge>
            <StatusBadge v-if="backupDiffStats.added.length" tone="ok">新增 {{ backupDiffStats.added.length }}</StatusBadge>
            <StatusBadge v-if="backupDiffStats.removed.length" tone="muted">移除 {{ backupDiffStats.removed.length }}</StatusBadge>
          </div>
        </div>
        <div class="bp-diff-list max-h-36 overflow-y-auto space-y-1 text-[12px]">
          <div v-for="it in backupDiffStats.changed" :key="`c-${it.domain}`" class="flex flex-wrap items-center gap-2">
            <StatusBadge tone="warn">变更</StatusBadge>
            <span class="font-mono font-medium">{{ it.domain }}</span>
            <code class="text-[11.5px]">{{ (it.before || []).join(', ') }} → {{ (it.after || []).join(', ') }}</code>
          </div>
          <div v-for="it in backupDiffStats.added" :key="`a-${it.domain}`" class="flex flex-wrap items-center gap-2">
            <StatusBadge tone="ok">新增</StatusBadge>
            <span class="font-mono font-medium">{{ it.domain }}</span>
            <code class="text-[11.5px]">{{ (it.after || []).join(', ') }}</code>
          </div>
          <div v-for="it in backupDiffStats.removed" :key="`r-${it.domain}`" class="flex flex-wrap items-center gap-2">
            <StatusBadge tone="muted">移除</StatusBadge>
            <span class="font-mono font-medium">{{ it.domain }}</span>
            <code class="text-[11.5px]">{{ (it.before || []).join(', ') }}</code>
          </div>
        </div>
      </div>

      <div class="d-tabs">
        <button type="button" class="d-tab" :class="{ active: modal.tab === 'records' }" @click="modal.tab = 'records'">
          托管记录 ({{ modal.data.records?.length || 0 }})
        </button>
        <button type="button" class="d-tab" :class="{ active: modal.tab === 'raw' }" @click="modal.tab = 'raw'">
          原始内容 ({{ modal.data.totalLines || 0 }} 行)
        </button>
      </div>

      <div class="bp-pane max-h-60 overflow-y-auto rounded-xl border p-3" style="border-color: var(--ui-border); background: var(--ui-surface-subtle);">
        <template v-if="modal.tab === 'records'">
          <div v-if="modal.data.records?.length" class="space-y-2">
            <div v-for="g in groupByIP(modal.data.records)" :key="g.ip" class="rounded-lg border p-2.5" style="background: var(--ui-surface); border-color: var(--ui-border);">
              <div class="flex items-center gap-2 mb-1">
                <StatusBadge :tone="g.family === 6 ? 'v6' : 'v4'">IPv{{ g.family }}</StatusBadge>
                <span class="font-mono font-semibold text-[12.5px]">{{ g.ip }}</span>
                <span class="text-[11.5px]" style="color: var(--ui-muted);">{{ g.domains.length }} 个域名</span>
              </div>
              <div class="font-mono text-[12px] break-all" style="color: var(--ui-ink-2);">{{ g.domains.join(' · ') }}</div>
            </div>
          </div>
          <div v-else class="text-center py-4 text-[12.5px]" style="color: var(--ui-muted);">这份备份里没有 NIKKE 相关记录。</div>
        </template>
        <template v-else>
          <div class="font-mono text-[12px] leading-relaxed">
            <div
              v-for="(line, i) in (modal.data.lines || [])"
              :key="i"
              class="flex gap-3 px-1.5 rounded"
              :style="hostsLineHasManagedHost(line) ? { background: 'var(--ui-sky-bg)' } : undefined"
            >
              <span class="w-6 text-right select-none shrink-0" style="color: var(--ui-faint);">{{ i + 1 }}</span>
              <span class="break-all" :style="{ color: line.trim().startsWith('#') ? 'var(--ui-muted)' : 'var(--ui-ink)' }">{{ line || ' ' }}</span>
            </div>
          </div>
        </template>
      </div>
    </template>

    <template #footer>
      <button type="button" class="ui-btn ghost" @click="desktopStore.closeModal()">关闭</button>
      <button
        v-if="modal?.type === 'backupPreview'"
        type="button"
        class="ui-btn danger"
        @click="desktopStore.openRestoreModal(modal.data.name)"
      >
        恢复此备份
      </button>
    </template>
  </ModalDialog>

  <!-- 4. Restore Confirmation -->
  <ModalDialog
    :open="modal?.type === 'restore'"
    icon="undo"
    tone="danger"
    title="恢复这份备份？"
    sub="此操作会覆盖整个 hosts 文件"
    @close="desktopStore.closeModal()"
  >
    <template v-if="restoreTarget">
      <div class="p-3 rounded-xl border space-y-1 text-[12.5px]" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
        <div class="flex items-center gap-2">
          <AppIcon name="archive" :size="15" />
          <b>{{ restoreTarget.time }}</b>
          <span class="font-mono text-[12px]" style="color: var(--ui-muted);">{{ restoreTarget.name }}</span>
        </div>
        <div class="text-[12px]" style="color: var(--ui-muted);">大小 {{ fmtSize(restoreTarget.size) }}</div>
      </div>
      <button type="button" class="ui-btn ghost sm" @click="desktopStore.openBackupPreview(restoreTarget.name)">
        <AppIcon name="eye" :size="13" /> 先预览这份备份的内容与差异
      </button>
      <div class="ui-banner danger">
        <AppIcon name="alert" :size="15" class="mt-0.5" />
        <span><b>恢复会用这份备份替换整个 hosts 文件。</b>备份之后手动添加的其它域名记录也会一并丢失。</span>
      </div>
    </template>
    <template #footer>
      <button type="button" class="ui-btn ghost" @click="desktopStore.closeModal()">取消</button>
      <button v-if="restoreTarget" type="button" class="ui-btn danger" @click="desktopStore.confirmRestore(restoreTarget.name)">确认恢复此备份</button>
    </template>
  </ModalDialog>

  <!-- 5. Apply Missing Builtin Records -->
  <ModalDialog
    :open="modal?.type === 'applyMissing'"
    icon="save"
    title="补入缺失的内置记录？"
    sub="只新增，不删除现有记录"
    @close="desktopStore.closeModal()"
  >
    <p class="m-0">体检发现 <b>{{ missingSummary.total }}</b> 条通过证书校验、但 hosts 中还没有的内置默认记录：</p>
    <div class="confirm-box max-h-52 overflow-y-auto rounded-xl border divide-y" style="border-color: var(--ui-border); background: var(--ui-surface-subtle);">
      <div v-for="g in missingSummary.groups" :key="g.ip" class="flex items-start gap-2 px-3 py-2 text-[12.5px]">
        <StatusBadge :tone="g.family === 6 ? 'v6' : 'v4'">IPv{{ g.family }}</StatusBadge>
        <span class="font-mono font-semibold shrink-0">{{ g.ip }}</span>
        <span class="text-[12px] break-all" style="color: var(--ui-muted);">{{ g.domains.join('、') }}</span>
      </div>
      <div v-if="missingSummary.extra" class="px-3 py-2 text-[12px]" style="color: var(--ui-muted);">
        … 以及另外 {{ missingSummary.extra }} 个服务器
      </div>
    </div>
    <div class="ui-banner info">
      <AppIcon name="lock" :size="15" class="mt-0.5" />
      <span>确认后会弹出 UAC 请求管理员权限；只会新增这些条目，不会删除现有 hosts 记录。</span>
    </div>
    <template #footer>
      <button type="button" class="ui-btn ghost" @click="desktopStore.closeModal()">取消</button>
      <button type="button" class="ui-btn primary" @click="desktopStore.confirmApplyMissing(missingEntries)">确认补入 hosts</button>
    </template>
  </ModalDialog>

  <!-- 6. Monitor Process Picker -->
  <ModalDialog
    :open="modal?.type === 'monitorProcess'"
    icon="pulse"
    width="lg"
    title="监测游戏与启动器下载"
    sub="选择实际产生下载的进程 · 必要时需要管理员授权"
    @close="desktopStore.closeModal()"
  >
    <template v-if="modal?.type === 'monitorProcess'">
      <p class="m-0 text-[12.5px]" style="color: var(--ui-muted);">候选已按名称和安装路径排列。启动器和下载子进程可同时选择。</p>
      <div v-if="modal.processes.length > 6" class="flex items-center gap-2">
        <input
          v-model="processQuery"
          type="search"
          class="ui-input text-[12.5px] flex-1"
          placeholder="按进程名、PID 或路径搜索（如 nikke / launcher）"
          aria-label="搜索进程"
          autocomplete="off"
          spellcheck="false"
        />
        <span class="text-[11.5px] font-mono shrink-0" style="color: var(--ui-muted);">
          已选 {{ selectedPids.size }}
        </span>
      </div>
      <div class="process-picker max-h-64 overflow-y-auto space-y-1.5">
        <div
          v-for="p in filteredProcesses"
          :key="p.pid"
          class="flex items-center justify-between gap-2.5 p-2.5 rounded-xl border"
          style="background: var(--ui-surface-subtle); border-color: var(--ui-border);"
        >
          <label class="flex items-start gap-2.5 min-w-0 flex-1 cursor-pointer">
            <input type="checkbox" class="mt-1" :checked="selectedPids.has(p.pid)" @change="togglePid(p.pid)" />
            <span class="min-w-0">
              <b class="block text-[13px]">{{ p.name }}</b>
              <small class="block text-[11.5px] font-mono truncate" style="color: var(--ui-muted);">PID {{ p.pid }} · {{ p.path }}</small>
            </span>
          </label>
          <select v-model="processRoles[p.pid]" class="ui-select py-1 text-[12px]" :aria-label="`${p.name} 进程角色`">
            <option value="game">游戏</option>
            <option value="launcher">启动器</option>
          </select>
        </div>
        <p v-if="!modal.processes.length" class="m-0 text-center py-4 text-[12.5px]" style="color: var(--ui-muted);">
          未找到可访问的进程，请先打开游戏或启动器。
        </p>
        <p v-else-if="!filteredProcesses.length" class="m-0 text-center py-4 text-[12.5px]" style="color: var(--ui-muted);">
          没有匹配「{{ processQuery.trim() }}」的进程
        </p>
      </div>
      <p class="m-0 text-[12px]" style="color: var(--ui-muted);">开启后只统计选定程序。下载由系统服务或其他代理承担时，可能无法完整归属。</p>
    </template>
    <template #footer>
      <button type="button" class="ui-btn ghost" @click="desktopStore.closeModal()">取消</button>
      <button type="button" class="ui-btn primary" @click="submitMonitor">开启实时监测</button>
    </template>
  </ModalDialog>

  <!-- 7. LAN Sharing Preview -->
  <ModalDialog
    :open="modal?.type === 'sharingPreview'"
    icon="wifi"
    width="lg"
    :title="modal?.type === 'sharingPreview' && modal.running ? '确认更新共享规则' : '开启局域网 DNS 共享'"
    sub="仅共享已登记域名 · 修改规则源或上游后需再次确认"
    @close="desktopStore.closeModal()"
  >
    <template v-if="modal?.type === 'sharingPreview'">
      <div class="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
        <span class="font-semibold">规则来源</span>
        <div class="d-tabs" role="tablist" aria-label="DNS 规则来源">
          <button
            type="button"
            class="d-tab"
            :class="{ active: (modal.preview.source || 'hosts') === 'hosts' }"
            @click="switchSharingSource('hosts')"
          >
            当前 hosts
          </button>
          <button
            type="button"
            class="d-tab"
            :class="{ active: modal.preview.source === 'recommended' }"
            :disabled="!modal.preview.hasRecommended"
            :title="modal.preview.hasRecommended ? '直接使用最近优选推荐清单，无需改动电脑 hosts' : '请先运行优选检测生成推荐清单'"
            @click="switchSharingSource('recommended')"
          >
            最近推荐清单
          </button>
        </div>
      </div>

      <div v-if="!modal.running" class="space-y-1.5 text-[12.5px]">
        <div class="flex items-center justify-between gap-2">
          <span class="font-semibold">可信局域网网卡</span>
          <label class="flex items-center gap-1.5 text-[12px] cursor-pointer" style="color: var(--ui-muted);">
            <input
              type="checkbox"
              :checked="desktopStore.state.sharingIncludeVirtual"
              @change="toggleSharingVirtual"
            />
            <span>显示移动热点 / 虚拟网卡</span>
          </label>
        </div>
        <select v-model="selectedAdapterId" class="ui-select w-full">
          <option
            v-for="a in (modal.preview.adapters || [])"
            :key="a.id"
            :value="a.id"
            :disabled="!a.private"
          >
            {{ a.name }} · {{ a.ip }} · {{ adapterDnsHint(a) }}
          </option>
        </select>
      </div>

      <div class="space-y-1.5 text-[12.5px]">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="font-semibold">自定义上游 DNS（可选，留空跟随网卡默认）</span>
          <div class="flex items-center gap-1.5">
            <button type="button" class="ui-btn ghost sm" @click="sharingUpstreamInput = ''">跟随网卡</button>
            <button type="button" class="ui-btn ghost sm" @click="sharingUpstreamInput = '223.5.5.5, 119.29.29.29'">阿里 + 腾讯</button>
            <button type="button" class="ui-btn ghost sm" @click="sharingUpstreamInput = '114.114.114.114, 223.5.5.5'">114 + 阿里</button>
          </div>
        </div>
        <input
          v-model="sharingUpstreamInput"
          type="text"
          class="ui-input w-full font-mono text-[12px]"
          placeholder="例如 223.5.5.5, 119.29.29.29（本机开启代理/回环 DNS 时建议填写）"
          autocomplete="off"
          spellcheck="false"
        />
      </div>

      <div v-if="!modal.running && selectedSharingAdapter?.hasIpv6Dns" class="ui-banner warn">
        <AppIcon name="alert" :size="15" class="mt-0.5" />
        <span>所选网卡检测到 IPv6 DNS，手机端可能优先走路由器 IPv6 DNS 绕过本机。</span>
      </div>

      <div class="text-[12.5px] font-semibold">
        {{ modal.preview.snapshot.domains }} 个域名 · {{ modal.preview.snapshot.entries.length }} 条地址
      </div>

      <div class="share-preview max-h-52 overflow-y-auto rounded-xl border divide-y" style="border-color: var(--ui-border); background: var(--ui-surface-subtle);">
        <div v-for="r in sharingDiff" :key="r.domain" class="px-3 py-2 text-[12.5px] space-y-0.5">
          <b class="font-mono">{{ r.domain }}</b>
          <div v-if="r.before.length" class="text-[11.5px]" style="color: var(--ui-muted);">原 {{ r.before.join('、') }}</div>
          <div class="text-[12px]" style="color: var(--ui-sky-ink);">
            {{ r.after.length ? r.after.join('、') : '移除映射，恢复上游解析' }}
          </div>
        </div>
        <div v-if="!sharingDiff.length" class="p-3 text-[12.5px]" style="color: var(--ui-muted);">
          规则与已共享的版本一致（确认后将同步来源与上游 DNS 设置）。
        </div>
      </div>

      <div class="ui-banner warn">
        <AppIcon name="alert" :size="15" class="mt-0.5" />
        <span>手机需手动设置 Wi-Fi DNS，电脑保持运行。电脑退出、睡眠或关机可能影响手机普通上网，请先保存手机原设置及恢复步骤。</span>
      </div>
    </template>
    <template #footer>
      <button type="button" class="ui-btn ghost" @click="desktopStore.closeModal()">取消</button>
      <button type="button" class="ui-btn primary" @click="submitSharing">
        {{ modal?.type === 'sharingPreview' && modal.running ? '确认更新' : '确认并开启' }}
      </button>
    </template>
  </ModalDialog>

  <!-- 8. Stop LAN Sharing -->
  <ModalDialog
    :open="modal?.type === 'stopSharing'"
    icon="wifi"
    tone="warn"
    title="停止局域网共享"
    sub="请先恢复手机 Wi-Fi DNS"
    @close="desktopStore.closeModal()"
  >
    <p class="m-0 text-[13px]">iPhone 改回原自动或手动 DNS；Android 恢复原 IP/DNS，原用 DHCP 的改回 DHCP，并恢复改过的私人 DNS。</p>
    <div class="ui-banner warn">
      <AppIcon name="alert" :size="15" class="mt-0.5" />
      <span>手机尚未恢复时，停止共享可能导致普通网站也无法解析。电脑离线后仍可在手机设置中恢复。</span>
    </div>
    <template #footer>
      <button type="button" class="ui-btn ghost" @click="desktopStore.closeModal()">取消</button>
      <button type="button" class="ui-btn danger" @click="desktopStore.confirmStopSharing()">停止共享</button>
    </template>
  </ModalDialog>

  <!-- 8b. Confirm Close App while LAN DNS is Running -->
  <ModalDialog
    :open="modal?.type === 'confirmCloseApp'"
    icon="wifi"
    tone="warn"
    title="局域网 DNS 仍在运行，确认退出？"
    sub="退出软件会立即停止本机 DNS 服务"
    @close="desktopStore.closeModal()"
  >
    <p class="m-0 text-[13px]">如果手机的 Wi-Fi DNS 仍指向本机，直接退出可能导致手机无法解析普通网站。建议先将手机恢复原 DNS，再退出程序。</p>
    <div class="ui-banner warn">
      <AppIcon name="alert" :size="15" class="mt-0.5" />
      <span>退出时会自动停止 DNS 监听并清理本次创建的临时防火墙规则。</span>
    </div>
    <template #footer>
      <button type="button" class="ui-btn ghost" @click="desktopStore.closeModal()">暂不退出</button>
      <button type="button" class="ui-btn danger" @click="desktopStore.confirmForceQuit()">停止共享并退出</button>
    </template>
  </ModalDialog>

  <!-- 9. iOS Proxy Module LAN Sharing Preview -->
  <ModalDialog
    :open="modal?.type === 'moduleSharePreview'"
    icon="rocket"
    width="lg"
    :title="modal?.type === 'moduleSharePreview' && modal.running ? '确认更新分发模块' : '开启 iOS 代理模块扫码分发'"
    sub="一次启动同时提供 Shadowrocket / Stash / Clash / Surge / Loon / Egern"
    @close="desktopStore.closeModal()"
  >
    <template v-if="modal?.type === 'moduleSharePreview'">
      <label v-if="!modal.running" class="block space-y-1.5 text-[12.5px]">
        <span class="font-semibold">可信局域网网卡</span>
        <select v-model="selectedModuleAdapterId" class="ui-select w-full">
          <option
            v-for="a in (modal.preview.adapters || [])"
            :key="a.id"
            :value="a.id"
            :disabled="!a.private"
          >
            {{ a.name }} · {{ a.ip }} · {{ a.private ? '专用网络' : '公共网络，无法分发' }}
          </option>
        </select>
      </label>

      <div class="flex flex-wrap items-center gap-2 text-[12.5px]">
        <StatusBadge tone="info">
          来源：{{ modal.preview.source === 'recommended' ? '最近推荐清单' : '当前 hosts' }}
        </StatusBadge>
        <StatusBadge tone="muted">
          {{ modal.preview.snapshot.domains }} 个域名 · {{ modal.preview.snapshot.entries.length }} 条地址
        </StatusBadge>
        <StatusBadge :tone="modal.preview.includeDirectRules ? 'ok' : 'muted'">
          {{ modal.preview.includeDirectRules ? `附带 ${modal.preview.directRuleCount} 条 DIRECT 规则` : '仅生成 hosts 映射' }}
        </StatusBadge>
      </div>

      <div v-if="modal.preview.includeDirectRules && modal.preview.excludedDirect?.length" class="text-[12px]" style="color: var(--ui-muted);">
        已自动排除第三方域名不加 DIRECT：{{ modal.preview.excludedDirect.join('、') }}
      </div>

      <div class="share-preview max-h-52 overflow-y-auto rounded-xl border divide-y" style="border-color: var(--ui-border); background: var(--ui-surface-subtle);">
        <div v-for="r in moduleShareDiff" :key="r.domain" class="px-3 py-2 text-[12.5px] space-y-0.5">
          <b class="font-mono">{{ r.domain }}</b>
          <div v-if="r.before.length" class="text-[11.5px]" style="color: var(--ui-muted);">原 {{ r.before.join('、') }}</div>
          <div class="text-[12px]" style="color: var(--ui-sky-ink);">
            {{ r.after.length ? r.after.join('、') : '移除映射' }}
          </div>
        </div>
        <div v-if="!moduleShareDiff.length" class="p-3 text-[12.5px]" style="color: var(--ui-muted);">
          域名映射与当前分发版本一致（确认后将同步来源与 DIRECT 规则选项）。
        </div>
      </div>

      <div class="ui-banner ok">
        <AppIcon name="checkCircle" :size="15" class="mt-0.5" />
        <span>
          仅在所选专用网络子网开放临时只读端口，关闭或退出后自动清理防火墙规则。手机扫码导入后即可关闭电脑，不会影响正常上网。
        </span>
      </div>
    </template>
    <template #footer>
      <button type="button" class="ui-btn ghost" @click="desktopStore.closeModal()">取消</button>
      <button
        v-if="modal?.type === 'moduleSharePreview'"
        type="button"
        class="ui-btn secondary"
        @click="copyText(moduleModalArtifact(modal.preview.artifacts)?.content || '', '模块内容已复制')"
      >
        <AppIcon name="copy" :size="13" /> 仅复制文本
      </button>
      <button type="button" class="ui-btn primary" @click="submitModuleShare">
        {{ modal?.type === 'moduleSharePreview' && modal.running ? '确认更新模块' : '确认并生成二维码' }}
      </button>
    </template>
  </ModalDialog>
</template>
