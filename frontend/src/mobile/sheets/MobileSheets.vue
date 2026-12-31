<script setup lang="ts">
import { computed } from 'vue';
import { mobileStore } from '../stores/mobileStore';
import { engineStore } from '@/shared/stores/engineStore';
import { MODE_DESC, MODE_LABEL, MODE_SHORT } from '@/shared/constants/domains';
import { groupByIP } from '@/shared/selectors/engine';
import { dnsStats, entriesForAccel, rulesCompare } from '@/shared/selectors/mobile';
import { famOf } from '@/shared/utils/format';
import { copyText } from '@/shared/composables/useClipboard';
import type { IPMode } from '@/shared/types';
import BottomSheet from '@/shared/components/BottomSheet.vue';
import DomainGroupPicker from '@/shared/components/DomainGroupPicker.vue';
import CandidateList from '@/shared/components/CandidateList.vue';
import StatusBadge from '@/shared/components/StatusBadge.vue';
import AppIcon from '@/shared/components/AppIcon.vue';

const sheet = computed(() => mobileStore.state.sheet);
const st = computed(() => engineStore.state.st);
const mobile = computed(() => mobileStore.state.mobile);
const v6On = computed(() => st.value?.ipv6Available !== false);
const scanning = computed(() => engineStore.state.scanning);
const mode = computed(() => engineStore.state.scanReq.mode);
const speed = computed(() => engineStore.state.scanReq.speed);
const selected = computed(() => engineStore.state.scanReq.domains);
const domains = computed(() => st.value?.domains || []);

const modes: IPMode[] = ['auto', 'ipv4', 'ipv6', 'both'];

const accelEntries = computed(() => entriesForAccel(st.value, mobile.value));
const accelGroups = computed(() => groupByIP(accelEntries.value));
const recEntries = computed(() => st.value?.entries || []);
const recGroups = computed(() => groupByIP(recEntries.value));
const cmp = computed(() => rulesCompare(st.value, mobile.value));

const rollbackItem = computed(() => {
  const s = sheet.value;
  if (s?.type !== 'rollback') return null;
  return mobileStore.state.history.list.find((h) => h.id === s.id) || null;
});

const candidateRes = computed(() => {
  const s = sheet.value;
  if (s?.type !== 'candidate') return null;
  return engineStore.state.results[s.domain] || null;
});

const dnsLogStats = computed(() => dnsStats(mobileStore.state.dnsLogFull || []));
const reversedDnsLog = computed(() => (mobileStore.state.dnsLogFull ? [...mobileStore.state.dnsLogFull].reverse() : []));
const applyLogLines = computed(() => mobile.value?.applyLogTail || []);
const isDefaultsLogSheet = computed(() => sheet.value?.type === 'scanlog' && sheet.value.source === 'defaults');
const activeLogEntries = computed(() => (isDefaultsLogSheet.value ? engineStore.defaultsLogEntries.value : engineStore.logEntries.value));
</script>

