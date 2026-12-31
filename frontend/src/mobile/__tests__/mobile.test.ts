import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { engineStore } from '@/shared/stores/engineStore';
import { mobileStore } from '@/mobile/stores/mobileStore';
import { createDemoApi } from '@/shared/api/demo';
import HomeView from '@/mobile/views/HomeView.vue';
import ScanView from '@/mobile/views/ScanView.vue';
import RulesView from '@/mobile/views/RulesView.vue';
import SettingsRootView from '@/mobile/views/SettingsRootView.vue';
import DefaultsCheckSubpage from '@/mobile/views/subpages/DefaultsCheckSubpage.vue';
import MobileSheets from '@/mobile/sheets/MobileSheets.vue';

describe('Mobile 4 tabs, subpages, sheets & Android back stack', () => {
  beforeEach(async () => {
    const demo = createDemoApi();
    engineStore.applyEngineState(await demo.getState());
    engineStore.state.scanning = false;
    engineStore.state.scan = null;
    engineStore.state.defaults = null;
    mobileStore.state.mobile = await demo.getMobileState!();
    mobileStore.state.page = 'home';
    mobileStore.state.subPage = null;
    mobileStore.state.rulesTab = 'recommend';
    mobileStore.state.sheet = null;
    mobileStore.state.busy = null;
  });

  it('HomeView renders power hero, tiles, and DNS section cleanly', () => {
    const w = mount(HomeView);
    expect(w.text()).toContain('本地 DNS 加速');
    expect(w.text()).toContain('解析命中');
    expect(w.text()).toContain('最近解析');
    expect(w.text()).not.toMatch(/undefined|NaN|\[object Object\]/);
  });

  it('HomeView warns when Android Private DNS is active', () => {
    mobileStore.state.mobile = {
      ...mobileStore.state.mobile!,
      vpn: {
        ...mobileStore.state.mobile!.vpn,
        privateDnsActive: true,
        privateDnsServer: 'dns.quad9.net',
      },
    };
    const w = mount(HomeView);
    expect(w.text()).toContain('私人 DNS');
    expect(w.text()).toContain('dns.quad9.net');
  });

  it('ScanView opens in-place ScanConfigDrawer without jumping to settings subpage', async () => {
    const w = mount(ScanView);
    await w.find('[data-action="open-scan-config"]').trigger('click');
    expect(mobileStore.state.sheet?.type).toBe('scanConfig');
    expect(mobileStore.state.subPage).toBeNull();

    const sheets = mount(MobileSheets, { global: { stubs: { Teleport: true } } });
    expect(sheets.text()).toContain('检测参数与域名');
    expect(sheets.text()).toContain('官方论坛');
  });

  it('RulesView switches across recommend / active / history tabs', async () => {
    const w = mount(RulesView);
    expect(w.text()).toContain('推荐清单');
    mobileStore.setRulesTab('active');
    await w.vm.$nextTick();
    expect(w.text()).toContain('生效规则');
    mobileStore.setRulesTab('history');
    await w.vm.$nextTick();
    expect(w.text()).toContain('操作记录');
  });

  it('SettingsRootView & DefaultsCheckSubpage expose read-only CheckDefaults without hosts writes', async () => {
    const root = mount(SettingsRootView);
    expect(root.text()).toContain('DNS 接管范围');
    expect(root.text()).toContain('默认地址体检');
    await root.find('[data-sub="defaults"]').trigger('click');
    expect(mobileStore.state.subPage).toBe('defaults');

    engineStore.state.defaults = {
      ok: 2,
      bad: 1,
      dead: 0,
      timeout: 0,
      rows: [
        { domain: 'nikke-jp.com', ip: '43.174.12.42', source: '内置', ms: 28, certState: 'ok', cert: 'OK' },
      ],
      missing: [{ domain: 'us-lobby.nikke-kr.com', ip: '43.174.196.205', family: 4 }],
    };
    const sub = mount(DefaultsCheckSubpage);
    expect(sub.text()).toContain('默认地址体检（只读）');
    expect(sub.text()).toContain('可用 2');
    expect(sub.text()).not.toContain('补入');
    expect(sub.text()).not.toContain('写入 hosts');
  });

  it('hardware back button follows busy -> sheet -> subPage -> non-home tab -> exit priority', () => {
    mobileStore.state.busy = { title: 'working', message: '' };
    mobileStore.state.sheet = { type: 'scanConfig' };
    mobileStore.state.subPage = 'defaults';
    mobileStore.state.page = 'settings';

    expect(mobileStore.handleHardwareBack()).toBe(true); // consumed by busy
    expect(mobileStore.state.sheet?.type).toBe('scanConfig');

    mobileStore.state.busy = null;
    expect(mobileStore.handleHardwareBack()).toBe(true); // closes sheet
    expect(mobileStore.state.sheet).toBeNull();

    expect(mobileStore.handleHardwareBack()).toBe(true); // pops subPage
    expect(mobileStore.state.subPage).toBeNull();

    expect(mobileStore.handleHardwareBack()).toBe(true); // navigates to home
    expect(mobileStore.state.page).toBe('home');

    expect(mobileStore.handleHardwareBack()).toBe(false); // exits activity
  });

  it('ScanLogSheet copies raw lines cleanly', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    engineStore.clearLogs();
    engineStore.pushLog('line A');
    engineStore.pushLog('line B');
    mobileStore.openSheet({ type: 'scanlog' });

    const sheets = mount(MobileSheets, { global: { stubs: { Teleport: true } } });
    const copyBtn = sheets.findAll('button').find((b) => b.text().includes('复制全部'));
    await copyBtn?.trigger('click');
    expect(writeText).toHaveBeenCalledWith('line A\nline B');
  });

  it('DefaultsLogSheet reads defaultsLogLines and runAccelAction invalidates rule history cache', async () => {
    engineStore.clearLogs('scan');
    engineStore.clearLogs('defaults');
    engineStore.pushLog('scan-only-line', 'scan');
    engineStore.pushLog('defaults-only-line', 'defaults');
    await Promise.resolve();

    mobileStore.openSheet({ type: 'scanlog', source: 'defaults' });
    const sheets = mount(MobileSheets, { global: { stubs: { Teleport: true } } });
    expect(sheets.text()).toContain('体检日志');
    expect(sheets.text()).toContain('defaults-only-line');
    expect(sheets.text()).not.toContain('scan-only-line');

    mobileStore.state.history.loaded = true;
    await mobileStore.runAccelAction(true);
    expect(mobileStore.state.history.loaded).toBe(false);
  });
});
