import type { StudioApi } from './bridge';

export interface DemoStudioApi extends StudioApi {
  on<T = unknown>(event: string, cb: (payload: T) => void): () => void;
}

export function createDemoApi(): DemoStudioApi;
