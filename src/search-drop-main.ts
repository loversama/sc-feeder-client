/** The search dropdown of the big window, a see-through view of its own (electron/modules/search-drop.ts). */
import { createApp } from 'vue';
import './style.css';
import SearchDrop from './main-window/SearchDrop.vue';

createApp(SearchDrop).mount('#app');
