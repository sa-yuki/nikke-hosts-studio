<script setup lang="ts">
import { computed, ref } from 'vue';
import { engineStore } from '@/shared/stores/engineStore';
import { useThemeStore } from '@/shared/stores/themeStore';
import { api } from '@/shared/api';
import { copyText } from '@/shared/composables/useClipboard';
import { pushToast } from '@/shared/composables/useToast';
import type { ThemeMode, UpdateInfo } from '@/shared/types';
import AppIcon, { type IconName } from '@/shared/components/AppIcon.vue';
import StatusBadge from '@/shared/components/StatusBadge.vue';

const { pref, setTheme } = useThemeStore();
const st = computed(() => engineStore.state.st);
const speedInput = ref('');
const updateBusy = ref(false);
const updateInfo = ref<UpdateInfo | null>(null);
const updateError = ref('');

async function handleCheckUpdate() {
  if (updateBusy.value || !api.checkUpdate) return;
  updateBusy.value = true;
  updateError.value = '';
  try {
    updateInfo.value = await api.checkUpdate();
    pushToast(updateInfo.value.message, updateInfo.value.hasUpdate ? 'info' : 'ok');
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    updateError.value = msg;
    pushToast(msg, 'warn');
  } finally {
    updateBusy.value = false;
  }
}

const paths = computed(() => {
  const p = st.value?.paths;
  if (!p) return [];
  return [
    ['数据目录', p.base],
    ['hosts 文件', p.hosts],
    ['推荐清单', p.recommended],
    ['配置', p.configFile],
    ['IPv6 候选', p.ipv6SeedsFile],
    ['测速缓存', p.speedCache],
    ['操作日志', p.applyLog],
    ['体检报告', p.defaultReport],
  ].filter((item): item is [string, string] => !!item[1]);
});

const themeOptions: Array<{ mode: ThemeMode; icon: IconName; label: string; desc: string }> = [
  { mode: 'auto', icon: 'monitor', label: '跟随系统', desc: '与 Windows 深浅色同步' },
  { mode: 'light', icon: 'sun', label: '浅色', desc: '高对比浅灰画布' },
  { mode: 'dark', icon: 'moon', label: '深色', desc: '低眩光深蓝黑界面' },
];

