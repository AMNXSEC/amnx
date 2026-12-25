# AMNXSEC Portfolio — Handoff Guide

Everything you need to keep editing, previewing, publishing and extending this site.
Last verified: **2026-12-25** · commit `b9b81f4` · deploy **success** · live status confirmed.

- **Live site:** https://amnxsec.github.io/amnx/site/ (portfolio home) · https://amnxsec.github.io/amnx/ (intro)
- **Blog admin:** https://amnxsec.github.io/amnx/admin/ (Sveltia CMS — sign in with GitHub)
- **Repo:** `AMNXSEC/amnx`, branch `main`, remote `git@github.com:AMNXSEC/amnx.git` (SSH)
- **Actions:** https://github.com/AMNXSEC/amnx/actions
- **Project folder (Windows):** `C:\Users\Asus\Documents\amnx` · (WSL) `/mnt/c/Users/Asus/Documents/amnx`

---

## 1. Daily workflow (edit → preview → publish)

```sh
cd "/mnt/c/Users/Asus/Documents/amnx"

# 1. preview locally (no-cache server)
python3 serve.py            # → http://localhost:8767/  and  http://localhost:8767/site/

# 2. publish to GitHub (pull → rebuild data → commit → push → Pages deploys in ~1 min)
./publish.sh "what changed"
#   Windows Explorer: double-click publish.bat
#   PowerShell: .\publish.ps1 "what changed"
```

`publish.sh` does: stash uncommitted/untracked → `git pull --rebase origin main` → stash pop → `node scripts/build-data.mjs` → `git add -A` → commit (auto-message if none) → `git push origin main`.
Options: `./publish.sh --skip-build "msg"` (skip data rebuild).

Afterwards: wait ~1 min → hard refresh (`Ctrl+Shift+R`) the live page. GitHub Pages caches JSON for up to ~10 min — use a private window to check instantly.

> `proposal/` and `SITE-GUIDE.md` are local-only and gitignored — `git add -A` will not publish them.

---

## 2. Architecture (100% static, zero backend)

```
You (CMS / files) ──commit──► GitHub repo (AMNXSEC/amnx, main)
                                  │
                       GitHub Actions (.github/workflows/pages.yml)
                       checkout → node scripts/build-data.mjs → upload artifact → deploy-pages
                                  │
                                  ▼
                         GitHub Pages CDN
             /  intro canvas      /site/  portfolio SPA      /admin/  Sveltia CMS      /rss.xml etc.
```

- **No server / database / framework / bundler.** Pure HTML + CSS + ES modules + Canvas 2D + SVG.
- Two public surfaces:
  - `/` — canvas "code wall" intro (`glimpse.js`, `wall.json`), "enter" → `/site/`.
  - `/site/` — **normal mode** (home + standalone pages via hash routes) and **terminal mode** (wheel/zsh experience, lazy-loaded only when opened).
- **Normal-mode pages:** `#overview` (home) · `#about/` · `#arsenal/` · `#work/` · `#blog/` · `#content/` · `#courses/` · `#contact/` — in that navbar order.
  - Blog reader: `#read/<slug>` (shareable, reloadable).
  - Terminal mode: `#about`, `#work`, `#blog`, `#content`, `#courses`, `#arsenal`, `#themes`, project slugs.
- **Data flow:** `portfolio.config.json` + markdown posts/courses + `youtube.json` + `site/stack.json` → `node scripts/build-data.mjs` → `site/content.json`, `themes.json`, `wall.json`, theme thumbnails, blog/course covers, `rss.xml`, `sitemap.xml`, `robots.txt`.
- **15 themes** (CSS variables + `localStorage` key `amnx.scheme`), shared by intro, normal mode and terminal mode. Default **Crimson** (black + muted crimson).
- **CMS:** Sveltia (`/admin/`) authenticates with GitHub through your Cloudflare Worker `sveltia-cms-auth.cyber-rocky777.workers.dev` (GitHub App installed on `AMNXSEC/amnx` only). Worker secrets: `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` (Secret), `ALLOWED_DOMAINS=amnxsec.github.io`.

---

## 3. Where to change what

