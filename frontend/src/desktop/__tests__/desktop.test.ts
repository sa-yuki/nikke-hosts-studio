import { beforeEach, describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { engineStore } from '@/shared/stores/engineStore';
import { desktopStore } from '@/desktop/stores/desktopStore';
import { createDemoApi } from '@/shared/api/demo';
import NetworkWorkspace from '@/desktop/views/NetworkWorkspace.vue';
import ScanWorkspace from '@/desktop/views/ScanWorkspace.vue';
import RulesHostsWorkspace from '@/desktop/views/RulesHostsWorkspace.vue';
import DiagnosticsWorkspace from '@/desktop/views/DiagnosticsWorkspace.vue';
import SettingsWorkspace from '@/desktop/views/SettingsWorkspace.vue';
import ScanConfigDrawer from '@/desktop/views/ScanConfigDrawer.vue';

describe('Desktop 5 workspaces', () => {
  beforeEach(async () => {
    const demo = createDemoApi();
    engineStore.applyEngineState(await demo.getState());
    engineStore.state.scanning = false;
    engineStore.state.scan = null;
    desktopStore.state.page = 'scan';
    desktopStore.state.hostsTab = 'recommend';
    desktopStore.state.networkTab = 'monitor';
    desktopStore.state.sharingMode = 'module';
    desktopStore.state.moduleClientId = 'shadowrocket';
    desktopStore.state.moduleSource = 'hosts';
    desktopStore.state.moduleIncludeDirect = true;
    desktopStore.state.moduleQrMode = 'client';
    desktopStore.state.modulePreview = null;
    desktopStore.state.modulePreviewError = '';
    desktopStore.state.diagnosticsTab = 'defaults';
    desktopStore.state.scanConfigOpen = false;
    desktopStore.state.desktop = {
      monitor: { running: false, status: 'stopped', rates: [] },
      sharing: { running: false, status: 'stopped', clients: [] },
      moduleShare: { running: false, status: 'stopped', artifacts: [], excludedDirect: [] },
    };
  });

  it('ScanWorkspace renders compact action strip and opens config drawer', async () => {
    const wrapper = mount(ScanWorkspace);
    expect(wrapper.text()).toContain('准备开始节点优选');
    await wrapper.find('[data-action="open-scan-config"]').trigger('click');
    expect(desktopStore.state.scanConfigOpen).toBe(true);

    const drawer = mount(ScanConfigDrawer, { global: { stubs: { Teleport: true } } });
    expect(drawer.text()).toContain('检测参数与域名范围');
    expect(drawer.text()).toContain('完整检测');
    expect(drawer.text()).toContain('官方论坛');
  });

  it('RulesHostsWorkspace switches across recommend / active / backups tabs', async () => {
    const wrapper = mount(RulesHostsWorkspace);
    expect(wrapper.text()).toContain('按服务器核对推荐清单');

    desktopStore.state.hostsTab = 'active';
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toContain('生效中的托管记录');
    expect(wrapper.text()).toContain('hosts 原始行');

    desktopStore.state.hostsTab = 'backups';
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toContain('hosts 历史备份');
    expect(wrapper.text()).toContain('apply-log.txt');
  });

  it('NetworkWorkspace keeps monitor states distinct and preserves offline recovery contract', async () => {
    for (const status of ['stopped', 'warming', 'error', 'no_process', 'stale']) {
      desktopStore.state.desktop = {
        monitor: { running: true, status, totalBps: 0, rates: [] },
        sharing: { running: false, status: 'stopped', clients: [] },
      };
      const w = mount(NetworkWorkspace);
      expect(w.text()).not.toContain('0.00 MiB/s');
    }

    const ip = engineStore.state.st!.current[0].ip;
    desktopStore.state.desktop = {
      monitor: {
        running: true,
        status: 'running',
        totalBps: 1572864,
        rates: [
          { pid: 7, name: 'game.exe', protocol: 'tcp', ip, bps: 1048576 },
          { pid: 8, name: 'launcher.exe', protocol: 'tcp', ip, bps: 524288 },
        ],
      },
      sharing: { running: false, status: 'stopped', clients: [] },
    };
    const wRunning = mount(NetworkWorkspace);
    expect(wRunning.text()).toContain('1.50 MiB/s');

    desktopStore.state.networkTab = 'sharing';
    await wRunning.vm.$nextTick();
    const sharingText = wRunning.text();
    expect(sharingText).toContain('iOS 代理模块（推荐）');
    expect(sharingText).toContain('Shadowrocket');
    expect(sharingText).toContain('Stash');
    expect(sharingText).toContain('Clash 独立直连');
    expect(sharingText).toContain('Clash 覆写脚本');
    expect(sharingText).toContain('Surge');
    expect(sharingText).toContain('Loon');
    expect(sharingText).toContain('Egern');
    expect(sharingText).toContain('预览并开启');
    expect(sharingText).toContain('睡眠');
    expect(sharingText).toContain('DHCP');
    expect(sharingText).toContain('iPhone');
    expect(sharingText).toContain('私人 DNS');
  });

  it('NetworkWorkspace renders multi-client QR codes and switches formats without restarting', async () => {
    desktopStore.state.networkTab = 'sharing';
    desktopStore.state.sharingMode = 'module';
    desktopStore.state.desktop = {
      monitor: { running: false, status: 'stopped', rates: [] },
      sharing: { running: false, status: 'stopped', clients: [] },
      moduleShare: {
        running: true,
        status: 'running',
        source: 'hosts',
        includeDirectRules: true,
        adapter: { id: 'lan', ip: '10.111.222.20', name: 'WLAN', private: true },
        port: 18923,
        landingUrl: 'http://10.111.222.20:18923/m/abcdef/',
        snapshot: { id: '1234567890abcdef', entries: [{ domain: 'cloud.nikke-kr.com', ip: '43.174.12.42', family: 4 }], domains: 1 },
        directRuleCount: 1,
        excludedDirect: ['www.youtube.com'],
        downloads: 1,
        lastClientIp: '10.111.222.32',
        lastFormat: 'Stash',
        lastDownloadAt: Date.now(),
        artifacts: [
          {
            id: 'shadowrocket',
            label: 'Shadowrocket',
            category: 'surge',
            filename: 'nikke-hosts.sgmodule',
            content: '#!name=NIKKE Hosts Studio\n[Host]\ncloud.nikke-kr.com = 43.174.12.42\n',
            fileUrl: 'http://10.111.222.20:18923/m/abcdef/nikke-hosts.sgmodule',
            installUrl: 'shadowrocket://install?module=http%3A%2F%2F10.111.222.20%3A18923%2Fm%2Fabcdef%2Fnikke-hosts.sgmodule',
            hint: '小火箭扫码安装',
          },
          {
            id: 'stash',
            label: 'Stash',
            category: 'clash',
            filename: 'nikke-hosts.stoverride',
            content: "name: NIKKE Hosts Studio\nhosts:\n  'cloud.nikke-kr.com': '43.174.12.42'\n",
            fileUrl: 'http://10.111.222.20:18923/m/abcdef/nikke-hosts.stoverride',
            installUrl: 'stash://install-override?url=http%3A%2F%2F10.111.222.20%3A18923%2Fm%2Fabcdef%2Fnikke-hosts.stoverride',
            hint: 'Stash 覆写模块',
          },
          {
            id: 'clash-profile',
            label: 'Clash 独立直连',
            category: 'clash',
            filename: 'nikke-hosts-clash-profile.yaml',
            content: "proxies: []\nproxy-groups: []\nrules:\n  - MATCH,DIRECT\n",
            fileUrl: 'http://10.111.222.20:18923/m/abcdef/nikke-hosts-clash-profile.yaml',
            installUrl: 'clash://install-config?url=http%3A%2F%2F10.111.222.20%3A18923%2Fm%2Fabcdef%2Fnikke-hosts-clash-profile.yaml&name=NIKKE%20Hosts%20Studio',
            hint: 'Clash Mi 扫码直导',
          },
        ],
      },
    };

    const w = mount(NetworkWorkspace);
    expect(w.find('svg[role="img"] path').exists()).toBe(true);
    expect(w.text()).toContain('手机已拉取配置');
    expect(w.text()).toContain('nikke-hosts.sgmodule');

    await w.find('[data-module-client="stash"]').trigger('click');
    expect(desktopStore.state.moduleClientId).toBe('stash');
    expect(w.text()).toContain('nikke-hosts.stoverride');
    expect(w.text()).toContain('Stash 直达码');

    await w.find('[data-module-client="clash-profile"]').trigger('click');
    expect(desktopStore.state.moduleClientId).toBe('clash-profile');
    expect(w.text()).toContain('nikke-hosts-clash-profile.yaml');
    expect(w.text()).toContain('配置链接码');

    await w.find('[data-qr-mode="landing"]').trigger('click');
    expect(desktopStore.state.moduleQrMode).toBe('landing');
    expect(w.find('svg[role="img"] path').exists()).toBe(true);
  });

  it('DiagnosticsWorkspace & SettingsWorkspace render cleanly', async () => {
    const diag = mount(DiagnosticsWorkspace);
    expect(diag.text()).toContain('按默认地址体检');
    desktopStore.state.diagnosticsTab = 'dns';
    await diag.vm.$nextTick();
    expect(diag.text()).toContain('IPv4 DNS');
    desktopStore.state.diagnosticsTab = 'ipv6';
    await diag.vm.$nextTick();
    expect(diag.text()).toContain('IPv6 出口状态与手填候选');

    const settings = mount(SettingsWorkspace);
    expect(settings.text()).toContain('cloud 测速路径');
    expect(settings.text()).toContain('环境与本地文件');
  });

  it('LanDnsSharePanel renders diagnostics, recent hits, IPv6/subnet warnings and close guard', async () => {
    desktopStore.state.networkTab = 'sharing';
    desktopStore.state.sharingMode = 'dns';
    desktopStore.state.modal = null;
    desktopStore.state.desktop = {
      monitor: { running: false, status: 'stopped', rates: [] },
      sharing: {
        running: true,
        status: 'running',
        source: 'recommended',
        adapter: { id: 'lan', ip: '10.111.222.10', name: 'WLAN', private: true, hasIpv6Dns: true, dns: ['10.111.222.1'] },
        upstream: ['223.5.5.5', '119.29.29.29'],
        snapshot: { id: 'abcdef1234567890', entries: [{ domain: 'cloud.nikke-kr.com', ip: '43.174.12.42', family: 4 }], domains: 1 },
        addressAnswers: 5,
        emptyAnswers: 1,
        forwarded: 10,
        cacheHits: 4,
        failed: 2,
        failedUpstream: 1,
        failedOverload: 1,
        refusedSubnet: 3,
        lastRefusedIp: '10.111.222.50',
        clients: [],
        recentHits: [
          { at: Date.now(), clientIp: '10.111.222.25', domain: 'cloud.nikke-kr.com', qtype: 'A', answers: ['43.174.12.42'], kind: 'address' },
        ],
      },
    };
    const w = mount(NetworkWorkspace);
    const text = w.text();
    expect(text).toContain('最近推荐清单');
    expect(text).toContain('223.5.5.5 · 119.29.29.29');
    expect(text).toContain('缓存命中 4');
    expect(text).toContain('上游 1 · 过载 1');
    expect(text).toContain('10.111.222.50');
    expect(text).toContain('IPv6 DNS');
    expect(text).toContain('连通性自测');
    expect(text).toContain('最近命中记录');
    expect(text).toContain('cloud.nikke-kr.com');

    desktopStore.requestCloseApp();
    expect(desktopStore.state.modal).toEqual({ type: 'confirmCloseApp' });
  });
});
