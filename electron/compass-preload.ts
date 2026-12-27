import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { dressPage } from './theme-dress';

dressPage({ seeThrough: true });

/** Minimal bridge for the compass strip: it only receives. */
contextBridge.exposeInMainWorld('compassApi', {
  onState: (cb: (state: any) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, state: any) => cb(state);
    ipcRenderer.on('compass-state', listener);
    return () => ipcRenderer.removeListener('compass-state', listener);
  },
});
