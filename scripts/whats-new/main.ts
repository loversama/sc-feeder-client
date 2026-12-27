/** The What's new page without Electron: ?all shows topics that are still off, &use the button of the looks. */
import { createApp, h, onMounted } from 'vue';
import '../../src/style.css';
import '../../src/telemetry/theme.css';
import WhatsNewPage from '../../src/main-window/WhatsNewPage.vue';
import { RELEASES } from '../../shared/whats-new';

const q = new URLSearchParams(location.search);
const r = RELEASES[0];
if (q.has('all')) for (const t of [...(r.themes ? [r.themes] : []), ...r.topics, ...r.also]) t.on = true;
createApp({
  setup() {
    onMounted(() => document.documentElement.setAttribute('data-ready', ''));
    const top = innerWidth < 680 ? 119 : innerWidth < 900 ? 86 : 56;
    return () => h('div', { style: `position:fixed;inset:0;background:#131317;font-family:Inter,sans-serif` }, [
      h(WhatsNewPage, { style: `position:absolute;inset:${top}px 0 0`, version: r.version, onDone: () => document.documentElement.setAttribute('data-done', ''), useTheme: q.has('use') ? () => {} : undefined }),
    ]);
  },
}).mount('#app');