| I want to change… | Edit this | How it deploys |
|---|---|---|
| Name, handle, bio, roles, focus chips, tagline, links, work, projects, research areas, project note, arsenal frameworks, YouTube channel/channelId, GoatCounter analytics, blog publish target | `portfolio.config.json` | run `publish.sh` (runs build) |
| Blog posts | **CMS `/admin/` → Posts** (or `blog/posts/<slug>.md`) | CMS commits → CI builds & deploys; locally run `publish.sh` |
| Courses | **CMS `/admin/` → Courses** (or `courses/<slug>.md`) | same as posts; cover auto-generates if none |
| YouTube videos + channel stats (subscribers / lifetime views / videos / avatar) | automatic: `node scripts/sync-youtube.mjs` (daily workflow) | workflow commits `youtube.json`, `content.json`, `site/assets/youtube-avatar.jpg` |
| Languages / tools / tool groups in Arsenal | `site/stack.json` (`languages`, `tools`, `toolGroups`) | run `publish.sh` (not regenerated in offline build) |
| Colour themes | `scripts/build-data.mjs` → `THEME_DEFS` list | `node scripts/build-data.mjs`, then publish |
| Navbar order / labels / header | `site/index.html` (`.ovnav`) + footer order in `site/editor.js` → `siteFooter()` | publish |
| Home sections / layout / teaser cards | `site/editor.js` → `buildOverview()` | publish |
| Standalone pages (About, Work, Blog, Content, Courses, Arsenal, Contact) | `site/editor.js` → `renderPage()` | publish |
| Blog index, reader, TOC, saves, related | `site/blog.js` · markdown renderer `site/markdown.js` | publish |
| 3D artifacts (globe, CRT, tesseract, skull) | `site/artifacts.js` | publish |
| Terminal mode (wheel, worm, zsh panes, themes) | `site/terminal.js`, `wheel.js`, `worm.js`, `watch.js`, `archive.js`, `xray.js`, `lightbox.js` (lazy-loaded) | publish |
| Styles / animations | `site/editor.css`, `intros/shared/frame.css`, `glimpse.css` | publish |
| SEO: titles/OG/Twitter/JSON-LD/canonical | `<head>` of `index.html` and `site/index.html` (identity bits synced by `build-data.mjs`) | publish |
| RSS / sitemap / robots | **generated** by `scripts/build-data.mjs` (edit generator there) | publish |
| 404 page | `404.html` | publish |
| Share image / profile photo | `site/assets/og.png` · `site/assets/avatar.jpg` (portrait from x.com/amnxsec) | publish |
| CMS fields / login config | `admin/config.yml` | publish |
| Profile/resume snapshot data | `hackerone-snapshot.json`, `site/stack.json` (static snapshots) | publish |

### Blog post fields (CMS or markdown frontmatter)

`title`, `date`, `kind` (Write-up · Methodology · Vulnerability Note · Bug Bounty Report · Achievement · Research), `tags[]`, `tools[]` (optional), `tldr[]` (optional bullets), `severity` (Info/Low/Medium/High/Critical, optional), `excerpt`, `cover` (optional — empty = auto-generated `site/assets/blog-covers/<slug>.svg`), `updated`; markdown **body** below.

Publish a post: `/admin/` → **Posts → New** → fill fields → **Publish**. CI rebuilds `site/content.json` + RSS/sitemap and redeploys in ~1 min. Post gets URL `/site/#read/<slug>`.

### Course fields

`title`, `platform`, `url` (empty = "Coming soon"), `price` (Free/Paid), `level`, `status` (available/coming-soon), `order`, `description`, `cover` (optional — auto cover `site/assets/courses/<slug>.svg`), `body`.

### YouTube sync

- Channel ID stored in `portfolio.config.json` → `content.channelId` (`UCt7807VLgG2ytLDOafp_9fw`); channel URL in `content.channel`.
- Run manually: `node scripts/sync-youtube.mjs && node scripts/build-data.mjs` (then publish). It reads the RSS feed for videos and scrapes the public channel/about page for name, handle, tagline, subscribers, lifetime views, videos count, joined, and downloads the avatar.
- Workflow `.github/workflows/sync-youtube.yml`: daily 04:23 UTC + manual run from the Actions tab; commits only if something changed.
- Deleted a video? Re-run sync (or wait for the daily job) and rebuild — the deleted entry drops out.
- UI: full channel card on **Content** page + compact strip on home **Content** section, with **Subscribe on YouTube** (`?sub_confirmation=1`).

### Themes

- Add/adjust a theme in `scripts/build-data.mjs` → `THEME_DEFS` using `T(name, description, light, bg, fg, accent, keyword, string, number, function, type, comment)`.
- Keep `comment`/dim text ≥ 5:1 contrast on `bg` (existing themes all meet this; `--dim` comes from the comment color).
- Run `node scripts/build-data.mjs` → new palette, thumbnail SVG (`site/assets/themes/`), switcher menu entry, wall.json.
- Navbar theme switcher: terminal-style `: theme ▾` button → dropdown with 15 themes, descriptions, active tick, keyboard ↑↓/Enter/Esc, click-outside close, remembered per browser.
- Intro page `/` uses its own `:theme` command (also themes from `wall.json`).

