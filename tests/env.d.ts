/// <reference types="node" />

/** Set on the background script of the test build (`VITE_E2E=1`); does what the shortcut does. */
declare var openManager: (windowId?: number) => Promise<void>;
