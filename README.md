# Wedding Photo Finder

Guests scan a QR code, take a selfie, and see only the photos they are in, single and group. Photos stay in your Google Drive. Everything is free: Google Drive, a Google API key, and free static hosting.

- **index.html** – the guest page (what the QR code opens)
- **admin.html** – your page: scan faces, make the face list, make the QR card
- **config.js** – your API key and a few settings

## সংক্ষেপে (Bangla quick guide)

1. Google Cloud থেকে ফ্রি API key নিয়ে `config.js`-এ বসাও (Step 1)।
2. ছবিগুলো Drive ফোল্ডারে আপলোড করে "Anyone with the link" দিয়ে শেয়ার করো (Step 2)।
3. পুরো ফোল্ডারটা GitHub Pages বা Vercel-এ ফ্রি হোস্ট করো (Step 3)।
4. ল্যাপটপে Chrome দিয়ে `admin.html` খুলে ফেস স্ক্যান করো, `faces-index.json` ডাউনলোড করে একই Drive ফোল্ডারে আপলোড করো (Step 4)।
5. QR কার্ড ডাউনলোড করে প্রিন্ট বা শেয়ার করো (Step 5)। গেস্ট স্ক্যান করে সেলফি দিলেই শুধু তার ছবি দেখবে। সেলফি ফোনের বাইরে যায় না।

## How it works

1. You upload the event photos to a Drive folder and share it as "Anyone with the link".
2. On `admin.html` you scan the faces once. It makes one small file, `faces-index.json` (about 1 KB per photo), which you upload into the same folder.
3. A guest opens the link, takes a selfie, and the phone compares that one face with the face list. Matching runs on the guest's phone. The selfie is never uploaded or saved anywhere.
4. Matching photos load from your Drive, and the guest can view, download one, or download all as a zip.

