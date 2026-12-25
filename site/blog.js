// Blog: posts store, reader, writer and GitHub publish (no backend).
// Posts live in blog/posts.json in your GitHub repo. The browser commits changes
// with a fine-grained token you enter in the writer settings. The token stays in localStorage.
//
// Owner gate: the write/edit UI only appears in browsers the owner has unlocked
// (see isOwner below). Everyone else gets the read-only blog. Publishing itself
// additionally requires the GitHub token, so the gate is a visibility control,
// not a security boundary — never share the token.
import { renderMarkdown, readMinutes, escape } from "./markdown.js";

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
  date: post.date || isoDate(),
  tags: Array.isArray(post.tags) ? post.tags.filter(Boolean) : String(post.tags || "").split(",").map((t) => t.trim()).filter(Boolean),
  excerpt: String(post.excerpt || "").trim(),
  body: String(post.body || ""),
  updated: post.updated || new Date().toISOString(),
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

const utf8 = {
  to64(text) {
    const bytes = new TextEncoder().encode(text);
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin);
  },
  from64(value) {
    const bin = atob(String(value).replace(/\s+/g, ""));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  },
};

const apiHeaders = (token) => ({
  Accept: "application/vnd.github+json",
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
});

async function ghMessage(res) {
  let message = `GitHub error ${res.status}`;
  try {
    const data = await res.json();
    if (data?.message) message += `: ${data.message}`;
  } catch {}
  return message;
}

const encodePath = (path) => path.split("/").map(encodeURIComponent).join("/");

