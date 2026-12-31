import type {
  ActionResult,
  BackupPreview,
  DefaultCheckResult,
  DesktopState,
  DNSProbe,
  DnsLogEntry,
  EngineState,
  HostEntry,
  IPMode,
  MobileState,
  ModuleShareOptions,
  ModuleSharePreview,
  ModuleShareRequest,
  ProcessInfo,
  RuleHistoryResponse,
  ScanRequest,
  ScanResult,
  SeedTestResult,
  ShareOptions,
  SharePreview,
  ShareRequest,
  SharingTestResult,
  SpeedPathResult,
  UpdateInfo,
} from '../types';

export interface StudioApi {
  getState(): Promise<EngineState>;
  scan(req: ScanRequest): Promise<ScanResult>;
  cancel(): Promise<void>;
  saveMode(mode: IPMode | string): Promise<void>;
  apply(entries: HostEntry[]): Promise<ActionResult>;
  previewBackup(name: string): Promise<BackupPreview>;
  restore(name: string): Promise<ActionResult>;
  clearHosts(): Promise<ActionResult>;
  checkDefaults(): Promise<DefaultCheckResult>;
  applyMapping(entries: HostEntry[]): Promise<ActionResult>;
  addV6Seed(domain: string, ip: string): Promise<SeedTestResult>;
  removeV6Seed(domain: string, ip: string): Promise<void>;
  setSpeedPath(raw: string): Promise<SpeedPathResult>;
  testDNS(family: 4 | 6): Promise<DNSProbe[]>;
  testDOH(): Promise<DNSProbe[]>;
  testIPv6Egress(): Promise<boolean>;
  checkUpdate?(): Promise<UpdateInfo>;
  openDataDir(): Promise<void>;
  getDesktopState?(): Promise<DesktopState>;
  getProcesses?(): Promise<ProcessInfo[]>;
  startMonitor?(req: { processes: ProcessInfo[] }): Promise<void>;
  stopMonitor?(): Promise<void>;
  previewSharing?(req?: ShareOptions): Promise<SharePreview>;
  startSharing?(req: ShareRequest): Promise<void>;
  updateSharing?(req: ShareRequest | string): Promise<void>;
  testSharing?(): Promise<SharingTestResult>;
  stopSharing?(): Promise<void>;
  forceQuit?(): Promise<void>;
  previewModuleShare?(req: ModuleShareOptions): Promise<ModuleSharePreview>;
  startModuleShare?(req: ModuleShareRequest): Promise<void>;
  updateModuleShare?(req: ModuleShareRequest): Promise<void>;
  stopModuleShare?(): Promise<void>;
  getMobileState?(): Promise<MobileState>;
  startAccel?(entries: HostEntry[], mode?: string): Promise<{ ok?: boolean; started?: boolean; message?: string; reload?: string }>;
  stopAccel?(): Promise<{ ok?: boolean; message?: string }>;
  applyRules?(entries: HostEntry[], mode?: string): Promise<{ ok?: boolean; message?: string; reload?: string; snapshotId?: string }>;
  getRuleHistory?(): Promise<RuleHistoryResponse>;
  rollbackRules?(id: string): Promise<{ ok?: boolean; message?: string; reload?: string }>;
  getDnsLog?(): Promise<{ entries: DnsLogEntry[] }>;
  openVpnSettings?(): Promise<void>;
  setDnsMode?(fullDevice: boolean): Promise<{ ok?: boolean; message?: string; state?: MobileState }>;
  invoke?(method: string, payload?: unknown): Promise<unknown>;
}

export const isMobile: boolean;
export const isDemo: boolean;
export const api: StudioApi;
export function onEvent<T = unknown>(event: string, cb: (payload: T) => void): () => void;
