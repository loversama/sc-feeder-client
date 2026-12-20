/** The Map pop-out window's own bar (the map itself is a website view under it, see map-window.ts). */
import { createApp } from 'vue';
import './style.css';
import MapWindowBar from './components/MapWindowBar.vue';

createApp(MapWindowBar).mount('#app');
