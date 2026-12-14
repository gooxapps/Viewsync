declare module '@novnc/novnc' {
  export interface RfbOptions {
    credentials?: { username?: string; password?: string; target?: string };
    repeaterID?: string;
    shared?: boolean;
    wsProtocols?: string[];
  }

  export default class RFB {
    constructor(target: HTMLElement, url: string, options?: RfbOptions);
    viewOnly: boolean;
    focusOnClick: boolean;
    scaleViewport: boolean;
    resizeSession: boolean;
    clipViewport: boolean;
    dragViewport: boolean;
    qualityLevel: number;
    compressionLevel: number;
    background: string;
    readonly capabilities: { power?: boolean };
    addEventListener(type: 'connect', listener: () => void): void;
    addEventListener(
      type: 'disconnect',
      listener: (ev: CustomEvent<{ clean: boolean }>) => void,
    ): void;
    addEventListener(
      type: 'securityfailure',
      listener: (ev: CustomEvent<{ status: number; reason?: string }>) => void,
    ): void;
    addEventListener(
      type: 'desktopname',
      listener: (ev: CustomEvent<{ name: string }>) => void,
    ): void;
    addEventListener(
      type: 'clipboard',
      listener: (ev: CustomEvent<{ text: string }>) => void,
    ): void;
    addEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
    removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
    disconnect(): void;
    focus(): void;
    blur(): void;
    sendCtrlAltDel(): void;
    clipboardPasteFrom(text: string): void;
    toDataURL(type?: string, encoderOptions?: number): string;
  }
}
