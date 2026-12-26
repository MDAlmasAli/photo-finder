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

  INDEX_FILE_NAME: 'faces-index.json',
  DRIVE_API: 'https://www.googleapis.com/drive/v3',
  MODELS_URL: './models',
};
