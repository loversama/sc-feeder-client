import { ref } from 'vue';

/**
 * The theme's colours that a feed picture needs as numbers (an SVG colour matrix takes no CSS variable). Read
 * once for the whole feed and again when the theme changes: one listener however many entries there are.
 * Empty without a theme.
 */
export const themeTones = ref({ win: '', loss: '' });

function read() {
  const root = getComputedStyle(document.documentElement);
  themeTones.value = { win: root.getPropertyValue('--th-acc').trim(), loss: root.getPropertyValue('--th-alarm').trim() };
}

if (typeof window !== 'undefined') {
  window.addEventListener('voidlog:theme', read);
  read();
}
