<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { desktopStore, type DiagnosticsTab } from '../stores/desktopStore';
import { engineStore } from '@/shared/stores/engineStore';
import { certInfo, fmtKbps, latTone } from '@/shared/utils/format';
import AppIcon from '@/shared/components/AppIcon.vue';
import StatusBadge from '@/shared/components/StatusBadge.vue';
import LogConsole from '@/shared/components/LogConsole.vue';
import ActionBanner from '../shell/ActionBanner.vue';

const st = computed(() => engineStore.state.st);
const v6On = computed(() => st.value?.ipv6Available !== false);
const domains = computed(() => st.value?.domains || []);

const defRes = computed(() => engineStore.state.defaults);
const defBusy = computed(() => engineStore.state.defaultsBusy);
const defProg = computed(() => engineStore.state.defaultsProgress);
const actionRunning = computed(() => desktopStore.state.action?.status === 'running');

const missingSet = computed(() => new Set((defRes.value?.missing || []).map((e) => `${e.domain}|${e.ip}`)));
const abnormalCount = computed(() =>
  (defRes.value?.bad || 0) + (defRes.value?.dead || 0) + (defRes.value?.timeout || 0),
);

const dnsFamily = computed(() => (engineStore.state.dns.family === 6 && !v6On.value ? 4 : engineStore.state.dns.family));
const dnsRows = computed(() => engineStore.state.dns.results[dnsFamily.value]);

const seedDomain = ref('');
const seedIp = ref('');

watch(
  domains,
  (list) => {
    if (list.length && !seedDomain.value) seedDomain.value = list[0].domain;
  },
  { immediate: true },
);

const tabs: Array<{ id: DiagnosticsTab; label: string; icon: 'pulse' | 'wifi' | 'globe' }> = [
  { id: 'defaults', label: '默认地址体检', icon: 'pulse' },
  { id: 'dns', label: '内置 DNS / DoH', icon: 'wifi' },
  { id: 'ipv6', label: 'IPv6 出口与候选', icon: 'globe' },
];

async function handleAddSeed() {
  const res = await engineStore.addSeed(seedDomain.value, seedIp.value);
  if (res?.usable) seedIp.value = '';
}
</script>

