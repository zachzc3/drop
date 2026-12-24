import { SUPABASE_URL, SUPABASE_KEY, KEEP_DAYS } from './config.js';
import { isImage, makeThumb, prepare, toPng, uniqueNames, zip } from './files.js';

const $ = id => document.getElementById(id);
const DAY = 86400000;
const DRAFT = 'drop.draft';
const useDemo = !SUPABASE_URL || !SUPABASE_KEY;
const api = await import(useDemo ? './backend-demo.js' : './backend-supabase.js');

const onPhone = /iPhone|iPad|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
const source = onPhone ? 'phone' : 'computer';

let items = [];
let queue = [];                 // files waiting to be sent: { file, url }
let sending = false;
let signedIn = false;
const removing = new Map();     // id -> item, hidden while Undo is still possible
const blobs = new Map();        // id -> blob, the last few opened

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const explain = e => {
  if (!navigator.onLine) return 'You’re offline. Reconnect and try again.';
  if (/failed to fetch|load failed|networkerror/i.test(e?.message)) return 'Couldn’t reach Drop’s storage. Try again in a moment.';
  return e?.message || 'Something went wrong. Try again.';
};
const fmtSize = b => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((b || 0) / 1024))} KB`);

/* ---------- toast ---------- */
let toastTimer, toastDone = null;
function toast(text, { undo, done, ms = 2600 } = {}) {
  clearTimeout(toastTimer);
  const finishPrevious = toastDone;
  toastDone = null;
  finishPrevious?.();
  const box = $('toast'), btn = box.querySelector('button');
  box.querySelector('span').textContent = text;
  btn.hidden = !undo;
  btn.onclick = () => { clearTimeout(toastTimer); toastDone = null; box.hidden = true; undo(); };
  box.hidden = false;
  toastDone = done ?? null;
  toastTimer = setTimeout(() => { box.hidden = true; const d = toastDone; toastDone = null; d?.(); }, ms);
}

/* ---------- feed ---------- */
let refreshing = null, again = false;
function refresh() {
  if (!signedIn) return;
  if (refreshing) { again = true; return refreshing; }
  refreshing = (async () => {
    try {
      const all = await api.list();
      if (!signedIn) return;
      const cutoff = Date.now() - KEEP_DAYS * DAY;
      const old = all.filter(i => !i.pinned && i.createdAt < cutoff);
      items = all.filter(i => !old.includes(i));
      $('feed-error').textContent = '';
      render();
      addPreviews();
      if (old.length) await api.remove(old).catch(e => console.warn('Cleanup will retry next time', e));
    } catch (e) {
      $('feed-error').textContent = explain(e);
    } finally {
      refreshing = null;
      if (again) { again = false; refresh(); }
    }
  })();
  return refreshing;
}

// Make missing previews, one at a time. Each photo is tried once per visit, because some browsers
// can't read some formats (Chrome on Windows can't open HEIC).
const tried = new Set();
let making = false;
async function addPreviews() {
  if (making || !api.addThumb) return;
  making = true;
  let made = false;
  try {
    for (let i; signedIn && (i = items.find(x => x.kind === 'file' && isImage(x) && !x.thumbPath && !tried.has(x.id) && !removing.has(x.id)));) {
      tried.add(i.id);
      try {
        const thumb = await makeThumb(await blobOf(i));
        if (thumb && signedIn) { await api.addThumb(i, thumb); made = true; }
      } catch (e) { console.warn('No preview for', i.id, e); }
    }
  } finally { making = false; }
  if (made) refresh();
}

const dayStart = t => new Date(t).setHours(0, 0, 0, 0);
function dayName(t) {
  const diff = Math.round((dayStart(Date.now()) - dayStart(t)) / DAY);
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return new Date(t).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
}

function linked(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(/https?:\/\/[^\s<>"]+/g)) {
    const url = m[0].replace(/[.,;:!?)\]]+$/, '');
    out.push(text.slice(last, m.index), el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', textContent: url }));
    last = m.index + url.length;
  }
  out.push(text.slice(last));
  return out;
}

function act(label, fn, main) {
  const b = el('button', { type: 'button', textContent: label, className: main ? 'main' : '' });
  b.onclick = async () => {
    b.disabled = true;
    try { await fn(); } catch (e) { if (e?.name !== 'AbortError') toast(explain(e), { ms: 5000 }); }
    b.disabled = false;
  };
  return b;
}

function card(i) {
  const shot = i.kind === 'file' && i.thumb;
  const n = el('article', { className: `item ${i.kind === 'note' ? 'note' : shot ? 'photo' : 'doc'}` });
  if (i.kind === 'note') {
    n.append(el('div', { className: 'body' }, ...linked(i.body)));
  } else if (shot) {
    const img = el('img', { src: i.thumb, alt: i.name, loading: 'lazy' });
    const open = el('button', { type: 'button', className: 'shot' }, img);
    open.setAttribute('aria-label', `Open ${i.name}`);
    open.onclick = () => view(i);
    n.append(open);
  } else {
    n.append(el('p', { className: 'fname', textContent: i.name }));
  }
  const left = Math.max(1, Math.ceil((i.createdAt + KEEP_DAYS * DAY - Date.now()) / DAY));
  const when = { hour: 'numeric', minute: '2-digit' };
  if (i.pinned) Object.assign(when, { month: 'short', day: 'numeric' });   // no day heading above these
  const bits = [new Date(i.createdAt).toLocaleString(undefined, when),
    i.source === 'phone' ? 'from phone' : 'from computer'];
  if (i.kind === 'file') bits.push(fmtSize(i.size));
  bits.push(i.pinned ? 'pinned' : `${left} day${left === 1 ? '' : 's'} left`);
  n.append(el('p', { className: 'meta', textContent: bits.join(', ') }));

  const acts = el('div', { className: 'acts' });
  if (i.kind === 'note') acts.append(act('Copy', () => copyText(i.body), true));
  else {
    acts.append(act(onPhone ? 'Save' : 'Download', () => save(i), true));
    if (isImage(i)) acts.append(act('Copy', () => copyImage(i)));
  }
  acts.append(act(i.pinned ? 'Unpin' : 'Pin', async () => { await api.setPinned(i.id, !i.pinned); await refresh(); }),
    act('Delete', () => del(i)));
  n.append(acts);
  return n;
}

let drawn = '';
function render() {
  const shown = items.filter(i => !removing.has(i.id));
  // Redraw only when something changed, so a refresh doesn't interrupt reading or selecting text
  const key = JSON.stringify([dayStart(Date.now()), shown.map(i => [i.id, i.pinned, i.thumb])]);
  if (key === drawn) return;
  drawn = key;
  const groups = new Map();
  for (const i of shown) {
    const g = i.pinned ? 'Pinned' : dayName(i.createdAt);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(i);
  }
  const order = [...groups].sort((a, b) => (b[0] === 'Pinned') - (a[0] === 'Pinned'));
  $('list').replaceChildren(...order.map(([name, list]) => el('section', { className: 'group' },
    el('h2', { textContent: name }), el('div', { className: 'items' }, ...list.map(card)))));
  $('empty').hidden = shown.length > 0;
  $('count').textContent = shown.length ? `${shown.length} item${shown.length === 1 ? '' : 's'}` : '';
  $('download-all').hidden = !shown.length;
}

/* ---------- item actions ---------- */
async function blobOf(i) {
  if (blobs.has(i.id)) return blobs.get(i.id);
  const raw = await api.getBlob(i);
  const b = raw.type === i.mime ? raw : new Blob([raw], { type: i.mime });
  blobs.set(i.id, b);
  if (blobs.size > 8) blobs.delete(blobs.keys().next().value);
  return b;
}

async function copyText(text) {
  await navigator.clipboard.writeText(text);
  toast('Copied');
}

async function copyImage(i) {
  // Browsers only copy PNG. Passing the promise keeps Safari happy: the write starts with the tap.
  const png = blobOf(i).then(toPng);
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
  toast('Image copied');
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function saveBlob(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (onPhone && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (e) {
      // The download outlasted the tap. The file is kept, so a second tap is instant.
      if (e.name === 'NotAllowedError') toast('Ready. Tap Save again.', { ms: 5000 });
      else throw e;
    }
  } else downloadBlob(blob, name);
}
const save = async i => saveBlob(await blobOf(i), i.name);

async function view(i) {
  const img = $('viewer-img');
  img.src = i.thumb;
  img.alt = i.name;
  img.dataset.id = i.id;
  $('viewer').showModal();
  try {
    const url = URL.createObjectURL(await blobOf(i));
    if (img.dataset.id !== i.id) return URL.revokeObjectURL(url);
    const full = new Image();
    full.src = url;
    await full.decode();
    if (img.dataset.id === i.id) img.src = url;
  } catch { /* the smaller version is already showing */ }
}
$('viewer-close').onclick = () => $('viewer').close();
$('viewer').onclick = e => { if (e.target === $('viewer')) $('viewer').close(); };
$('viewer').onclose = () => {
  const img = $('viewer-img');
  if (img.src.startsWith('blob:') && !items.some(i => i.thumb === img.src)) URL.revokeObjectURL(img.src);
  img.dataset.id = '';
  img.removeAttribute('src');
};

function del(i) {
  const restore = () => { removing.delete(i.id); render(); };
  const done = async () => {
    try { await api.remove([i]); items = items.filter(x => x.id !== i.id); removing.delete(i.id); } catch (e) {
      restore();
      toast(`Not deleted. ${explain(e)}`, { ms: 5000 });
    }
  };
  // Finish any earlier delete before hiding this one
  toast('Deleted', { undo: restore, done, ms: 6000 });
  removing.set(i.id, i);
  render();
}

$('download-all').onclick = async e => {
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    const list = items.filter(i => !removing.has(i.id));
    const notes = list.filter(i => i.kind === 'note');
    const docs = list.filter(i => i.kind === 'file');
    const names = uniqueNames([...(notes.length ? ['Notes.txt'] : []), ...docs.map(d => d.name)]);
    const entries = [];
    if (notes.length) {
      const text = notes.map(n => `${new Date(n.createdAt).toLocaleString()}\r\n${n.body.replace(/\r?\n/g, '\r\n')}`).join('\r\n\r\n----------\r\n\r\n');
      entries.push({ name: names.shift(), blob: new Blob([text]), date: Date.now() });
    }
    for (const [n, d] of docs.entries()) {
      btn.textContent = `Getting ${n + 1} of ${docs.length}`;
      entries.push({ name: names[n], blob: await api.getBlob(d), date: d.createdAt });
    }
    await saveBlob(await zip(entries), `Drop ${new Date().toLocaleDateString('en-CA')}.zip`);
  } catch (err) {
    if (err?.name !== 'AbortError') toast(explain(err), { ms: 5000 });
  }
  btn.textContent = 'Download all';
  btn.disabled = false;
};

/* ---------- composer ---------- */
const text = $('text');
try { text.value = localStorage.getItem(DRAFT) || ''; } catch { /* private mode */ }
const saveDraft = () => { try { localStorage.setItem(DRAFT, text.value); } catch { /* private mode */ } };

function drawComposer() {
  $('send').disabled = sending || (!text.value.trim() && !queue.length);
  $('send').textContent = sending ? 'Sending…' : 'Send';
  for (const id of ['pick-photos', 'pick-files', 'paste']) $(id).disabled = sending;
  text.readOnly = sending;
  $('tray').hidden = !queue.length;
  $('tray').replaceChildren(...queue.map(q => {
    const x = el('button', { type: 'button', textContent: 'Remove', className: 'quiet', disabled: sending });
    x.setAttribute('aria-label', `Remove ${q.file.name}`);
    x.onclick = () => { if (q.url) URL.revokeObjectURL(q.url); queue = queue.filter(o => o !== q); drawComposer(); };
    return el('li', {}, q.url ? el('img', { src: q.url, alt: '' }) : el('i'), el('span', { textContent: q.file.name }), x);
  }));
}

function addFiles(list) {
  if (!signedIn || sending) return;
  const files = [...list];
  const big = files.filter(f => f.size > api.maxBytes);
  for (const file of files) if (!big.includes(file)) queue.push({ file, url: isImage(file) ? URL.createObjectURL(file) : null });
  $('status').textContent = big.length ? `Too big to send (50 MB limit): ${big.map(f => f.name).join(', ')}` : '';
  drawComposer();
}

async function send() {
  if (sending || $('send').disabled) return;
  sending = true;
  drawComposer();
  const note = text.value.trim();
  const total = queue.length;
  try {
    if (note) { await api.addNote(note, source); text.value = ''; saveDraft(); }
    // Each file leaves the queue once it's safely sent, so a retry only sends the rest
    for (let n = 1; queue.length; n++) {
      $('status').textContent = `Sending ${n} of ${total}`;
      const q = queue[0];
      const file = await prepare(q.file);
      await api.addFile(file, await makeThumb(file), source);
      if (q.url) URL.revokeObjectURL(q.url);
      queue.shift();
      drawComposer();
    }
    $('status').textContent = '';
    toast('Sent');
  } catch (e) {
    $('status').textContent = `Not everything was sent. ${explain(e)}`;
  }
  sending = false;
  drawComposer();
  refresh();
}

$('composer').onsubmit = e => { e.preventDefault(); send(); };
text.oninput = () => { saveDraft(); drawComposer(); };
text.onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } };
$('pick-photos').onclick = () => $('photos').click();
$('pick-files').onclick = () => $('files').click();
for (const id of ['photos', 'files']) $(id).onchange = e => { addFiles(e.target.files); e.target.value = ''; };

function addText(t) {
  text.value = text.value ? `${text.value}\n${t}` : t;
  saveDraft();
  drawComposer();
}
const stamp = () => new Date().toLocaleString('sv').replace(/:/g, '.');

$('paste').onclick = async () => {
  try {
    for (const c of await navigator.clipboard.read()) {
      const type = c.types.find(t => t.startsWith('image/'));
      if (type) {
        addFiles([new File([await c.getType(type)], `Pasted ${stamp()}.${type.split('/')[1].replace('jpeg', 'jpg')}`, { type })]);
      } else if (c.types.includes('text/plain')) addText(await (await c.getType('text/plain')).text());
    }
  } catch { toast('Couldn’t read the clipboard. Tap the note box and paste there.', { ms: 5000 }); }
};
document.addEventListener('paste', e => {
  if (!signedIn || sending) return;
  const files = [...e.clipboardData.files];
  if (files.length) {
    e.preventDefault();
    addFiles(files.map(f => (f.name === 'image.png' ? new File([f], `Pasted ${stamp()}.png`, { type: f.type }) : f)));
  } else if (!e.target.closest?.('input, textarea')) {
    const t = e.clipboardData.getData('text/plain');
    if (t) { e.preventDefault(); addText(t); text.focus(); }
  }
});

let dragDepth = 0;
const hasFiles = e => signedIn && e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', e => { if (hasFiles(e)) { dragDepth++; $('dropzone').hidden = false; } });
addEventListener('dragleave', e => { if (hasFiles(e) && --dragDepth <= 0) { dragDepth = 0; $('dropzone').hidden = true; } });
addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('drop', e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  $('dropzone').hidden = true;
  addFiles(e.dataTransfer.files);
});
addEventListener('beforeunload', e => { if (sending) e.preventDefault(); });

/* ---------- account and start ---------- */
function show(isIn) {
  signedIn = isIn;
  $('loading').hidden = true;
  $('signin').hidden = isIn;
  $('app').hidden = !isIn;
  $('signout').hidden = !isIn || api.isDemo;
  if (isIn) { api.watch(refresh); refresh(); } else {
    api.unwatch();
    items = []; queue = []; drawn = ''; blobs.clear(); removing.clear();
    text.value = ''; saveDraft();
    $('list').replaceChildren();
  }
  drawComposer();
}
$('signin').onsubmit = async e => {
  e.preventDefault();
  const f = e.currentTarget, b = f.querySelector('button');
  b.disabled = true;
  $('signin-error').textContent = '';
  try { await api.signIn(f.email.value.trim(), f.password.value); f.reset(); } catch (err) { $('signin-error').textContent = explain(err); }
  b.disabled = false;
};
$('signout').onclick = () => api.signOut().catch(e => toast(explain(e)));

$('demo').hidden = !api.isDemo;
try { show(await api.start(show)); } catch (e) { $('loading').textContent = explain(e); }

// Live updates normally do the work. These catch anything missed while asleep or offline.
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
addEventListener('online', refresh);
setInterval(() => { if (!document.hidden) refresh(); }, 30000);
