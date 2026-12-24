# dev-portfolio-template

A Neovim-inspired developer portfolio template with an animated code-wall intro, interactive terminal-style editor, 8 built-in color themes, contribution calendar, and keyboard-first navigation (`j`/`k`, `:theme`, `enter`).

Zero build step required — pure HTML, CSS, and ES modules.

<p align="center">
  <img src="./assets/demo.gif" alt="Portfolio Demo Reel" width="340" />
</p>

<p align="center">
  <a href="./assets/demo.mp4">Watch full HD video (<code>assets/demo.mp4</code>)</a>
</p>

| Intro & Code Wall | Interactive Editor |
| :---: | :---: |
| <img src="./assets/preview-1.png" alt="Intro & Code Wall" width="420" /> | <img src="./assets/preview-2.png" alt="Interactive Editor" width="420" /> |
| **Projects & Stack** | **Themes & Terminal** |
| <img src="./assets/preview-3.png" alt="Projects & Stack" width="420" /> | <img src="./assets/preview-4.png" alt="Themes & Terminal" width="420" /> |

---

## Quick Start (With One AI Prompt)

1. Click **"Use this template"** on GitHub (or clone this repo).
2. Open the folder in your AI coding assistant (Cursor, Claude Code, Antigravity, Windsurf, Copilot, etc.).
3. Copy the prompt from **[`AI_PROMPT.md`](./AI_PROMPT.md)**, paste your resume / bio / links / projects at the bottom, and send it.
4. Preview locally:
   ```sh
   python3 serve.py
   ```
   Open `http://localhost:8767/` (intro) and `http://localhost:8767/site/` (editor).

---

## Manual Setup

All personal information, links, work history, projects, and talks live in a single file:

- **`portfolio.config.json`** — edit your `identity`, `about`, `links`, `work`, `projects`, and `talks`.

Then regenerate the site files:

```sh
# Offline mode (updates HTML, JS, SVG, content.json, themes using your config)
node scripts/build-data.mjs

# Online mode (also fetches your real GitHub repos, languages, contribution calendar & code wall via `gh` CLI)
node scripts/build-data.mjs --fetch-github
```

> **Note:** Online mode requires the [GitHub CLI (`gh`)](https://cli.github.com/) to be installed and authenticated (`gh auth login`).

---

## Project Structure

| Path | Purpose |
|---|---|
| `portfolio.config.json` | **Single source of truth** for all your personal info, projects, work, and talks |
| `AI_PROMPT.md` | One-prompt template for AI assistants to personalize the entire site |
| `scripts/build-data.mjs` | Syncs `portfolio.config.json` into HTML/JS/JSON (with optional `--fetch-github`) |
| `index.html`, `glimpse.js`, `glimpse.css` | Landing intro with animated code wall and `:theme` switcher |
| `site/` | Interactive Neovim/terminal-style portfolio (`/site/`) |
| `site/shots/` | Project screenshots (supports `.png`, `.jpg`, `.webp`, `.svg`) |
| `site/photos/` | Optional conference/talk photo galleries |
| `serve.py` | Local dev server with `Cache-Control: no-store` (`python3 serve.py [port]`) |
| `scripts/build-face.py` | Optional script to generate the looping face-tracking intro layer |

---

## Blog (`blog/`)

Posts are stored in `blog/posts.json` as JSON (`{ "posts": [ { "slug", "title", "date", "tags", "excerpt", "body", "updated" } ] }`). `body` is markdown. `node scripts/build-data.mjs` bakes the posts into `site/content.json`.

To publish and edit posts from the site (`blog/` → **write a post**):

1. Set `blog.publish.repo` (for example `"AMNXSEC/amnx"`), `branch`, and `path` in `portfolio.config.json`, then run `node scripts/build-data.mjs`.
2. In the writer, open **settings**, enter the repo, branch, path and a fine-grained GitHub token with **Contents: read/write** on that repo only.
3. Press **publish post**. The browser commits the updated `blog/posts.json` to the repo with the GitHub API. Readers load the latest posts from the repo at runtime, so no rebuild is needed.

The token is stored in `localStorage` of that browser only. It is never committed. Image upload writes to `blog/assets/` in the same repo.

If `blog.publish.repo` is empty and the site runs on `<owner>.github.io/<repo>/`, the repo is detected automatically.

The writer has markdown tools, live preview, local draft autosave, edit and delete. The reader view renders headings, lists, quotes, links, images and code blocks with a copy button.

---

## Adding Your Own Assets

- **Project Screenshots**: Drop images into `site/shots/` and reference them as `"shots/my-app.png"` in `portfolio.config.json`.
- **Talk Photos**: Drop photos into `site/photos/<event>/` and reference them in `talks[].photos` in `portfolio.config.json`.
- **Custom Logo**: Replace the SVG `<path>` in `favicon.svg`, `index.html`, `site/index.html`, and `MARK` in `site/wheel.js`.
- **Optional Face Intro Layer**: See `scripts/build-face.py` if you want to add a green-screened portrait loop to the intro. Without `face.mp4` / `face.webm` / `face-track.json`, the intro skips the face layer automatically.

---

## Deploy (GitHub Pages, free)

Live site: `https://amnxsec.github.io/amnx/` (repo `AMNXSEC/amnx`).

1. Push `main` to `https://github.com/AMNXSEC/amnx`.
2. In **Settings → Pages**, set **Source** to **GitHub Actions** (or **Deploy from a branch → `main` / root**). The workflow in `.github/workflows/pages.yml` also deploys on every push.
3. Open `https://amnxsec.github.io/amnx/` for the intro and `https://amnxsec.github.io/amnx/site/` for the terminal.
4. Blog publishing uses the same repo: open the writer, go to **settings**, and add a fine-grained GitHub token with **Contents: read/write** on `AMNXSEC/amnx`.

Run `node scripts/build-data.mjs` before you push when you edit `portfolio.config.json`. All asset links are relative, so the site works on a project subpath (`/<repo>/`) and on a custom domain.

---

## License

This project is licensed under the [MIT License](./LICENSE) — you are free to use, modify, and publish it for your own personal or commercial portfolio as long as the copyright and license notice are included.

