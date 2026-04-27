# Scrolling

Scrolling is a mobile-first vanilla PWA that feels like a short-form video feed, except every reel is a full-screen color card with a looping local sound.

## Run Locally

Use Node 18 or newer:

```bash
npm start
```

Then open `http://localhost:4173`. Use a local server instead of opening `index.html` directly so `fetch()`, the manifest, and the service worker behave like they will in production.

## Add Sounds

Put audio files in `assets/sounds/`. Supported formats are `.mp3`, `.wav`, `.m4a`, and `.ogg`.

Then regenerate the manifest:

```bash
npm run generate-sounds
```

The script scans `assets/sounds/` and writes `assets/sounds/sounds.json`. The app uses that file because static sites cannot list folder contents at runtime.

The included `sounds.json` contains placeholder filenames. The app still works visually if those files do not exist, and it logs a warning instead of crashing.

## Deploy To Vercel

1. Push this folder to a GitHub repository.
2. Import the repository in Vercel.
3. Use the default static-site settings. No build command is required.
4. Deploy.

If you add or remove sounds, run `npm run generate-sounds` before committing so `assets/sounds/sounds.json` is up to date.

## Add To iPhone Home Screen

1. Open the deployed site in Safari on iPhone.
2. Tap the Share button.
3. Tap `Add to Home Screen`.
4. Launch `Scrolling` from the new Home Screen icon.

The app includes `manifest.json`, Apple mobile web app meta tags, safe-area inset handling, and PNG icons for install behavior.

## iOS Audio Unlock

iOS Safari blocks automatic audio until the user interacts with the page. Scrolling shows a full-screen start screen first. The first tap resumes a small Web Audio context, then the feed starts. After that, sounds can autoplay as reels become active.

## If Sounds Are Not Playing

Check these first:

- Make sure the app is not muted with the right-side mute button.
- Confirm the filenames in `assets/sounds/sounds.json` match the actual files.
- Run `npm run generate-sounds` after adding files.
- Serve the app over `http://localhost` or HTTPS, not `file://`.
- On iPhone, tap the start screen before expecting audio.
- Open DevTools and look for `[Scrolling]` warnings about missing or unsupported files.

## Notes

- The feed keeps roughly 10 previous reels plus a small future buffer in the DOM.
- Old reels keep their assigned color, sound, like state, and fake like count while they remain in history.
- The service worker caches the app shell for offline use. Sound files are cached only after they are requested.
