// Image and zip helpers.

async function draw(blob, maxSide) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();   // applies the photo's rotation, unlike some createImageBitmap versions
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * scale));
    c.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = c.getContext('2d');
    return { c, ctx, img };
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
}
const toBlob = (c, type, q) => new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('Couldn’t read that image'))), type, q));

async function convert(blob, type, maxSide = Infinity, quality = 0.92) {
  const { c, ctx, img } = await draw(blob, maxSide);
  if (type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return toBlob(c, type, quality);
}

export const isImage = f => (f.type || f.mime || '').startsWith('image/');
export const makeThumb = async file => {
  if (!isImage(file)) return null;
  try { return await convert(file, 'image/jpeg', 720, 0.8); } catch { return null; }
};
export const toPng = blob => (blob.type === 'image/png' ? blob : convert(blob, 'image/png'));

// Windows can't always open iPhone HEIC photos. Safari can read them, so convert there; if this
// browser can't read it, send the original.
export async function prepare(file) {
  if (!/hei[cf]/i.test(file.type) && !/\.hei[cf]$/i.test(file.name)) return file;
  try {
    const jpg = await convert(file, 'image/jpeg');
    return new File([jpg], file.name.replace(/\.hei[cf]$/i, '') + '.jpg', { type: 'image/jpeg' });
  } catch { return file; }
}

export function uniqueNames(names) {
  const used = new Set();
  return names.map(raw => {
    const name = raw.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_') || 'file';
    const dot = name.lastIndexOf('.');
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    let out = name;
    for (let n = 2; used.has(out.toLowerCase()); n++) out = `${stem} (${n})${ext}`;
    used.add(out.toLowerCase());
    return out;
  });
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Plain zip without compression (photos are already compressed). entries: [{ name, blob, date }]
export async function zip(entries) {
  const parts = [], central = [];
  let offset = 0;
  for (const { name, blob, date } of entries) {
    const crc = crc32(new Uint8Array(await blob.arrayBuffer()));
    const fname = new TextEncoder().encode(name);
    const d = new Date(date);
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const day = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const common = v => {   // the 26 bytes both headers share; 0x0800 marks UTF-8 names
      [20, 0x0800, 0, time, day].forEach((x, i) => v.setUint16(i * 2, x, true));
      v.setUint32(10, crc, true);
      v.setUint32(14, blob.size, true);
      v.setUint32(18, blob.size, true);
      v.setUint16(22, fname.length, true);
    };
    const local = new Uint8Array(30), entry = new Uint8Array(46);
    new DataView(local.buffer).setUint32(0, 0x04034b50, true);
    common(new DataView(local.buffer, 4));
    const ev = new DataView(entry.buffer);
    ev.setUint32(0, 0x02014b50, true);
    ev.setUint16(4, 20, true);
    common(new DataView(entry.buffer, 6));
    ev.setUint32(42, offset, true);
    parts.push(local, fname, blob);
    central.push(entry, fname);
    offset += 30 + fname.length + blob.size;
  }
  const size = central.reduce((n, p) => n + p.length, 0);
  const end = new Uint8Array(22), v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true);
  v.setUint16(8, entries.length, true);
  v.setUint16(10, entries.length, true);
  v.setUint32(12, size, true);
  v.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}
