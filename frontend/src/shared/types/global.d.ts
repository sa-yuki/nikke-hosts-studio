export {};

declare global {
  interface Window {
    runtime?: {
      WindowMinimise?: () => void;
      WindowToggleMaximise?: () => void;
      WindowIsMaximised?: () => Promise<boolean>;
      WindowSetDarkTheme?: () => void;
      WindowSetLightTheme?: () => void;
      WindowSetBackgroundColour?: (r: number, g: number, b: number, a: number) => void;
      Quit?: () => void;
      ClipboardSetText?: (text: string) => Promise<boolean>;
      EventsOn?: (event: string, cb: (...args: unknown[]) => void) => (() => void) | void;
      EventsOff?: (event: string) => void;
    };
    NikkeNative?: {
      invoke: (id: number, method: string, reqJSON: string) => void;
      setSystemBars?: (dark: boolean) => void;
    };
    __nikkeBack?: () => boolean;
  }
}
