<script setup lang="ts">
import { computed } from 'vue';
import { desktopStore, type HostsTab } from '../stores/desktopStore';
import { engineStore } from '@/shared/stores/engineStore';
import { MODE_LABEL } from '@/shared/constants/domains';
import { groupByIP, recCompare, serverPerf } from '@/shared/selectors/engine';
import { fmtSize } from '@/shared/utils/format';
import { copyText } from '@/shared/composables/useClipboard';
import AppIcon from '@/shared/components/AppIcon.vue';
import StatusBadge from '@/shared/components/StatusBadge.vue';
import LogConsole from '@/shared/components/LogConsole.vue';
import ActionBanner from '../shell/ActionBanner.vue';

const st = computed(() => engineStore.state.st);
const entries = computed(() => st.value?.entries || []);
const current = computed(() => st.value?.current || []);
const backups = computed(() => st.value?.backups || []);
const rawHostsLines = computed(() => st.value?.rawHostsLines || []);

const cmp = computed(() => recCompare(st.value));
const sameCount = computed(() => [...cmp.value.values()].filter((v) => v === 'same').length);
const diffCount = computed(() => [...cmp.value.values()].filter((v) => v === 'diff').length);
const missingCount = computed(() => [...cmp.value.values()].filter((v) => v === 'missing').length);

const v4Count = computed(() => current.value.filter((c) => c.family !== 6).length);
const v6Count = computed(() => current.value.filter((c) => c.family === 6).length);

const recDomainCount = computed(() => new Set(entries.value.map((e) => e.domain)).size);
const recGroups = computed(() =>
  groupByIP(entries.value).map((g) => ({
    ...g,
    perf: serverPerf(engineStore.state.results, g),
  })),
);
const currentIPsByDomain = computed(() => {
  const m = new Map<string, string[]>();
  for (const c of current.value) {
    const list = m.get(c.domain);
    if (list) list.push(c.ip);
    else m.set(c.domain, [c.ip]);
  }
  return m;
});
const recIPsByDomain = computed(() => {
  const m = new Map<string, string[]>();
  for (const e of entries.value) {
    const list = m.get(e.domain);
    if (list) list.push(e.ip);
    else m.set(e.domain, [e.ip]);
  }
  return m;
});
const hostGroups = computed(() => groupByIP(current.value));
const recSet = computed(() => new Set(entries.value.map((e) => `${e.domain}|${e.ip}`)));
const activeBadges = computed(() => {
  const m = new Map<string, { tone: 'ok' | 'warn' | 'muted'; text: string; title?: string }>();
  const hasRec = entries.value.length > 0;
  for (const c of current.value) {
    const key = `${c.domain}|${c.ip}`;
    if (!hasRec) {
      m.set(key, { tone: 'muted', text: '—' });
    } else if (recSet.value.has(key)) {
      m.set(key, { tone: 'ok', text: '与推荐一致' });
    } else {
      const recIps = recIPsByDomain.value.get(c.domain);
      if (recIps?.length) {
        m.set(key, { tone: 'warn', text: `建议改为 ${recIps[0]}`, title: `推荐：${recIps.join(', ')}` });
      } else {
        m.set(key, { tone: 'muted', text: '保留记录' });
      }
    }
  }
  return m;
});
const rawRecLines = computed(() => {
  const txt = (st.value?.recommendedText || '').replace(/\r?\n$/, '');
  return txt ? txt.split(/\r?\n/) : [];
});
const actionRunning = computed(() => desktopStore.state.action?.status === 'running');

const tabs: Array<{ id: HostsTab; label: string; count?: number }> = [
  { id: 'recommend', label: '推荐清单' },
  { id: 'active', label: '生效 hosts' },
  { id: 'backups', label: '备份恢复' },
];

function tabCount(id: HostsTab): number {
  if (id === 'recommend') return entries.value.length;
  if (id === 'active') return current.value.length;
  return backups.value.length;
}
</script>

