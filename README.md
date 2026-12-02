# Kapp — kappapp.com

Fast, dark-mode tournament bracket & scrimmage tracker for streamers, Discord communities, and competitive players.

**No signup required.** Open the site, type 4 or 8 team names, click a team to advance them.

## Live site

https://kappapp.com — served from this repo via GitHub Pages (see `CNAME`).

## Features (MVP)

- **4-team or 8-team single-elimination brackets** — Quarters → Semis → Final
- **Click to advance** — click any team card to move them to the next round; the Champion box appears when the final ends
- **LIVE MATCH badge** — toggle LIVE on the active matchup (only one at a time, so it's clear on stream)
- **Discord User ID (optional)** — add a 17–19 digit ID per team to link the captain (`discord.com/users/<id>`). No Discord API key needed.
- **OBS Overlay Mode** — hides all controls and makes the background transparent for streaming. Add as a browser source in OBS.
- **Kapp Pro preview modal** — coming-soon feature list + notify-me email
- **Feedback modal** — Report Bug / Request Feature opens an email to the Kapp Team, pre-tagged `[Kapp - Bug]` / `[Kapp - Feature]`
- **Powered by Kapp • kappapp.com** footer watermark
- **Autosave** — the bracket persists in `localStorage` in the browser

## File structure

```
.
├── CNAME          # kappapp.com — custom domain for GitHub Pages
├── index.html     # Markup: navbar, setup, bracket, modals, footer
├── style.css      # Dark-mode esports UI (#0b0e14 / #141923)
├── app.js         # Bracket logic, LIVE toggle, OBS mode, modals, persistence
└── README.md
```

No build step, no dependencies. Just static files.

## Run locally

```bash
# any static server works, e.g.:
python3 -m http.server 8000
# then open http://localhost:8000
```

Or open `index.html` directly in a browser.

## Deploy

GitHub Pages, from the `main` branch, root folder. The `CNAME` file in the repo root tells Pages to serve `kappapp.com`. Point the domain's DNS at GitHub Pages (A records / CNAME per GitHub's docs) and enable **Enforce HTTPS** in repo Settings → Pages once the certificate is issued.

## Support / triage

Feedback goes to kincaide020@gmail.com. Gmail labels used for triage:

- `Kapp - Bug`
- `Kapp - Feature`
- `Kapp - Pro`
- `Kapp - General`

Replies are drafted from the Kapp Team, and confirmed bugs get a fix proposed directly in this repo.

## Roadmap

- [ ] Double elimination & round robin (Kapp Pro)
- [ ] Discord bot: auto-post results, ping next match
- [ ] Custom OBS themes, logo & sponsor slots (Kapp Pro)
- [ ] Player stats & MVP tracking
- [ ] Shareable bracket links