### Analytics (optional)

Set in `portfolio.config.json`:
```json
"analytics": { "goatcounter": "yourcode" }
```
Then publish — the build injects the free GoatCounter script into both HTML shells. Leave empty to keep it off. (No other tracker runs.)

---

## 4. CMS notes (`/admin/`)

- Login: GitHub sign-in through the Cloudflare Worker. If login says repo not found: ensure the GitHub App is **installed on `AMNXSEC/amnx`** (only select repositories).
- If login fails after domain/config changes: check Worker secrets + `ALLOWED_DOMAINS=amnxsec.github.io`, redirect URI `<worker>/callback`, and `site_url` in `admin/config.yml`. Local sign-in needs `localhost` added to `ALLOWED_DOMAINS`.
- Collections: **Posts** (fields above), **Courses**.
- Cover uploads go through CMS media; leave cover empty to keep the auto-generated cover.
- Editing by file works too — CMS just commits markdown files under `blog/posts/` or `courses/`.

---

## 5. Deploy, push & troubleshooting

### Publish scripts
- WSL/Linux/macOS: `./publish.sh "message"` · Windows: `publish.bat` (double-click) or `.\publish.ps1 "message"`.
- Scripts handle: pull first (catches CMS/bot commits), build data, commit, push.

### Manual push
```sh
git add -A && git commit -m "message" && git push origin main
```
SSH remote is already configured; key lives at `~/.ssh/id_ed25519` (public key added to GitHub). If a new machine asks for credentials: add an SSH key to GitHub or use HTTPS + fine-grained token.

### GitHub Actions
- Workflow **Deploy GitHub Pages** (`pages.yml`): on push to `main` + manual. Runs `node scripts/build-data.mjs`, uploads the repo root as the Pages artifact, deploys. Has one automatic retry (`deploy-pages`) for GitHub's occasional flaky deploy step.
- **If a deploy fails:** Actions → *Deploy GitHub Pages* → **Run workflow** (branch `main`). Prefer a fresh run over "Re-run failed jobs" (re-running can create a duplicate `github-pages` artifact error).
- **Sync YouTube feed** (`sync-youtube.yml`): daily + manual; commits `youtube.json`, `site/content.json`, `site/assets/youtube-avatar.jpg`. Do a `git pull` (publish.sh does it) before editing locally after it runs.
- Page source must stay **GitHub Actions** (Repo Settings → Pages).

### Common fixes
| Symptom | Fix |
|---|---|
| Change not visible live | Check Actions succeeded; hard refresh `Ctrl+Shift+R`; Pages caches JSON ~10 min — test in private window. |
| Edited config/stack/themes but no change | Run `node scripts/build-data.mjs` (or `publish.sh`). |
| Deleted YouTube video still appears | `node scripts/sync-youtube.mjs && node scripts/build-data.mjs`, publish (or run workflow from Actions). |
| CMS content not live | CI rebuilds on CMS commit; verify Actions run for that commit succeeded. |
| Deploy step failed | Fresh **Run workflow** from Actions tab. |
| Local preview stale | `serve.py` sends `no-store`; restart it if needed (`pkill -f "serve.py 8767"` then `python3 serve.py`). |
| CMS image/cover broken path | Keep auto covers (leave cover field empty) or re-upload in CMS. |
| New blog cover not regenerating | Delete `site/assets/blog-covers/<slug>.svg` and rerun build-data. |

---

## 6. File map

