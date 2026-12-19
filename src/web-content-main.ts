import { createApp } from 'vue';
import './style.css';
import { quietFirstFocus } from './main-window/quiet-focus';
import WebContentPage from './pages/WebContentPage.vue';

quietFirstFocus();
createApp(WebContentPage).mount('#app');
