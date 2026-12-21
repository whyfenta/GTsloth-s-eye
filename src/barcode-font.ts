// Libre Barcode maps codewords 0..94 to ASCII 32..126 and 95..106 to 195..206.
export function barcodeFontText(sku: string): string {
  if (!/^\d{6}$/.test(sku)) return '';
  const pairs = [sku.slice(0,2),sku.slice(2,4),sku.slice(4,6)].map(Number);
  const checksum = (105 + pairs.reduce((sum,n,i)=>sum+n*(i+1),0)) % 103;
  return [105,...pairs,checksum,106].map(n=>String.fromCharCode(n < 95 ? n+32 : n+100)).join('');
}
