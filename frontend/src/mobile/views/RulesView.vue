<script setup lang="ts">
import { computed } from 'vue';
import { mobileStore, type MobileRulesTab } from '../stores/mobileStore';
import { engineStore } from '@/shared/stores/engineStore';
import { MODE_LABEL } from '@/shared/constants/domains';
import { groupByIP, serverPerf } from '@/shared/selectors/engine';
import { rulesCompare } from '@/shared/selectors/mobile';
import { famOf, shortDateTime } from '@/shared/utils/format';
import AppIcon from '@/shared/components/AppIcon.vue';
import StatusBadge from '@/shared/components/StatusBadge.vue';

const st = computed(() => engineStore.state.st);
const mobile = computed(() => mobileStore.state.mobile);
const entries = computed(() => st.value?.entries || []);
const rules = computed(() => mobile.value?.rules);
const running = computed(() => !!mobile.value?.vpn?.running);

const cmp = computed(() => rulesCompare(st.value, mobile.value));
const recGroups = computed(() =>
  groupByIP(entries.value).map((g) => ({
    ...g,
    perf: serverPerf(engineStore.state.results, g),
  })),
);
const statusByDomain = computed(() => {
  const m = new Map<string, { tone: 'ok' | 'warn' | 'muted'; text: string }>();
  for (const [domain, s] of cmp.value.status.entries()) {
    if (s === 'same') m.set(domain, { tone: 'ok', text: '已生效' });
    else if (s === 'diff') m.set(domain, { tone: 'warn', text: '可更新' });
    else m.set(domain, { tone: 'muted', text: '未生效' });
  }
  return m;
});
const rawLines = computed(() => {
  const txt = (st.value?.recommendedText || '').replace(/\r?\n$/, '');
  return txt ? txt.split(/\r?\n/) : [];
});
const applyLog = computed(() => mobile.value?.applyLogTail || []);
const activeRuleTtl = computed(() => rules.value?.rules?.[0]?.ttl ?? 60);

const tabs: Array<{ id: MobileRulesTab; label: string }> = [
  { id: 'recommend', label: '推荐清单' },
  { id: 'active', label: '生效规则' },
  { id: 'history', label: '规则历史' },
];

function isCurrentHistory(it: { generatedAt?: string; ruleCount: number; mode?: string }) {
  const r = rules.value;
  return !!r?.present && it.generatedAt === r.generatedAt && it.ruleCount === r.ruleCount && (it.mode || '') === (r.mode || '');
}
</script>

