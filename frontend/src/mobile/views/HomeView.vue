<script setup lang="ts">
import { computed } from 'vue';
import { mobileStore } from '../stores/mobileStore';
import { engineStore } from '@/shared/stores/engineStore';
import { MODE_LABEL } from '@/shared/constants/domains';
import type { IPMode } from '@/shared/types';
import { dnsStats, entriesForAccel } from '@/shared/selectors/mobile';
import { famOf, shortDateTime, shortTime } from '@/shared/utils/format';
import AppIcon from '@/shared/components/AppIcon.vue';
import StatusBadge from '@/shared/components/StatusBadge.vue';

const st = computed(() => engineStore.state.st);
const mobile = computed(() => mobileStore.state.mobile);
const vpn = computed(() =>
  mobile.value?.vpn || { running: false, available: true, perApp: true, targetPackage: null, startedAt: null, message: '' },
);
const rules = computed(() =>
  mobile.value?.rules || { present: false, mode: '', generatedAt: '', ruleCount: 0, ipCount: 0, rules: [] },
);
const entries = computed(() => st.value?.entries || []);
const running = computed(() => !!vpn.value.running);
const hasRules = computed(() => !!rules.value.present && rules.value.ruleCount > 0);
const canStart = computed(() => vpn.value.available !== false && entriesForAccel(st.value, mobile.value).length > 0);

const domainCount = computed(() =>
  hasRules.value ? rules.value.ruleCount : new Set(entries.value.map((e) => e.domain)).size,
);
const ipCount = computed(() => (hasRules.value ? rules.value.ipCount : entries.value.length));
const historyCount = computed(() => mobile.value?.historyCount ?? 0);
const stats = computed(() => dnsStats(mobile.value?.dnsLog || []));
const recentDns = computed(() => (mobile.value?.dnsLog || []).slice(-5).reverse());
const previewRules = computed(() => (rules.value.rules || []).slice(0, 4));

const heroCopy = computed(() => {
  const targetNote = vpn.value.perApp === false ? '全机 DNS 模式（已排除本应用）' : '仅作用于目标游戏';
  if (running.value) {
    return {
      stateText: '运行中',
      title: '加速运行中',
      sub: `已接管 ${domainCount.value} 个加速域名 · ${targetNote}`,
    };
  }
  if (vpn.value.available === false) {
    return {
      stateText: '服务未接入',
      title: '加速服务未接入',
      sub: 'VPN 加速服务尚未接入，暂时无法开启',
    };
  }
  if (hasRules.value) {
    return {
      stateText: '未开启',
      title: '点击开启加速',
      sub: `已有 ${domainCount.value} 个域名的规则就绪，点击即可开启加速`,
    };
  }
  if (entries.value.length) {
    return {
      stateText: '未开启',
      title: '点击开启加速',
      sub: '推荐节点已就绪，启用后仅接管规则内域名的 DNS 解析',
    };
  }
  return {
    stateText: '未开启',
    title: '还没有加速规则',
    sub: '先检测当前网络，生成推荐节点后再启用加速',
  };
});

function handlePower() {
  if (running.value) mobileStore.stopAccel();
  else if (canStart.value) mobileStore.openAccelSheet();
  else mobileStore.navTo('scan');
}
</script>

