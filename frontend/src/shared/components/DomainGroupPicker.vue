<script setup lang="ts">
import { computed, ref } from 'vue';
import type { DomainInfo } from '../types';
import { CORE_DOMAINS, groupedDomains } from '../constants/domains';
import AppIcon from './AppIcon.vue';

const props = withDefaults(defineProps<{
  domains: DomainInfo[];
  selected: Set<string>;
  disabled?: boolean;
  variant?: 'desktop' | 'mobile';
  defaultFoldNonCore?: boolean;
}>(), {
  disabled: false,
  variant: 'desktop',
  defaultFoldNonCore: false,
});

const emit = defineEmits<{
  toggleDomain: [domain: string];
  toggleRegion: [groupId: string];
  selectAll: [];
  selectCore: [];
  selectNone: [];
}>();

const searchQuery = ref('');

const groups = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  return groupedDomains(props.domains)
    .map((g) => {
      const matched = q
        ? g.domains.filter((d) => d.domain.toLowerCase().includes(q) || (d.role || '').toLowerCase().includes(q))
        : g.domains;
      const total = g.domains.length;
      let count = 0;
      for (const d of g.domains) {
        if (props.selected.has(d.domain)) count++;
      }
      return {
        ...g,
        domains: matched,
        total,
        count,
        all: count === total && total > 0,
        partial: count > 0 && count < total,
      };
    })
    .filter((g) => !q || g.domains.length > 0);
});
const coreCount = computed(() => {
  const domainSet = new Set(props.domains.map((x) => x.domain));
  return CORE_DOMAINS.filter((d) => domainSet.has(d)).length;
});

const folded = ref<Set<string>>(
  new Set(props.defaultFoldNonCore ? ['forum', 'global', 'jp', 'us', 'kr', 'sea', 'hmt'] : []),
);

