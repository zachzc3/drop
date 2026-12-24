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

## Good to know

- Unpinned items are deleted after 30 days (`KEEP_DAYS` in `js/config.js`). The cleanup runs when Drop is open, not on a server.
- Files can be up to 50 MB, which mostly matters for videos.
- Supabase's free plan allows 2 active projects and pauses one after a week without activity ([pricing](https://supabase.com/pricing)). A paused project has to be restarted from the Supabase dashboard.
- Sending a photo makes a small preview copy, so opening the page doesn't download every full-size photo.
- iPhone HEIC photos are converted to JPG when the browser can read them. Otherwise the original is sent.
- This page shares the `zachzc3.github.io` address with the other sites, so code on any of them could read its saved sign-in. Don't add untrusted scripts to those sites.

## Files

| File | What it does |
|---|---|
| `js/app.js` | The page: sending, the list, copy, download, delete |
| `js/backend-supabase.js` | Real storage and sign-in |
| `js/backend-demo.js` | Demo storage in the browser |
| `js/files.js` | Previews, image conversion, the zip download |
| `supabase/schema.sql` | Table, private storage and access rules |

Preview: `python -m http.server 8181` in this folder.

Uses [supabase-js](https://github.com/supabase/supabase-js) 2.58.0, loaded from jsDelivr with an integrity check. If you change the version, update the hash in `js/backend-supabase.js`.