<template>
  <div class="space-y-3.5 pb-2">
    <!-- Power Hero -->
    <section
      class="relative rounded-3xl p-5 overflow-hidden text-white"
      :style="{
        background: running ? 'var(--ui-hero-ok-grad)' : 'var(--ui-hero-grad)',
        boxShadow: 'var(--ui-shadow-anchor)',
      }"
    >
      <div class="flex items-center justify-between text-[12px] opacity-90 mb-4">
        <span class="inline-flex items-center gap-1.5 font-semibold">
          <span class="w-2 h-2 rounded-full" :class="running ? 'bg-emerald-200 animate-pulse' : 'bg-white/60'" />
          本地 DNS 加速
        </span>
        <span class="px-2.5 py-0.5 rounded-full bg-white/15 font-semibold">{{ heroCopy.stateText }}</span>
      </div>

      <div class="flex flex-col items-center text-center gap-2.5 my-2">
        <button
          type="button"
          class="w-24 h-24 rounded-full bg-white/18 hover:bg-white/25 border-2 border-white/40 flex items-center justify-center text-white cursor-pointer transition-transform active:scale-95 shadow-lg"
          :aria-label="running ? '停止加速' : '启用加速'"
          @click="handlePower"
        >
          <AppIcon name="power" :size="36" />
        </button>
        <div class="text-[19px] font-extrabold tracking-tight">{{ heroCopy.title }}</div>
        <p class="m-0 text-[12.5px] opacity-90 max-w-[300px] leading-relaxed">{{ heroCopy.sub }}</p>
      </div>

      <div class="grid grid-cols-3 gap-2 my-4 p-2.5 rounded-2xl bg-black/15">
        <div class="text-center">
          <b class="block font-mono text-[16px]">{{ domainCount }}</b>
          <span class="text-[11px] opacity-80">域名规则</span>
        </div>
        <div class="text-center border-x border-white/15">
          <b class="block font-mono text-[16px]">{{ ipCount }}</b>
          <span class="text-[11px] opacity-80">解析地址</span>
        </div>
        <div class="text-center">
          <b class="block font-mono text-[16px]">{{ running ? shortTime(vpn.startedAt) : historyCount }}</b>
          <span class="text-[11px] opacity-80">{{ running ? '启用时间' : '历史快照' }}</span>
        </div>
      </div>

      <button
        type="button"
        class="w-full py-2.5 px-4 rounded-xl font-bold text-[14px] border-0 cursor-pointer flex items-center justify-center gap-2 transition-transform active:scale-98"
        :style="running
          ? { background: 'rgba(255,255,255,0.2)', color: '#ffffff' }
          : { background: '#ffffff', color: '#1d4ed8' }"
        @click="handlePower"
      >
        <AppIcon :name="running ? 'stop' : canStart ? 'shield' : 'target'" :size="16" />
        <span>{{ running ? '停止加速' : canStart ? '启用加速' : '去检测网络' }}</span>
      </button>
    </section>

    <!-- Banners -->
    <div v-if="vpn.available === false" class="ui-banner warn">
      <AppIcon name="alert" :size="16" class="mt-0.5" />
      <div>
        <b class="block">VPN 加速服务尚未接入</b>
        <span class="text-[12px]">当前安装包未启用本地 VPN 服务；检测、推荐清单与规则管理仍可正常使用。</span>
      </div>
    </div>
    <div v-if="vpn.privateDnsActive" class="ui-banner warn">
      <AppIcon name="alert" :size="16" class="mt-0.5" />
      <div>
        <b class="block">检测到系统已开启「私人 DNS」</b>
        <span class="text-[12px]">
          Android 加密私人 DNS<template v-if="vpn.privateDnsServer">（{{ vpn.privateDnsServer }}）</template>可能绕过本地加速规则；如未命中，请到系统网络设置暂时关闭私人 DNS。
        </span>
      </div>
    </div>
    <div v-if="running && vpn.ignoringBatteryOptimizations === false" class="ui-banner info">
      <AppIcon name="info" :size="16" class="mt-0.5" />
      <div>
        <b class="block">建议关闭本应用的后台电池优化</b>
        <span class="text-[12px]">部分系统在锁屏后会回收 VPN 进程，在系统电池设置中设为「无限制」可保持长时间稳定加速。</span>
      </div>
    </div>
    <div v-if="vpn.message" class="ui-banner" :class="vpn.running ? 'info' : 'warn'">
      <AppIcon name="info" :size="16" class="mt-0.5" />
      <div>
        <b class="block">加速提示</b>
        <span class="text-[12px]">{{ vpn.message }}</span>
      </div>
    </div>
    <div v-if="mobileStore.state.mobileError" class="ui-banner warn">
      <AppIcon name="alert" :size="16" class="mt-0.5" />
      <span>{{ mobileStore.state.mobileError }}</span>
    </div>

    <!-- 3 Quick Tiles -->
    <div class="grid grid-cols-3 gap-2.5">
      <button type="button" class="ui-card p-3 flex flex-col items-start gap-1 text-left cursor-pointer border" @click="mobileStore.openDnsLog()">
        <span class="w-8 h-8 rounded-lg flex items-center justify-center" style="background: var(--ui-ok-bg); color: var(--ui-ok-ink);">
          <AppIcon name="zap" :size="16" />
        </span>
        <b class="font-mono text-[16px] mt-1" style="color: var(--ui-ink);">
          {{ stats.total ? `${stats.hits}/${stats.total}` : '0' }}
        </b>
        <span class="text-[11.5px]" style="color: var(--ui-muted);">解析命中</span>
      </button>

      <button type="button" class="ui-card p-3 flex flex-col items-start gap-1 text-left cursor-pointer border" @click="mobileStore.openRules('active')">
        <span class="w-8 h-8 rounded-lg flex items-center justify-center" style="background: var(--ui-sky-bg); color: var(--ui-sky-ink);">
          <AppIcon name="shield" :size="16" />
        </span>
        <b class="font-mono text-[16px] mt-1" style="color: var(--ui-ink);">{{ hasRules ? rules.ruleCount : 0 }}</b>
        <span class="text-[11.5px]" style="color: var(--ui-muted);">生效域名</span>
      </button>

      <button type="button" class="ui-card p-3 flex flex-col items-start gap-1 text-left cursor-pointer border" @click="mobileStore.openRules('history')">
        <span class="w-8 h-8 rounded-lg flex items-center justify-center" style="background: var(--ui-violet-bg); color: var(--ui-violet-ink);">
          <AppIcon name="history" :size="16" />
        </span>
        <b class="font-mono text-[16px] mt-1" style="color: var(--ui-ink);">{{ historyCount }}</b>
        <span class="text-[11.5px]" style="color: var(--ui-muted);">历史快照</span>
      </button>
    </div>

    <!-- Recent DNS Log -->
    <section class="ui-card p-3.5 space-y-2.5">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 font-bold text-[13.5px]">
          <AppIcon name="wifi" :size="15" style="color: var(--ui-sky-ink);" />
          <span>最近解析</span>
          <span v-if="stats.total" class="text-[11.5px] font-normal" style="color: var(--ui-muted);">命中 {{ stats.hits }}/{{ stats.total }}</span>
        </div>
        <button
          v-if="(mobile?.dnsLog || []).length"
          type="button"
          class="inline-flex items-center gap-0.5 text-[12px] font-semibold border-0 bg-transparent cursor-pointer"
          style="color: var(--ui-sky-ink);"
          @click="mobileStore.openDnsLog()"
        >
          全部 <AppIcon name="chevronRight" :size="13" />
        </button>
      </div>

      <div v-if="recentDns.length" class="divide-y" style="border-color: var(--ui-border);">
        <div v-for="(row, i) in recentDns" :key="`${row.at}-${row.domain}-${i}`" class="py-2 flex items-start justify-between gap-2 text-[12px]">
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5">
              <StatusBadge :tone="row.hit ? 'ok' : 'muted'">{{ row.hit ? '命中' : '直通' }}</StatusBadge>
              <span class="font-mono font-semibold truncate">{{ row.domain }}</span>
            </div>
            <div class="mt-0.5 font-mono text-[11px] truncate" style="color: var(--ui-muted);">
              {{ row.qtype }} · {{ row.ips?.length ? row.ips.join(', ') : (row.note || '空应答') }}
            </div>
          </div>
          <span class="font-mono text-[11px] shrink-0" style="color: var(--ui-faint);">{{ row.at }}</span>
        </div>
      </div>
      <div v-else class="py-3 text-center text-[12.5px]" style="color: var(--ui-muted);">
        {{ running ? '等待游戏发起 DNS 查询，命中记录会显示在这里' : '启用加速并启动游戏后，这里会显示 DNS 拦截记录' }}
      </div>
    </section>

    <!-- Active Rules Preview or 3-Step Onboarding -->
    <section v-if="hasRules" class="ui-card p-3.5 space-y-2.5">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 font-bold text-[13.5px]">
          <AppIcon name="layers" :size="15" style="color: var(--ui-violet-ink);" />
          <span>生效规则</span>
          <span class="text-[11.5px] font-normal" style="color: var(--ui-muted);">{{ rules.ruleCount }} 域名</span>
        </div>
        <button
          type="button"
          class="inline-flex items-center gap-0.5 text-[12px] font-semibold border-0 bg-transparent cursor-pointer"
          style="color: var(--ui-sky-ink);"
          @click="mobileStore.openRules('active')"
        >
          管理 <AppIcon name="chevronRight" :size="13" />
        </button>
      </div>
      <div class="divide-y" style="border-color: var(--ui-border);">
        <div v-for="r in previewRules" :key="r.domain" class="py-2 flex flex-wrap items-center justify-between gap-1.5">
          <span class="font-mono text-[12.5px]">{{ r.domain }}</span>
          <div class="flex flex-wrap gap-1">
            <StatusBadge v-for="ip in r.ips" :key="ip" :tone="famOf(ip) === 6 ? 'v6' : 'v4'">
              <span class="font-mono">{{ ip }}</span>
            </StatusBadge>
          </div>
        </div>
      </div>
    </section>

    <section v-else class="ui-card p-4 space-y-3">
      <b class="block text-[14px]">三步开始加速</b>
      <div
        v-for="([title, desc], i) in [
          ['检测当前网络', '并行查询 DNS 与 DoH，校验证书、延迟与下载吞吐'],
          ['核对推荐节点', '按服务器查看每个域名选中的解析地址'],
          ['启用本地加速', '只接管规则内域名的 DNS 解析，可随时停止'],
        ]"
        :key="title"
        class="flex items-start gap-3"
      >
        <span class="w-6 h-6 rounded-full flex items-center justify-center font-mono text-[12px] font-bold shrink-0" style="background: var(--ui-sky-bg); color: var(--ui-sky-ink);">
          {{ i + 1 }}
        </span>
        <div>
          <b class="block text-[13px]">{{ title }}</b>
          <span class="text-[12px]" style="color: var(--ui-muted);">{{ desc }}</span>
        </div>
      </div>
    </section>

    <div class="flex items-center justify-center gap-1.5 text-[11.5px] pt-1" style="color: var(--ui-muted);">
      <AppIcon name="lock" :size="12" />
      <span>
        本地 DNS 加速不中转任何流量
        <template v-if="hasRules"> · 模式 {{ MODE_LABEL[(rules.mode || 'auto') as IPMode] }} · 生成于 {{ shortDateTime(rules.generatedAt) }}</template>
      </span>
    </div>
  </div>
</template>
