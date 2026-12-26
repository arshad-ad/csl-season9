# Chekriyanmoochi Super League (CSL) Season 9 — Scoreboard

A simple, mobile-first, read-only live scoreboard powered by a private Google Sheet, a Google Apps Script JSON endpoint, and static HTML/CSS/JS.

## Files

- `Code.gs` — Google Apps Script backend (reads **only** the `Fixtures & Results` tab)
- `index.html` — Single-page scoreboard markup
- `style.css` — Deep emerald, dark teal, white, and neon-lime mobile-first styles
- `app.js` — Fetching, filtering (`All`, `Group A`, `Group B`), winner/draw logic, and flicker-free 30s auto-refresh

## Expected Google Sheet Structure

- Sheet ID: `1FIuwDeusU_EQGqdm82WpnwBA2uoaNOHBv-1Z6xqAcQ0`
- Tab name: `Fixtures & Results`
- `B3`: Match date (optional)
- `D3`: Ground name (optional)
- Row `4`: Headers
- Rows `5–24`: Up to 20 matches across columns `A–H`:
  `Match | Group / Round | Team 1 | Goals 1 | Goals 2 | Team 2 | Winner | Status`
- Status values: `"Pending"` or `"Completed"`
- Empty goal cells return `null` (never `0`). Real `0` scores stay `0`.

> **Privacy:** Keep the Google Sheet **private** (Restricted). `Code.gs` only reads `B3`, `D3`, and `A5:H24` from `"Fixtures & Results"` and never accesses or returns any other tab.

---

## Step 1: Deploy the Google Apps Script Backend

1. Open your Google Sheet in a browser.
2. Go to **Extensions → Apps Script** (or open [script.google.com](https://script.google.com) and create a new project).
3. Delete any starter code in `Code.gs`, then paste the full contents of [`Code.gs`](./Code.gs).
4. Click **Save** (`Ctrl+S`).
5. *(Recommended)* Select `testReadFixtures` from the function dropdown at the top and click **Run**:
   - Grant spreadsheet access when prompted (click **Review permissions → Choose your account → Advanced → Go to ... (unsafe) → Allow**).
   - Check the Execution log to confirm only `{ date, ground, matches }` from `Fixtures & Results` is printed.
6. Click **Deploy → New deployment**.
7. Click the gear icon next to **Select type** and choose **Web app**.
8. Set:
   - **Description**: `CSL Season 9 Scoreboard API`
   - **Execute as**: `Me`
   - **Who has access**: `Anyone`
9. Click **Deploy** and copy the **Web app URL** (it ends in `/exec`).

> **Note:** If you ever edit `Code.gs` later, go to **Deploy → Manage deployments → Edit → Version: New version → Deploy** so the same `/exec` URL picks up your changes.

---

## Step 2: Connect the Frontend

1. Open [`app.js`](./app.js).
2. Replace `'YOUR_APPS_SCRIPT_WEB_APP_URL'` on line 5 with the `/exec` URL you copied:
   ```js
   const API_URL = 'https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec';
   ```
3. Save the file.

You can preview locally right away by opening `index.html` in a browser (or serving `d:\CSL` with any static server).

---

## Step 3: Free Hosting Options

No build step is needed — just upload `index.html`, `style.css`, and `app.js` (do **not** upload `Code.gs` or need it on the host, though it contains no secrets).

### Option A: GitHub Pages (Free, fast, reliable)
1. Create a public GitHub repository (e.g., `csl-season-9`).
2. Upload `index.html`, `style.css`, and `app.js` to the root of the repo.
3. Go to **Settings → Pages**.
4. Under **Build and deployment**, set **Source** to **Deploy from a branch**, pick `main` and `/ (root)`, and click **Save**.
5. Your scoreboard will be live in ~1 minute at `https://<your-username>.github.io/csl-season-9/`.

### Option B: Netlify Drop (No Git required)
1. Go to [app.netlify.com/drop](https://app.netlify.com/drop).
2. Drag and drop the folder containing `index.html`, `style.css`, and `app.js`.
3. Share the generated HTTPS URL (you can rename the subdomain in **Site configuration**).

### Option C: Cloudflare Pages
1. Go to Cloudflare Dashboard → **Workers & Pages → Create → Pages → Upload assets**.
2. Upload `index.html`, `style.css`, and `app.js`, then deploy.

---

## Match-Day Notes

- Scores entered in the sheet appear automatically within ~30 seconds (a short 10-second cache in `Code.gs` protects Google Apps Script quotas if many spectators open the page at once).
- You can set `CACHE_SECONDS = 0` in `Code.gs` if you want instant updates with no cache.
- If a player's mobile signal drops during a refresh, the last loaded scores stay on screen with a small warning banner until the next successful update.

