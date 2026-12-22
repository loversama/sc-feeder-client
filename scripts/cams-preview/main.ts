import { createApp } from 'vue';
import '../../src/telemetry/theme.css';
import Preview from './Preview.vue';

document.body.style.margin = '0';
createApp(Preview).mount('#app');
