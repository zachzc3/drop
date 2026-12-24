// Demo storage: everything stays in this browser (IndexedDB). Same functions as backend-supabase.js.
export const isDemo = true;
export const maxBytes = 50 * 1024 * 1024;

let db;
let onChanged = () => {};
const channel = new BroadcastChannel('drop-demo');
const thumbs = new Map();

const wrap = req => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });
const store = mode => db.transaction('drops', mode).objectStore('drops');
const changed = () => { channel.postMessage(1); onChanged(); };

export async function start() {
  const open = indexedDB.open('drop-demo', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('drops', { keyPath: 'id' });
  db = await wrap(open);
  return true;
}
export async function signIn() {}
export async function signOut() {}
export function watch(fn) { onChanged = fn; channel.onmessage = fn; }
export function unwatch() { onChanged = () => {}; channel.onmessage = null; }

export async function list() {
  const rows = await wrap(store('readonly').getAll());
  return rows.sort((a, b) => b.createdAt - a.createdAt).map(({ blob, thumbBlob, ...r }) => {
    if (thumbBlob && !thumbs.has(r.id)) thumbs.set(r.id, URL.createObjectURL(thumbBlob));
    return { ...r, thumb: thumbs.get(r.id) ?? null };
  });
}

const add = async row => {
  await wrap(store('readwrite').add({ id: crypto.randomUUID(), pinned: false, createdAt: Date.now(), ...row }));
  changed();
};
export const addNote = (body, source) => add({ kind: 'note', body, source, mime: '' });
export const addFile = (file, thumb, source) =>
  add({ kind: 'file', name: file.name, mime: file.type, size: file.size, source, blob: file, thumbBlob: thumb });

export async function getBlob(item) { return (await wrap(store('readonly').get(item.id))).blob; }
export async function setPinned(id, pinned) {
  const row = await wrap(store('readonly').get(id));
  await wrap(store('readwrite').put({ ...row, pinned }));
  changed();
}
export async function remove(items) {
  for (const i of items) await wrap(store('readwrite').delete(i.id));
  changed();
}
