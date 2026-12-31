<script setup lang="ts">
import { computed } from 'vue';
import { desktopStore } from '../../stores/desktopStore';
import { engineStore } from '@/shared/stores/engineStore';
import { SERVICE_STATUS_LABELS, snapshotDiff, timeLabel } from '@/shared/selectors/network';
import { copyText } from '@/shared/composables/useClipboard';
import AppIcon from '@/shared/components/AppIcon.vue';
import StatusBadge from '@/shared/components/StatusBadge.vue';

const sharing = computed(() => desktopStore.state.desktop?.sharing || { running: false, status: 'stopped' });
const sharingBusy = computed(() => desktopStore.state.sharingBusy || sharing.value.status === 'starting');
const sharingStopping = computed(() => desktopStore.state.sharingStopping || sharing.value.status === 'stopping');
const sharingTestBusy = computed(() => desktopStore.state.sharingTestBusy);
const sharingTestResult = computed(() => desktopStore.state.sharingTestResult);
const sharingChanged = computed(() => {
  const s = sharing.value;
  if (!s.running) return false;
  if (typeof s.sourceChanged === 'boolean') return s.sourceChanged;
  const registered = new Set((engineStore.state.st?.domains || []).map((d) => d.domain));
  const list = s.source === 'recommended' ? (engineStore.state.st?.entries || []) : (engineStore.state.st?.current || []);
  const current = list.filter((e) => registered.has(e.domain));
  return snapshotDiff(s.snapshot, { entries: current }).length > 0;
});

const sourceLabel = computed(() => (sharing.value.source === 'recommended' ? '最近推荐清单' : '当前 hosts'));
const activeUpstream = computed(() => {
  const list = sharing.value.upstream?.length ? sharing.value.upstream : (sharing.value.adapter?.dns || []);
  return list.join(' · ');
});

const failureSummary = computed(() => {
  const s = sharing.value;
  const parts: string[] = [];
  if (s.failedUpstream) parts.push(`上游 ${s.failedUpstream}`);
  if (s.failedOverload) parts.push(`过载 ${s.failedOverload}`);
  if (s.failedReflected) parts.push(`回环 ${s.failedReflected}`);
  return parts.join(' · ');
});

const counters = computed<Array<{ label: string; val: number; sub?: string }>>(() => [
  { label: '返回映射', val: sharing.value.addressAnswers || 0 },
  { label: '命中空答', val: sharing.value.emptyAnswers || 0 },
  {
    label: '普通转发',
    val: sharing.value.forwarded || 0,
    sub: sharing.value.cacheHits ? `缓存命中 ${sharing.value.cacheHits}` : undefined,
  },
  {
    label: '失败',
    val: sharing.value.failed || 0,
    sub: failureSummary.value || undefined,
  },
]);

const RECOVERY_COPY = '恢复网络：iPhone 设置 → Wi-Fi → 当前网络详情 → 配置 DNS，恢复原自动或手动设置；Android 恢复原 IP/DNS（原用 DHCP 改回 DHCP）及私人 DNS。电脑关闭后也可在手机设置中完成。';
</script>

