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
    function create(props: { url: string }): Promise<Tab>;
    function captureVisibleTab(
      windowId: number,
      options: { format: "jpeg" | "png"; quality?: number },
    ): Promise<string>;
  }
  namespace windows {
    function get(windowId: number): Promise<{ id?: number; focused: boolean }>;
  }
  namespace action {
    function setBadgeText(details: { text: string }): Promise<void>;
    function setBadgeBackgroundColor(details: { color: string }): Promise<void>;
  }
}
