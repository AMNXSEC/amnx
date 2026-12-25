// Blog — elite read-only reader (no backend, no writer).
// Posts are markdown files in blog/posts/*.md in the GitHub repo (typed:
// Write-up / Methodology / Vulnerability Note / Bug Bounty Report / Achievement
// / Research), baked into site/content.json by scripts/build-data.mjs.
// Publishing happens in the Sveltia CMS at /admin/ (GitHub sign-in).
// Features: full-screen reader at #read/<slug>, TOC with active highlight,
// reading progress, facts card, TL;DR, related posts, prev/next, saves
// (localStorage), copy-link/share/terminal links, back-to-top, ←/→ keys.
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
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};

const dayOf = (value) => String(value || "").slice(0, 10);
const listOf = (value) =>
  Array.isArray(value) ? value.map(String).filter(Boolean) : String(value || "").split(",").map((t) => t.trim()).filter(Boolean);

const norm = (post) => ({
  slug: post.slug || slugify(post.title),
  title: String(post.title || "Untitled").trim(),
  date: dayOf(post.date) || isoDate(),
  kind: String(post.kind || "Write-up").trim() || "Write-up",
  tags: listOf(post.tags),
  tools: listOf(post.tools),
  tldr: listOf(post.tldr),
  severity: String(post.severity || "").trim(),
  cover: String(post.cover || "").trim(),
  excerpt: String(post.excerpt || "").trim(),
  body: String(post.body || ""),
  updated: dayOf(post.updated) || dayOf(post.date) || isoDate(),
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
  void onChange;
  const baked = content.blog?.posts || [];
  let posts = mergePosts(baked);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");

  // Saves (localStorage, per browser)
  const SAVED_KEY = `${prefix}:blog:saved`;
  let saved = new Set();
  try {
    const raw = JSON.parse(localStorage.getItem(SAVED_KEY) || "[]");
    if (Array.isArray(raw)) saved = new Set(raw.filter(Boolean));
  } catch {}
  const persistSaved = () => {
    try {
      if (saved.size) localStorage.setItem(SAVED_KEY, JSON.stringify([...saved]));
      else localStorage.removeItem(SAVED_KEY);
    } catch {}
  };
  const isSaved = (slug) => saved.has(slug);
  function syncSaveButtons(slug) {
    const on = isSaved(slug);
    document.querySelectorAll(`[data-save-slug="${slug}"]`).forEach((btn) => {
      btn.setAttribute("aria-pressed", String(on));
      btn.classList.toggle("is-saved", on);
      if (btn.dataset.saveLabel === "card") btn.textContent = on ? "★" : "☆";
      else btn.textContent = on ? "★ Saved" : "☆ Save";
    });
  }
  function toggleSaved(slug) {
    if (saved.has(slug)) saved.delete(slug);
    else saved.add(slug);
    persistSaved();
    syncSaveButtons(slug);
    document.dispatchEvent(new CustomEvent("amnx:saved", { detail: { slug, saved: saved.has(slug) } }));
    return saved.has(slug);
  }
  const savedList = () => [...saved];

  function notify(message) {
    window.dispatchEvent(new CustomEvent("amnx:toast", { detail: message }));
  }

  function copyText(text, button, okLabel = "copied") {
    const done = () => {
      if (!button) return;
      const old = button.textContent;
      button.textContent = okLabel;
      setTimeout(() => {
        if (button.isConnected) button.textContent = old;
      }, 1400);
    };
    const fallback = () => {
      const area = make("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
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

  let reader = null;

  const postUrl = (post) => `${location.origin}${location.pathname}#read/${post.slug}`;

  function sharePost(post, button) {
    const data = { title: post.title, text: post.excerpt || post.title, url: postUrl(post) };
    if (navigator.share) {
      navigator.share(data).catch((error) => {
        if (error?.name !== "AbortError") copyText(data.url, button);
      });
      return;
    }
    copyText(data.url, button);
    notify("Link copied ✓");
  }

  function relatedPosts(post) {
    const mine = new Set(post.tags || []);
    return posts
      .filter((item) => item.slug !== post.slug)
      .map((item) => ({ item, score: (item.tags || []).filter((tag) => mine.has(tag)).length }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score || String(b.item.date).localeCompare(String(a.item.date)))
      .slice(0, 2)
      .map(({ item }) => item);
  }

  // Prev / next cards (newest first list)
  function articleNav(post) {
    const sorted = [...posts].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    const index = sorted.findIndex((item) => item.slug === post.slug);
    const older = index >= 0 ? sorted[index + 1] : null;
    const newer = index > 0 ? sorted[index - 1] : null;
    if (!older && !newer) return null;
    const nav = make("nav", "article-nav");
    nav.setAttribute("aria-label", "More posts");
    if (older) {
      const link = make("a", "article-nav-link is-prev");
      link.href = `#read/${older.slug}`;
      link.append(make("span", "article-nav-label", "← Older"), make("b", "", older.title));
      nav.append(link);
    }
    if (newer) {
      const link = make("a", "article-nav-link is-next");
      link.href = `#read/${newer.slug}`;
      link.append(make("span", "article-nav-label", "Newer →"), make("b", "", newer.title));
      nav.append(link);
    }
    return nav;
  }

  function articleBar(post, { full = false, onClose = null } = {}) {
    const bar = make("div", "article-bar");
    const close = full ? make("button", "article-btn article-back", "← all posts") : make("a", "article-btn article-back", "← all posts");
    if (full) {
      close.type = "button";
      close.title = "close reader (Esc)";
      close.addEventListener("click", () => onClose?.());
    } else {
      close.href = "#blog/";
    }
    const actions = make("div", "article-actions");

    const saveBtn = make("button", "article-btn article-save", isSaved(post.slug) ? "★ Saved" : "☆ Save");
    saveBtn.type = "button";
    saveBtn.dataset.saveSlug = post.slug;
    saveBtn.dataset.saveLabel = "full";
    saveBtn.setAttribute("aria-pressed", String(isSaved(post.slug)));
    saveBtn.addEventListener("click", () => toggleSaved(post.slug));
    actions.append(saveBtn);

    const linkBtn = make("button", "article-btn", "copy link");
    linkBtn.type = "button";
    linkBtn.title = "copy shareable link";
    linkBtn.addEventListener("click", () => {
      copyText(postUrl(post), linkBtn, "copied");
      notify("Link copied ✓");
    });
    actions.append(linkBtn);

    const share = make("button", "article-btn", "share");
    share.type = "button";
    share.title = "share this post";
    share.addEventListener("click", () => sharePost(post, share));
    actions.append(share);

    if (full) {
      const term = make("a", "article-btn article-term", "terminal ↗");
      term.href = `#blog/${post.slug}`;
      term.title = "open this post in terminal mode";
      actions.append(term);
    }
    bar.append(close, actions);
    return bar;
  }

  // Build article DOM + collect TOC headings
  function buildArticle(post) {
    const article = make("article", "article");
    const head = make("header", "article-head");

    const eyebrow = make("div", "article-eyebrow");
    eyebrow.append(make("span", "article-kind", post.kind || "Write-up"));
    const read = readMinutes(post.body);
    eyebrow.append(make("span", "article-meta", `${formatDate(post.date)}  ·  ${read} min read`));
    if (post.updated && post.updated !== post.date) eyebrow.append(make("span", "article-updated", `updated ${formatDate(post.updated)}`));
    head.append(eyebrow, make("h1", "article-title", post.title));
    if (post.excerpt) head.append(make("p", "article-excerpt", post.excerpt));

    if (post.cover) {
      const fig = make("figure", "article-cover");
      const img = make("img");
      img.src = post.cover;
      img.alt = `${post.title} cover`;
      img.loading = "lazy";
      img.decoding = "async";
      img.addEventListener("error", () => fig.remove());
      fig.append(img);
      head.append(fig);
    }

    if (post.tags?.length) {
      const tagRow = make("div", "article-tags");
      for (const tag of post.tags) tagRow.append(make("span", "article-tag", `#${tag}`));
      head.append(tagRow);
    }

    // Report facts card (only meaningful entries)
    const facts = [];
    facts.push(["type", post.kind || "Write-up"]);
    facts.push(["published", formatDate(post.date)]);
    if (post.updated && post.updated !== post.date) facts.push(["updated", formatDate(post.updated)]);
    facts.push(["reading", `${read} min`]);
    if (post.severity) facts.push(["severity", post.severity]);
    if (post.tools?.length) facts.push(["tools", post.tools, true]);
    const factCard = make("dl", "article-facts");
    for (const [key, value, isTools] of facts) {
      const cell = make("div", "article-fact");
      cell.append(make("dt", "", key));
      const dd = make("dd");
      if (isTools) {
        for (const tool of value) dd.append(make("span", "article-tool", tool));
      } else {
        dd.textContent = value;
      }
      cell.append(dd);
      factCard.append(cell);
    }
    head.append(factCard);

    if (post.tldr?.length) {
      const tldr = make("section", "article-tldr");
      tldr.append(make("h2", "", "TL;DR"));
      const ul = make("ul");
      for (const line of post.tldr) ul.append(make("li", "", line));
      tldr.append(ul);
      head.append(tldr);
    }

    const body = make("div", "article-body");
    body.innerHTML = renderMarkdown(post.body);
    for (const pre of body.querySelectorAll("pre")) {
      const code = pre.querySelector("code");
      const btn = make("button", "article-copy", "copy");
      btn.type = "button";
      btn.addEventListener("click", () => copyText(code?.textContent || "", btn));
      pre.append(btn);
    }

    // TOC from h2/h3 headings in body
    const headings = [...body.querySelectorAll("h2, h3")];
    let tocAside = null;
    const tocItems = [];
    if (headings.length >= 2) {
      headings.forEach((heading, i) => {
        heading.id = `toc-${i}`;
      });
      tocAside = make("aside", "article-toc");
      tocAside.setAttribute("aria-label", "Table of contents");
      const details = make("details", "toc-box");
      details.open = !window.matchMedia("(max-width: 999px)").matches;
      details.append(make("summary", "", "On this page"));
      const nav = make("nav", "toc-list");
      headings.forEach((heading, i) => {
        const btn = make("button", "toc-item" + (heading.tagName === "H3" ? " is-sub" : ""), heading.textContent || `Section ${i + 1}`);
        btn.type = "button";
        btn.dataset.target = heading.id;
        btn.addEventListener("click", () => {
          heading.scrollIntoView({ behavior: reduced.matches ? "auto" : "smooth", block: "start" });
        });
        nav.append(btn);
        tocItems.push(btn);
      });
      details.append(nav);
      tocAside.append(details);
    }

    const layout = make("div", "article-layout" + (tocAside ? " has-toc" : ""));
    if (tocAside) layout.append(tocAside);
    layout.append(body);
    article.append(head, layout);

    const related = relatedPosts(post);
    if (related.length) {
      const rel = make("section", "article-related");
      rel.append(make("h2", "", "Related research"));
      const grid = make("div", "related-grid");
      for (const item of related) {
        const link = make("a", "related-card");
        link.href = `#read/${item.slug}`;
        link.append(make("span", "related-meta", `${item.kind || "Write-up"} · ${formatDate(item.date)} · ${readMinutes(item.body)} min`));
        link.append(make("b", "", item.title));
        if (item.excerpt) link.append(make("span", "related-excerpt", item.excerpt));
        if (item.tags?.length) link.append(make("span", "related-tags", item.tags.slice(0, 4).map((tag) => `#${tag}`).join("  ")));
        grid.append(link);
      }
      rel.append(grid);
      article.append(rel);
    }

    const nav = articleNav(post);
    if (nav) article.append(nav);

    return { el: article, headings, tocItems };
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
    const built = buildArticle(post);
    inner.append(built.el);
    scroll.append(inner);
    const topBtn = make("button", "rm-top", "↑");
    topBtn.type = "button";
    topBtn.setAttribute("aria-label", "Back to top");
    topBtn.title = "Back to top";
    topBtn.addEventListener("click", () => scroll.scrollTo({ top: 0, behavior: reduced.matches ? "auto" : "smooth" }));
    overlay.append(progress, bar, scroll, topBtn);

    const sorted = [...posts].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    const idx = sorted.findIndex((item) => item.slug === post.slug);
    const older = idx >= 0 ? sorted[idx + 1] : null;
    const newer = idx > 0 ? sorted[idx - 1] : null;

    const onKey = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeReader();
        return;
      }
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "ArrowLeft" && older) {
        event.preventDefault();
        location.hash = `#read/${older.slug}`;
      } else if (event.key === "ArrowRight" && newer) {
        event.preventDefault();
        location.hash = `#read/${newer.slug}`;
      }
    };
    const onScroll = () => {
      const max = scroll.scrollHeight - scroll.clientHeight;
      progress.style.transform = `scaleX(${Math.min(1, Math.max(0, max > 0 ? scroll.scrollTop / max : 0))}`;
      topBtn.classList.toggle("is-on", scroll.scrollTop > 480);
      if (built.headings.length) {
        const line = scroll.getBoundingClientRect().top + 130;
        let activeId = built.headings[0].id;
        for (const heading of built.headings) {
          if (heading.getBoundingClientRect().top <= line) activeId = heading.id;
          else break;
        }
        for (const btn of built.tocItems) btn.classList.toggle("is-active", btn.dataset.target === activeId);
      }
    };
    scroll.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("keydown", onKey);
    document.documentElement.classList.add("rm-open");
    document.body.append(overlay);
    reader = { overlay, onKey, previous, onClose: options.onClose || null };
    onScroll();
    overlay.querySelector(".rm-bar .article-back")?.focus({ preventScroll: true });
  }

  function renderArticle(host, post) {
    const wrap = make("div", "article-wrap");
    wrap.append(articleBar(post), buildArticle(post).el);
    host.append(wrap);
    return () => closeReader();
  }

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
    isSaved,
    toggleSaved,
    savedList,
    formatDate,
  };
}
