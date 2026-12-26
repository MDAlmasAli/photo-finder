# Private photo server (free, Google Apps Script)

With this server the Drive folder can be private. Guests send only a face code from their selfie,
and get back only the photos they are in. Photo links run out after 24 hours.

1. Open https://script.google.com with the Google account that owns the photo folder, click **New project**.
2. Paste `Code.gs` into the editor. In Project Settings tick "Show appsscript.json" and paste `appsscript.json`.
3. **Deploy → New deployment → Web app**. Execute as: **Me**. Who has access: **Anyone**. Deploy and allow access.
4. Copy the web app URL (ends in `/exec`) into `PHOTO_SERVER` in `config.js`.
5. In Drive, set the photo folder's sharing to **Restricted**.

Limits on a free Google account: about 30 guests searching at the same moment, and 20,000 preview
fetches a day (previews are cached for 6 hours). Admin scanning signs in with Google, so it still works.
