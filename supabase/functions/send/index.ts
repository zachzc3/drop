// Drop's "send" receiver, for the iPhone shortcuts. It can only add items to Drop.
// Needs one secret, DROP_KEY. Turn OFF "Verify JWT" for this function: it checks DROP_KEY itself.
import { createClient } from 'npm:@supabase/supabase-js@2.58.0'

const MAX_BYTES = 50 * 1024 * 1024
const MAX_TEXT = 100000
const TYPES: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
  heic: 'image/heic', heif: 'image/heif', mov: 'video/quicktime', mp4: 'video/mp4', m4a: 'audio/mp4',
  mp3: 'audio/mpeg', pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', zip: 'application/zip',
}

// Plain text, because the shortcut shows this reply on the phone
const say = (status: number, text: string) =>
  new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } })

const hash = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
async function sameKey(given: string, real: string) {
  const [a, b] = await Promise.all([hash(given), hash(real)])
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

function adminKey() {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS')
  return (keys && JSON.parse(keys)['default']) || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
}

Deno.serve(async (req: Request) => {
  try {
    if (req.method !== 'POST') return say(405, 'Drop: use POST')
    const real = (Deno.env.get('DROP_KEY') ?? '').trim()
    if (real.length < 32) return say(500, 'Drop: DROP_KEY is not set up in Supabase yet')
    if (!(await sameKey((req.headers.get('x-drop-key') ?? '').trim(), real))) return say(401, 'Drop: wrong key')
    if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES + 200000) return say(413, 'Drop: too big (50 MB limit)')

    let form: FormData
    try { form = await req.formData() } catch { return say(400, 'Drop: set Request Body to Form') }
    const rawText = form.get('text')
    const text = (typeof rawText === 'string' ? rawText : rawText ? await rawText.text() : '').trim()
    const rawFile = form.get('file')
    const file = rawFile instanceof File && rawFile.size ? rawFile : null

    const db = createClient(Deno.env.get('SUPABASE_URL')!, adminKey()!, { auth: { persistSession: false, autoRefreshToken: false } })
    // Drop has one account, so items go to it. Refuse to guess if that ever changes.
    const { data, error } = await db.auth.admin.listUsers({ page: 1, perPage: 2 })
    if (error) throw error
    if (data.users.length !== 1) return say(500, 'Drop: expected exactly one account')
    const user_id = data.users[0].id

    const ext = (file?.name.match(/\.([a-z0-9]{1,8})$/i)?.[1] ?? '').toLowerCase()
    const given = (file?.type ?? '').split(';')[0].toLowerCase()
    const mime = given && given !== 'application/octet-stream' ? given : TYPES[ext] ?? 'application/octet-stream'

    // iPhones may send a link or note as a small file too. Keep those as notes.
    const isLink = /^https?:\/\/\S+$/.test(text)
    const isTextFile = file && ['text/plain', 'text/rtf', 'application/rtf', 'text/html'].includes(mime)
    if (isLink || !file || (isTextFile && (text || mime === 'text/plain') && file.size <= MAX_TEXT)) {
      const body = text || (file ? (await file.text()).trim() : '')
      if (!body) return say(400, 'Drop: nothing to send')
      if (body.length > MAX_TEXT) return say(413, 'Drop: that note is too long')
      const { error } = await db.from('drops').insert({ user_id, kind: 'note', body, source: 'phone' })
      if (error) throw error
      return say(200, 'Sent to Drop')
    }

    if (file.size > MAX_BYTES) return say(413, 'Drop: too big (50 MB limit)')
    const id = crypto.randomUUID()
    const path = `${user_id}/${id}/file${ext ? '.' + ext : ''}`
    const up = await db.storage.from('drops').upload(path, file, { contentType: mime })
    if (up.error) throw up.error
    const row = await db.from('drops').insert({
      id, user_id, kind: 'file', file_path: path, file_name: (file.name || 'file').slice(-300), mime, size: file.size, source: 'phone',
    })
    if (row.error) {
      await db.storage.from('drops').remove([path])
      throw row.error
    }
    return say(200, 'Sent to Drop')
  } catch (e) {
    console.error(e)   // details stay in the Supabase logs
    return say(500, 'Drop: something went wrong. Try again.')
  }
})
