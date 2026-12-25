# AMAN — portfolio (AMNXSEC)

Personal site of AMAN — independent security researcher, AMNXSEC · India.

Application Security Research. Built Through Curiosity. Static site with a clean normal mode, an optional terminal mode, a blog, projects, courses and 9 color themes (default: black + muted crimson). No build step. Pure HTML, CSS, and ES modules.

Live: **https://amnxsec.github.io/amnx/**

## Sections

Home is a compact overview (hero + teasers); every navbar item opens its own full page: `#about/`, `#work/`, `#blog/`, `#content/`, `#courses/`, `#arsenal/`, `#contact/`. Terminal mode stays one click away.

- **intro** — code wall landing page with 9 themes (`:theme`).
- **about** — story, focus areas, research interests, roles, links and portrait (x.com/amnxsec).
- **hunt** — projects and workflow shots.
- **work/** — Roxy and Roxy-AI workflow notes.
- **arsenal/** — curated languages, tools, and skills.
- **content/** — YouTube shorts and videos.
- **blog/** — posts as markdown files in `blog/posts/`, with a read-only reader view. Writing happens in the Sveltia CMS admin panel at `/admin/` (see below).
- **courses/** — courses as markdown files in `courses/`. Add/edit them in `/admin/` → **Courses**; a cover is auto-generated when none is uploaded.
- **themes/** — theme picker.

## Profile

- Name: AMAN — AMNXSEC · India
- Role: Independent Security Researcher (Application Security · Bug Bounty · Security Engineering)
- Tagline: Application Security Research. Built Through Curiosity.
- Intro: I explore web and API security, investigate how applications handle trust and access, and build tools to make security testing more effective.
- Focus: Web Security · API Security · Access Control · Reconnaissance
- Research areas: Web Application Security · Authorization & Access Control · Authentication Security · Reconnaissance & Attack Surface Discovery · Security Automation
- Links: [HackerOne](https://hackerone.com/amnx) · [Bugcrowd](https://bugcrowd.com/amnx) · [GitHub](https://github.com/AMNXSEC) · [X](https://x.com/amnxsec)
- YouTube: https://www.youtube.com/@AMNXSEC

## Projects

- **ROXY — Reconnaissance Automation Framework** — a Python-based reconnaissance framework designed to automate asset discovery, DNS analysis, web probing, URL collection, JavaScript analysis and security scanning.
- **Roxy-AI** — an AI-assisted bug-bounty workflow: 61 security playbooks, three Roxy recon engines, a mission kernel that tracks each phase, and validation gates before report writing.

## Blog posts

- **IDOR in Practice: Finding and Proving Broken Object-Level Authorization** (2026-12-20)
- **Authentication Testing: Sessions, Tokens and MFA** (2026-12-22)

## Run locally

```sh
python3 serve.py
```

- Intro: http://localhost:8767/
- Terminal: http://localhost:8767/site/
- Blog: http://localhost:8767/site/#blog

## Edit the site

All personal data lives in `portfolio.config.json`: identity, about, links, work, projects, arsenal, content, and blog publish settings. After you edit it:

```sh
node scripts/build-data.mjs
```

This updates `site/content.json`, the themes, the wall, and the HTML/JS data fields offline. Use `node scripts/build-data.mjs --fetch-github` only if you have the GitHub CLI (`gh`) set up and want fresh GitHub stats.

Blog posts are one markdown file per post in `blog/posts/<slug>.md` (YAML frontmatter: `title`, `date`, `tags`, `excerpt`, `updated`; body below the frontmatter). `scripts/build-data.mjs` bakes them into `site/content.json` — locally, and in CI on every deploy — so a new commit appears on the site automatically. The legacy `blog/posts.json` is now an empty fallback and can be ignored. Uploaded images go to `blog/assets/`.

### Blog admin (Sveltia CMS, GitHub sign-in)

Publishing is done in the [Sveltia CMS](https://sveltiacms.app) admin panel at `https://amnxsec.github.io/amnx/admin/` — a visual editor that signs you in with **GitHub** (no token to paste anywhere) and commits the markdown file straight to `AMNXSEC/amnx`. Visitors only ever see the read-only blog; there are no write/edit buttons on the public site.

One-time setup (~10 minutes, needs your Cloudflare + GitHub logins — the panel cannot sign in until this is done):

1. **Deploy the free auth worker:** create a free [Cloudflare](https://dash.cloudflare.com/sign-up) account, then deploy [sveltia-cms-auth](https://github.com/sveltia/sveltia-cms-auth) to Cloudflare Workers (the repo's one-click *Deploy to Cloudflare Workers* button, or clone + `wrangler deploy`). Note your worker URL, e.g. `https://sveltia-cms-auth.<you>.workers.dev`. Free plan is enough.
2. **Register a GitHub App:** follow Step 2 of the [authenticator README](https://github.com/sveltia/sveltia-cms-auth#step-2-register-the-worker-as-a-github-app) (it pre-fills Contents/Pull-requests write permissions). Set the redirect URI to `<YOUR_WORKER_URL>/callback`, create the app, generate a client secret, and **install the app on this repo only** (`AMNXSEC/amnx`).
3. **Configure the worker:** in the Cloudflare dashboard for the worker → Settings → Variables and Secrets, add `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` (mark the secret), plus `ALLOWED_DOMAINS` = `amnxsec.github.io` (add `localhost` only if you want to sign in from a local dev server). Save/deploy.
4. **Point the panel at the worker:** edit `admin/config.yml` and replace the `base_url` placeholder with your worker URL, then publish (double-click `publish.bat`, or `./publish.sh`).
5. Open `/admin/`, click **Login with GitHub**, and authorize the app. Write a post, publish — the CMS commits `blog/posts/<slug>.md`, the Pages workflow rebuilds `site/content.json`, and the post is live within a minute.

You can also write posts by hand: create a markdown file in `blog/posts/` using an existing post as the template, then publish as usual.

### Courses

Courses are one markdown file per course in `courses/<slug>.md`. In `/admin/` open **Courses → New**: title, platform (YouTube, Udemy, Gumroad…), link (leave empty for a "Coming soon" card), price (Free/Paid), level, status, order, description and an optional cover upload. If you don't upload a cover, `scripts/build-data.mjs` draws one automatically at `site/assets/courses/<slug>.svg` (hacker-style card in the site theme). Sections and the **courses** nav link hide themselves while there are no courses. Publish from the CMS — the Pages workflow rebuilds `site/content.json` and the course appears live in about a minute.

## Project structure

| Path | Purpose |
|---|---|
| `portfolio.config.json` | Main data file for the site |
| `scripts/build-data.mjs` | Syncs config and blog posts into `site/content.json` and assets |
| `blog/posts/*.md` | Blog posts (one markdown file per post, written via `/admin/`) |
| `courses/*.md` | Courses (one markdown file per course, written via `/admin/`) |
| `site/assets/courses/` | Auto-generated course covers (SVG) |
| `blog/posts.json` | Legacy fallback post list (empty; superseded by `blog/posts/*.md`) |
| `admin/` | Sveltia CMS admin panel (`/admin/`, GitHub sign-in) |
| `site/` | Terminal editor, read-only blog reader, themes (`/site/`) |
| `site/shots/` | Project workflow images |
| `site/assets/blog/` | Blog diagrams |
| `index.html`, `glimpse.js`, `glimpse.css` | Intro page with code wall |
| `serve.py` | Local dev server (no cache) |
| `publish.bat` / `publish.ps1` / `publish.sh` | One-command local → GitHub publish (pull, build, commit, push) |
| `.github/workflows/pages.yml` | GitHub Pages deploy on push to `main` |

## Deploy

The site deploys to GitHub Pages from `main` by the workflow in `.github/workflows/pages.yml`. GitHub is the only host — there is no other server.

### Publish in one command (local → GitHub)

Edit locally, preview with `python3 serve.py`, then publish:

- **Windows:** double-click `publish.bat` in this folder (or in PowerShell: `.\publish.ps1 "blog: new post"`).
- **WSL / Linux / macOS:** `./publish.sh "blog: new post"` (no message = it prompts, Enter = auto message).

Both scripts do the whole flow: stash any uncommitted work → `git pull --rebase` (catches posts published from the browser) → `node scripts/build-data.mjs` → `git add -A` → commit → `git push origin main`. The push triggers the Pages workflow; the site is live ~30–60 s later. `--skip-build` / `-SkipBuild` skips the rebuild step.

### Manual

1. Push to `https://github.com/AMNXSEC/amnx` (`main`).
2. Pages source must be **GitHub Actions** in repo settings.
3. Open https://amnxsec.github.io/amnx/ and https://amnxsec.github.io/amnx/site/.

All asset links are relative, so the site also works on a project subpath (`/<repo>/`) or a custom domain.

## License

MIT License. See [LICENSE](./LICENSE).
