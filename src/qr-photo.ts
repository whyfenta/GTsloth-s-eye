import jsQR, { type QRCode } from 'jsqr';
import { QRParts, structuredAppend } from './qr-parts';
import { SMOOTHING, smoothFrame } from './qr-smooth';

/**
 * Where the live camera cannot open (an app's own browser that turns the camera down, or no camera API at all), the phone's camera
 * app can still take a photo of the QR for the page: a file input with capture. A photo is read whole, at these longest sides in
 * turn: a QR filling the guide reads at the first, a dense one taken from further away needs the second.
 */
export const PHOTO_SIDES = [1280, 2048];
export interface Picture { data: Uint8ClampedArray; width: number; height: number }
/** The first QR in picture, read as it is and then blurred by each radius in SMOOTHING for one printed in halftone. */
export function photoCode({ data, width, height }: Picture): QRCode | null {
  for (const radius of SMOOTHING) {
    const code = jsQR(radius ? smoothFrame(data, width, height, radius) : data, width, height, { inversionAttempts: 'dontInvert' });
    if (code) return code;
  }
  return null;
}
export const PHOTO_NOT_FOUND = '照片裡讀不到 QR。請靠近一點、對好焦，讓 QR 清楚佔滿大半個畫面再拍一次。';
export type PhotoResult<T> = { value: T } | { note: string };
/** Linked QR codes (Structured Append) come one photo each, so the codes read so far are kept from photo to photo. */
const parts = new QRParts();
/** What a QR found in a photo gives: read's value, the other text for a QR read turns down, or how many linked codes are in. */
export function photoResult<T>(code: QRCode | null, read: (bytes: Uint8Array, codes: number) => T | undefined, other: string, linked = parts): PhotoResult<T> {
  if (!code) return { note: PHOTO_NOT_FOUND };
  const part = structuredAppend(code.chunks);
  const bytes = part ? linked.add(Uint8Array.from(code.binaryData), part) : Uint8Array.from(code.binaryData);
  if (!bytes) {
    const { read: done, total } = linked.progress;
    return { note: `這張處方的 QR 分成 ${total} 個，已讀到 ${done} 個；請再拍另一個 QR。` };
  }
  const value = read(bytes, part?.total ?? 1);
  return value === undefined ? { note: other } : { value };
}
/** Reads the QR in a photo the camera app took. The photo is read in this page only, never kept or sent. */
export async function readPhoto<T>(file: Blob, read: (bytes: Uint8Array, codes: number) => T | undefined, other: string): Promise<PhotoResult<T>> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    try { await image.decode(); } catch { return { note: '無法讀取這張照片，請再拍一次。' }; }
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    const longest = Math.max(image.naturalWidth, image.naturalHeight);
    let code: QRCode | null = null;
    for (const side of PHOTO_SIDES) {
      const scale = Math.min(1, side / longest);
      canvas.width = Math.round(image.naturalWidth * scale);
      canvas.height = Math.round(image.naturalHeight * scale);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      code = photoCode({ data: context.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height });
      // A photo no bigger than this side is read whole already.
      if (code || scale === 1) break;
    }
    canvas.width = canvas.height = 0;
    return photoResult(code, read, other);
  } finally { URL.revokeObjectURL(url); }
}
