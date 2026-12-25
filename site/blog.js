// Blog: read-only reader (no backend, no writer).
// Posts are markdown files in blog/posts/*.md in the GitHub repo. They are
// baked into site/content.json by scripts/build-data.mjs (locally and in CI
// on every deploy). Publishing happens in the Sveltia CMS admin panel at
// /admin/ (signs in with GitHub, commits the markdown file to the repo) —
// visitors only ever see this reader. See README.md "Blog admin (Sveltia CMS)".
import { renderMarkdown, readMinutes } from "./markdown.js";

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const isoDate = (date = new Date()) => date.toISOString().slice(0, 10);
const slugify = (title) =>
  String(title || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "post";

const formatDate = (value) => {
  if (!value) return "";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};

const norm = (post) => ({
  slug: post.slug || slugify(post.title),
  title: String(post.title || "Untitled").trim(),
  date: String(post.date || isoDate()).slice(0, 10),
  tags: Array.isArray(post.tags) ? post.tags.filter(Boolean) : String(post.tags || "").split(",").map((t) => t.trim()).filter(Boolean),
  excerpt: String(post.excerpt || "").trim(),
  body: String(post.body || ""),
  updated: post.updated || post.date || isoDate(),
});

function mergePosts(...lists) {
  const map = new Map();
  for (const list of lists) {
    for (const raw of list || []) {
      if (!raw || !raw.slug) continue;
      const post = norm(raw);
      const prev = map.get(post.slug);
      const newer = String(post.updated || post.date) >= String(prev ? prev.updated || prev.date : "");
      if (!prev || newer) map.set(post.slug, post);
    }
  }
  return [...map.values()].sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.updated || "").localeCompare(a.updated || ""));
}