<template>
  <div class="space-y-3.5 pb-2">
    <div class="m-seg" role="tablist" aria-label="规则视图切换">
      <button
        v-for="t in tabs"
        :key="t.id"
        type="button"
        role="tab"
        class="m-seg-btn"
        :class="{ active: mobileStore.state.rulesTab === t.id }"
        :aria-selected="mobileStore.state.rulesTab === t.id"
        @click="mobileStore.setRulesTab(t.id)"
      >
        {{ t.label }}
      </button>
    </div>

    <!-- Tab 1: Recommendations -->
    <template v-if="mobileStore.state.rulesTab === 'recommend'">
      <section v-if="!entries.length" class="ui-card p-6 text-center space-y-2.5">
        <AppIcon name="list" :size="26" class="mx-auto" style="color: var(--ui-muted);" />
        <b class="block text-[14.5px]">还没有推荐清单</b>
        <p class="m-0 text-[12.5px]" style="color: var(--ui-muted);">先在「检测」页运行一次检测，生成推荐解析地址后可在这里启用本地 DNS 加速。</p>
        <button type="button" class="ui-btn brand" @click="mobileStore.navTo('scan')">
          <AppIcon name="target" :size="15" /> 去检测
        </button>
      </section>

      <template v-else>
        <section class="ui-card p-4 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <b class="text-[14px]">推荐清单</b>
            <StatusBadge :tone="cmp.pending === 0 ? 'ok' : rules?.present ? 'warn' : 'muted'">
              {{ cmp.pending === 0 ? '已与生效规则一致' : rules?.present ? `${cmp.pending} 个域名可更新` : '尚未应用' }}
            </StatusBadge>
          </div>
          <div class="text-[12px]" style="color: var(--ui-muted);">
            生成于 {{ shortDateTime(st?.recommendedTime) }} · {{ MODE_LABEL[st?.mode || 'auto'] }}模式
          </div>
          <div class="grid grid-cols-4 gap-2 p-2.5 rounded-xl text-center" style="background: var(--ui-surface-subtle);">
            <div><b class="block font-mono text-[15px]">{{ entries.length }}</b><span class="text-[11px]" style="color: var(--ui-muted);">条地址</span></div>
            <div><b class="block font-mono text-[15px]">{{ cmp.total }}</b><span class="text-[11px]" style="color: var(--ui-muted);">个域名</span></div>
            <div><b class="block font-mono text-[15px]">{{ recGroups.length }}</b><span class="text-[11px]" style="color: var(--ui-muted);">服务器</span></div>
            <div><b class="block font-mono text-[15px]">{{ cmp.same }}</b><span class="text-[11px]" style="color: var(--ui-muted);">已生效</span></div>
          </div>
        </section>

        <div class="flex items-center justify-between px-1 text-[12.5px]">
          <b>按服务器核对</b>
          <span style="color: var(--ui-muted);">{{ entries.length }} 条地址 · {{ cmp.total }} 个域名</span>
        </div>

        <article v-for="g in recGroups" :key="g.ip" class="ui-card overflow-hidden">
          <div class="px-3.5 py-2.5 border-b space-y-1.5" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
            <div class="flex items-center gap-2">
              <StatusBadge :tone="g.family === 6 ? 'v6' : 'v4'">IPv{{ g.family }}</StatusBadge>
              <b class="font-mono text-[13px] truncate">{{ g.ip }}</b>
              <span class="ml-auto text-[11.5px] shrink-0" style="color: var(--ui-muted);">{{ g.domains.length }} 域名</span>
            </div>
            <div v-if="g.perf.msRange || g.perf.speedText" class="flex flex-wrap gap-1.5">
              <StatusBadge v-if="g.perf.msRange" tone="muted">
                {{ g.perf.msRange }}
              </StatusBadge>
              <StatusBadge v-if="g.perf.speedText" tone="violet">
                {{ g.perf.speedText }}
              </StatusBadge>
            </div>
          </div>
          <div class="divide-y" style="border-color: var(--ui-border);">
            <div v-for="e in g.entries" :key="`${e.domain}-${e.ip}`" class="flex items-center justify-between gap-2 px-3.5 py-2 text-[12.5px]">
              <span class="font-mono truncate">{{ e.domain }}</span>
              <StatusBadge :tone="statusByDomain.get(e.domain)?.tone ?? 'muted'">
                {{ statusByDomain.get(e.domain)?.text ?? '未生效' }}
              </StatusBadge>
            </div>
          </div>
        </article>

        <section class="ui-card overflow-hidden">
          <button
            type="button"
            class="w-full flex items-center justify-between px-3.5 py-3 border-0 bg-transparent text-left cursor-pointer"
            @click="mobileStore.state.showRaw = !mobileStore.state.showRaw"
          >
            <span class="inline-flex items-center gap-2 font-semibold text-[13px]">
              <AppIcon name="terminal" :size="15" /> 原始推荐清单 <span class="text-[11.5px] font-normal" style="color: var(--ui-muted);">{{ rawLines.length }} 行</span>
            </span>
            <AppIcon name="chevron" :size="15" class="transition-transform" :class="{ 'rotate-180': mobileStore.state.showRaw }" />
          </button>
          <pre
            v-if="mobileStore.state.showRaw"
            class="m-raw m-0 px-3.5 pb-3.5 pt-2 border-t max-h-56 overflow-y-auto font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap break-all"
            style="border-color: var(--ui-border); color: var(--ui-ink-2);"
          >{{ rawLines.join('\n') }}</pre>
        </section>

        <div class="m-sticky-cta space-y-1.5">
          <button
            v-if="running"
            type="button"
            class="ui-btn brand lg block"
            @click="mobileStore.openSheet({ type: 'apply' })"
          >
            <AppIcon name="refresh" :size="15" />
            {{ cmp.pending ? `更新生效规则（${cmp.pending} 个域名有变化）` : '重新应用当前规则' }}
          </button>
          <button
            v-else
            type="button"
            class="ui-btn brand lg block"
            @click="mobileStore.openAccelSheet()"
          >
            <AppIcon name="shield" :size="15" /> 应用并启用加速
          </button>
          <div class="text-center text-[11px]" style="color: var(--ui-muted);">
            {{ running ? '热加载 · 不断开 VPN，无需重启游戏' : '写入规则并启动本地 DNS 加速 · 可随时停止' }}
          </div>
        </div>
      </template>
    </template>

    <!-- Tab 2: Active Rules -->
    <template v-else-if="mobileStore.state.rulesTab === 'active'">
      <section v-if="!rules?.present" class="ui-card p-6 text-center space-y-2.5">
        <AppIcon name="shield" :size="26" class="mx-auto" style="color: var(--ui-muted);" />
        <b class="block text-[14.5px]">还没有生效规则</b>
        <p class="m-0 text-[12.5px]" style="color: var(--ui-muted);">在「推荐清单」里应用规则后，这里会列出每个域名对应的解析地址。</p>
        <button type="button" class="ui-btn brand" @click="mobileStore.setRulesTab('recommend')">查看推荐清单</button>
      </section>

      <template v-else>
        <section class="ui-card p-4 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <b class="text-[14px]">生效规则</b>
            <StatusBadge :tone="running ? 'ok' : 'muted'">{{ running ? '加速运行中' : '加速未开启' }}</StatusBadge>
          </div>
          <div class="text-[12px]" style="color: var(--ui-muted);">
            生成于 {{ shortDateTime(rules.generatedAt) }} · {{ MODE_LABEL[rules.mode || 'auto'] }}模式
          </div>
          <div class="grid grid-cols-4 gap-2 p-2.5 rounded-xl text-center" style="background: var(--ui-surface-subtle);">
            <div><b class="block font-mono text-[15px]">{{ rules.ruleCount }}</b><span class="text-[11px]" style="color: var(--ui-muted);">域名</span></div>
            <div><b class="block font-mono text-[15px]">{{ rules.ipCount }}</b><span class="text-[11px]" style="color: var(--ui-muted);">地址</span></div>
            <div><b class="block font-mono text-[15px]">{{ activeRuleTtl }}s</b><span class="text-[11px]" style="color: var(--ui-muted);">TTL</span></div>
            <div><b class="block font-mono text-[15px]">{{ mobile?.historyCount ?? 0 }}</b><span class="text-[11px]" style="color: var(--ui-muted);">快照</span></div>
          </div>
          <div v-if="!running" class="ui-banner info text-[12px] py-2">
            <AppIcon name="info" :size="14" /> 规则已保存；回到「加速」页启用后生效
          </div>
        </section>

        <div class="ui-card divide-y overflow-hidden" style="border-color: var(--ui-border);">
          <div v-for="r in rules.rules" :key="r.domain" class="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-1.5">
            <span class="font-mono text-[12.5px]">{{ r.domain }}</span>
            <div class="flex flex-wrap gap-1">
              <StatusBadge v-for="ip in r.ips" :key="ip" :tone="famOf(ip) === 6 ? 'v6' : 'v4'">
                <span class="font-mono">{{ ip }}</span>
              </StatusBadge>
            </div>
          </div>
        </div>
      </template>
    </template>

    <!-- Tab 3: Rule History -->
    <template v-else>
      <section v-if="mobileStore.state.history.loading && !mobileStore.state.history.list.length" class="ui-card p-6 text-center text-[13px]" style="color: var(--ui-muted);">
        <span class="ui-spinner mr-2" /> 正在读取规则快照…
      </section>
      <section v-else-if="!mobileStore.state.history.list.length" class="ui-card p-6 text-center space-y-2">
        <AppIcon name="history" :size="24" class="mx-auto" style="color: var(--ui-muted);" />
        <b class="block text-[14px]">还没有规则快照</b>
        <p class="m-0 text-[12.5px]" style="color: var(--ui-muted);">每次应用规则时会自动保存快照（最多 {{ mobileStore.state.history.max }} 份），可随时回滚。</p>
      </section>
      <div v-else class="ui-card divide-y overflow-hidden" style="border-color: var(--ui-border);">
        <div v-for="it in mobileStore.state.history.list" :key="it.id" class="p-3.5 flex items-center gap-3">
          <span class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style="background: var(--ui-violet-bg); color: var(--ui-violet-ink);">
            <AppIcon name="history" :size="17" />
          </span>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold">
              <span>{{ it.savedAt || it.generatedAt || it.id }}</span>
              <StatusBadge v-if="isCurrentHistory(it)" tone="ok">当前生效</StatusBadge>
            </div>
            <div class="text-[11.5px]" style="color: var(--ui-muted);">
              {{ MODE_LABEL[(it.mode as 'auto') || 'auto'] || it.mode }}模式 · {{ it.ruleCount }} 域名 / {{ it.ipCount }} 地址
            </div>
            <code class="text-[11px]" style="color: var(--ui-faint);">{{ it.id }}</code>
          </div>
          <button
            v-if="!isCurrentHistory(it)"
            type="button"
            class="ui-btn secondary sm shrink-0"
            @click="mobileStore.openSheet({ type: 'rollback', id: it.id })"
          >
            回滚
          </button>
        </div>
      </div>

      <!-- Apply log preview -->
      <section class="ui-card p-3.5 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <span class="inline-flex items-center gap-1.5 font-bold text-[13px]">
            <AppIcon name="terminal" :size="15" /> 操作记录 <span class="text-[11.5px] font-normal" style="color: var(--ui-muted);">{{ applyLog.length }} 行</span>
          </span>
          <button
            v-if="applyLog.length"
            type="button"
            class="inline-flex items-center gap-0.5 text-[12px] font-semibold border-0 bg-transparent cursor-pointer"
            style="color: var(--ui-sky-ink);"
            @click="mobileStore.openSheet({ type: 'applylog' })"
          >
            全部 <AppIcon name="chevronRight" :size="13" />
          </button>
        </div>
        <div v-if="applyLog.length" class="rounded-xl p-2.5 font-mono text-[11.5px] space-y-0.5" style="background: var(--ui-console-bg); color: var(--ui-console-text); border: 1px solid var(--ui-console-border);">
          <div v-for="(l, i) in applyLog.slice(-6)" :key="i" class="truncate">{{ l }}</div>
        </div>
        <div v-else class="text-[12px] py-2 text-center" style="color: var(--ui-muted);">
          启用、更新或回滚规则后，这里会记录操作
        </div>
      </section>
    </template>
  </div>
</template>