export function createBlog({ content, prefix = "amnx", onChange = () => {} }) {
  const baked = content.blog?.posts || [];
  let posts = [];
  let started = false;

  const store = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem(`${prefix}:blog:${key}`);
        return raw ? JSON.parse(raw) : fallback;
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      try {
        if (value == null) localStorage.removeItem(`${prefix}:blog:${key}`);
        else localStorage.setItem(`${prefix}:blog:${key}`, JSON.stringify(value));
      } catch {}
    },
  };

  function guessRepo() {
    const host = location.hostname;
    if (!/\.github\.io$/i.test(host)) return "";
    const owner = host.split(".")[0];
    const seg = location.pathname.split("/").filter(Boolean)[0];
    return `${owner}/${seg && !/\.html?$/i.test(seg) ? seg : `${owner}.github.io`}`;
  }

  function publishTarget() {
    const config = content.blog?.publish || {};
    const local = store.get("publish", {}) || {};
    return {
      repo: String(local.repo || config.repo || guessRepo()).trim(),
      branch: String(local.branch || config.branch || "main").trim(),
      path: String(local.path || config.path || "blog/posts.json").trim(),
      token: String(local.token || "").trim(),
    };
  }

  // Owner mode is per-browser. It is unlocked by:
  //   1. visiting the unlinked bookmarked route  site/#blog/write  (owner-only entry point), or
  //   2. having saved a GitHub publish token in this browser (only the owner ever does).
  // Once unlocked it persists in localStorage, so the write button shows only to the owner.
  function hasSavedToken() {
    return Boolean(String(store.get("publish", {})?.token || "").trim());
  }

  function isOwner() {
    try {
      return store.get("owner") === 1 || hasSavedToken();
    } catch {
      return false;
    }
  }

  function unlockOwner() {
    store.set("owner", 1);
  }

  function lockOwner() {
    store.set("owner", null);
    const target = publishTarget();
    store.set("publish", { ...target, token: "" });
  }

  try {
    if (decodeURIComponent(location.hash.slice(1)) === "blog/write") unlockOwner();
  } catch {}

  function applyDeleted(list) {
    const deleted = store.get("deleted", []) || [];
    return deleted.length ? list.filter((post) => !deleted.includes(post.slug)) : list;
  }

  posts = applyDeleted(mergePosts(baked, store.get("memo", [])));
  started = true;

  async function fetchRemote(target) {
    if (!target.repo || !target.repo.includes("/")) return null;
    const url = `https://raw.githubusercontent.com/${target.repo}/${encodeURIComponent(target.branch)}/${encodePath(target.path)}?t=${Date.now()}`;
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data) ? data : data.posts || [];
  }

  async function ghGet(target, path) {
    const res = await fetch(`https://api.github.com/repos/${target.repo}/contents/${encodePath(path)}?ref=${encodeURIComponent(target.branch)}`, {
      headers: apiHeaders(target.token),
      cache: "no-store",
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(await ghMessage(res));
    return res.json();
  }

  async function ghPut(target, path, text, message) {
    if (!target.repo || !target.repo.includes("/")) throw new Error("Set the GitHub repo in settings first");
    if (!target.token) throw new Error("Set your GitHub token in settings first");
    for (let attempt = 0; attempt < 3; attempt++) {
      const existing = await ghGet(target, path);
      const body = { message, content: utf8.to64(text), branch: target.branch };
      if (existing?.sha) body.sha = existing.sha;
      const res = await fetch(`https://api.github.com/repos/${target.repo}/contents/${encodePath(path)}`, {
        method: "PUT",
        headers: { ...apiHeaders(target.token), "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) return res.json();
      if (res.status === 409 || res.status === 422) continue;
      throw new Error(await ghMessage(res));
    }
    throw new Error("Publish conflict, try again");
  }

  async function currentRemote(target) {
    const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 3000));
    try {
      return await Promise.race([fetchRemote(target), timeout]);
    } catch {
      return null;
    }
  }

  async function refresh() {
    const target = publishTarget();
    if (!target.repo || !target.repo.includes("/")) return posts;
    try {
      const remote = await Promise.race([
        fetchRemote(target),
        new Promise((resolve) => setTimeout(() => resolve(null), 2500)),
      ]);
      if (remote) {
        const next = applyDeleted(mergePosts(baked, remote, store.get("memo", [])));
        const changed = next.length !== posts.length || next.some((post, k) => post.slug !== posts[k]?.slug || post.updated !== posts[k]?.updated);
        posts = next;
        if (changed && started) onChange();
      }
    } catch {}
    return posts;
  }

  async function publishPost(input) {
    const target = publishTarget();
    const remote = await currentRemote(target);
    const base = applyDeleted(mergePosts(baked, remote, posts));
    let entry = norm({ ...input, updated: new Date().toISOString() });
    if (!input.slug) {
      const taken = new Set(base.map((post) => post.slug));
      let slug = slugify(entry.title);
      let n = 2;
      while (taken.has(slug)) slug = `${slugify(entry.title)}-${n++}`;
      entry = { ...entry, slug };
    }
    const next = mergePosts(base, [entry]);
    const payload = JSON.stringify({ posts: next }, null, 1) + "\n";
    await ghPut(target, target.path, payload, `blog: ${entry.title}`);
    posts = next;
    store.set("memo", mergePosts(store.get("memo", []), [entry]));
    store.set("deleted", (store.get("deleted", []) || []).filter((slug) => slug !== entry.slug));
    onChange();
    return entry;
  }

  async function removePost(slug) {
    const target = publishTarget();
    const remote = await currentRemote(target);
    const next = applyDeleted(mergePosts(baked, remote, posts, store.get("memo", []))).filter((post) => post.slug !== slug);
    await ghPut(target, target.path, JSON.stringify({ posts: next }, null, 1) + "\n", `blog: delete ${slug}`);
    posts = next;
    store.set("deleted", [...new Set([...(store.get("deleted", []) || []), slug])]);
    store.set("memo", (store.get("memo", []) || []).filter((post) => post.slug !== slug));
    onChange();
  }

  async function uploadImage(file) {
    const target = publishTarget();
    if (!target.repo || !target.repo.includes("/")) throw new Error("Set the GitHub repo in settings first");
    if (!target.token) throw new Error("Set your GitHub token in settings first");
    if (!file.type.startsWith("image/")) throw new Error("That file is not an image");
    if (file.size > 1.5 * 1024 * 1024) throw new Error("Image is larger than 1.5 MB");
    const bytes = new Uint8Array(await file.arrayBuffer());
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    const safe = file.name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[-.]+/, "") || "image.png";
    const path = `blog/assets/${Date.now().toString(36)}-${safe}`;
    const res = await fetch(`https://api.github.com/repos/${target.repo}/contents/${encodePath(path)}`, {
      method: "PUT",
      headers: { ...apiHeaders(target.token), "Content-Type": "application/json" },
      body: JSON.stringify({ message: `blog: upload ${safe}`, content: btoa(bin), branch: target.branch }),
    });
    if (!res.ok) throw new Error(await ghMessage(res));
    return `https://raw.githubusercontent.com/${target.repo}/${target.branch}/${encodePath(path)}`;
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
    const url = `${location.origin}${location.pathname}#blog/${post.slug}`;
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
    if (isOwner()) {
      const edit = make("button", "article-btn", "✎ edit post");
      edit.type = "button";
      edit.addEventListener("click", () => openWriter(post));
      actions.append(edit);
    }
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
    const { overlay, onKey, previous } = reader;
    reader = null;
    overlay.remove();
    document.documentElement.classList.remove("rm-open");
    document.removeEventListener("keydown", onKey);
    if (previous?.isConnected) previous.focus?.({ preventScroll: true });
  }

  function openReader(post) {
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
      progress.style.transform = `scaleX(${max > 0 ? Math.min(1, scroll.scrollTop / max) : 0})`;
    };
    scroll.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("keydown", onKey);
    document.documentElement.classList.add("rm-open");
    document.body.append(overlay);
    reader = { overlay, onKey, previous };
    onScroll();
    overlay.querySelector(".rm-bar .article-btn")?.focus({ preventScroll: true });
  }

  function renderArticle(host, post) {
    const wrap = make("div", "article-wrap");
    wrap.append(articleBar(post), buildArticle(post));
    host.append(wrap);
    return () => closeReader();
  }

  let writer = null;
  let draftTimer = 0;

  function closeWriter() {
    if (!writer) return;
    clearTimeout(draftTimer);
    writer.overlay.remove();
    writer = null;
    if (writerFocused) writerFocused.focus?.({ preventScroll: true });
  }
  let writerFocused = null;

  function openWriter(existing = null) {
    if (!isOwner()) return;
    closeWriter();
    writerFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const draft = store.get("draft", null);
    const useDraft = draft && (!existing ? true : draft.slug === existing.slug && String(draft.savedAt || "") > String(existing.updated || ""));
    const state = {
      slug: existing?.slug || (useDraft ? draft.slug || "" : ""),
      published: Boolean(existing && posts.some((post) => post.slug === existing.slug)),
    };
    const start = useDraft
      ? { title: draft.title || "", date: draft.date || isoDate(), tags: (draft.tags || []).join(", "), excerpt: draft.excerpt || "", body: draft.body || "" }
      : existing
        ? { title: existing.title, date: existing.date, tags: existing.tags.join(", "), excerpt: existing.excerpt, body: existing.body }
        : { title: "", date: isoDate(), tags: "", excerpt: "", body: "" };

    const overlay = make("div", "bw");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", existing ? "Edit post" : "Write a post");
    const panel = make("div", "bw-panel");

    const top = make("div", "bw-top");
    const pathLabel = make("span", "bw-path");
    const status = make("span", "bw-status", existing ? (useDraft ? "restored local draft" : "editing published post") : useDraft ? "restored local draft" : "new post · draft saves locally");
    const gear = make("button", "bw-btn", "settings");
    gear.type = "button";
    const close = make("button", "bw-btn", "esc");
    close.type = "button";
    top.append(pathLabel, status, gear, close);

    const setStatus = (text, error = false) => {
      status.textContent = text;
      status.classList.toggle("is-err", Boolean(error));
    };

    const fields = make("div", "bw-fields");
    const field = (label, name, type = "text", placeholder = "", wide = false) => {
      const wrap = make("label", `bw-field${wide ? " is-wide" : ""}`);
      wrap.append(make("span", "bw-label", label));
      const el = make("input", "bw-input");
      el.type = type;
      el.name = name;
      el.placeholder = placeholder;
      el.autocomplete = "off";
      el.spellcheck = type === "text";
      wrap.append(el);
      fields.append(wrap);
      return el;
    };
    const titleEl = field("title", "title", "text", "Post title", true);
    const dateEl = field("date", "date", "date");
    const tagsEl = field("tags", "tags", "text", "recon, idor, api");
    const excerptEl = field("excerpt", "excerpt", "text", "One line summary for the post list", true);
    titleEl.value = start.title;
    dateEl.value = start.date;
    tagsEl.value = start.tags;
    excerptEl.value = start.excerpt;

    const tools = make("div", "bw-tools");
    const textarea = make("textarea", "bw-text");
    textarea.value = start.body;
    textarea.spellcheck = true;
    textarea.setAttribute("aria-label", "Post body in markdown");

    const preview = make("div", "bw-preview article-body");

    const tool = (label, tip, fn) => {
      const btn = make("button", "bw-tool", label);
      btn.type = "button";
      btn.title = tip;
      btn.setAttribute("aria-label", tip);
      btn.addEventListener("click", fn);
      tools.append(btn);
      return btn;
    };
    const wrapSel = (before, after = before, placeholder = "text") => {
      const a = textarea.selectionStart;
      const b = textarea.selectionEnd;
      const picked = textarea.value.slice(a, b) || placeholder;
      textarea.setRangeText(before + picked + after, a, b, "end");
      textarea.focus();
      update();
    };
    const prefixLines = (prefix) => {
      const a = textarea.selectionStart;
      const b = textarea.selectionEnd;
      const start = textarea.value.lastIndexOf("\n", a - 1) + 1;
      const end = b === a ? (textarea.value.indexOf("\n", b) === -1 ? textarea.value.length : textarea.value.indexOf("\n", b)) : b;
      const block = textarea.value.slice(start, end) || "text";
      textarea.setRangeText(block.split("\n").map((line) => prefix + line).join("\n"), start, end, "end");
      textarea.focus();
      update();
    };
    const insertBlock = (text) => {
      const a = textarea.selectionStart;
      const b = textarea.selectionEnd;
      const beforeText = textarea.value.slice(0, a);
      const lead = beforeText === "" || beforeText.endsWith("\n\n") ? "" : beforeText.endsWith("\n") ? "\n" : "\n\n";
      textarea.setRangeText(lead + text + "\n", a, b, "end");
      textarea.focus();
      update();
    };
    tool("H2", "heading", () => prefixLines("## "));
    tool("H3", "small heading", () => prefixLines("### "));
    tool("B", "bold", () => wrapSel("**"));
    tool("I", "italic", () => wrapSel("*"));
    tool("code", "inline code", () => wrapSel("`"));
    tool("```", "code block", () => {
      const a = textarea.selectionStart;
      const b = textarea.selectionEnd;
      const picked = textarea.value.slice(a, b) || "code";
      textarea.setRangeText(`\`\`\`\n${picked}\n\`\`\`\n`, a, b, "end");
      textarea.focus();
      update();
    });
    tool("list", "bullet list", () => prefixLines("- "));
    tool("1.", "numbered list", () => prefixLines("1. "));
    tool("quote", "quote", () => prefixLines("> "));
    tool("link", "link", () => wrapSel("[", "](https://)", "link text"));
    tool("image", "image by url", () => insertBlock("![image description](https://)"));
    const uploadBtn = tool("upload image", "upload an image to the repo and insert it", () => fileEl.click());
    const fileEl = make("input");
    fileEl.type = "file";
    fileEl.accept = "image/*";
    fileEl.hidden = true;
    fileEl.addEventListener("change", async () => {
      const file = fileEl.files?.[0];
      fileEl.value = "";
      if (!file) return;
      uploadBtn.disabled = true;
      setStatus("uploading image…");
      try {
        const url = await uploadImage(file);
        insertBlock(`![${file.name.replace(/[[\]]/g, "")}](${url})`);
        setStatus("image uploaded · draft saved locally");
      } catch (error) {
        setStatus(error.message || "upload failed", true);
        if (!publishTarget().token) settings.hidden = false;
      } finally {
        uploadBtn.disabled = false;
      }
    });

    const main = make("div", "bw-main");
    main.append(textarea, preview);

    const actions = make("div", "bw-actions");
    const saveDraft = make("button", "bw-btn", "save draft");
    saveDraft.type = "button";
    const publish = make("button", "bw-btn is-primary", state.published ? "update post" : "publish post");
    publish.type = "button";
    const remove = make("button", "bw-btn is-danger", "delete post");
    remove.type = "button";
    remove.hidden = !state.published;
    actions.append(saveDraft, publish, remove);

    const settings = make("div", "bw-settings");
    settings.hidden = true;
    const sField = (label, name, type = "text", placeholder = "") => {
      const wrap = make("label", "bw-field");
      wrap.append(make("span", "bw-label", label));
      const el = make("input", "bw-input");
      el.type = type;
      el.name = name;
      el.placeholder = placeholder;
      el.autocomplete = "off";
      el.spellcheck = false;
      wrap.append(el);
      settings.append(wrap);
      return el;
    };
    const target0 = publishTarget();
    const repoEl = sField("repo", "repo", "text", "owner/repo");
    const branchEl = sField("branch", "branch", "text", "main");
    const pathEl = sField("path", "path", "text", "blog/posts.json");
    const tokenEl = sField("token", "token", "password", "github_pat_…");
    repoEl.value = target0.repo;
    branchEl.value = target0.branch;
    pathEl.value = target0.path;
    tokenEl.value = target0.token;
    const settingsNote = make("p", "bw-note", "Use a fine-grained GitHub token with Contents read/write on this repo only. It stays in this browser and is never committed.");
    const settingsRow = make("div", "bw-actions");
    const saveSettings = make("button", "bw-btn is-primary", "save settings");
    saveSettings.type = "button";
    const lockBtn = make("button", "bw-btn is-danger", "lock this browser");
    lockBtn.type = "button";
    lockBtn.title = "forget the token and owner mode on this browser";
    lockBtn.addEventListener("click", () => {
      lockOwner();
      closeWriter();
      onChange();
    });
    settingsRow.append(saveSettings, lockBtn);
    settings.append(repoEl.closest(".bw-field"), branchEl.closest(".bw-field"), pathEl.closest(".bw-field"), tokenEl.closest(".bw-field"), settingsNote, settingsRow);
    // reorder fields: one row of four inputs looks better in grid
    settings.classList.add("is-grid");
    const saveSettingsNow = () => {
      store.set("publish", { repo: repoEl.value.trim(), branch: branchEl.value.trim() || "main", path: pathEl.value.trim() || "blog/posts.json", token: tokenEl.value.trim() });
      unlockOwner();
      settings.hidden = true;
      const target = publishTarget();
      setStatus(target.token && target.repo ? `publishing to ${target.repo} · ${target.branch}` : "settings saved · token still missing", !(target.token && target.repo));
    };
    saveSettings.addEventListener("click", saveSettingsNow);

    const collect = () => ({
      slug: state.slug || (titleEl.value.trim() ? slugify(titleEl.value) : ""),
      title: titleEl.value.trim(),
      date: dateEl.value || isoDate(),
      tags: tagsEl.value,
      excerpt: excerptEl.value.trim(),
      body: textarea.value,
    });

    const saveDraftLocal = () => {
      const data = collect();
      if (!state.slug && data.title.trim()) data.slug = slugify(data.title);
      store.set("draft", { ...data, savedAt: new Date().toISOString() });
      if (!status.classList.contains("is-err") && !status.textContent.startsWith("publishing")) {
        const time = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
        setStatus(`draft saved locally · ${time}`);
      }
    };

    function update(initial = false) {
      preview.innerHTML = textarea.value.trim() ? renderMarkdown(textarea.value) : '<p class="bw-empty">Preview shows here while you write.</p>';
      pathLabel.textContent = `~/blog/posts/${state.slug || slugify(titleEl.value) || "new"}.md`;
      if (initial) return;
      clearTimeout(draftTimer);
      draftTimer = setTimeout(saveDraftLocal, 600);
    }

    const runPublish = async () => {
      const post = collect();
      if (!post.title) {
        setStatus("add a title first", true);
        titleEl.focus();
        return;
      }
      if (!post.body.trim()) {
        setStatus("write something first", true);
        textarea.focus();
        return;
      }
      publish.disabled = true;
      saveDraft.disabled = true;
      setStatus("publishing…");
      try {
        const saved = await publishPost({ ...post, slug: state.slug });
        state.slug = saved.slug;
        state.published = true;
        remove.hidden = false;
        publish.textContent = "update post";
        store.set("draft", null);
        setStatus(`published · ${new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`);
      } catch (error) {
        setStatus(error.message || "publish failed", true);
        if (!publishTarget().token || !publishTarget().repo) settings.hidden = false;
      } finally {
        publish.disabled = false;
        saveDraft.disabled = false;
        update(true);
      }
    };

    const runDelete = async () => {
      if (!state.slug) return;
      if (!confirm(`Delete "${titleEl.value.trim() || state.slug}"? This removes it from the repo.`)) return;
      remove.disabled = true;
      setStatus("deleting…");
      try {
        await removePost(state.slug);
        store.set("draft", null);
        closeWriter();
      } catch (error) {
        setStatus(error.message || "delete failed", true);
        remove.disabled = false;
      }
    };

    saveDraft.addEventListener("click", () => {
      saveDraftLocal();
      setStatus("draft saved locally");
    });
    publish.addEventListener("click", runPublish);
    remove.addEventListener("click", runDelete);
    gear.addEventListener("click", () => {
      settings.hidden = !settings.hidden;
    });
    close.addEventListener("click", closeWriter);
    overlay.addEventListener("mousedown", (event) => {
      if (event.target === overlay) closeWriter();
    });
    overlay.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        saveDraftLocal();
        closeWriter();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        saveDraftLocal();
        setStatus("draft saved locally");
      } else if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        runPublish();
      }
    });
    textarea.addEventListener("keydown", (event) => {
      if (event.key === "Tab") {
        event.preventDefault();
        const a = textarea.selectionStart;
        const b = textarea.selectionEnd;
        textarea.setRangeText("  ", a, b, "end");
        update();
      }
    });
    for (const el of [titleEl, dateEl, tagsEl, excerptEl, textarea]) el.addEventListener("input", () => update());

    panel.append(top, fields, tools, main, actions, settings);
    overlay.append(panel);
    document.body.append(overlay);
    writer = { overlay };
    update(true);
    if (!publishTarget().token || !publishTarget().repo) {
      setStatus("tip: open settings to set repo + GitHub token before publishing");
    }
    titleEl.focus({ preventScroll: true });
  }

  return {
    list: () => posts,
    get: (slug) => posts.find((post) => post.slug === slug) || null,
    refresh,
    entryFor,
    renderArticle,
    openWriter,
    closeWriter,
    isWriting: () => Boolean(writer),
    isOwner,
    unlockOwner,
    lockOwner,
    publishTarget,
    formatDate,
  };
}