<template>
  <div class="flex flex-col gap-3.5 h-full min-h-0">
    <!-- Top Overview Strip -->
    <section class="ui-card px-4 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
      <div class="flex flex-wrap items-center gap-2.5 min-w-0">
        <div class="d-tabs" role="tablist" aria-label="规则与 hosts 分类">
          <button
            v-for="t in tabs"
            :key="t.id"
            type="button"
            role="tab"
            class="d-tab"
            :class="{ active: desktopStore.state.hostsTab === t.id }"
            :aria-selected="desktopStore.state.hostsTab === t.id"
            @click="desktopStore.state.hostsTab = t.id"
          >
            <span>{{ t.label }}</span>
            <span class="font-mono text-[11px] opacity-75">{{ tabCount(t.id) }}</span>
          </button>
        </div>

        <div class="flex flex-wrap items-center gap-1.5 text-[12px]" style="color: var(--ui-muted);">
          <StatusBadge tone="ok">一致 {{ sameCount }}</StatusBadge>
          <StatusBadge v-if="diffCount" tone="warn">需更新 {{ diffCount }}</StatusBadge>
          <StatusBadge v-if="missingCount" tone="info">未写入 {{ missingCount }}</StatusBadge>
          <span class="hidden xl:inline font-mono text-[11.5px] truncate max-w-[260px]" :title="st?.paths?.hosts">
            {{ st?.paths?.hosts }}
          </span>
        </div>
      </div>

      <div class="flex items-center gap-2 shrink-0">
        <button
          type="button"
          class="ui-btn primary sm"
          :disabled="!entries.length || actionRunning"
          @click="desktopStore.openApplyModal()"
        >
          <AppIcon name="save" :size="14" /> 写入推荐 hosts
        </button>
        <button
          type="button"
          class="ui-btn danger-soft sm"
          :disabled="!current.length || actionRunning"
          title="删除 hosts 中所有本工具管理的 NIKKE 与官方论坛记录（清空前自动备份）"
          @click="desktopStore.openClearHostsModal()"
        >
          <AppIcon name="trash" :size="14" /> 一键清空
        </button>
      </div>
    </section>

    <ActionBanner page="hosts" />

    <!-- Tab 1: Recommendations -->
    <template v-if="desktopStore.state.hostsTab === 'recommend'">
      <section v-if="!entries.length && !st?.hasRecommended" class="ui-card flex-1 flex flex-col items-center justify-center text-center p-8 gap-3">
        <span class="w-12 h-12 rounded-2xl flex items-center justify-center" style="background: var(--ui-surface-subtle); color: var(--ui-muted);">
          <AppIcon name="list" :size="24" />
        </span>
        <b class="text-[15px]">还没有推荐清单</b>
        <p class="m-0 text-[13px] max-w-md" style="color: var(--ui-muted);">
          先在「优选检测」运行一次检测，工具会自动生成推荐清单，随后可在这里核对差异并一键写入 hosts。
        </p>
        <button type="button" class="ui-btn primary" @click="desktopStore.navTo('scan', { openConfig: true })">
          <AppIcon name="target" :size="15" /> 去优选检测
        </button>
      </section>

      <div v-else class="flex-1 min-h-0 flex flex-col gap-3">
        <section class="ui-card flex-1 min-h-0 flex flex-col overflow-hidden">
          <div class="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b shrink-0" style="border-color: var(--ui-border);">
            <div class="flex items-center gap-2">
              <AppIcon name="list" :size="15" style="color: var(--ui-sky-ink);" />
              <b class="text-[13.5px]">按服务器核对推荐清单</b>
              <StatusBadge tone="muted">
                {{ entries.length }} 条地址 · {{ recDomainCount }} 域名 · {{ recGroups.length }} 服务器
              </StatusBadge>
            </div>
            <span class="text-[12px]" style="color: var(--ui-muted);">
              生成于 {{ st?.recommendedTime || '未知' }} · 模式 {{ MODE_LABEL[st?.mode || 'auto'] }} · 写入前自动备份并刷新 DNS
            </span>
          </div>

          <div class="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-2.5 scroll-pane">
            <article
              v-for="g in recGroups"
              :key="g.ip"
              class="rounded-xl border overflow-hidden"
              style="border-color: var(--ui-border); background: var(--ui-surface);"
            >
              <div class="flex flex-wrap items-center gap-2 px-3.5 py-2 border-b" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
                <StatusBadge :tone="g.family === 6 ? 'v6' : 'v4'">IPv{{ g.family }}</StatusBadge>
                <span class="font-mono font-bold text-[13px]" style="color: var(--ui-ink);">{{ g.ip }}</span>
                <button
                  type="button"
                  class="ui-btn ghost sm"
                  :aria-label="`复制 ${g.ip}`"
                  @click="copyText(g.ip, `已复制 ${g.ip}`)"
                >
                  <AppIcon name="copy" :size="12" /> 复制
                </button>
                <span class="text-[12px]" style="color: var(--ui-muted);">{{ g.domains.length }} 个域名</span>
                <div class="ml-auto flex items-center gap-1.5">
                  <StatusBadge v-if="g.perf.msRange" tone="muted">
                    {{ g.perf.msRange }}
                  </StatusBadge>
                  <StatusBadge v-if="g.perf.speedText" tone="violet">
                    {{ g.perf.speedText }}
                  </StatusBadge>
                </div>
              </div>
              <div class="divide-y" style="border-color: var(--ui-border);">
                <div
                  v-for="e in g.entries"
                  :key="`${e.domain}-${e.ip}`"
                  class="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-[13px]"
                >
                  <span class="font-mono" style="color: var(--ui-ink);">{{ e.domain }}</span>
                  <div class="flex items-center gap-2">
                    <span
                      v-if="(cmp.get(e.domain) === 'diff' || cmp.get(e.domain) === 'missing') && currentIPsByDomain.get(e.domain)?.length"
                      class="text-[11.5px]"
                      style="color: var(--ui-muted);"
                    >
                      当前 <code class="px-1 py-0.5 rounded" style="background: var(--ui-surface-subtle);">{{ currentIPsByDomain.get(e.domain)!.join(', ') }}</code>
                    </span>
                    <StatusBadge :tone="cmp.get(e.domain) === 'same' ? 'ok' : cmp.get(e.domain) === 'diff' ? 'warn' : 'muted'">
                      {{ cmp.get(e.domain) === 'same' ? '已一致' : cmp.get(e.domain) === 'diff' ? '需更新' : '未写入' }}
                    </StatusBadge>
                  </div>
                </div>
              </div>
            </article>
          </div>
        </section>

        <details class="builtin ui-card px-4 py-2.5 shrink-0">
          <summary class="cursor-pointer text-[12.5px] font-semibold flex items-center gap-2" style="color: var(--ui-ink-2);">
            <AppIcon name="terminal" :size="14" /> 查看原始 hosts-recommended.txt（{{ rawRecLines.length }} 行）
          </summary>
          <div class="builtin-body mt-2 max-h-44 overflow-y-auto font-mono text-[12px] leading-relaxed">
            <div v-for="(l, idx) in rawRecLines" :key="idx" :style="{ color: l.startsWith('#') ? 'var(--ui-muted)' : 'var(--ui-ink)' }">
              {{ l || ' ' }}
            </div>
          </div>
        </details>
      </div>
    </template>

    <!-- Tab 2: Active Hosts + Raw Lines -->
    <template v-else-if="desktopStore.state.hostsTab === 'active'">
      <div class="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)] gap-3.5 overflow-hidden">
        <section class="ui-card flex flex-col min-h-0 overflow-hidden">
          <div class="flex items-center justify-between gap-2 px-4 py-2.5 border-b shrink-0" style="border-color: var(--ui-border);">
            <div class="flex items-center gap-2">
              <AppIcon name="server" :size="15" style="color: var(--ui-ok-ink);" />
              <b class="text-[13.5px]">生效中的托管记录</b>
              <StatusBadge tone="muted">{{ current.length }} 条（v4 {{ v4Count }} · v6 {{ v6Count }}）</StatusBadge>
            </div>
          </div>
          <div v-if="current.length" class="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-2.5 scroll-pane">
            <article
              v-for="g in hostGroups"
              :key="g.ip"
              class="rounded-xl border overflow-hidden"
              style="border-color: var(--ui-border);"
            >
              <div class="flex items-center gap-2 px-3.5 py-2 border-b" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
                <StatusBadge :tone="g.family === 6 ? 'v6' : 'v4'">IPv{{ g.family }}</StatusBadge>
                <span class="font-mono font-bold text-[13px]">{{ g.ip }}</span>
                <span class="text-[12px]" style="color: var(--ui-muted);">{{ g.domains.length }} 个域名</span>
              </div>
              <div class="divide-y" style="border-color: var(--ui-border);">
                <div v-for="c in g.entries" :key="`${c.domain}-${c.ip}`" class="flex items-center justify-between gap-2 px-3.5 py-2 text-[13px]">
                  <span class="font-mono">{{ c.domain }}</span>
                  <StatusBadge
                    :tone="activeBadges.get(`${c.domain}|${c.ip}`)?.tone ?? 'muted'"
                    :title="activeBadges.get(`${c.domain}|${c.ip}`)?.title"
                  >
                    {{ activeBadges.get(`${c.domain}|${c.ip}`)?.text ?? '—' }}
                  </StatusBadge>
                </div>
              </div>
            </article>
          </div>
          <div v-else class="flex-1 flex flex-col items-center justify-center text-center p-8 gap-2.5">
            <AppIcon name="server" :size="24" style="color: var(--ui-muted);" />
            <b>hosts 里还没有 NIKKE / 官方论坛记录</b>
            <p class="m-0 text-[12.5px]" style="color: var(--ui-muted);">运行一次优选检测并写入推荐清单后，生效记录会显示在这里。</p>
            <button type="button" class="ui-btn primary sm" @click="desktopStore.navTo('scan')">去优选检测</button>
          </div>
        </section>

        <section class="ui-card flex flex-col min-h-0 overflow-hidden">
          <div class="flex items-center justify-between gap-2 px-4 py-2.5 border-b shrink-0" style="border-color: var(--ui-border);">
            <div class="flex items-center gap-2">
              <AppIcon name="terminal" :size="15" style="color: var(--ui-muted);" />
              <b class="text-[13.5px]">hosts 原始行</b>
              <StatusBadge tone="muted">{{ rawHostsLines.length }} 行</StatusBadge>
            </div>
          </div>
          <div v-if="rawHostsLines.length" class="raw-box flex-1 min-h-0 overflow-y-auto p-3 font-mono text-[12px] leading-relaxed">
            <div v-for="(line, i) in rawHostsLines" :key="i" class="flex gap-3 py-0.5">
              <span class="w-6 text-right select-none shrink-0" style="color: var(--ui-faint);">{{ i + 1 }}</span>
              <span class="break-all" style="color: var(--ui-ink);">{{ line }}</span>
            </div>
          </div>
          <div v-else class="flex-1 flex items-center justify-center p-6 text-[13px]" style="color: var(--ui-muted);">
            当前 hosts 文件中没有匹配的原始行
          </div>
        </section>
      </div>
    </template>

    <!-- Tab 3: Backups & Apply Log -->
    <template v-else>
      <div class="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(340px,0.9fr)] gap-3.5 overflow-hidden">
        <section class="ui-card flex flex-col min-h-0 overflow-hidden">
          <div class="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b shrink-0" style="border-color: var(--ui-border);">
            <div class="flex items-center gap-2">
              <AppIcon name="archive" :size="15" style="color: var(--ui-warn-ink);" />
              <b class="text-[13.5px]">hosts 历史备份</b>
              <StatusBadge tone="muted">{{ backups.length }} 份</StatusBadge>
            </div>
            <span class="text-[11.5px] font-mono truncate max-w-[260px]" style="color: var(--ui-muted);" :title="st?.paths?.backupDir">
              {{ st?.paths?.backupDir }}
            </span>
          </div>

          <div v-if="backups.length" class="flex-1 min-h-0 overflow-y-auto p-3 space-y-2 scroll-pane">
            <div
              v-for="(b, idx) in backups"
              :key="b.name"
              class="flex flex-wrap items-center justify-between gap-2.5 p-3 rounded-xl border"
              style="background: var(--ui-surface-subtle); border-color: var(--ui-border);"
            >
              <div class="flex items-center gap-2.5 min-w-0">
                <span class="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style="background: var(--ui-surface); color: var(--ui-ink-2);">
                  <AppIcon name="archive" :size="16" />
                </span>
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5 text-[13px] font-semibold">
                    <span>{{ b.time }}</span>
                    <StatusBadge v-if="idx === 0" tone="info">最新</StatusBadge>
                  </div>
                  <div class="font-mono text-[11.5px] truncate" style="color: var(--ui-muted);" :title="b.name">
                    {{ b.name }} · {{ fmtSize(b.size) }}
                  </div>
                </div>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  class="ui-btn secondary sm"
                  :disabled="desktopStore.state.previewBusy === b.name"
                  @click="desktopStore.openBackupPreview(b.name)"
                >
                  <AppIcon name="eye" :size="13" /> 预览
                </button>
                <button
                  type="button"
                  class="ui-btn ghost sm"
                  :disabled="actionRunning"
                  @click="desktopStore.openRestoreModal(b.name)"
                >
                  <AppIcon name="undo" :size="13" /> 恢复
                </button>
              </div>
            </div>
          </div>
          <div v-else class="flex-1 flex flex-col items-center justify-center text-center p-8 gap-2">
            <AppIcon name="archive" :size="24" style="color: var(--ui-muted);" />
            <b>还没有任何备份</b>
            <p class="m-0 text-[12.5px]" style="color: var(--ui-muted);">每次写入或清空 hosts 前都会自动备份，完成后会出现在这里。</p>
          </div>
        </section>

        <LogConsole
          class="min-h-0"
          :lines="st?.applyLogTail || []"
          title="apply-log.txt · 最近操作"
          body-id="apply-log-body"
          empty-title="还没有 hosts 操作日志"
          empty-desc="写入、清空或恢复 hosts 后，详细操作记录与 DNS 复核结果会保存在这里。"
        />
      </div>
    </template>
  </div>
</template>