function toggleFold(id: string) {
  const next = new Set(folded.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  folded.value = next;
}
</script>

<template>
  <div class="space-y-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="text-[12.5px]" style="color: var(--ui-muted);">
        已选 <b style="color: var(--ui-ink);">{{ selected.size }}/{{ domains.length }}</b> 个域名 · 点击分组标题整组切换
      </div>
      <div class="flex items-center gap-1.5">
        <button
          type="button"
          class="ui-btn ghost sm"
          data-action="select-all"
          :disabled="disabled"
          @click="emit('selectAll')"
        >
          全选
        </button>
        <button
          type="button"
          class="ui-btn ghost sm"
          data-action="select-core"
          :disabled="disabled"
          @click="emit('selectCore')"
        >
          核心与账号 {{ coreCount }} 项
        </button>
        <button
          type="button"
          class="ui-btn ghost sm"
          data-action="select-none"
          :disabled="disabled"
          @click="emit('selectNone')"
        >
          清空
        </button>
      </div>
    </div>

    <div class="flex items-center gap-2">
      <input
        v-model="searchQuery"
        type="search"
        class="ui-input font-mono text-[12.5px] flex-1"
        placeholder="搜索域名或用途（如 lobby / blablalink / pass）"
        aria-label="搜索域名或用途"
        autocomplete="off"
        spellcheck="false"
      />
      <button
        v-if="searchQuery"
        type="button"
        class="ui-btn ghost sm shrink-0"
        @click="searchQuery = ''"
      >
        清除
      </button>
    </div>

    <div class="space-y-2.5 domain-groups">
      <div v-if="!groups.length" class="text-center py-4 text-[12.5px]" style="color: var(--ui-muted);">
        没有匹配「{{ searchQuery.trim() }}」的域名
      </div>
      <section
        v-for="g in groups"
        :key="g.id"
        class="rounded-xl border overflow-hidden"
        style="background: var(--ui-surface); border-color: var(--ui-border);"
      >
        <div class="flex items-center border-b" :style="{ borderColor: !searchQuery.trim() && folded.has(g.id) ? 'transparent' : 'var(--ui-border)', background: 'var(--ui-surface-subtle)' }">
          <button
            type="button"
            class="flex-1 flex items-center gap-2.5 px-3 py-2.5 text-left border-0 bg-transparent cursor-pointer min-w-0 disabled:opacity-50"
            data-action="toggle-region"
            :data-group="g.id"
            :aria-pressed="g.all ? 'true' : (g.partial ? 'mixed' : 'false')"
            :disabled="disabled"
            @click="emit('toggleRegion', g.id)"
          >
            <span
              class="w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors"
              :style="{
                background: g.all || g.partial ? 'var(--ui-solid)' : 'var(--ui-surface)',
                borderColor: g.all || g.partial ? 'var(--ui-solid)' : 'var(--ui-border-control)',
                color: 'var(--ui-on-solid)',
              }"
            >
              <AppIcon v-if="g.all" name="check" :size="11" />
              <span v-else-if="g.partial" class="w-2 h-0.5 rounded-full bg-current" />
            </span>
            <span class="font-semibold text-[13px] shrink-0" style="color: var(--ui-ink);">{{ g.label }}</span>
            <span class="text-[12px] truncate" style="color: var(--ui-muted);">{{ g.sub }}</span>
            <span class="ml-auto text-[11.5px] font-mono font-semibold px-1.5 py-0.5 rounded-full shrink-0" style="background: var(--ui-surface); color: var(--ui-ink-2); border: 1px solid var(--ui-border);">
              {{ g.count }}/{{ g.total }}
            </span>
          </button>
          <button
            type="button"
            class="w-9 h-9 flex items-center justify-center border-0 border-l bg-transparent cursor-pointer shrink-0"
            style="border-color: var(--ui-border); color: var(--ui-muted);"
            :aria-expanded="!folded.has(g.id)"
            :aria-label="`${folded.has(g.id) ? '展开' : '收起'}${g.label}域名列表`"
            @click="toggleFold(g.id)"
          >
            <AppIcon name="chevron" :size="15" class="transition-transform" :class="{ '-rotate-90': folded.has(g.id) }" />
          </button>
        </div>

        <div
          v-show="Boolean(searchQuery.trim()) || !folded.has(g.id)"
          class="p-2.5"
          :class="variant === 'desktop' ? 'grid grid-cols-1 sm:grid-cols-2 gap-1.5' : 'flex flex-col gap-1'"
        >
          <button
            v-for="d in g.domains"
            :key="d.domain"
            type="button"
            class="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-left cursor-pointer transition-colors disabled:opacity-50"
            data-action="toggle-domain"
            :data-domain="d.domain"
            :aria-pressed="selected.has(d.domain) ? 'true' : 'false'"
            :disabled="disabled"
            :style="{
              background: selected.has(d.domain) ? 'var(--ui-sky-bg)' : 'var(--ui-surface)',
              borderColor: selected.has(d.domain) ? 'var(--ui-sky-border)' : 'var(--ui-border)',
            }"
            @click="emit('toggleDomain', d.domain)"
          >
            <span
              class="w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0"
              :style="{
                background: selected.has(d.domain) ? 'var(--ui-sky)' : 'transparent',
                borderColor: selected.has(d.domain) ? 'var(--ui-sky)' : 'var(--ui-border-control)',
                color: '#fff',
              }"
            >
              <AppIcon v-if="selected.has(d.domain)" name="check" :size="10" />
            </span>
            <div class="min-w-0 flex-1">
              <div class="font-mono text-[12px] font-medium truncate" style="color: var(--ui-ink);">{{ d.domain }}</div>
              <div class="flex items-center gap-1.5 text-[11px]" style="color: var(--ui-muted);">
                <span>{{ d.role }}</span>
                <span v-if="d.needSpeed" class="inline-flex items-center gap-0.5 font-medium" style="color: var(--ui-violet-ink);">
                  <AppIcon name="zap" :size="10" /> 测速
                </span>
              </div>
            </div>
          </button>
        </div>
      </section>
    </div>
  </div>
</template>