<template>
  <!-- 0. In-Place Scan Config Drawer (replaces deep settings subpage jump) -->
  <BottomSheet
    :open="sheet?.type === 'scanConfig'"
    icon="sliders"
    tone="sky"
    title="检测参数与域名"
    :sub="`${MODE_LABEL[mode]} · ${speed ? '完整检测' : '快速检测'} · ${selected.size}/${domains.length} 域名`"
    tall
    @close="mobileStore.closeSheet()"
  >
    <section class="space-y-2">
      <div class="text-[13px] font-bold">IP 写入模式</div>
      <div class="grid grid-cols-2 gap-2">
        <button
          v-for="m in modes"
          :key="m"
          type="button"
          class="p-2.5 rounded-xl border text-left cursor-pointer disabled:opacity-40"
          :disabled="scanning || (!v6On && (m === 'ipv6' || m === 'both'))"
          :style="mode === m ? { background: 'var(--ui-sky-bg)', borderColor: 'var(--ui-sky-border)' } : { background: 'var(--ui-surface-subtle)', borderColor: 'var(--ui-border)' }"
          @click="engineStore.saveMode(m)"
        >
          <b class="block text-[13px]">{{ MODE_LABEL[m] }}</b>
          <small class="text-[11px]" style="color: var(--ui-muted);">{{ MODE_SHORT[m] }}</small>
        </button>
      </div>
      <p class="m-0 text-[11.5px]" style="color: var(--ui-muted);">{{ !v6On && mode === 'auto' ? '无可用 IPv6 出口，自动模式仅使用 IPv4' : MODE_DESC[mode] }}</p>
    </section>

    <section class="space-y-2">
      <div class="text-[13px] font-bold">检测深度</div>
      <div class="grid grid-cols-2 gap-2">
        <button
          type="button"
          class="p-2.5 rounded-xl border text-left cursor-pointer"
          :disabled="scanning"
          :style="speed ? { background: 'var(--ui-sky-bg)', borderColor: 'var(--ui-sky-border)' } : { background: 'var(--ui-surface-subtle)', borderColor: 'var(--ui-border)' }"
          @click="engineStore.setDepth(true)"
        >
          <b class="block text-[13px]">完整检测</b>
          <small class="text-[11px]" style="color: var(--ui-muted);">延迟 + 证书 + 测速 · 约 1 分钟</small>
        </button>
        <button
          type="button"
          class="p-2.5 rounded-xl border text-left cursor-pointer"
          :disabled="scanning"
          :style="!speed ? { background: 'var(--ui-sky-bg)', borderColor: 'var(--ui-sky-border)' } : { background: 'var(--ui-surface-subtle)', borderColor: 'var(--ui-border)' }"
          @click="engineStore.setDepth(false)"
        >
          <b class="block text-[13px]">快速检测</b>
          <small class="text-[11px]" style="color: var(--ui-muted);">延迟 + 证书 · 约 30 秒</small>
        </button>
      </div>
    </section>

    <section class="space-y-2">
      <div class="text-[13px] font-bold">检测域名</div>
      <DomainGroupPicker
        :domains="domains"
        :selected="selected"
        :disabled="scanning"
        variant="mobile"
        default-fold-non-core
        @toggle-domain="engineStore.toggleDomain"
        @toggle-region="engineStore.toggleRegion"
        @select-all="engineStore.selectDomains('all')"
        @select-core="engineStore.selectDomains('core')"
        @select-none="engineStore.selectDomains('none')"
      />
    </section>

    <template #footer>
      <button
        v-if="scanning"
        type="button"
        class="ui-btn danger lg block"
        :disabled="engineStore.state.cancelling"
        @click="engineStore.cancelScan()"
      >
        <AppIcon name="stop" :size="15" /> {{ engineStore.state.cancelling ? '正在取消…' : '取消检测' }}
      </button>
      <button
        v-else
        type="button"
        class="ui-btn brand lg block"
        :disabled="!selected.size"
        @click="mobileStore.startScan()"
      >
        <AppIcon name="play" :size="15" /> {{ engineStore.state.scan ? '重新检测' : '开始检测' }}（{{ selected.size }} 个域名）
      </button>
    </template>
  </BottomSheet>

  <!-- 1. Start Accel Sheet -->
  <BottomSheet
    :open="sheet?.type === 'accel'"
    icon="shield"
    tone="sky"
    title="启用本地 DNS 加速？"
    :sub="`写入模式 ${MODE_LABEL[st?.mode || mode]} · 仅接管游戏 DNS · 可随时停止`"
    @close="mobileStore.closeSheet()"
  >
    <p class="m-0 text-[13px]">
      将用推荐清单中的 <b>{{ accelEntries.length }}</b> 条地址（集中在 <b>{{ accelGroups.length }}</b> 个服务器）加速 <b>{{ new Set(accelEntries.map((e) => e.domain)).size }}</b> 个域名：
    </p>
    <div class="m-preview-box max-h-44 overflow-y-auto rounded-xl border divide-y" style="border-color: var(--ui-border); background: var(--ui-surface-subtle);">
      <div v-for="g in accelGroups.slice(0, 10)" :key="g.ip" class="px-3 py-2 text-[12px]">
        <div class="flex items-center gap-1.5"><StatusBadge :tone="g.family === 6 ? 'v6' : 'v4'">v{{ g.family }}</StatusBadge><b class="font-mono">{{ g.ip }}</b></div>
        <div class="mt-0.5 text-[11px] break-all" style="color: var(--ui-muted);">{{ g.domains.join('、') }}</div>
      </div>
      <div v-if="accelGroups.length > 10" class="px-3 py-2 text-[11.5px]" style="color: var(--ui-muted);">
        … 以及另外 {{ accelGroups.length - 10 }} 个服务器
      </div>
    </div>
    <div class="ui-banner info text-[12px]">
      <AppIcon name="shield" :size="15" class="mt-0.5" />
      <span>首次启用会弹出系统「VPN 连接请求」，请点「确定 / 允许」。建议先启用加速再启动游戏。</span>
    </div>
    <template #footer>
      <button type="button" class="ui-btn brand lg block" @click="mobileStore.runAccelAction(false)">
        <AppIcon name="shield" :size="16" /> 确认启用加速
      </button>
      <button type="button" class="ui-btn ghost block" @click="mobileStore.runAccelAction(true)">
        <AppIcon name="save" :size="15" /> 仅保存规则，暂不启用
      </button>
    </template>
  </BottomSheet>

  <!-- 2. Hot-Reload Apply Rules Sheet -->
  <BottomSheet
    :open="sheet?.type === 'apply'"
    icon="refresh"
    tone="violet"
    title="更新生效规则？"
    :sub="`写入模式 ${MODE_LABEL[st?.mode || 'auto']} · 热加载，不断开 VPN`"
    @close="mobileStore.closeSheet()"
  >
    <p class="m-0 text-[13px]">
      将把 <b>{{ recEntries.length }}</b> 条地址（{{ recGroups.length }} 个服务器）热加载到运行中的加速服务。
      <template v-if="cmp.pending">涉及 <b>{{ cmp.pending }}</b> 个域名变化（新增 {{ cmp.missing }} · 更新 {{ cmp.diff }}）。</template>
      <template v-else>规则与当前一致，将生成新快照。</template>
    </p>
    <div class="ui-banner info text-[12px]">
      <AppIcon name="zap" :size="15" class="mt-0.5" />
      <span>热加载立即生效，不会断开 VPN，游戏无需重启。</span>
    </div>
    <template #footer>
      <button type="button" class="ui-btn brand lg block" @click="mobileStore.runAccelAction(true)">
        <AppIcon name="refresh" :size="16" /> 确认更新规则
      </button>
      <button type="button" class="ui-btn ghost block" @click="mobileStore.closeSheet()">取消</button>
    </template>
  </BottomSheet>

  <!-- 3. Rollback Snapshot Sheet -->
  <BottomSheet
    :open="sheet?.type === 'rollback'"
    icon="undo"
    tone="violet"
    title="回滚到这份快照？"
    sub="用历史快照替换当前生效规则"
    @close="mobileStore.closeSheet()"
  >
    <div v-if="sheet?.type === 'rollback'" class="p-3 rounded-xl border space-y-1.5 text-[12.5px]" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
      <div class="flex justify-between"><span style="color: var(--ui-muted);">快照 ID</span><code class="font-mono">{{ sheet.id }}</code></div>
      <template v-if="rollbackItem">
        <div class="flex justify-between"><span style="color: var(--ui-muted);">保存时间</span><b>{{ rollbackItem.savedAt || rollbackItem.generatedAt }}</b></div>
        <div class="flex justify-between"><span style="color: var(--ui-muted);">规则规模</span><b>{{ rollbackItem.ruleCount }} 域名 / {{ rollbackItem.ipCount }} 地址</b></div>
      </template>
    </div>
    <div class="ui-banner warn text-[12px]">
      <AppIcon name="alert" :size="15" class="mt-0.5" />
      <span>将立即替换当前生效规则；若加速运行中会热加载，历史快照不会被删除。</span>
    </div>
    <template #footer>
      <button
        v-if="sheet?.type === 'rollback'"
        type="button"
        class="ui-btn brand lg block"
        @click="mobileStore.rollback(sheet.id)"
      >
        <AppIcon name="undo" :size="16" /> 确认回滚
      </button>
      <button type="button" class="ui-btn ghost block" @click="mobileStore.closeSheet()">取消</button>
    </template>
  </BottomSheet>

  <!-- 4. Candidate Detail Sheet -->
  <BottomSheet
    :open="sheet?.type === 'candidate'"
    icon="search"
    tone="sky"
    :title="sheet?.type === 'candidate' ? sheet.domain : '候选明细'"
    :sub="candidateRes ? `${candidateRes.role} · 候选 ${candidateRes.totalCandidates ?? 0} · 存活 ${candidateRes.aliveCandidates ?? 0}` : ''"
    @close="mobileStore.closeSheet()"
  >
    <template v-if="candidateRes">
      <div v-if="candidateRes.selected?.length" class="ui-banner ok flex-col gap-1.5">
        <b class="text-[12.5px]">已选节点</b>
        <div class="flex flex-wrap gap-1.5">
          <StatusBadge v-for="ip in candidateRes.selected" :key="ip" :tone="famOf(ip) === 6 ? 'v6' : 'v4'">
            <span class="font-mono">{{ ip }}</span>
          </StatusBadge>
        </div>
      </div>
      <div v-else class="ui-banner warn text-[12.5px]">
        {{ candidateRes.reason === '当前模式跳过' ? '当前模式下没有可用地址，但存在通过证书校验的节点。' : '没有可用 IP（证书全不符或连不上）。' }}
      </div>
      <CandidateList :rows="candidateRes.rows || []" :selected="candidateRes.selected" />
    </template>
    <div v-else class="text-center py-4 text-[12.5px]" style="color: var(--ui-muted);">没有该域名的检测结果，请重新检测。</div>
    <template #footer>
      <button type="button" class="ui-btn ghost block" @click="mobileStore.closeSheet()">关闭</button>
    </template>
  </BottomSheet>

  <!-- 5. Full DNS Log Sheet -->
  <BottomSheet
    :open="sheet?.type === 'dnslog'"
    icon="wifi"
    tone="green"
    title="解析日志"
    :sub="mobileStore.state.dnsLogFull ? `最近 ${dnsLogStats.total} 条 · 命中 ${dnsLogStats.hits} · 直通 ${dnsLogStats.misses}` : '读取中…'"
    tall
    @close="mobileStore.closeSheet()"
  >
    <div v-if="mobileStore.state.dnsLogFull === null" class="py-10 text-center text-[13px]" style="color: var(--ui-muted);">
      <span class="ui-spinner mr-2" /> 正在读取解析日志…
    </div>
    <div v-else-if="!mobileStore.state.dnsLogFull.length" class="py-10 text-center text-[12.5px]" style="color: var(--ui-muted);">
      还没有 DNS 拦截记录。启用加速并启动游戏后，这里会显示每一次域名查询。
    </div>
    <div v-else class="divide-y" style="border-color: var(--ui-border);">
      <div
        v-for="(row, i) in reversedDnsLog"
        :key="`${row.at}-${row.domain}-${i}`"
        class="py-2 flex items-start justify-between gap-2 text-[12px]"
      >
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5">
            <StatusBadge :tone="row.hit ? 'ok' : 'muted'">{{ row.hit ? '命中' : '直通' }}</StatusBadge>
            <span class="font-mono font-semibold truncate">{{ row.domain }}</span>
          </div>
          <div class="mt-0.5 font-mono text-[11px]" style="color: var(--ui-muted);">
            {{ row.qtype }} · {{ row.ips?.length ? row.ips.join(', ') : (row.note || '空应答') }}
          </div>
        </div>
        <span class="font-mono text-[11px] shrink-0" style="color: var(--ui-faint);">{{ row.at }}</span>
      </div>
    </div>
    <template #footer>
      <button type="button" class="ui-btn secondary block" @click="mobileStore.openDnsLog()">
        <AppIcon name="refresh" :size="14" /> 刷新日志
      </button>
    </template>
  </BottomSheet>

  <!-- 6. Scan / Defaults Log Sheet -->
  <BottomSheet
    :open="sheet?.type === 'scanlog'"
    icon="terminal"
    tone="sky"
    :title="isDefaultsLogSheet ? '体检日志' : '检测日志'"
    :sub="`${activeLogEntries.length} 行 · 实时`"
    tall
    @close="mobileStore.closeSheet()"
  >
    <div class="m-log-body rounded-xl p-3 font-mono text-[11.5px] leading-relaxed min-h-[200px]" style="background: var(--ui-console-bg); color: var(--ui-console-text); border: 1px solid var(--ui-console-border);">
      <template v-if="activeLogEntries.length">
        <div v-for="entry in activeLogEntries" :key="entry.id" class="whitespace-pre-wrap break-all" :class="entry.cls">{{ entry.text || ' ' }}</div>
      </template>
      <div v-else class="text-center py-8" style="color: var(--ui-console-muted);">{{ isDefaultsLogSheet ? '本次体检还没有日志输出' : '本次检测还没有日志输出' }}</div>
    </div>
    <template #footer>
      <div class="grid grid-cols-2 gap-2">
        <button type="button" class="ui-btn secondary" :disabled="!activeLogEntries.length" @click="copyText(activeLogEntries.map((e) => e.text).join('\n'), '日志已复制')">
          <AppIcon name="copy" :size="14" /> 复制全部
        </button>
        <button type="button" class="ui-btn ghost" @click="mobileStore.closeSheet()">关闭</button>
      </div>
    </template>
  </BottomSheet>

  <!-- 7. Apply Log Sheet -->
  <BottomSheet
    :open="sheet?.type === 'applylog'"
    icon="terminal"
    tone="violet"
    title="操作记录"
    :sub="`${applyLogLines.length} 行 · apply-log.txt`"
    tall
    @close="mobileStore.closeSheet()"
  >
    <div class="m-log-body rounded-xl p-3 font-mono text-[11.5px] leading-relaxed min-h-[200px]" style="background: var(--ui-console-bg); color: var(--ui-console-text); border: 1px solid var(--ui-console-border);">
      <template v-if="applyLogLines.length">
        <div v-for="(l, i) in applyLogLines" :key="i" class="whitespace-pre-wrap break-all">{{ l || ' ' }}</div>
      </template>
      <div v-else class="text-center py-8" style="color: var(--ui-console-muted);">还没有操作记录</div>
    </div>
    <template #footer>
      <div class="grid grid-cols-2 gap-2">
        <button type="button" class="ui-btn secondary" :disabled="!applyLogLines.length" @click="copyText(applyLogLines.join('\n'), '操作记录已复制')">
          <AppIcon name="copy" :size="14" /> 复制全部
        </button>
        <button type="button" class="ui-btn ghost" @click="mobileStore.closeSheet()">关闭</button>
      </div>
    </template>
  </BottomSheet>
</template>
