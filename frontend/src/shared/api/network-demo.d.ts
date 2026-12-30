import type {
  DesktopState,
  EngineState,
  ModuleShareOptions,
  ModuleSharePreview,
  ModuleShareRequest,
  ProcessInfo,
  SharePreview,
} from '../types';

export interface NetworkDemoMethods {
  getProcesses(): Promise<ProcessInfo[]>;
  startMonitor(req: { processes: ProcessInfo[] }): Promise<void>;
  stopMonitor(): Promise<void>;
  previewSharing(): Promise<SharePreview>;
  startSharing(req: { adapterId?: string; previewId: string }): Promise<void>;
  updateSharing(previewId: string): Promise<void>;
  stopSharing(): Promise<void>;
  previewModuleShare(req?: Partial<ModuleShareOptions>): Promise<ModuleSharePreview>;
  startModuleShare(req: ModuleShareRequest): Promise<void>;
  updateModuleShare(req: ModuleShareRequest): Promise<void>;
  stopModuleShare(): Promise<void>;
  getDesktopState(): Promise<DesktopState>;
}

export function createNetworkDemo(
  readState: () => Promise<Pick<EngineState, 'domains' | 'current'> & Partial<Pick<EngineState, 'entries'>>>,
): NetworkDemoMethods;
