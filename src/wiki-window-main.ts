/** The wiki window's own bar (the page itself is a website view under it, see wiki-window.ts). */
import { createApp } from 'vue';
import './style.css';
import WikiWindowBar from './components/WikiWindowBar.vue';

createApp(WikiWindowBar).mount('#app');
