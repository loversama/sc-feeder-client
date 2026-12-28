import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { dressPage } from './theme-dress';

dressPage({ seeThrough: true });

/** Minimal bridge for the place's name: it receives one, and says when it has been shown. */
contextBridge.exposeInMainWorld('placeTitleApi', {
  onShow: (cb: (title: any) => void): void => { ipcRenderer.once('place-title', (_e: IpcRendererEvent, title: any) => cb(title)); },
  done: (): void => ipcRenderer.send('place-title:done'),
});
