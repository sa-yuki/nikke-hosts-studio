import { describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  CORE_DOMAINS,
  groupedDomains,
  hostsLineHasManagedHost,
  isManagedHost,
} from '@/shared/constants/domains';
import { createDemoApi } from '@/shared/api/demo';
import { createNetworkDemo } from '@/shared/api/network-demo';
import { fmtRate, ipRates, snapshotDiff } from '@/shared/selectors/network';
import { groupByIP, hostsStatus, recCompare } from '@/shared/selectors/engine';
import { dnsStats, entriesForAccel, rulesCompare } from '@/shared/selectors/mobile';
import LogConsole from '@/shared/components/LogConsole.vue';
import ModalDialog from '@/shared/components/ModalDialog.vue';
import DomainGroupPicker from '@/shared/components/DomainGroupPicker.vue';
import { copyText } from '@/shared/composables/useClipboard';
import { createEngineStore } from '@/shared/stores/engineStore';

const forumInventory = JSON.parse(
  readFileSync(resolve(__dirname, '../../../../internal/engine/testdata/blablalink-domains.json'), 'utf8'),
);
const passInventory = JSON.parse(
  readFileSync(resolve(__dirname, '../../../../internal/engine/testdata/level-infinite-pass-domains.json'), 'utf8'),
);

describe('shared constants & domain coverage', () => {
  it('groups every forum dependency without losing core membership', async () => {
    const st = await createDemoApi().getState();
    const groups = groupedDomains(st.domains);
    const forum = groups.find((g) => g.id === 'forum');
    const expectedForum = [...forumInventory.observed, ...forumInventory.retained].sort();
    expect(forum?.domains.map((d) => d.domain).sort()).toEqual(expectedForum);

    const core = groups.find((g) => g.id === 'core');
    for (const domain of ['cdn-apac.onetrust.com', 'geolocation.onetrust.com', 'global.captcha.gtimg.com', 'sg-dr.intlgame.com']) {
      expect(core?.domains.some((d) => d.domain === domain)).toBe(true);
    }
  });

  it('recognizes all managed hosts and highlights raw hosts lines accurately', () => {
    const managed = [...forumInventory.observed, ...forumInventory.retained, ...passInventory.observed, ...passInventory.productionSdk];
    for (const domain of managed) {
      expect(isManagedHost(domain)).toBe(true);
      expect(hostsLineHasManagedHost(`43.174.32.193 ${domain} # keep`)).toBe(true);
    }
    expect(hostsLineHasManagedHost('127.0.0.1 localhost')).toBe(false);
    expect(hostsLineHasManagedHost('# 43.174.32.193 rumt-sg.com')).toBe(false);
    expect(hostsLineHasManagedHost('43.174.32.193 unrelated.example.com nikke-jp.com')).toBe(true);
  });
});

describe('shared selectors & network demo contracts', () => {
  it('formats rates and sums process rates per IP accurately', () => {
    expect(fmtRate(null)).toBe('—');
    expect(fmtRate(0)).toBe('0.00 MiB/s');
    expect(fmtRate(NaN)).toBe('—');
    const rates = ipRates({
      running: true,
      status: 'running',
      rates: [
        { pid: 1, name: 'nikke.exe', protocol: 'tcp', ip: '43.174.12.42', bps: 1048576 },
        { pid: 2, name: 'launcher.exe', protocol: 'tcp', ip: '43.174.12.42', bps: 524288 },
      ],
    });
    expect(rates.get('43.174.12.42')).toBe(1572864);
  });

  it('computes snapshotDiff and rejects stale preview ids', async () => {
    const diff = snapshotDiff(
      { entries: [{ domain: 'nikke-jp.com', ip: '1.1.1.1' }, { domain: 'nikke-kr.com', ip: '2.2.2.2' }] },
      { entries: [{ domain: 'nikke-jp.com', ip: '8.8.8.8' }, { domain: 'cloud.nikke-kr.com', ip: '9.9.9.9' }] },
    );
    expect(diff).toHaveLength(3);
    expect(diff.find((d) => d.domain === 'nikke-kr.com')?.after).toEqual([]);

    let entries = [{ domain: 'nikke-jp.com', ip: '43.174.12.42', family: 4 }];
    const netDemo = createNetworkDemo(async () => ({ domains: [{ domain: 'nikke-jp.com', role: '主域名' }], current: entries }));
    const preview = await netDemo.previewSharing();
    entries = [{ domain: 'nikke-jp.com', ip: '8.8.8.8', family: 4 }];
    await expect(netDemo.startSharing({ previewId: preview.snapshot.id })).rejects.toThrow(/重新预览/);
  });

  it('compares hosts/rules and computes DNS stats', () => {
    const st = {
      version: '1.4.2',
      mode: 'auto' as const,
      hostsExists: true,
      domains: [],
      current: [{ domain: 'nikke-jp.com', ip: '1.1.1.1', family: 4 }],
      entries: [
        { domain: 'nikke-jp.com', ip: '1.1.1.1', family: 4 },
        { domain: 'nikke-kr.com', ip: '2.2.2.2', family: 4 },
      ],
      paths: { base: '', hosts: '' },
    };
    expect(recCompare(st).get('nikke-jp.com')).toBe('same');
    expect(recCompare(st).get('nikke-kr.com')).toBe('missing');
    expect(groupByIP(st.entries)).toHaveLength(2);
    expect(hostsStatus(st).tone).toBe('warn');

    const mob = {
      vpn: { running: true },
      rules: { present: true, mode: 'auto' as const, generatedAt: '', ruleCount: 1, ipCount: 1, rules: [{ domain: 'nikke-jp.com', ips: ['1.1.1.1'] }] },
      historyCount: 1,
      dnsLog: [
        { at: '12:00:00', domain: 'nikke-jp.com', qtype: 'A', hit: true },
        { at: '12:00:01', domain: 'google.com', qtype: 'A', hit: false },
      ],
      applyLogTail: [],
    };
    expect(rulesCompare(st, mob).pending).toBe(1);
    expect(entriesForAccel(st, mob)).toHaveLength(2);
    expect(dnsStats(mob.dnsLog)).toEqual({ total: 2, hits: 1, misses: 1 });
  });
});

