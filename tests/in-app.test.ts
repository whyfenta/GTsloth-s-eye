import assert from 'node:assert/strict';
import { externalBrowserUrl, inAppBrowser } from '../src/in-app';

// LINE on Android and iOS, other apps' browsers, and the phones' own browsers, which ask for the camera themselves.
const line = 'Mozilla/5.0 (Linux; Android 14; SM-A256E Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36 Line/14.19.1/IAB';
const lineIOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.19.0';
const facebook = 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0.0.0;]';
const webView = 'Mozilla/5.0 (Linux; Android 13; SM-S911B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36';
const chrome = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const samsung = 'Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-A256E) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36';
const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
assert.equal(inAppBrowser(line), 'line');
assert.equal(inAppBrowser(lineIOS), 'line');
assert.equal(inAppBrowser(facebook), 'other');
assert.equal(inAppBrowser(webView), 'other');
for (const browser of [chrome, samsung, safari]) assert.equal(inAppBrowser(browser), undefined, browser);
// LINE opens the same page, with what its address already asks for, in the phone's own browser.
assert.equal(externalBrowserUrl('https://whyfenta.github.io/GTsloth-s-eye/appointment/'), 'https://whyfenta.github.io/GTsloth-s-eye/appointment/?openExternalBrowser=1');
assert.equal(externalBrowserUrl('https://whyfenta.github.io/GTsloth-s-eye/appointment/?samples=0#slip'), 'https://whyfenta.github.io/GTsloth-s-eye/appointment/?samples=0&openExternalBrowser=1');
console.log('in-app browser detection passed');
