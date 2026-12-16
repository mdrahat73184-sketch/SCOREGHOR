# ScoreGhor – Live Cricket & Tournament Hub

Mobile-first cricket tournament, live scoring, auction, and quick match PWA built with React, TypeScript, Vite, Tailwind CSS, and Firebase (Firestore + Google Sign-In).

## Features
1. **Public Home & Multi-Tournament Hub**:
   - Open public access to all running, upcoming, and completed tournaments plus standalone **Quick Matches**.
   - Real-time scoreboard, Run Rate / Required Run Rate, live win probability, recent deliveries (`N4`, `N0`, `W0`), downloadable PNG Match Summary Cards & Full Score Sheet Reports, Points Table with NRR, Orange/Purple Cap, MVP Leaderboard, and Stats Breakdown (Most Sixes, Highest Strike Rate, Most Economical Bowlers).
2. **RBAC Staff & Scorer Portal (`firestore.rules`)**:
   - Google Sign-In with tournament-scoped Admin, Scorer (single active scorer lock per match), and Team Manager roles.
3. **Teams, Players & Direct Squad Signing (Online & Offline)**:
   - Interactive image cropper compressing logos, team covers, and player photos under 100 KB into `/photos/{photoId}`.
   - Only **Player Name** and **Playing Role** are required when adding players; Session, Jersey #, Category, Batting/Bowling Style, Price, and Photo are optional and editable anytime.
   - Multi-tab Firestore offline persistence (`persistentLocalCache`) for resilient offline scoring and squad drafting.

## Publishing on GitHub Pages
1. Push this repository to GitHub (`main` or `master` branch).
2. In your GitHub repository, go to **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**.
3. The included `.github/workflows/deploy.yml` workflow automatically installs dependencies, builds `dist/`, and publishes to GitHub Pages.
4. For Google Sign-In to work on your published site, add `<your-username>.github.io` in **Firebase Console → Authentication → Settings → Authorized domains**.

## Local Development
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