async function handleSaveSpeed() {
  const res = await engineStore.setSpeedPath(speedInput.value, false);
  if (res?.action === 'set') speedInput.value = '';
}
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto space-y-4 scroll-pane pr-0.5">
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <!-- Cloud Speed Path -->
      <section class="ui-card p-4 space-y-3">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <AppIcon name="zap" :size="16" style="color: var(--ui-violet-ink);" />
            <b class="text-[14px]">cloud 测速路径</b>
          </div>
          <StatusBadge :tone="st?.speedCache ? 'ok' : 'muted'">
            {{ st?.speedCache ? '已手动设置' : '自动探测' }}
          </StatusBadge>
        </div>
        <p class="m-0 text-[12.5px]" style="color: var(--ui-muted);">
          一般无需设置。仅当自动测速找不到大文件时，手动填写 <code class="font-mono">cloud.nikke-kr.com</code> 上的资源路径（如补包分片或 <code class="font-mono">catalog.ndb</code>）。
        </p>

        <div class="p-3 rounded-xl border space-y-1 text-[12px]" style="background: var(--ui-surface-subtle); border-color: var(--ui-border);">
          <div class="font-semibold" style="color: var(--ui-ink-2);">当前缓存</div>
          <div v-if="st?.speedCache" class="font-mono break-all" style="color: var(--ui-ink);">{{ st.speedCache }}</div>
          <div v-else style="color: var(--ui-muted);">检测时会自动从游戏日志、官方清单与补包分片中寻找样本。</div>
          <div v-if="st?.speedCache && st?.speedMeta?.path" style="color: var(--ui-muted);">
            来源 {{ st.speedMeta.source || '自动' }}<template v-if="st.speedMeta.version"> · 游戏版本 {{ st.speedMeta.version }}</template>
          </div>
        </div>

        <div class="flex flex-wrap gap-2">
          <input
            v-model="speedInput"
            class="ui-input font-mono flex-1 min-w-[200px]"
            placeholder="/prdenv/.../chunk/xxxx.pak 或完整 URL"
            autocomplete="off"
            spellcheck="false"
            @keydown.enter.prevent="handleSaveSpeed"
          />
          <button type="button" class="ui-btn primary sm" :disabled="engineStore.state.speed.busy" @click="handleSaveSpeed">
            <span v-if="engineStore.state.speed.busy" class="ui-spinner" />
            <AppIcon v-else name="check" :size="14" /> 验证保存
          </button>
          <button
            type="button"
            class="ui-btn ghost sm"
            :disabled="!st?.speedCache || engineStore.state.speed.busy"
            @click="engineStore.setSpeedPath('0', true)"
          >
            <AppIcon name="trash" :size="13" /> 清除
          </button>
        </div>

        <div
          v-if="engineStore.state.speed.result"
          class="ui-banner flex-col gap-1 text-[12.5px]"
          :class="engineStore.state.speed.result.action === 'set' ? 'ok' : 'warn'"
        >
          <b>{{ engineStore.state.speed.result.message }}</b>
          <span v-if="engineStore.state.speed.result.path" class="font-mono text-[11.5px] break-all">{{ engineStore.state.speed.result.path }}</span>
        </div>
      </section>

      <!-- Appearance Theme -->
      <section class="ui-card p-4 space-y-3">
        <div class="flex items-center gap-2">
          <AppIcon name="sun" :size="16" style="color: var(--ui-sky-ink);" />
          <b class="text-[14px]">外观与主题</b>
        </div>
        <p class="m-0 text-[12.5px]" style="color: var(--ui-muted);">
          支持跟随 Windows 系统偏好，或手动固定浅色 / 深色工作台界面；日志终端会随主题同步切换浅色或深色底。
        </p>
        <div class="grid grid-cols-3 gap-2">
          <button
            v-for="t in themeOptions"
            :key="t.mode"
            type="button"
            class="flex flex-col items-start gap-1.5 p-3 rounded-xl border text-left cursor-pointer transition-all"
            :style="pref === t.mode
              ? { background: 'var(--ui-sky-bg)', borderColor: 'var(--ui-sky-border)' }
              : { background: 'var(--ui-surface-subtle)', borderColor: 'var(--ui-border)' }"
            @click="setTheme(t.mode)"
          >
            <AppIcon :name="t.icon" :size="16" :style="{ color: pref === t.mode ? 'var(--ui-sky-ink)' : 'var(--ui-muted)' }" />
            <b class="text-[13px]" style="color: var(--ui-ink);">{{ t.label }}</b>
            <small class="text-[11px]" style="color: var(--ui-muted);">{{ t.desc }}</small>
          </button>
        </div>
      </section>
    </div>

    <!-- Local Files & About -->
    <section class="ui-card p-4 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <AppIcon name="folder" :size="16" style="color: var(--ui-ink-2);" />
          <b class="text-[14px]">环境与本地文件</b>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" class="ui-btn secondary sm" :disabled="updateBusy" data-action="check-update" @click="handleCheckUpdate">
            <span v-if="updateBusy" class="ui-spinner" />
            <AppIcon v-else name="refresh" :size="13" />
            {{ updateBusy ? '检查中…' : '检查更新' }}
          </button>
          <button type="button" class="ui-btn secondary sm" @click="api.openDataDir?.()">
            <AppIcon name="folder" :size="14" /> 打开数据目录
          </button>
          <button type="button" class="ui-btn ghost sm" @click="copyText('https://github.com/sa-yuki/nikke-hosts-studio', '项目地址已复制')">
            <AppIcon name="external" :size="13" /> 项目主页
          </button>
          <button type="button" class="ui-btn ghost sm" @click="copyText('https://github.com/beijie318/nikke-hosts-tool', '设计来源地址已复制')">
            <AppIcon name="sparkles" :size="13" /> 设计来源
          </button>
        </div>
      </div>

      <div v-if="updateInfo" class="ui-banner items-center justify-between gap-2 text-[12.5px]" :class="updateInfo.hasUpdate ? 'info' : 'ok'">
        <span><b>{{ updateInfo.message }}</b></span>
        <button
          v-if="updateInfo.hasUpdate && updateInfo.releaseUrl"
          type="button"
          class="ui-btn secondary sm shrink-0"
          @click="copyText(updateInfo.releaseUrl, '新版本下载页链接已复制')"
        >
          <AppIcon name="copy" :size="12" /> 复制下载页链接
        </button>
      </div>
      <div v-else-if="updateError" class="ui-banner warn text-[12.5px]">
        <AppIcon name="alert" :size="15" />
        <span>{{ updateError }}</span>
      </div>

      <p class="m-0 text-[12.5px]" style="color: var(--ui-muted);">
        所有数据保存在程序所在目录；移动工具前请连同 backup 与配置文件一起保留。hosts 路径可用环境变量 <code class="font-mono">NIKKE_TOOL_HOSTS</code> 覆盖。
      </p>

      <div class="divide-y rounded-xl border overflow-hidden" style="border-color: var(--ui-border);">
        <div
          v-for="[label, value] in paths"
          :key="label"
          class="flex items-center gap-3 px-3.5 py-2 text-[12.5px]"
          style="background: var(--ui-surface);"
        >
          <span class="w-20 shrink-0 font-medium" style="color: var(--ui-muted);">{{ label }}</span>
          <code class="flex-1 min-w-0 truncate text-[12px]" :title="value">{{ value }}</code>
          <button type="button" class="ui-btn ghost sm" @click="copyText(value)">
            <AppIcon name="copy" :size="12" /> 复制
          </button>
        </div>
      </div>

      <div class="text-[12px] flex justify-end" style="color: var(--ui-muted);">
        NIKKE Hosts Studio v{{ st?.version || '—' }} · Go + Wails + Vue 3
      </div>
    </section>
  </div>
</template>
