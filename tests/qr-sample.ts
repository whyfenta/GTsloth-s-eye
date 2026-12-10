// A synthetic prescription QR shared by the camera and photo tests.
// A synthetic prescription QR (version 10, 57 modules a side, placeholder fields only), one row of modules per hex number.
export const ROWS = [
  '1fcff9987e55e7f', '104591e96266241', '1759c496684865d', '174b02022eaf25d', '174d56d7f8f525d', '1044878c6ba7c41',
  '1fd55555555557f', '001c2d2c4a4a500', '1df55b5fde1e0c4', '0b0c1a1e8b4b6a8', '19d3878bde5e715', '1d37d2d96ec7b18',
  '0457b5a92135259', '172280af7a96a2e', '0cd1a6d96901a57', '1f24fdb29099baa', '067ca66e5755be9', '1028a66ba0a92b5',
  '1ee45dfe97987e9', '0a3003a8db51289', '03db57dd9d9c57b', '1d831694ab8b095', '164f47819c9b681', '17a912d664a4a97',
  '0f5a75b721e1e97', '1e2ca1a874b4a0a', '17fc7877e5e5ff6', '1d1eed244eddf1b', '1356a965591595a', '1917a82c49adb1c',
  '0ff2b20fd830bff', '08acea6e9a990a9', '03e826655b55de0', '1a08266802a8a2d', '05c947f3779b9d9', '0a3a2a2217ef32a',
  '04ed75fb51bafb9', '1810252207919eb', '0dc5b8734484bbc', '001a6d2a4a4a7aa', '13ec5b555e1e16d', '069b9a1d0b4b7a8',
  '0adb87845e5e455', '1b9792dd69ed878', '0dffe5a7653d4e9', '108020ac3a8da29', '14ee616e6801879', '1f03f4b724d9072',
  '00742e6ffb959f7', '0019ea6461aab19', '1fdec57d7498951', '105fee4c5b99b1b', '175897d7dd115f9', '174256164bb2896',
  '175007870cb7991', '105e92d164a4826', '1fd275b461e1dd7',
].map(row => BigInt(`0x${row}`).toString(2).padStart(57, '0'));
export const TEXT = '0000000000;2;04;測試;A1********;0990101;AB;1151104;0018;28;B24;R0789#I10#E119#E785;0000000000;;TESTCODE01;1;QD;PO;28;TESTCODE02;1;QD;PO;28;TESTCODE03;0.5;BID;PO;28;';

/** The QR drawn scale pixels a module with 4 modules of quiet zone; spread makes every pixel a checkerboard dot, as halftone does. */
export function draw(scale: number, dark: number, light: number, spread: number) {
  const size = (ROWS.length + 8) * scale, data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const on = ROWS[Math.floor(y / scale) - 4]?.[Math.floor(x / scale) - 4] === '1';
    const p = (y * size + x) * 4;
    data[p] = data[p + 1] = data[p + 2] = (on ? dark : light) + ((x + y) % 2 ? spread : -spread);
    data[p + 3] = 255;
  }
  return { data, size };
}
/**
 * The same QR placed in a photo of width × height pixels of light paper with its top left corner at left, top; scale pixels a module,
 * with the dark, light and spread of draw.
 */
export function photo(width: number, height: number, left: number, top: number, scale: number, dark = 30, light = 230, spread = 0) {
  const qr = draw(scale, dark, light, spread), data = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < data.length; p += 4) { data[p] = data[p + 1] = data[p + 2] = light; data[p + 3] = 255; }
  for (let y = 0; y < qr.size; y++) data.set(qr.data.subarray(y * qr.size * 4, (y + 1) * qr.size * 4), ((top + y) * width + left) * 4);
  return { data, width, height };
}
