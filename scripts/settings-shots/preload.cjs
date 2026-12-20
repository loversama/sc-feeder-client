// The title bar exactly as electron/preload.ts creates it, for the settings screenshots.
const { Titlebar, TitlebarColor } = require('custom-electron-titlebar');

window.addEventListener('DOMContentLoaded', () => {
  new Titlebar({ backgroundColor: TitlebarColor.TRANSPARENT, titleHorizontalAlignment: 'center', enableMnemonics: false, unfocusEffect: false });
});