Face matching uses [face-api.js](https://github.com/vladmandic/face-api) (MIT licence), included in `vendor/` and `models/`, so the app does not depend on any outside AI service.

---

## Step 1: Get a free Google API key (one time, about 10 minutes)

1. Open <https://console.cloud.google.com/> and sign in with the Google account that owns the photos.
2. Top bar → project picker → **New project**. Name it `photo-finder` → **Create**, then select it.
3. Left menu → **APIs & Services → Library**. Search **Google Drive API** → open it → **Enable**.
4. **APIs & Services → Credentials → Create credentials → API key**. Copy the key.
5. Click the key's name to edit it:
   - **API restrictions → Restrict key →** tick only **Google Drive API**.
   - **Application restrictions → Websites**, add your site address once you know it (step 3), for example `https://yourname.github.io/*`. While testing on your laptop also add `http://localhost:8000/*`.
   - **Save.**
6. Open `config.js` and paste the key in `API_KEY`. Put your studio name in `STUDIO_NAME` if you want it on the page and the QR card.

No billing account or card is needed. The Drive API is free and the daily limit is far above what a wedding needs.

> The key is visible to anyone who opens the site. That is normal for this kind of key. The restrictions above make sure it only works for the Drive API and only from your website.

## Step 2: Put the photos in Drive

1. In Google Drive, make a folder for the event, for example `Rafi-Nusrat-2027`. Subfolders (Holud, Wedding, Reception) are fine, up to 3 levels deep.
2. Upload the photos (JPG or PNG). Export from Lightroom at around 2000–3000 px on the long side: guests get good photos and downloads are faster on mobile data.
3. Right-click the folder → **Share → General access → Anyone with the link → Viewer**.
4. Copy the folder link.

## Step 3: Host the app for free

Pick one. Both give you an https address, which phones need for the camera.

**GitHub Pages**
1. Create a free account at github.com, then **New repository**, name it `photo-finder`, public.
2. **Add file → Upload files**, drag in everything from this folder (keep the folders), **Commit**.
3. **Settings → Pages → Branch: main, / (root) → Save**. After a minute the site is at `https://YOURNAME.github.io/photo-finder/`.

**Vercel**
1. Sign up at vercel.com with GitHub.
2. **Add New → Project →** import the `photo-finder` repository → **Deploy** (no build settings needed).

Then add the site address to the API key's website list (Step 1.5).

**Test on your laptop first (optional):** in this folder run `python -m http.server 8000` and open <http://localhost:8000/admin.html>. Opening the HTML file directly by double-click will not work.

## Step 4: Scan the faces

Use Chrome on a laptop or desktop for this.

1. Open `https://your-site/admin.html`.
2. **1 Drive folder:** paste the folder link → **Check folder**. It should say how many photos it found.
3. **2 Scan faces:**
   - **Photos on this computer** is fastest. Pick the same folder you uploaded to Drive, so file names match.
   - **Photos in the Drive folder** works without a local copy but downloads every photo.
   - **Group photo mode** (on by default) also scans parts of each photo, so small faces at the back of a big group are found. It is about 3× slower; turn it off if you have very few group photos.
   - Press **Start scanning**. Keep the tab open and the laptop plugged in. The page shows the time left.
4. **3 Save the face list:** press **Download faces-index.json**, then upload that file into the top level of the same Drive folder. If an older one is there, delete it first.

**Added more photos later?** Upload them to Drive, open admin.html, **Check folder** (it loads the old face list automatically), scan again: only the new photos are scanned. Upload the new `faces-index.json` and delete the old one.

## Step 5: Make the QR code

1. In **4 Guest link and QR code**, type the event title, for example `Rafi & Nusrat's Wedding`.
2. Press **Download QR card (PNG)**. Print it for the tables, or send it in the WhatsApp or Facebook group with the guest link.
3. Press **Open guest page** and try it with your own selfie before you share it.

One deployed site works for every event: each QR code carries its own folder, as `index.html?f=FOLDER_ID&t=Title`.

---

## Using it at a wedding

- Upload and scan the same night or next day, then send the link. Guests are most excited right after the event.
- Tell guests: "Scan, tap **Take a selfie**, face the camera in good light, no sunglasses."
- If someone gets too few photos, they can tap **Loose**. If they see other people, **Strict**.
- A guest who finds nothing can try another selfie, or a clear photo of themselves from their gallery.
- Kids and people with their face turned away or covered may be missed. That is a limit of face matching. Share the full folder with the families if they want everything.

## Good to know

- **Privacy:** the folder is "anyone with the link", so someone who gets the folder ID could open the whole folder in Drive. This app makes finding photos easy; it does not lock the other photos away. The face list holds face numbers (no pictures) of everyone in the photos and sits in the same shared folder. Delete the folder or turn off link sharing when the event is done.
- **Accuracy:** works best on clear, front-facing faces. Very small faces, strong side profiles, heavy makeup changes and sunglasses lower the match rate. `MATCH_THRESHOLD` in `config.js` sets the default (lower = stricter).
- **Data use for guests:** the guest page downloads about 13 MB of face models once, plus small previews of their photos.
- **Big folders:** built for a few thousand photos per event. The face list for 2,000 photos is roughly 2–5 MB.

## Troubleshooting

| Message | Fix |
|---|---|
| API key is missing | Paste the key in `config.js` and upload it again. |
| Google Drive API is not enabled | Step 1.3. |
| This website is not allowed to use the API key | Add your exact site address in the key's website list (Step 1.5). Wait 5 minutes. |
| Folder or file not found | Share the folder as "Anyone with the link · Viewer" (Step 2.3), and check the link. |
| The photos are not ready for searching yet | Upload `faces-index.json` into the top level of the folder. |
| "N newer photos are not searchable yet" | Scan again and upload the new face list. |
| Scanning is very slow | Use Chrome on a laptop with **Photos on this computer**, and close other heavy tabs. |

## Files

```
index.html  admin.html  config.js
css/style.css
js/guest.js  js/admin.js  js/faces.js  js/drive.js  js/ui.js
vendor/face-api.esm.js  vendor/jszip.min.js  vendor/qrcode.mjs
models/  (tiny face detector, SSD MobileNet v1, 68-point landmarks, face recognition)
```
