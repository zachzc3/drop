# Drop

A private page for moving notes, photos and files between phone and computer. Plain HTML, CSS and JavaScript, with a private Supabase project for sign-in and storage.

While `js/config.js` is blank, Drop runs as a **demo** that keeps everything in one browser.

## Set it up

1. **Make a Supabase project** at supabase.com, named `drop`. Keep it separate from FanCrd's project, because that one has other people's accounts.
2. **Create the storage.** Open SQL Editor, paste in all of `supabase/schema.sql`, and press Run.
3. **Make your one login.** Under Authentication, add a user with your email and a strong password, and mark it confirmed. Then, in the sign-in settings, turn **off** new user signups. Don't skip that: otherwise strangers could make accounts and use up your storage (they still couldn't see your items).
4. **Connect the page.** Copy the Project URL and the **publishable** key into `js/config.js`. The publishable key is meant to be public. Never put a secret or `service_role` key in this folder.
5. **Publish** to GitHub Pages.
6. **On the iPhone,** open the page in Safari, tap Share, then Add to Home Screen. Open it from the new icon and sign in there.
7. **On the computer,** open the page, sign in, and set it as the browser's homepage or pin the tab.

## iPhone shortcuts (Share menu and widget)

Two Apple Shortcuts send to Drop without opening it. They talk to a small receiver, `supabase/functions/send`, which checks a private key (`DROP_KEY`). That key can only add items. It can't read, change or delete anything.

### On the computer

1. In the Supabase SQL Editor, run `supabase/shortcut.sql`.
2. Make a key by running this in PowerShell. It goes straight to the clipboard:
   `$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | ForEach-Object { $_.ToString('x2') }) | Set-Clipboard`
3. In Edge Functions, open Secrets. Add `DROP_KEY`, paste the key as its value, and save.
4. Paste the same key into Drop as a note, so the phone can copy it. Delete that note once both shortcuts work.
5. In Edge Functions, choose Deploy a new function, then Via Editor. Name it exactly `send`, replace the sample code with all of `supabase/functions/send/index.ts`, and deploy.
6. In that function's settings, turn **off** Verify JWT. The function checks its own key.

The address is `https://YOUR_PROJECT_ID.supabase.co/functions/v1/send`.

### Shortcut 1: Note to Drop

1. **Ask for Input**: type Text, prompt "Note".
2. **Get Contents of URL**: the address above. Open its options and set:
   - Method: POST
   - Headers: `x-drop-key` = the key
   - Request Body: Form, with one **Text** field: `text` = Provided Input
3. **Show Notification**: Contents of URL.

### Shortcut 2: Send to Drop

1. In the shortcut's details, turn on **Show in Share Sheet**. Accept images, media, files, URLs, text and Safari web pages. For "If there's no input", choose **Ask For Photos**.
2. **Repeat with Each** item in Shortcut Input. Inside it, put **Get Contents of URL**, set up as above but with two Form fields:
   - **Text** field: `text` = Repeat Item
   - **File** field: `file` = Repeat Item
3. After End Repeat, **Show Notification**: Repeat Results.

For the widget, add the Shortcuts widget to the home screen and choose either shortcut.

Don't share these shortcuts with anyone, because the key is inside them. To cancel a key, change `DROP_KEY` in Supabase.

## Good to know

- Unpinned items are deleted after 30 days (`KEEP_DAYS` in `js/config.js`). The cleanup runs when Drop is open, not on a server.
- Files can be up to 50 MB, which mostly matters for videos.
- Supabase's free plan allows 2 active projects and pauses one after a week without activity ([pricing](https://supabase.com/pricing)). A paused project has to be restarted from the Supabase dashboard.
- Sending a photo makes a small preview copy, so opening the page doesn't download every full-size photo.
- iPhone HEIC photos are converted to JPG when the browser can read them. Otherwise the original is sent. Photos sent by shortcut get their preview the next time Drop is open.
- This page shares the `zachzc3.github.io` address with the other sites, so code on any of them could read its saved sign-in. Don't add untrusted scripts to those sites.

## Files

| File | What it does |
|---|---|
| `js/app.js` | The page: sending, the list, copy, download, delete |
| `js/backend-supabase.js` | Real storage and sign-in |
| `js/backend-demo.js` | Demo storage in the browser |
| `js/files.js` | Previews, image conversion, the zip download |
| `supabase/schema.sql` | Table, private storage and access rules |
| `supabase/functions/send/index.ts` | Receiver for the iPhone shortcuts |
| `supabase/shortcut.sql` | Lets that receiver add items, and nothing else, in the table |

Preview: `python -m http.server 8181` in this folder.

Uses [supabase-js](https://github.com/supabase/supabase-js) 2.58.0, loaded from jsDelivr with an integrity check. If you change the version, update the hash in `js/backend-supabase.js`.