describe('base UI primitives', () => {
  it('LogConsole copies raw lines without prepending line numbers', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    const lines = ['[1/2] nikke-jp.com', '  → 选中 v4 43.174.12.42'];
    const wrapper = mount(LogConsole, { props: { lines, title: 'engine · 测试日志' } });
    expect(wrapper.findAll('.console-body > .log-line')).toHaveLength(2);
    expect(wrapper.find('.console-body').text()).not.toMatch(/^1\s*\[1\/2\]/);

    await wrapper.find('[data-action="copy-log"]').trigger('click');
    expect(writeText).toHaveBeenCalledWith(lines.join('\n'));
  });

  it('DomainGroupPicker renders core count and emits group/domain actions', async () => {
    const st = await createDemoApi().getState();
    const selected = new Set<string>(['nikke-jp.com']);
    const wrapper = mount(DomainGroupPicker, {
      props: { domains: st.domains, selected },
    });
    const expectedCore = CORE_DOMAINS.filter((d) => st.domains.some((x) => x.domain === d)).length;
    expect(wrapper.text()).toContain(`核心与账号 ${expectedCore} 项`);
    await wrapper.find('[data-group="forum"]').trigger('click');
    expect(wrapper.emitted('toggleRegion')?.[0]).toEqual(['forum']);
  });

  it('copyText falls back to textarea on clipboard rejection and respects execCommand result', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('NotAllowedError'));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const execCommand = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);
    Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });

    expect(await copyText('hello')).toBe(true);
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(await copyText('hello-fail')).toBe(false);
  });

  it('LogConsole keeps auto-scrolling via seq at constant length and pauses when scrolled up', async () => {
    const lines = ['line 1', 'line 2'];
    const wrapper = mount(LogConsole, { props: { lines, seq: 1, title: 'engine · 测试日志' } });
    const body = wrapper.find('.console-body').element as HTMLElement;
    Object.defineProperty(body, 'scrollHeight', { value: 500, configurable: true });
    Object.defineProperty(body, 'clientHeight', { value: 200, configurable: true });
    body.scrollTop = 300;

    // 长度不变但 seq 递增（模拟满 2000 行截断后持续追加）
    await wrapper.setProps({ seq: 2 });
    await wrapper.vm.$nextTick();
    expect(body.scrollTop).toBe(500);

    // 用户上翻后暂停自动跟随
    body.scrollTop = 40;
    await wrapper.find('.console-body').trigger('scroll');
    await wrapper.setProps({ seq: 3 });
    await wrapper.vm.$nextTick();
    expect(body.scrollTop).toBe(40);
  });

  it('engineStore isolates scan and defaults logs and enforces mutual exclusion', async () => {
    const store = createEngineStore();
    store.pushLog('scan line', 'scan');
    store.pushLog('defaults line', 'defaults');
    await Promise.resolve();
    expect(store.logLines.value).toEqual(['scan line']);
    expect(store.defaultsLogLines.value).toEqual(['defaults line']);
    expect(store.logEntries.value).toHaveLength(1);
    expect(store.logEntries.value[0].text).toBe('scan line');
    expect(store.defaultsLogEntries.value[0].id).toBeGreaterThan(store.logEntries.value[0].id);

    const wrapper = mount(LogConsole, {
      props: { entries: store.logEntries.value, seq: store.logSeq.value, title: 'engine · 稳定键日志' },
    });
    expect(wrapper.findAll('.log-line').map((n) => n.text())).toEqual(['scan line']);

    store.state.defaultsBusy = true;
    store.state.scanReq.domains = new Set(['nikke-jp.com']);
    expect(await store.startScan()).toBeNull();
    store.state.defaultsBusy = false;

    store.state.scanning = true;
    expect(await store.runCheckDefaults()).toBeNull();
    store.state.scanning = false;
  });

  it('DomainGroupPicker filters domains by keyword and ModalDialog only binds Escape while open', async () => {
    const picker = mount(DomainGroupPicker, {
      props: {
        domains: [
          { domain: 'jp-lobby.nikke-kr.com', role: '日服联机网关', group: 'jp', needSpeed: false },
          { domain: 'www.blablalink.com', role: '官方论坛主站', group: 'forum', needSpeed: false },
        ],
        selected: new Set(['jp-lobby.nikke-kr.com']),
      },
    });
    const input = picker.find('input[type="search"]');
    await input.setValue('blablalink');
    expect(picker.text()).toContain('www.blablalink.com');
    expect(picker.text()).not.toContain('jp-lobby.nikke-kr.com');

    const modal = mount(ModalDialog, {
      props: { open: false, title: '测试弹窗' },
      global: { stubs: { Teleport: true } },
    });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(modal.emitted('close')).toBeUndefined();

    await modal.setProps({ open: true });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(modal.emitted('close')).toHaveLength(1);
    modal.unmount();
  });
});
