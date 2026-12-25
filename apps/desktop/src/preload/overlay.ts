import { contextBridge, ipcRenderer } from 'electron';
import type { OverlayAction } from '../shared/channels';
import type { AssistantStatus } from '../shared/types';

// Inlined on purpose: sandboxed preloads cannot load shared chunks.
// test/misc.test.ts checks these match OVERLAY_CHANNELS.
const STATUS = 'overlay:status';
const ACTION = 'overlay:action';

contextBridge.exposeInMainWorld('overlayBridge', {
  onStatus(listener: (s: AssistantStatus) => void) {
    ipcRenderer.on(STATUS, (_e, s: AssistantStatus) => listener(s));
  },
  send(action: OverlayAction) {
    ipcRenderer.send(ACTION, action);
  },
});
