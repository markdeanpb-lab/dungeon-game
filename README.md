# EWR Mobile

A mobile remake of **Extreme Warfare Revenge 4.2**, the wrestling-promotion booking sim by Adam Ryland,
built to play on Android phones (made for a Samsung Galaxy S23). It uses the original game's 2004 data
files: 1,347 wrestlers, 19 promotions, 66 titles, tag teams, TV shows and PPV calendars.

## Install on your phone

1. On the phone, open this repo on GitHub and download **`dist/EWR-Mobile.apk`** (tap the file, then the download button).
2. Open the downloaded file. Android will ask you to allow installs from your browser / My Files:
   **Settings → Apps → Special access → Install unknown apps → (your browser or My Files) → Allow**.
3. Tap **Install**, then open **EWR Mobile**.

The game runs fully offline, and your career saves automatically on the phone.
Updated APKs install over the old one and keep your save.

## How to play

You're the head booker. Pick a promotion, from global WWE to tiny backyard feds. Then each week:

- **Book**: fill each show's card with matches (singles, tag, triple threat, ladders, cages, Hell in a Cell…),
  interviews and angles. Pick winners and finishes, put titles on the line, start and end feuds.
  **Auto-book** gives you a starting card to tweak.
- **Watch** the show play out segment by segment, with in-ring, crowd and overall ratings, then see the
  attendance, PPV buys, TV ratings and profit.
- **Manage**: sign free agents (written or per-show contracts), renew deals, form tag teams, create titles,
  push or demote workers, and keep morale and condition up.
- Good shows raise your public image; reach 100% and you grow a size. Three months in debt and you're fired.

The rest of the world runs itself: other promotions book shows, sign and poach talent, grow, shrink and go bust.

## Project layout

| Path | What |
| --- | --- |
| `www/` | The game: plain HTML/CSS/JS, no build step. Open `www/index.html` in any browser to play. |
| `www/js/engine.js` | Simulation: ratings, finances, contracts, AI promotions, time. |
| `www/js/ui.js` | Touch UI. |
| `www/js/data.js` | Generated from the original data by `tools/convert_ewr.py`. |
| `original/DATA/` | The original EWR 4.2 `.dat` files. |
| `tools/convert_ewr.py` | Decodes the VB6 fixed-record `.dat` files into `data.js`. |
| `tools/sim_test.js` | Headless multi-year balance test: `node tools/sim_test.js 3 RoH`. |
| `android/` | Native WebView wrapper. `cd android && ./gradlew assembleRelease`. |
| `dist/EWR-Mobile.apk` | Prebuilt, signed APK. |

GitHub Actions also builds the APK on every push (see the *Actions* tab → latest run → artifact).

## Credits

Extreme Warfare Revenge © Adam Ryland (freeware). This is an unofficial fan remake for personal use;
the title artwork and data files come from the original game.

## Also in this repo: Kerb Your Enthusiasm

`parking/` holds a separate game: musical chairs with parking spaces, set on the narrow streets around Bernard Street in St Albans and hosted by the DJ of Kerbside FM. It runs in a phone browser; see [`parking/README.md`](parking/README.md).
