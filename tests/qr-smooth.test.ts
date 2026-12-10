import assert from 'node:assert/strict';
import jsQR from 'jsqr';
import { SMOOTHING, smoothFrame } from '../src/qr-smooth';
import { ROWS, TEXT, draw } from './qr-sample';
assert.equal(ROWS.length, 57);

// The QR is version 10, 57 modules a side, with placeholder fields only.
const read = (data: Uint8ClampedArray, size: number) => {
  const code = jsQR(data, size, size, { inversionAttempts: 'dontInvert' });
  return code && new TextDecoder().decode(Uint8Array.from(code.binaryData));
};

// Printed solid, the frame reads as it is, and blurring does not lose it.
let qr = draw(9, 30, 230, 0);
assert.equal(read(qr.data, qr.size), TEXT);
for (const radius of [1, 2, 3]) assert.equal(read(smoothFrame(qr.data, qr.size, qr.size, radius), qr.size), TEXT, `solid r${radius}`);
// Printed in halftone on grainy paper, as the prescription in question: specks that jsQR cannot read until blurred. Which radius
// merges the dots depends on their size in the frame, so the camera tries each; at every distance here one of them reads it.
for (const [scale, dark, light, spread] of [[8, 90, 170, 80], [9, 90, 170, 80], [9, 100, 180, 90], [12, 90, 170, 80], [9, 60, 200, 60]]) {
  qr = draw(scale, dark, light, spread);
  assert.equal(read(qr.data, qr.size), null, `halftone ${scale} px a module reads only when blurred`);
  const radii = SMOOTHING.filter(radius => radius && read(smoothFrame(qr.data, qr.size, qr.size, radius), qr.size) === TEXT);
  assert.ok(radii.length, `halftone ${scale} px a module: no radius in SMOOTHING reads it`);
}
// The plain frame comes first, then each radius once.
assert.equal(SMOOTHING[0], 0);
assert.equal(new Set(SMOOTHING).size, SMOOTHING.length);

// The blur: grey levels averaged over 2r + 1 pixels across, then down, edges repeating their last pixel; alpha opaque.
const flat = new Uint8ClampedArray(4 * 4 * 4).fill(100);
assert.deepEqual([...smoothFrame(flat, 4, 4, 2)], Array.from({ length: 16 }, () => [100, 100, 100, 255]).flat());
const line = new Uint8ClampedArray(5 * 4);
line.set([255, 255, 255, 255], 8); // one white pixel in the middle of five black ones
assert.deepEqual([...smoothFrame(line, 5, 1, 1)].filter((_, i) => i % 4 === 0), [0, 85, 85, 85, 0]);
console.log('qr smoothing for halftone prints passed');
