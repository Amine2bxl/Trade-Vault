/**
 * Déclarations MINIMALES des API Chrome utilisées par l'extension.
 *
 * shortcut: seules les signatures appelées ici sont déclarées, d'après la
 * référence officielle (developer.chrome.com/docs/extensions/reference/api) ;
 * passer à `@types/chrome` si l'extension en utilise beaucoup d'autres.
 */
declare namespace chrome {
  namespace runtime {
    interface MessageSender {
      id?: string;
      url?: string;
      origin?: string;
      tab?: tabs.Tab;
      frameId?: number;
    }
    const id: string;
    const lastError: { message?: string } | undefined;
    function getManifest(): { version: string; name: string };
    function getURL(path: string): string;
    function sendMessage<T = unknown>(message: unknown): Promise<T>;
    const onMessage: {
      addListener(
        cb: (
          message: unknown,
          sender: MessageSender,
          sendResponse: (response?: unknown) => void,
        ) => boolean | void,
      ): void;
    };
    const onStartup: { addListener(cb: () => void): void };
    const onInstalled: { addListener(cb: (details: { reason: string }) => void): void };
  }
  namespace storage {
    interface StorageArea {
      get(keys: string | string[]): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
      remove(keys: string | string[]): Promise<void>;
    }
    const local: StorageArea;
    const onChanged: {
      addListener(
        cb: (changes: Record<string, { newValue?: unknown }>, area: string) => void,
      ): void;
    };
  }
  namespace alarms {
    interface Alarm {
      name: string;
      scheduledTime: number;
    }
    function create(name: string, info: { when?: number; delayInMinutes?: number }): Promise<void>;
    function clear(name: string): Promise<boolean>;
    const onAlarm: { addListener(cb: (alarm: Alarm) => void): void };
  }
  namespace tabs {
    interface Tab {
      id?: number;
      windowId: number;
      active: boolean;
      url?: string;
    }
    function get(tabId: number): Promise<Tab>;
    function query(q: { active?: boolean; currentWindow?: boolean }): Promise<Tab[]>;
    function sendMessage<T = unknown>(
      tabId: number,
      message: unknown,
      options?: { frameId?: number },
    ): Promise<T>;
    function create(props: { url: string }): Promise<Tab>;
    const onActivated: {
      addListener(cb: (info: { tabId: number; windowId: number }) => void): void;
    };
    const onUpdated: {
      addListener(cb: (tabId: number, info: { status?: string; url?: string }) => void): void;
    };
    function captureVisibleTab(
      windowId: number,
      options: { format: "jpeg" | "png"; quality?: number },
    ): Promise<string>;
  }
  namespace permissions {
    interface Permissions {
      origins?: string[];
      permissions?: string[];
    }
    function request(p: Permissions): Promise<boolean>;
    function contains(p: Permissions): Promise<boolean>;
    function remove(p: Permissions): Promise<boolean>;
  }
  namespace scripting {
    interface RegisteredContentScript {
      id: string;
      matches?: string[];
      js?: string[];
      runAt?: "document_start" | "document_end" | "document_idle";
      persistAcrossSessions?: boolean;
      allFrames?: boolean;
      matchOriginAsFallback?: boolean;
    }
    function registerContentScripts(scripts: RegisteredContentScript[]): Promise<void>;
    function updateContentScripts(scripts: RegisteredContentScript[]): Promise<void>;
    function unregisterContentScripts(filter?: { ids?: string[] }): Promise<void>;
    function getRegisteredContentScripts(filter?: {
      ids?: string[];
    }): Promise<RegisteredContentScript[]>;
    function executeScript(injection: {
      target: { tabId: number; allFrames?: boolean };
      files: string[];
    }): Promise<unknown[]>;
  }
  namespace sidePanel {
    function setPanelBehavior(b: { openPanelOnActionClick: boolean }): Promise<void>;
  }
  namespace windows {
    interface Window {
      id?: number;
      focused: boolean;
      state?: "normal" | "minimized" | "maximized" | "fullscreen";
      left?: number;
      top?: number;
      width?: number;
      tabs?: { id?: number }[];
    }
    function get(windowId: number): Promise<Window>;
    function getLastFocused(): Promise<Window>;
    function create(o: {
      url: string;
      type: "popup";
      width: number;
      height: number;
      left?: number;
      top?: number;
      focused: boolean;
    }): Promise<Window>;
    function remove(windowId: number): Promise<void>;
  }
  namespace action {
    function setBadgeText(details: { text: string }): Promise<void>;
    function setBadgeBackgroundColor(details: { color: string }): Promise<void>;
  }
}
