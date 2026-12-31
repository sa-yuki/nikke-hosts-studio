<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { engineStore } from '@/shared/stores/engineStore';
import AppIcon from '@/shared/components/AppIcon.vue';
import StatusBadge from '@/shared/components/StatusBadge.vue';

const props = defineProps<{ kind: 'ipv6' | 'speed' | 'dns' }>();

const st = computed(() => engineStore.state.st);
const v6On = computed(() => st.value?.ipv6Available !== false);
const domains = computed(() => st.value?.domains || []);

const seedDomain = ref('');
const seedIp = ref('');
const showBuiltin = ref(false);
const speedInput = ref('');

watch(
  domains,
  (list) => {
    if (list.length && !seedDomain.value) seedDomain.value = list[0].domain;
  },
  { immediate: true },
);

const dnsFamily = computed(() => (engineStore.state.dns.family === 6 && !v6On.value ? 4 : engineStore.state.dns.family));
const dnsRows = computed(() => engineStore.state.dns.results[dnsFamily.value]);
const dnsLabel = computed(() => (dnsFamily.value === 'doh' ? 'DoH' : `IPv${dnsFamily.value} DNS`));

async function handleSaveSpeed() {
  const r = await engineStore.setSpeedPath(speedInput.value, false);
  if (r?.action === 'set') speedInput.value = '';
}
</script>

