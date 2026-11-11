# Ecom

## Pocket Ads Manager (`docs/`)

A phone app for your Meta ad accounts: spend, purchases, ROAS, daily spend chart,
campaigns → ad sets → ads, and on/off switches. It's an installable web app (PWA):
add it to your home screen and it opens full screen with its own icon, no app store needed.

It calls Meta's Marketing API directly with an access key you paste in once.
The key is stored only on your phone and only sent to `graph.facebook.com`.
There are no servers or secrets in this repo.

### 1. Host it (pick one)

**Vercel (keeps this repo private)**
1. Go to vercel.com and tap **Continue with GitHub**.
2. **Add New → Project**, import `Ecom` (allow access to the repo if asked).
3. Set **Root Directory** to `docs`, leave everything else as is, tap **Deploy**.
4. You get a link like `https://ecom-xxxx.vercel.app`.

**GitHub Pages (repo must be public; free Pages doesn't work on private repos)**
1. Repo **Settings → General → Change visibility → Public**.
2. **Settings → Pages → Deploy from a branch**, branch `claude/mobile-ads-manager-dashboard-01qqpu`, folder `/docs`, **Save**.
3. Link: `https://renzoriccetti8-hue.github.io/Ecom/`

### 2. Install on your phone
- **iPhone:** open the link in Safari → Share → **Add to Home Screen**.
- **Android:** open in Chrome → tap **Install** (or menu ⋮ → Install app).

### 3. Connect
The app walks you through getting a Meta access key (about 5 minutes, once).
A 60-day key needs renewing every 2 months; the app warns a week ahead.
A Business Manager system-user key can be set to never expire.

## Claude version (`ads-manager/`)
The same dashboard as a claude.ai page that uses your Claude Meta Ads connection
instead of an access key: https://claude.ai/artifact/MgqvTHu1w3YqBhppwERVVk
