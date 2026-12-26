// Edit these two lines before you host the app. See README.md.
export const CONFIG = {
  API_KEY: 'AIzaSyCz17QG7_EtJ-b8UjyZN9eAOiMUDzWQBmw',

  // Optional: a default Drive folder. Guest links can also carry ?f=FOLDER_ID.
  DEFAULT_FOLDER_ID: '',

  // Shown on the guest page when the link has no ?t= title.
  DEFAULT_TITLE: 'Find your LUCC event photos',

  // Shown in the footer and on the QR card as "Photos by ...".
  STUDIO_NAME: 'LUCC',

  // Lower = stricter. guests can switch to Strict (-0.05) or Loose (+0.06).
  MATCH_THRESHOLD: 0.5,

  // Optional: Google sign-in client ID so the admin page saves the face list to Drive by itself.
  OAUTH_CLIENT_ID: '412023163321-m9vk383o8752oia9qth25bflducg702j.apps.googleusercontent.com',

  // SHA-256 of each admin's Google email (lower case). Only these accounts can open admin.html.
  ADMIN_EMAIL_SHA256: ['c41aeaa00af033c823c646c70412aaeed2d4f32c2e9a81345eb3c0ed3ae77b64'],

  // Private photo server (Google Apps Script web app URL). When set, guests never touch Drive directly
  // and the Drive folder can stay private. See server/README.md.
  PHOTO_SERVER: 'https://script.google.com/macros/s/AKfycbwNMNuRoLyVDmaWYZuGxngBTIWRsM1hJ5UPBkdNThqIV-OEfDBDxx3BNUkgf9TTuqXVBA/exec',

  INDEX_FILE_NAME: 'faces-index.json',
  DRIVE_API: 'https://www.googleapis.com/drive/v3',
  MODELS_URL: './models',
};
