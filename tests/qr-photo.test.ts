import assert from 'node:assert/strict';
import { PHOTO_NOT_FOUND, photoCode, photoResult } from '../src/qr-photo';
import { QRParts } from '../src/qr-parts';
import { prescriptionText } from '../src/prescription-qr';
import { photo, TEXT } from './qr-sample';

const read = (bytes: Uint8Array, codes: number) => {
  const text = prescriptionText(bytes);
  return text === undefined ? undefined : { text, codes };
};
// A photo from the phone's camera app is read whole, wherever the QR is in it: off centre and in a landscape picture too.
for (const [width, height, left, top] of [[960, 1280, 100, 200], [1280, 960, 700, 300], [720, 1280, 50, 700]]) {
  const result = photoResult(photoCode(photo(width, height, left, top, 8)), read, 'other', new QRParts());
  assert.deepEqual(result, { value: { text: TEXT, codes: 1 } }, `${width}×${height} at ${left},${top}`);
}
// Printed in halftone, as some prescriptions are, the photo is blurred until it reads.
assert.deepEqual(photoResult(photoCode(photo(960, 1280, 200, 300, 9, 90, 170, 80)), read, 'other', new QRParts()), { value: { text: TEXT, codes: 1 } });
// No QR in the photo, or another QR than a prescription's: say so, and the next photo is tried.
assert.equal(photoCode(photo(960, 1280, 0, 0, 0)), null);
assert.deepEqual(photoResult(null, read, 'other', new QRParts()), { note: PHOTO_NOT_FOUND });
assert.deepEqual(photoResult(photoCode(photo(960, 1280, 100, 200, 8)), () => undefined, '這不是處方 QR', new QRParts()), { note: '這不是處方 QR' });
console.log('photo QR reading passed');