<template>
  <div class="flex flex-col gap-3.5 h-full min-h-0">
    <!-- Top Tabs -->
    <section class="ui-card px-4 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
      <div class="d-tabs" role="tablist" aria-label="网络诊断工具">
        <button
          v-for="t in tabs"
          :key="t.id"
          type="button"
          role="tab"
          class="d-tab"
          :class="{ active: desktopStore.state.diagnosticsTab === t.id }"
          :aria-selected="desktopStore.state.diagnosticsTab === t.id"
          @click="desktopStore.state.diagnosticsTab = t.id"
        >
          <AppIcon :name="t.icon" :size="14" />
          <span>{{ t.label }}</span>
        </button>
      </div>
      <span class="text-[12px]" style="color: var(--ui-muted);">只读网络体检与探测工具，不会自动修改系统 hosts</span>
    </section>

    <ActionBanner page="diagnostics" />

    <!-- Tab 1: Default Address Health Check -->
    <template v-if="desktopStore.state.diagnosticsTab === 'defaults'">
      <section class="ui-card px-4 py-3.5 space-y-2.5 shrink-0">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <b class="text-[14.5px]">
                {{ defRes ? `${defRes.ok} 条可用 · ${abnormalCount} 条异常` : '按默认地址体检' }}
              </b>
              <template v-if="defRes">
                <StatusBadge tone="ok">可用 {{ defRes.ok }}</StatusBadge>
                <StatusBadge v-if="defRes.bad" tone="bad">异常 {{ defRes.bad }}</StatusBadge>
                <StatusBadge v-if="defRes.dead" tone="muted">不通 {{ defRes.dead }}</StatusBadge>
                <StatusBadge v-if="defRes.timeout" tone="warn">超时 {{ defRes.timeout }}</StatusBadge>
              </template>
              <template v-else>
                <StatusBadge tone="info">不修改 hosts</StatusBadge>
                <StatusBadge tone="muted">不依赖游戏日志</StatusBadge>
              </template>
            </div>
            <p class="m-0 mt-0.5 text-[12.5px]" style="color: var(--ui-muted);">
              {{ defRes ? `${defRes.generatedAt || ''} · 报告已保存到 default-check.txt` : '逐条检查 hosts 现有记录与内置默认地址的 TCP 443 延迟、TLS 证书与下载速度。' }}
            </p>
          </div>
          <div class="flex items-center gap-2">
            <button
              v-if="defRes?.missing?.length"
              type="button"
              class="ui-btn primary sm"
              :disabled="actionRunning"
              @click="desktopStore.openMissingModal()"
            >
              <AppIcon name="save" :size="14" /> 补入 {{ defRes.missing.length }} 条缺失记录
            </button>
            <button
              v-if="defBusy"
              type="button"
              class="ui-btn danger sm"
              @click="engineStore.cancelScan()"
            >
              <AppIcon name="stop" :size="14" /> 取消体检
            </button>
            <button
              v-else
              type="button"
              class="ui-btn"
              :class="defRes ? 'secondary sm' : 'primary'"
              @click="desktopStore.runCheckDefaults()"
            >
              <AppIcon :name="defRes ? 'refresh' : 'play'" :size="14" />
              {{ defRes ? '重新体检' : '开始体检' }}
            </button>
          </div>
        </div>

        <div v-if="defBusy" class="space-y-1">
          <div class="h-1.5 rounded-full overflow-hidden" style="background: var(--ui-surface-subtle);">
            <div class="h-full rounded-full transition-all" :style="{ width: `${Math.round(defProg.percent || 0)}%`, background: 'var(--ui-hero-grad)' }" />
          </div>
          <div class="flex justify-between text-[12px]" style="color: var(--ui-muted);">
            <span>{{ defProg.message || '正在体检默认地址…' }}</span>
            <span class="font-mono">{{ Math.round(defProg.percent || 0) }}%</span>
          </div>
        </div>
      </section>

      <template v-if="defRes">
        <div
          v-if="defRes.advice"
          class="ui-banner items-center justify-between gap-3 shrink-0"
          :class="abnormalCount ? 'warn' : defRes.missing?.length ? 'info' : 'ok'"
        >
          <div class="flex items-center gap-2">
            <AppIcon name="info" :size="16" />
            <span>{{ defRes.advice }}</span>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <button v-if="abnormalCount" type="button" class="ui-btn primary sm" @click="desktopStore.navTo('scan')">去优选检测</button>
            <button type="button" class="ui-btn secondary sm" @click="desktopStore.navTo('hosts', { hostsTab: 'recommend' })">查看推荐清单</button>
          </div>
        </div>

        <section class="ui-card flex-1 min-h-0 flex flex-col overflow-hidden">
          <div class="table-wrap flex-1 min-h-0 overflow-auto">
            <table class="d-table">
              <thead>
                <tr>
                  <th>域名</th>
                  <th>IP</th>
                  <th>来源</th>
                  <th>延迟</th>
                  <th>证书</th>
                  <th>下载速度</th>
                  <th>说明</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(row, idx) in (defRes.rows || [])" :key="`${row.domain}-${row.ip}-${idx}`">
                  <td class="font-mono font-medium">{{ row.domain }}</td>
                  <td class="font-mono text-[12.5px]">{{ row.ip }}</td>
                  <td><StatusBadge :tone="row.source === '内置' ? 'info' : 'muted'">{{ row.source }}</StatusBadge></td>
                  <td class="font-mono" :class="latTone(row.ms) ? `lat-${latTone(row.ms)}` : ''">
                    {{ row.ms != null ? `${row.ms}ms` : '不通' }}
                  </td>
                  <td>
                    <StatusBadge :tone="certInfo(row).tone" :title="certInfo(row).title">{{ certInfo(row).label }}</StatusBadge>
                  </td>
                  <td class="font-mono">{{ row.kbps ? fmtKbps(row.kbps) : '—' }}</td>
                  <td class="text-[12px]" style="color: var(--ui-muted);">
                    <StatusBadge v-if="missingSet.has(`${row.domain}|${row.ip}`)" tone="info">hosts 中缺失 · 可补入</StatusBadge>
                    <span v-else>{{ row.note || '' }}</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <details class="builtin ui-card px-4 py-2 shrink-0">
          <summary class="cursor-pointer text-[12.5px] font-semibold">查看体检日志（{{ engineStore.defaultsLogEntries.value.length }} 行）</summary>
          <div class="builtin-body report-log mt-2 max-h-40 overflow-y-auto font-mono text-[12px]">
            <div v-for="entry in engineStore.defaultsLogEntries.value" :key="entry.id" :class="entry.cls">{{ entry.text || ' ' }}</div>
          </div>
        </details>
      </template>

      <LogConsole
        v-else
        class="flex-1 min-h-0"
        :entries="engineStore.defaultsLogEntries.value"
        :seq="engineStore.defaultsLogSeq.value"
        title="engine · 体检日志"
        empty-icon="pulse"
        empty-title="体检日志会实时显示在这里"
        empty-desc="点击上方「开始体检」，逐条检查 hosts 现有记录与内置默认地址的 TCP 443 延迟、TLS 证书链和下载速度。"
      />
    </template>

    <!-- Tab 2: Builtin DNS / DoH Probe -->
    <section v-else-if="desktopStore.state.diagnosticsTab === 'dns'" class="ui-card flex-1 min-h-0 flex flex-col p-4 gap-3.5 overflow-hidden">
      <div class="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div class="d-tabs">
          <button type="button" class="d-tab" :class="{ active: dnsFamily === 4 }" @click="engineStore.state.dns.family = 4">
            IPv4 DNS · {{ st?.dnsIPv4Count ?? 0 }} 台
          </button>
          <button v-if="v6On" type="button" class="d-tab" :class="{ active: dnsFamily === 6 }" @click="engineStore.state.dns.family = 6">
            IPv6 DNS · {{ st?.dnsIPv6Count ?? 0 }} 台
          </button>
          <button type="button" class="d-tab" :class="{ active: dnsFamily === 'doh' }" @click="engineStore.state.dns.family = 'doh'">
            DoH · {{ st?.dohCount ?? 0 }} 台
          </button>
        </div>

        <button type="button" class="ui-btn primary sm" :disabled="engineStore.state.dns.busy" @click="engineStore.testDNS()">
          <span v-if="engineStore.state.dns.busy" class="ui-spinner" />
          <AppIcon v-else name="play" :size="13" />
          {{ engineStore.state.dns.busy ? '查询中…' : '开始测试' }}
        </button>
      </div>

      <div v-if="dnsRows?.length" class="table-wrap flex-1 min-h-0 overflow-auto rounded-xl border" style="border-color: var(--ui-border);">
        <table class="d-table">
          <thead>
            <tr>
              <th>服务器</th>
              <th>状态</th>
              <th>耗时</th>
              <th>返回地址</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in dnsRows" :key="p.server">
              <td class="font-mono break-all">{{ p.server }}</td>
              <td><StatusBadge :tone="p.ok ? 'ok' : 'bad'">{{ p.ok ? 'OK' : '超时 / 失败' }}</StatusBadge></td>
              <td class="font-mono">{{ p.ok ? `${p.ms} ms` : '—' }}</td>
              <td class="font-mono text-[12.5px]">{{ p.ips?.length ? p.ips.slice(0, 2).join(', ') : '无记录' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-else class="flex-1 flex flex-col items-center justify-center text-center p-8 gap-2" style="color: var(--ui-muted);">
        <AppIcon name="wifi" :size="24" />
        <p class="m-0 text-[13px] max-w-md">
          {{ dnsFamily === 'doh'
            ? '用内置 DoH（RFC 8484）查询 dns.alidns.com 的 A 记录，检验哪些 DoH 服务器在当前网络下可用。'
            : `用内置 IPv${dnsFamily} DNS 查询 dns.alidns.com 的 ${dnsFamily === 6 ? 'AAAA' : 'A'} 记录，检验哪些公共 DNS 在当前网络下可用。` }}
        </p>
      </div>
    </section>

    <!-- Tab 3: IPv6 Egress & Seeds -->
    <div v-else class="flex-1 min-h-0 overflow-y-auto space-y-3.5 scroll-pane pr-0.5">
      <section class="ui-card p-4 space-y-3.5">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div class="flex items-center gap-2">
              <b class="text-[14px]">IPv6 出口状态与手填候选</b>
              <StatusBadge :tone="engineStore.state.egress === true ? 'ok' : engineStore.state.egress === false ? 'bad' : 'muted'">
                {{ engineStore.state.egress === true ? 'IPv6 出口可用' : engineStore.state.egress === false ? 'IPv6 出口不可用' : '未探测' }}
              </StatusBadge>
            </div>
            <p class="m-0 mt-0.5 text-[12.5px]" style="color: var(--ui-muted);">
              {{ v6On
                ? '只接受全局单播地址（不支持 fe80:: / fc00:: / ::1），添加时会自动做 TCP 与 TLS 证书测试。'
                : '本机无可用 IPv6 出口，已自动禁用 IPv6 候选、动态发现与 IPv6 DNS 诊断；接入 IPv6 网络后点击重新探测即可恢复。' }}
            </p>
          </div>
          <button type="button" class="ui-btn secondary sm" :disabled="engineStore.state.egressBusy" @click="engineStore.testEgress()">
            <span v-if="engineStore.state.egressBusy" class="ui-spinner" />
            <AppIcon v-else name="wifi" :size="14" />
            {{ engineStore.state.egressBusy ? '探测中…' : '重新探测 IPv6 出口' }}
          </button>
        </div>

        <template v-if="v6On">
          <div class="flex flex-wrap items-center gap-2">
            <select v-model="seedDomain" class="ui-select flex-1 min-w-[220px]" aria-label="目标域名">
              <option v-for="d in domains" :key="d.domain" :value="d.domain">{{ d.domain }} · {{ d.role }}</option>
            </select>
            <input
              v-model="seedIp"
              class="ui-input font-mono flex-1 min-w-[220px]"
              placeholder="240e:... / 2408:..."
              autocomplete="off"
              spellcheck="false"
              @keydown.enter.prevent="handleAddSeed"
            />
            <button type="button" class="ui-btn primary" :disabled="engineStore.state.seed.busy" @click="handleAddSeed">
              <span v-if="engineStore.state.seed.busy" class="ui-spinner" />
              <AppIcon v-else name="plus" :size="14" />
              {{ engineStore.state.seed.busy ? '测试中…' : '测试并添加' }}
            </button>
          </div>

          <div
            v-if="engineStore.state.seed.result"
            class="ui-banner flex-col gap-1"
            :class="engineStore.state.seed.result.usable ? 'ok' : engineStore.state.seed.result.tcpOk ? 'danger' : 'warn'"
          >
            <div class="flex flex-wrap items-center gap-2 font-semibold">
              <AppIcon :name="engineStore.state.seed.result.usable ? 'checkCircle' : 'alert'" :size="15" />
              <span>{{ engineStore.state.seed.result.domain }} · <span class="font-mono">{{ engineStore.state.seed.result.ip }}</span></span>
              <StatusBadge :tone="engineStore.state.seed.result.tcpOk ? 'ok' : 'bad'">
                {{ engineStore.state.seed.result.tcpOk ? `${engineStore.state.seed.result.latencyMs} ms` : 'TCP 不通' }}
              </StatusBadge>
              <StatusBadge v-if="engineStore.state.seed.result.tcpOk" :tone="engineStore.state.seed.result.usable ? 'ok' : 'bad'">
                证书 {{ engineStore.state.seed.result.cert }}
              </StatusBadge>
            </div>
            <div class="text-[12px] opacity-90">
              {{ engineStore.state.seed.result.message }}<template v-if="engineStore.state.seed.result.certNote"> · {{ engineStore.state.seed.result.certNote }}</template>
            </div>
          </div>

          <div class="space-y-2">
            <div class="text-[12.5px] font-semibold">已添加的手填候选（{{ st?.v6Seeds?.length || 0 }}）</div>
            <div v-if="st?.v6Seeds?.length" class="space-y-1.5">
              <div
                v-for="s in st.v6Seeds"
                :key="`${s.domain}-${s.ip}`"
                class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-[12.5px]"
                style="background: var(--ui-surface-subtle); border-color: var(--ui-border);"
              >
                <div class="flex flex-wrap items-center gap-2 min-w-0">
                  <span class="font-mono font-semibold">{{ s.ip }}</span>
                  <span class="font-mono text-[12px]" style="color: var(--ui-muted);">{{ s.domain }}</span>
                </div>
                <button
                  type="button"
                  class="ui-btn ghost sm"
                  title="移除这条手填候选"
                  @click="engineStore.removeSeed(s.domain, s.ip)"
                >
                  <AppIcon name="x" :size="13" />
                </button>
              </div>
            </div>
            <p v-else class="m-0 text-[12.5px]" style="color: var(--ui-muted);">还没有手填的 IPv6 候选。</p>
          </div>

          <details class="builtin rounded-xl border px-3.5 py-2.5" style="border-color: var(--ui-border);">
            <summary class="cursor-pointer text-[12.5px] font-semibold">
              内置 IPv6 兜底地址（{{ st?.builtinV6?.length || 0 }} 条）
            </summary>
            <div class="builtin-body mt-2 max-h-48 overflow-y-auto space-y-1 font-mono text-[12px]">
              <div v-for="b in (st?.builtinV6 || [])" :key="`${b.domain}-${b.ip}`" class="flex justify-between gap-3 py-1 border-b" style="border-color: var(--ui-border);">
                <span>{{ b.ip }}</span>
                <span style="color: var(--ui-muted);">{{ b.domain }}</span>
              </div>
            </div>
          </details>
        </template>
      </section>
    </div>
  </div>
</template>