export function createBlog({ content, prefix = "amnx", onChange = () => {} }) {
  void prefix;
  void onChange;
  const baked = content.blog?.posts || [];
  let posts = mergePosts(baked);

  const postEntries = new Map();
  function entryFor(id) {
    const match = String(id || "").match(/^blog\/(.+)$/);
    if (!match) return null;
    const slug = decodeURIComponent(match[1]);
    const post = posts.find((item) => item.slug === slug);
    if (!post) return null;
    const cached = postEntries.get(slug);
    if (cached && cached.data.updated === post.updated) return cached;
    const entry = { id: `blog/${slug}`, label: slug, kind: "post", parent: "blog", data: post };
    postEntries.set(slug, entry);
    return entry;
  }

  function copyText(text, button) {
    const done = () => {
      const old = button.textContent;
      button.textContent = "copied";
      setTimeout(() => {
        if (button.isConnected) button.textContent = old;
      }, 1400);
    };
    const fallback = () => {
      const area = make("textarea");
      area.hidden = true;
      area.value = text;
      document.body.append(area);
      area.select();
      try {
        document.execCommand("copy");
        done();
      } catch {}
      area.remove();
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(done, fallback);
      return;
    }
    fallback();
  }

  let reader = null;

  function sharePost(post, button) {
    const url = `${location.origin}${location.pathname}#read/${post.slug}`;
    const data = { title: post.title, text: post.excerpt || post.title, url };
    if (navigator.share) {
      navigator.share(data).catch((error) => {
        if (error?.name !== "AbortError") copyText(url, button);
      });
      return;
    }
    copyText(url, button);
  }

  function articleNav(post) {
    const sorted = [...posts].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    const index = sorted.findIndex((item) => item.slug === post.slug);
    const older = index >= 0 ? sorted[index + 1] : null;
    const newer = index > 0 ? sorted[index - 1] : null;
    const nav = make("footer", "article-foot");
    if (older) {
      const link = make("a", "article-btn article-prev", `← older · ${older.title}`);
      link.href = `#blog/${older.slug}`;
      nav.append(link);
    }
    if (newer) {
      const link = make("a", "article-btn article-next", `newer · ${newer.title} →`);
      link.href = `#blog/${newer.slug}`;
      nav.append(link);
    }
    return nav;
  }

  function articleBar(post, { full = false, onClose = null } = {}) {
    const bar = make("div", "article-bar");
    const close = full ? make("button", "article-btn", "exit full screen") : make("a", "article-btn", "← all posts");
    if (full) {
      close.type = "button";
      close.title = "exit full screen (Esc)";
      close.addEventListener("click", () => onClose?.());
    } else {
      close.href = "#blog";
    }
    const actions = make("div", "article-actions");
    if (!full) {
      const screen = make("button", "article-btn", "full screen");
      screen.type = "button";
      screen.title = "read this post in full screen";
      screen.addEventListener("click", () => openReader(post));
      actions.append(screen);
    }
    const share = make("button", "article-btn", "share");
    share.type = "button";
    share.title = "share this post";
    share.addEventListener("click", () => sharePost(post, share));
    actions.append(share);
    bar.append(close, actions);
    return bar;
  }

  function buildArticle(post) {
    const article = make("article", "article");
    const head = make("header", "article-head");
    const meta = make("p", "article-meta");
    meta.textContent = [formatDate(post.date), `${readMinutes(post.body)} min read`, ...post.tags.map((tag) => `#${tag}`)].filter(Boolean).join("  ·  ");
    head.append(meta, make("h1", "article-title", post.title));
    if (post.excerpt) head.append(make("p", "article-excerpt", post.excerpt));
    const body = make("div", "article-body");
    body.innerHTML = renderMarkdown(post.body);
    for (const pre of body.querySelectorAll("pre")) {
      const code = pre.querySelector("code");
      const btn = make("button", "article-copy", "copy");
      btn.type = "button";
      btn.addEventListener("click", () => copyText(code?.textContent || "", btn));
      pre.append(btn);
    }
    article.append(head, body, articleNav(post));
    return article;
  }

  function closeReader() {
    if (!reader) return;
    const { overlay, onKey, previous, onClose } = reader;
    reader = null;
    overlay.remove();
    document.documentElement.classList.remove("rm-open");
    document.removeEventListener("keydown", onKey);
    if (previous?.isConnected) previous.focus?.({ preventScroll: true });
    onClose?.();
  }

  function openReader(post, options = {}) {
    closeReader();
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overlay = make("div", "rm");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", post.title);
    const progress = make("i", "rm-progress");
    const bar = make("header", "rm-bar");
    bar.append(articleBar(post, { full: true, onClose: closeReader }));
    const scroll = make("div", "rm-scroll");
    const inner = make("div", "rm-inner");
    inner.append(buildArticle(post));
    scroll.append(inner);
    overlay.append(progress, bar, scroll);
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeReader();
      }
    };
    const onScroll = () => {
      const max = scroll.scrollHeight - scroll.clientHeight;
      progress.style.transform = `scaleX(${Math.min(1, Math.max(0, max > 0 ? scroll.scrollTop / max : 0))}`;
    };
    scroll.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("keydown", onKey);
    document.documentElement.classList.add("rm-open");
    document.body.append(overlay);
    reader = { overlay, onKey, previous, onClose: options.onClose || null };
    onScroll();
    overlay.querySelector(".rm-bar .article-btn")?.focus({ preventScroll: true });
  }

  function renderArticle(host, post) {
    const wrap = make("div", "article-wrap");
    wrap.append(articleBar(post), buildArticle(post));
    host.append(wrap);
    return () => closeReader();
  }

  // Posts are baked into content.json at deploy time (CI runs build-data),
  // so there is nothing to refresh from the network.
  async function refresh() {
    return posts;
  }

  return {
    list: () => posts,
    get: (slug) => posts.find((post) => post.slug === slug) || null,
    refresh,
    entryFor,
    renderArticle,
    openReader,
    closeReader,
    isReading: () => Boolean(reader),
    formatDate,
  };
}
