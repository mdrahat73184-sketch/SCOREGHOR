# CrownPitch – Premier Cricket League

Mobile-first cricket season management PWA built with React, TypeScript, Vite, Tailwind CSS, and Firebase (Firestore + Google Sign-In).

## Features
1. **Access & Enforced Roles (`firestore.rules`)**:
   - **Visitor Mode**: No login required; live broadcast scores, fixtures, scorecards, points table with NRR, leaderboards, teams, players, and live auction viewer. Zero emails or phone numbers exposed.
   - **Staff Mode**: Google Sign-In with immutable Super Admin (`mdrahat73184@gmail.com`), Admin, Moderator (live scoring only), and Team Manager (own team bidding & budget only), plus an immutable `activityLogs` audit trail.
2. **Teams, Players & Direct Squad Signing (Online & Offline)**:
   - Interactive square photo cropper compressing images under 100 KB into separate `/photos/{photoId}` Firestore documents.
   - Edit any team to directly **create & sign new players** (all roles, batting/bowling styles, category, base/signing price, photo, captaincy) OR assign free-pool players directly without running an online auction.
   - Full Firestore multi-tab offline persistence (`persistentLocalCache`) for resilient offline viewing and queued team/squad drafting.
3. **Live Auction with Clear Buyer Attribution**:
   - Category-wise auction queue, countdown timer, bid increments, budget & squad size checks inside Firestore transactions, celebratory `SOLD` banner clearly naming the winning team and price, plus a live team-by-team acquired squads board and completed sales feed.
4. **Fixtures, Live Scoring, Stats & Archive**:
   - Group round-robin auto generator, manual fixture editor, and Knockout generator (Semi-Finals, Qualifier/Eliminator, Final).
   - Single active scorer lock per match, Toss & Playing XI setup, one-thumb ball-by-ball pad, real-time Visitor Live Broadcast (`FOUR`/`SIX`/`WICKET` effects), shareable PNG result cards, NRR Points Table, Orange/Purple Cap, MVP leaderboard, and Season Archive.

## Local Development (VS Code)
1. Install dependencies:
   ```bash
   npm install
   ```
2. Ensure `firebase-applet-config.json` contains your Firebase web configuration and Firestore database ID.
3. Start the dev server on port 3000:
   ```bash
   npm run dev
   ```
4. Type-check, lint rules, and build:
   ```bash
   npm run lint
   npx eslint firestore.rules
   npm run build
   ```
