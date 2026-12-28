/** What the main process hands a page to wear (electron/modules/theme.ts -> electron/theme-dress.ts). */
export interface Dress {
  /** a theme's id, 'default', or SITE_DRESS */
  id: string;
  css: string;
  /** where the style's own addresses (its fonts) start */
  base: string;
}
/** The website's pages: whichever theme it is, they only ever see this word, and not even that is put on the page. */
export const SITE_DRESS = 'site';