| Path | What it is |
|---|---|
| `portfolio.config.json` | **Main config** — identity, about, roles, focus, research, links, work, projects, arsenal frameworks, content/YouTube, analytics, blog publish settings |
| `scripts/build-data.mjs` | Build pipeline: syncs identity, themes + thumbs, posts/courses/covers, YouTube merge, RSS/sitemap/robots, writes `site/content.json`, `themes.json`, `wall.json`, HTML meta/analytics |
| `scripts/sync-youtube.mjs` | YouTube RSS + channel stats + avatar → `youtube.json`, `site/assets/youtube-avatar.jpg` |
| `blog/posts/*.md` | Blog posts (markdown) |
| `blog/posts.json` | Legacy empty fallback |
| `courses/*.md` | Courses (markdown) |
| `site/stack.json` | Languages, tools (+ icons), tool groups |
| `site/content.json` | Generated data consumed by the site (do not hand-edit) |
| `youtube.json` | Generated channel info + synced videos |
| `index.html`, `glimpse.js`, `glimpse.css`, `wall.json`, `wall.txt` | Intro code-wall page (`/`) |
| `intros/shared/` | Shared intro CSS/JS + fonts |
| `site/index.html` | `/site/` shell (navbar, theme menu markup, editor shell) |
| `site/editor.js` | Main SPA: routing, overview/home, all pages, palette, theme menu, motion, YouTube card, video modal |
| `site/blog.js` | Blog index + full-screen reader (TOC, progress, saves, related, share/copy, keys) |
| `site/markdown.js` | Safe markdown renderer |
| `site/artifacts.js` | Canvas 3D artifacts (globe, skull, tesseract, CRT) |
| `site/terminal.js` + `wheel.js` `worm.js` `watch.js` `archive.js` `xray.js` `lightbox.js` `bar.js` `tip.js` | Terminal-mode engine (lazy-loaded) + small UI helpers |
| `site/editor.css` | All portfolio/terminal/reader styles + animations |
| `site/assets/` | Generated covers (`blog-covers/`, `courses/`), `themes/*.svg`, `avatar.jpg`, `og.png`, `youtube-avatar.jpg`, `blog/` diagrams |
| `admin/` | Sveltia CMS (`index.html`, `config.yml`) |
| `rss.xml`, `sitemap.xml`, `robots.txt`, `404.html` | SEO artifacts (first three generated by build; 404 static) |
| `src`-free scripts: `serve.py` | Local no-cache preview server (port 8767) |
| `publish.sh` / `publish.bat` / `publish.ps1` | One-command publish |
| `.github/workflows/pages.yml` | Build + deploy to GitHub Pages (with retry) |
| `.github/workflows/sync-youtube.yml` | Daily YouTube sync |
| `hackerone-snapshot.json`, `site/months.json` | Static GitHub/HackerOne stats used by dossier/heatmap |
| `AI_PROMPT.md`, `README.md`, `LICENSE` | Docs / license |
| `proposal/`, `SITE-GUIDE.md` | Local-only notes & design mockups (gitignored, not deployed) |

---

## 7. Current live snapshot (at handoff)

- **Pages:** home (hero, about split + stats, work projects, latest blog, YouTube strip + videos, courses, arsenal bento, contact, CRT CTA) + About / Arsenal / Work / Blog / Content / Courses / Contact + terminal mode + intro.
- **Content:** 2 posts (Write-up, Methodology) · 2 YouTube shorts (+ channel card 70+ subscribers, 717+ lifetime views, 2 videos, synced avatar) · 1 course (coming soon) · 2 projects (ROXY, Roxy-AI) · 1 role · 5 research areas · 5 roles · 6 framework domains (32 tags) · 3 languages (Python, Bash, JavaScript) · 21 tools in 4 groups.
- **Themes (15):** Crimson (default), Phosphor, Zero Day, Ghost, Amber CRT, Hex, Ransom, Cobalt, Synthwave, Toxic, Abyss, Indigo, Bloodmoon, Onyx, Dossier (light).
- **Interactions:** Ctrl/⌘+K command palette, `:theme` menu, saves (localStorage), blog search/filters/TOC/related/share, video filter + search + sort + lightbox modal (YouTube-nocookie), Arsenal tabs + click-to-copy tools, copy-link, scroll reveals/page transitions, reduced-motion respected.
- **SEO:** canonical, OG/Twitter cards + `og.png`, JSON-LD, RSS, sitemap, robots, 404, per-page titles/descriptions.
- **Performance:** terminal engine lazy-loaded; overview/pages load only `editor.js · bar · tip · blog · markdown · artifacts` + JSON; ~274 KB uncompressed first load.

### Quick verification commands
```sh
curl -s https://amnxsec.github.io/amnx/site/content.json | head -c 300
curl -s https://amnxsec.github.io/amnx/rss.xml | head -c 200
```
Live is current when Actions shows a green run for your latest commit and the site reflects it after a hard refresh.

---

## 8. Security / housekeeping notes

- No secrets in repo. CMS auth = GitHub App + Cloudflare Worker secrets (dashboard only). Never commit tokens; CMS browser tokens stay in that browser's storage.
- Workflows use the default `GITHUB_TOKEN` (contents: read for Pages deploy; write for YT sync commit).
- Do not edit generated files by hand: `site/content.json`, `themes.json`, `wall.json`, `rss.xml`, `sitemap.xml`, `robots.txt`, theme/course/blog cover SVGs (`site/assets/themes`, `courses`, `blog-covers`). Edit sources and run `node scripts/build-data.mjs`.
- Keep `publish.sh` / `publish.bat` / `publish.ps1` — they are the safest way to push (they pull first so CMS commits don't cause conflicts).

*Handoff complete — the project is live, synced and ready for future edits.*
