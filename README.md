# AMNX — portfolio

Personal site of AMNX: security, recon, web exploitation.

Static site with a terminal-style editor, a blog, a work section, and 8 color themes. No build step. Pure HTML, CSS, and ES modules.

Live: **https://amnxsec.github.io/amnx/**

## Sections

- **intro** — code wall landing page with 8 themes (`:theme`).
- **about** — bio, links, and a HackerOne dossier.
- **hunt** — projects and workflow shots.
- **work/** — Roxy and Roxy-AI workflow notes.
- **arsenal/** — curated languages, tools, and skills.
- **content/** — YouTube shorts and videos.
- **blog/** — posts stored in `blog/posts.json`, with a reader view and a write/edit tool.
- **themes/** — theme picker.

## Profile

- Name: AMNX
- Role: Independent Security Researcher (web security, bug bounty, recon)
- Focus: web and API trust boundaries, authorization flaws, and automation that makes security testing repeatable
- Links: [HackerOne](https://hackerone.com/amnx) · [Bugcrowd](https://bugcrowd.com/amnx) · [GitHub](https://github.com/AMNXSEC) · [X](https://x.com/amnxsec)
- YouTube: https://www.youtube.com/@AMNXSEC

## Projects

- **Roxy — Recon Automation** — a Python CLI prototype that orchestrates phased reconnaissance: subdomains, DNS, HTTP, URLs, JavaScript, takeover checks, with JSON config and a Rich terminal UI.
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

Blog posts live in `blog/posts.json` as `{ "slug", "title", "date", "tags", "excerpt", "body", "updated" }`. `body` is markdown. Image upload writes to `blog/assets/`.

**Owner-only writer:** visitors only see the read-only blog — no write or edit buttons. To unlock the writer in *your* browser, open the unlinked bookmark `https://amnxsec.github.io/amnx/site/#blog/write` once, then paste a fine-grained GitHub token with **Contents: read/write** on `AMNXSEC/amnx` into writer **settings** and save. From then on, the write/edit buttons appear only in that browser (they are stored in local storage and never committed; use **settings → lock this browser** to forget them on a shared machine). Publishing still requires that token — the hidden UI alone grants nothing.

## Project structure

| Path | Purpose |
|---|---|
| `portfolio.config.json` | Main data file for the site |
| `scripts/build-data.mjs` | Syncs config and blog posts into `site/content.json` and assets |
| `blog/posts.json` | Blog post source |
| `site/` | Terminal editor, blog reader/writer, themes (`/site/`) |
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
