import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { dressPage } from './theme-dress';

dressPage({ seeThrough: true });

/** Minimal bridge for the place's name: it receives names, and says when the last has been shown. */
contextBridge.exposeInMainWorld('placeTitleApi', {
  onShow: (cb: (title: any, keepRight: number) => void): void => { ipcRenderer.on('place-title', (_e: IpcRendererEvent, title: any, keepRight: number) => cb(title, keepRight)); },
  onCancel: (cb: () => void): void => { ipcRenderer.on('place-title:cancel', () => cb()); },
  done: (): void => ipcRenderer.send('place-title:done'),
});