<template>
  <!-- IPv6 -->
  <div v-if="props.kind === 'ipv6'" class="space-y-3.5 pb-2">
    <section class="ui-card p-4 space-y-2.5">
      <div class="flex items-center justify-between gap-2">
        <b class="text-[14px]">IPv6 出口</b>
        <StatusBadge :tone="engineStore.state.egress === true ? 'ok' : engineStore.state.egress === false ? 'bad' : 'muted'">
          {{ engineStore.state.egress === true ? '出口可用' : engineStore.state.egress === false ? '出口不可用' : '未探测' }}
        </StatusBadge>
      </div>
      <p class="m-0 text-[12px]" style="color: var(--ui-muted);">
        {{ v6On
          ? '当前网络具备 IPv6 出口，IPv6 候选、AAAA 解析与 IPv6 DNS 诊断均可用。'
          : '未检测到可用 IPv6 出口，已自动禁用 IPv6 相关检测与诊断；接入 IPv6 网络后点击重新探测即可恢复。' }}
      </p>
      <button type="button" class="ui-btn secondary sm" :disabled="engineStore.state.egressBusy" @click="engineStore.testEgress()">
        <span v-if="engineStore.state.egressBusy" class="ui-spinner" />
        <AppIcon v-else name="wifi" :size="14" /> 重新探测
      </button>
    </section>

    <template v-if="v6On">
      <section class="ui-card p-4 space-y-2.5">
        <b class="block text-[13.5px]">添加手填候选</b>
        <select v-model="seedDomain" class="ui-select w-full">
          <option v-for="d in domains" :key="d.domain" :value="d.domain">{{ d.domain }} · {{ d.role }}</option>
        </select>
        <input v-model="seedIp" class="ui-input font-mono w-full" placeholder="240e:... / 2408:..." autocomplete="off" spellcheck="false" />
        <button type="button" class="ui-btn brand block" :disabled="engineStore.state.seed.busy" @click="engineStore.addSeed(seedDomain, seedIp).then((r) => { if (r?.usable) seedIp = ''; })">
          <span v-if="engineStore.state.seed.busy" class="ui-spinner" />
          <AppIcon v-else name="plus" :size="15" /> {{ engineStore.state.seed.busy ? '测试中…' : '测试并添加' }}
        </button>

        <div
          v-if="engineStore.state.seed.result"
          class="ui-banner flex-col gap-1 text-[12px]"
          :class="engineStore.state.seed.result.usable ? 'ok' : engineStore.state.seed.result.tcpOk ? 'danger' : 'warn'"
        >
          <b class="font-mono">{{ engineStore.state.seed.result.domain }} · {{ engineStore.state.seed.result.ip }}</b>
          <span>{{ engineStore.state.seed.result.message }}</span>
        </div>
      </section>

      <div class="ui-card divide-y overflow-hidden" style="border-color: var(--ui-border);">
        <div v-for="s in (st?.v6Seeds || [])" :key="`${s.domain}-${s.ip}`" class="p-3 flex items-center justify-between gap-2">
          <div class="min-w-0 font-mono text-[12px]">
            <div class="font-semibold truncate">{{ s.ip }}</div>
            <div style="color: var(--ui-muted);">{{ s.domain }}</div>
          </div>
          <button type="button" class="ui-btn danger-soft sm" @click="engineStore.removeSeed(s.domain, s.ip)">
            <AppIcon name="trash" :size="14" />
          </button>
        </div>
        <div v-if="!(st?.v6Seeds || []).length" class="p-3.5 text-[12px] text-center" style="color: var(--ui-muted);">
          还没有手填的 IPv6 候选
        </div>
      </div>

      <section class="ui-card overflow-hidden">
        <button type="button" class="w-full p-3.5 flex items-center justify-between border-0 bg-transparent cursor-pointer" @click="showBuiltin = !showBuiltin">
          <span class="text-[13px] font-semibold">内置 IPv6 兜底地址（{{ st?.builtinV6?.length || 0 }} 条）</span>
          <AppIcon name="chevron" :size="15" class="transition-transform" :class="{ 'rotate-180': showBuiltin }" />
        </button>
        <div v-if="showBuiltin" class="border-t divide-y font-mono text-[11.5px]" style="border-color: var(--ui-border);">
          <div v-for="b in (st?.builtinV6 || [])" :key="`${b.domain}-${b.ip}`" class="px-3.5 py-2">
            <div>{{ b.ip }}</div>
            <div style="color: var(--ui-muted);">{{ b.domain }}</div>
          </div>
        </div>
      </section>
    </template>
  </div>

  <!-- Cloud Speed Path -->
  <div v-else-if="props.kind === 'speed'" class="space-y-3.5 pb-2">
    <section class="ui-card p-4 space-y-2">
      <div class="flex items-center justify-between">
        <b class="text-[14px]">当前测速缓存</b>
        <StatusBadge :tone="st?.speedCache ? 'ok' : 'muted'">{{ st?.speedCache ? '已设置' : '自动探测' }}</StatusBadge>
      </div>
      <code v-if="st?.speedCache" class="block text-[12px] break-all">{{ st.speedCache }}</code>
      <p v-else class="m-0 text-[12px]" style="color: var(--ui-muted);">一般无需设置，检测时会自动探测补包分片与官方清单。</p>
    </section>

    <section class="ui-card p-4 space-y-2.5">
      <b class="block text-[13.5px]">手动设置路径</b>
      <input v-model="speedInput" class="ui-input font-mono w-full" placeholder="/prdenv/.../chunk/xxxx.pak 或完整 URL" autocomplete="off" spellcheck="false" />
      <div class="flex gap-2">
        <button type="button" class="ui-btn brand flex-1" :disabled="engineStore.state.speed.busy" @click="handleSaveSpeed">
          <span v-if="engineStore.state.speed.busy" class="ui-spinner" />
          <AppIcon v-else name="check" :size="15" /> 验证并保存
        </button>
        <button type="button" class="ui-btn secondary" :disabled="!st?.speedCache || engineStore.state.speed.busy" @click="engineStore.setSpeedPath('0', true)">
          <AppIcon name="trash" :size="14" /> 清除
        </button>
      </div>
      <div v-if="engineStore.state.speed.result" class="ui-banner text-[12px]" :class="engineStore.state.speed.result.action === 'set' ? 'ok' : 'warn'">
        {{ engineStore.state.speed.result.message }}
      </div>
    </section>
  </div>

  <!-- DNS / DoH Probe -->
  <div v-else class="space-y-3.5 pb-2">
    <section class="ui-card p-4 space-y-3">
      <div class="flex items-center justify-between">
        <b class="text-[14px]">内置 DNS 诊断</b>
        <span class="text-[11.5px]" style="color: var(--ui-muted);">DoH × {{ st?.dohCount ?? 0 }}</span>
      </div>
      <div class="m-seg">
        <button type="button" class="m-seg-btn" :class="{ active: dnsFamily === 4 }" @click="engineStore.state.dns.family = 4">IPv4 · {{ st?.dnsIPv4Count ?? 0 }}</button>
        <button v-if="v6On" type="button" class="m-seg-btn" :class="{ active: dnsFamily === 6 }" @click="engineStore.state.dns.family = 6">IPv6 · {{ st?.dnsIPv6Count ?? 0 }}</button>
        <button type="button" class="m-seg-btn" :class="{ active: dnsFamily === 'doh' }" @click="engineStore.state.dns.family = 'doh'">DoH · {{ st?.dohCount ?? 0 }}</button>
      </div>
      <button type="button" class="ui-btn brand block" :disabled="engineStore.state.dns.busy" @click="engineStore.testDNS()">
        <span v-if="engineStore.state.dns.busy" class="ui-spinner" />
        <AppIcon v-else name="play" :size="14" /> {{ engineStore.state.dns.busy ? '查询中…' : `开始测试 ${dnsLabel}` }}
      </button>
    </section>

    <section class="ui-card p-4 space-y-2.5">
      <div class="flex items-center justify-between text-[13px]">
        <b>测试结果</b>
        <span style="color: var(--ui-muted);">{{ dnsRows ? `${dnsRows.filter((r) => r.ok).length}/${dnsRows.length} 台可用` : '尚未测试' }}</span>
      </div>
      <div v-if="dnsRows?.length" class="divide-y" style="border-color: var(--ui-border);">
        <div v-for="p in dnsRows" :key="p.server" class="py-2 space-y-0.5 text-[12px]">
          <div class="flex items-center justify-between gap-2">
            <span class="font-mono font-semibold break-all">{{ p.server }}</span>
            <StatusBadge :tone="p.ok ? 'ok' : 'bad'">{{ p.ok ? 'OK' : '失败' }}</StatusBadge>
          </div>
          <div class="flex justify-between font-mono text-[11px]" style="color: var(--ui-muted);">
            <span>{{ p.ok ? `${p.ms} ms` : '无响应' }}</span>
            <span>{{ p.ips?.length ? p.ips.slice(0, 2).join(', ') : '无记录' }}</span>
          </div>
        </div>
      </div>
      <div v-else class="text-[12px] py-3 text-center" style="color: var(--ui-muted);">
        点击上方按钮测试当前网络下内置解析器的连通性与耗时。
      </div>
    </section>
  </div>
</template>
