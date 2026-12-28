<script setup lang="ts">
/**
 * Settings > About, last block. The website's footer is hidden inside the app, so its legal lines and
 * links stand here (as components/void/VoidSiteFooter.vue on the website; the first one word for word as CIG's fan
 * site rules ask for it, with the link).
 */
const api = (window as any).logMonitorApi;
const year = new Date().getFullYear();
const open = (page: 'privacy' | 'terms') => void api.openExternal(`https://voidlog.gg/${page}`);
const official = () => void api.openExternal('https://robertsspaceindustries.com/');
</script>

<template>
  <section class="about" data-anchor="about-legal">
    <h3>Legal</h3>
    <p>This is an unofficial Star Citizen fan site, not affiliated with the Cloud Imperium group of companies. All content on this site not authored by its host or users are property of their respective owners.</p>
    <p>© {{ year }} VOIDLOG.GG</p>
    <p>Game data: Star Citizen Wiki (scunpacked). Ship and armour models: Star Citizen © Cloud Imperium Games.</p>
    <p>Star Citizen®, Squadron 42®, Roberts Space Industries® and Cloud Imperium® are trademarks of Cloud Imperium Rights LLC.</p>
    <nav aria-label="Legal">
      <button type="button" @click="open('privacy')">Privacy</button>
      <button type="button" @click="open('terms')">Terms</button>
      <button type="button" @click="official">robertsspaceindustries.com</button>
    </nav>
  </section>
</template>

<style scoped>
.about { padding: 8px 2px 4px; font-size: 12px; line-height: 1.5; color: var(--th-faint, #8a8a96); }
h3 { margin: 0 0 6px; font-size: 12px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; }
p { margin: 0 0 2px; }
nav { display: flex; flex-wrap: wrap; gap: 4px 16px; margin-top: 8px; }
button { padding: 0; background: none; border: 0; font: inherit; color: var(--th-acc-hi, #a5a5ff); cursor: pointer; }
button:hover { text-decoration: underline; }
button:focus-visible { outline: 2px solid var(--th-acc-hi, #a5a5ff); outline-offset: 2px; }
</style>
