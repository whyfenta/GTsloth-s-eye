/**
 * Apps that open links in their own browser (LINE, Facebook, Instagram, and any Android app's WebView) decide for the page whether
 * it may use the camera, and many never let it: on Android LINE turns the camera down without asking, so the page gets
 * NotAllowedError however the phone's settings are. LINE opens a link in the phone's own browser when the link asks for it with
 * openExternalBrowser=1; the other apps have a menu item for it.
 */
export type InApp = 'line' | 'other';
export function inAppBrowser(userAgent: string): InApp | undefined {
  if (/\bLine\/\d/i.test(userAgent)) return 'line';
  if (/FBAN|FBAV|FB_IAB|Instagram|MicroMessenger|KAKAOTALK|; wv\)/i.test(userAgent)) return 'other';
  return undefined;
}
/** This page's address for LINE to open in the phone's own browser. */
export function externalBrowserUrl(href: string): string {
  const url = new URL(href);
  url.searchParams.set('openExternalBrowser', '1');
  url.hash = '';
  return url.href;
}
