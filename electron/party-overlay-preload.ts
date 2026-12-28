import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { dressPage } from './theme-dress';

dressPage({ seeThrough: true });

/** Minimal bridge for the party overlay: receives state pushes and reports its content height. */
contextBridge.exposeInMainWorld('partyOverlayApi', {
  onState: (cb: (state: any) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, state: any) => cb(state);
    ipcRenderer.on('party-overlay-state', listener);
    return () => ipcRenderer.removeListener('party-overlay-state', listener);
  },
  /** Your own drive and the shared jumps (party-overlay-window.ts). */
  onLive: (cb: (live: any) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, live: any) => cb(live);
    ipcRenderer.on('party-overlay-live', listener);
    return () => ipcRenderer.removeListener('party-overlay-live', listener);
  },
  reportHeight: (h: number) => ipcRenderer.send('party-overlay:content-height', h),
});
