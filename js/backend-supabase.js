// Real storage. Access rules live in supabase/schema.sql.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.58.0/dist/umd/supabase.js';
const LIB_HASH = 'sha384-KX6Y/AMIv9qA8TLCDul2JatZWeyrJVgj3Xu/0r30Nr05xO8md1+wHAgtdsRV9LoE';
const BUCKET = 'drops';
const URL_LIFE = 24 * 3600;

let db, user = null, channel = null;
const thumbUrls = new Map();   // path -> { url, until }

const check = ({ data, error }) => { if (error) throw error; return data; };
const files = () => db.storage.from(BUCKET);

function loadLibrary() {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = LIB;
    s.integrity = LIB_HASH;
    s.crossOrigin = 'anonymous';
    s.onload = resolve;
    s.onerror = () => reject(new Error('Couldn’t load Drop. Check your connection and reload.'));
    document.head.append(s);
  });
}

export const isDemo = false;
export const maxBytes = 50 * 1024 * 1024;

export async function start(onAuth) {
  await loadLibrary();
  db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { storageKey: 'drop.session', detectSessionInUrl: false },
  });
  const { data } = await db.auth.getSession();
  user = data.session?.user ?? null;
  db.auth.onAuthStateChange((_event, session) => {
    const before = user?.id;
    user = session?.user ?? null;
    // Supabase asks that its own calls not be made inside this callback
    if (before !== user?.id) setTimeout(() => onAuth(!!user), 0);
  });
  return !!user;
}

export async function signIn(email, password) {
  check(await db.auth.signInWithPassword({ email, password }));
}

export async function signOut() {
  thumbUrls.clear();
  check(await db.auth.signOut({ scope: 'local' }));
}

export function watch(onChange) {
  if (channel) db.removeChannel(channel);
  channel = db.channel('drops')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'drops' }, onChange)
    .subscribe();
}

export function unwatch() {
  if (channel) db.removeChannel(channel);
  channel = null;
}

export async function list() {
  const rows = check(await db.from('drops').select('*').order('created_at', { ascending: false }).limit(1000));
  const now = Date.now();
  const need = rows.map(r => r.thumb_path).filter(p => p && !(thumbUrls.get(p)?.until > now));
  if (need.length) {
    // A missing thumbnail shouldn't stop the list from showing
    const { data } = await files().createSignedUrls(need, URL_LIFE);
    for (const d of data ?? []) {
      if (d.signedUrl) thumbUrls.set(d.path, { url: d.signedUrl, until: now + (URL_LIFE - 3600) * 1000 });
    }
  }
  return rows.map(r => ({
    id: r.id, kind: r.kind, body: r.body, name: r.file_name, mime: r.mime || '', size: r.size,
    source: r.source, pinned: r.pinned, createdAt: Date.parse(r.created_at),
    path: r.file_path, thumbPath: r.thumb_path,
    thumb: r.thumb_path ? thumbUrls.get(r.thumb_path)?.url ?? null : null,
  }));
}

export async function addNote(body, source) {
  check(await db.from('drops').insert({ kind: 'note', body, source }));
}

export async function addFile(file, thumb, source) {
  const id = crypto.randomUUID();
  const ext = (file.name.match(/\.[a-z0-9]{1,8}$/i) || [''])[0].toLowerCase();
  const path = `${user.id}/${id}/file${ext}`;
  const thumbPath = `${user.id}/${id}/thumb.jpg`;
  const mime = file.type || 'application/octet-stream';
  const saved = [];
  try {
    check(await files().upload(path, file, { contentType: mime }));
    saved.push(path);
    if (thumb) {
      const { error } = await files().upload(thumbPath, thumb, { contentType: 'image/jpeg' });
      if (!error) saved.push(thumbPath);
    }
    check(await db.from('drops').insert({
      id, kind: 'file', file_path: path, thumb_path: saved[1] ?? null,
      file_name: file.name.slice(-300), mime, size: file.size, source,
    }));
  } catch (e) {
    if (saved.length) await files().remove(saved).catch(() => {});
    throw e;
  }
}

// Photos sent by the iPhone shortcut arrive without a preview
export async function addThumb(item, thumb) {
  const path = `${user.id}/${item.id}/thumb.jpg`;
  const { error } = await files().upload(path, thumb, { contentType: 'image/jpeg' });
  if (error && !/exists|duplicate/i.test(error.message)) throw error;   // another device got there first
  const rows = check(await db.from('drops').update({ thumb_path: path }).eq('id', item.id).select('id'));
  if (!rows.length) await files().remove([path]);   // deleted meanwhile
}

export async function getBlob(item) {
  return check(await files().download(item.path));
}

export async function setPinned(id, pinned) {
  check(await db.from('drops').update({ pinned }).eq('id', id));
}

export async function remove(items) {
  // Files first: if that fails, the row stays and the delete can be tried again
  const paths = items.flatMap(i => [i.path, i.thumbPath]).filter(Boolean);
  if (paths.length) check(await files().remove(paths));
  check(await db.from('drops').delete().in('id', items.map(i => i.id)));
}