<template>
  <div class="space-y-3.5">
    <section class="ui-card p-4 space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-2.5">
          <span class="w-9 h-9 rounded-xl flex items-center justify-center" style="background: var(--ui-violet-bg); color: var(--ui-violet-ink);">
            <AppIcon name="wifi" :size="18" />
          </span>
          <div>
            <div class="flex items-center gap-2">
              <b class="text-[14.5px]">共享给局域网设备（DNS 模式）</b>
              <StatusBadge :tone="sharing.running ? 'ok' : 'muted'">
                {{ SERVICE_STATUS_LABELS[sharing.status] || sharing.status }}
              </StatusBadge>
            </div>
            <div class="text-[12px]" style="color: var(--ui-muted);">
              免装 App 备选：同局域网手机把 Wi-Fi DNS 指向本机后，直接复用当前 hosts 或最近推荐清单加速规则
            </div>
          </div>
        </div>

        <div class="flex items-center gap-2">
          <button v-if="sharingStopping" type="button" class="ui-btn secondary" disabled>正在停止</button>
          <template v-else-if="sharing.running">
            <button type="button" class="ui-btn secondary" :disabled="sharingTestBusy" @click="desktopStore.runSharingSelfTest()">
              {{ sharingTestBusy ? '自测中…' : '连通性自测' }}
            </button>
            <button type="button" class="ui-btn secondary" @click="desktopStore.openSharingPreview()">预览更新</button>
            <button type="button" class="ui-btn danger-soft" @click="desktopStore.requestStopSharing()">停止共享</button>
          </template>
          <button v-else-if="sharingBusy" type="button" class="ui-btn secondary" @click="desktopStore.requestStopSharing()">取消开启</button>
          <button v-else type="button" class="ui-btn primary" data-action="sharing-preview" @click="desktopStore.openSharingPreview()">
            预览并开启
          </button>
        </div>
      </div>

      <div v-if="sharing.running && sharing.adapter" class="flex flex-wrap items-center gap-3 px-3.5 py-2.5 rounded-xl border" style="background: var(--ui-ok-bg); border-color: var(--ui-ok-border);">
        <span class="text-[12.5px] font-semibold" style="color: var(--ui-ok-ink);">手机 DNS 地址</span>
        <strong class="font-mono text-[15px]" style="color: var(--ui-ink);">{{ sharing.adapter.ip }}</strong>
        <button type="button" class="ui-btn secondary sm" @click="copyText(sharing.adapter.ip, 'DNS 地址已复制')">
          <AppIcon name="copy" :size="13" /> 复制 DNS 地址
        </button>
        <div class="flex flex-wrap items-center gap-2 text-[12px] ml-auto" style="color: var(--ui-ok-ink);">
          <span>来源：{{ sourceLabel }}</span>
          <span v-if="activeUpstream" class="font-mono">· 上游 {{ activeUpstream }}</span>
          <span v-if="sharing.snapshot">
            · {{ sharing.snapshot.domains }} 个域名 · 版本 {{ sharing.snapshot.id.slice(0, 8) }}
          </span>
        </div>
      </div>

      <div v-if="sharingTestResult" class="ui-banner" :class="sharingTestResult.ok ? 'ok' : 'warn'">
        <AppIcon :name="sharingTestResult.ok ? 'checkCircle' : 'alert'" :size="15" class="mt-0.5" />
        <span>自测（{{ sharingTestResult.domain }}）：{{ sharingTestResult.message }}</span>
      </div>

      <p v-if="sharing.message" class="m-0 text-[12.5px]" style="color: var(--ui-ink-2);">{{ sharing.message }}</p>
      <div v-if="sharing.sourceError" class="ui-banner warn">{{ sharing.sourceError }}</div>
      <div v-if="sharing.running && sharing.adapter?.hasIpv6Dns" class="ui-banner warn">
        <AppIcon name="alert" :size="15" class="mt-0.5" />
        <span>当前局域网检测到 IPv6 DNS，部分手机（尤其是 Android）即使手动填写 IPv4 DNS 仍可能走路由器 IPv6 DNS 绕过本机。如未命中，可在路由器或手机端检查 IPv6 DNS。</span>
      </div>
      <div v-if="sharing.running && (sharing.refusedSubnet || 0) > 0" class="ui-banner warn">
        <AppIcon name="alert" :size="15" class="mt-0.5" />
        <span>
          已拦截 {{ sharing.refusedSubnet }} 次非本子网 DNS 请求（最近来源 <code class="font-mono">{{ sharing.lastRefusedIp }}</code>）。如手机位于二级路由、Mesh 路由模式或不同 VLAN，请将电脑与手机切至同一子网。
        </span>
      </div>
      <div v-if="sharingChanged" class="ui-banner info">
        <AppIcon name="info" :size="15" />
        <span>{{ sourceLabel }}与共享快照存在差异，预览并确认后才会更新手机规则。</span>
      </div>

      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div
          v-for="item in counters"
          :key="item.label"
          class="p-3 rounded-xl border"
          style="background: var(--ui-surface-subtle); border-color: var(--ui-border);"
        >
          <div class="text-[11.5px]" style="color: var(--ui-muted);">{{ item.label }}</div>
          <div class="mt-1 font-mono text-[16px] font-bold" style="color: var(--ui-ink);">{{ item.val }}</div>
          <div v-if="item.sub" class="mt-0.5 text-[11px] font-mono truncate" style="color: var(--ui-muted);">{{ item.sub }}</div>
        </div>
      </div>

      <div class="space-y-2">
        <div class="text-[13px] font-semibold">接入设备活动</div>
        <div v-if="sharing.clients?.length" class="space-y-1.5">
          <div
            v-for="c in sharing.clients"
            :key="c.ip"
            class="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-[12.5px]"
            style="background: var(--ui-surface-subtle); border-color: var(--ui-border);"
          >
            <div>
              <b class="font-mono">{{ c.ip }}</b>
              <div class="text-[11.5px]" style="color: var(--ui-muted);">
                {{ c.lastDomain ? `${timeLabel(c.lastHit || c.lastSeen)} 命中 · ${c.lastDomain}` : `${timeLabel(c.lastSeen)} 普通查询` }}
              </div>
            </div>
            <div class="text-right font-mono text-[12px]">
              <div>映射 {{ c.addressAnswers }} · 空答 {{ c.emptyAnswers }}</div>
              <div class="text-[11.5px]" style="color: var(--ui-muted);">转发 {{ c.forwarded }} · 失败 {{ c.failed }}</div>
            </div>
          </div>
        </div>
        <p v-else class="m-0 text-[12.5px]" style="color: var(--ui-muted);">
          等待设备查询。DNS 命中只表示解析了地址，手机下载直接连接服务器。
        </p>
      </div>

      <details v-if="sharing.recentHits?.length" class="rounded-xl border px-3.5 py-2.5" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
        <summary class="cursor-pointer text-[12.5px] font-semibold">
          最近命中记录（仅登记域名 · {{ sharing.recentHits.length }} 条，不记录普通浏览）
        </summary>
        <div class="mt-2.5 max-h-48 overflow-y-auto space-y-1 font-mono text-[11.5px]">
          <div
            v-for="(h, idx) in sharing.recentHits"
            :key="`${h.at}-${h.clientIp}-${h.domain}-${idx}`"
            class="flex flex-wrap items-center gap-2 py-1 border-b last:border-b-0"
            style="border-color: var(--ui-border);"
          >
            <span style="color: var(--ui-muted);">{{ timeLabel(h.at) }}</span>
            <span>{{ h.clientIp }}</span>
            <StatusBadge :tone="h.kind === 'address' ? 'ok' : 'muted'">{{ h.qtype }}</StatusBadge>
            <span class="font-semibold">{{ h.domain }}</span>
            <span class="ml-auto" style="color: var(--ui-sky-ink);">
              {{ h.answers?.length ? h.answers.join(', ') : 'NODATA' }}
            </span>
          </div>
        </div>
      </details>
    </section>

    <details class="ui-card px-4 py-3 net-details">
      <summary class="cursor-pointer text-[13px] font-semibold">手机设置与恢复网络指引（展开查看）</summary>
      <div class="mt-3 space-y-3 text-[12.5px]">
        <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          <div class="p-3 rounded-xl border space-y-1" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
            <b>iPhone</b>
            <p class="m-0" style="color: var(--ui-muted);">设置 → Wi-Fi → 当前网络详情 → 配置 DNS → 手动。先保存原设置，再填电脑显示的 DNS 地址。</p>
          </div>
          <div class="p-3 rounded-xl border space-y-1" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
            <b>Android</b>
            <p class="m-0" style="color: var(--ui-muted);">当前 Wi-Fi 详情 → 修改网络 → 高级 / DNS。部分机型需要静态 IP，先记录原地址、网关和 DNS，确认地址可用。私人 DNS、VPN 或浏览器加密 DNS 可能绕过共享。</p>
          </div>
          <div class="p-3 rounded-xl border space-y-1" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
            <b>验证</b>
            <p class="m-0" style="color: var(--ui-muted);">手机重新打开游戏或网页，查看此处的映射计数。同一网络的访客隔离、防火墙或其他 IPv6 DNS 可能影响命中。</p>
          </div>
          <div class="p-3 rounded-xl border space-y-1" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
            <b>恢复</b>
            <p class="m-0" style="color: var(--ui-muted);">iPhone 改回原自动或手动 DNS；Android 恢复原 IP/DNS，原用 DHCP 的改回 DHCP，并恢复改过的私人 DNS。</p>
          </div>
        </div>
        <div class="ui-banner warn">
          <AppIcon name="alert" :size="15" class="mt-0.5" />
          <span>电脑退出、睡眠、关机或换 IP 后，手机可能无法解析普通网站。请先保存恢复步骤，停止共享前恢复手机 DNS。</span>
        </div>
        <div>
          <button type="button" class="ui-btn secondary sm" @click="copyText(RECOVERY_COPY, '恢复步骤已复制')">
            <AppIcon name="copy" :size="13" /> 复制恢复步骤
          </button>
        </div>
      </div>
    </details>
  </div>
</template>
