import { createArchive } from "./archive.js";
import { createWatch } from "./watch.js";
import { createBar } from "./bar.js";
import { createWheel } from "./wheel.js";
import { createTerminal } from "./terminal.js";
import { createBlueprint } from "./blueprint.js";
import { createTips } from "./tip.js";
import { createLightbox, zoomButton } from "./lightbox.js";
import { createBlog } from "./blog.js";
import { readMinutes } from "./markdown.js";

const $ = (selector) => document.querySelector(selector);
const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const key = (value) => String(value).toLowerCase().replace(/[^a-z0-9]/g, "");
const fmt = (value) => Math.round(value).toLocaleString("en-US").replace(/,/g, "'");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const narrow = matchMedia("(max-width: 700px)");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const editor = $(".editor");
const wheelHost = $(".wheel");
const buffer = $(".buffer");
const winbar = $(".winbar");
const tabline = $(".tabline");
const tabFile = $(".tab-file");
const tabToggle = $(".tab-toggle");
const barHost = $(".bar");
const cmdNode = $(".bar .cmd");

const load = (url) =>
  fetch(url).then((response) => {
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    return response.json();
  });
const [content, themeData, snapshot, stack, months] = await Promise.all([load("content.json"), load("../themes.json"), load("../hackerone-snapshot.json"), load("stack.json").catch(() => null), load("months.json").catch(() => null)]);
const themes = themeData.themes;
const palettes = new Map(content.palettes.map((theme) => [key(theme.name), theme]));
const days = snapshot.contributions.days;
const blog = createBlog({ content, prefix: "amnx", onChange: () => refreshView() });

const fileLabel = (image, index) => {
  const base = image.source.split("/").pop().split("?")[0];
  if (!/^[0-9a-f-]{24,}(\.[a-z]+)?$/i.test(base)) return base;
  return image.alt && image.alt.length <= 40 ? image.alt : `image ${index + 1}`;
};
const hex = (value) => [1, 3, 5].map((k) => parseInt(value.slice(k, k + 2), 16));
const LINK_SLOTS = [3, 4, 5, 8];
const luminance = (value) => {
  const [r, g, b] = hex(value).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const lab = (value) => {
  const [r, g, b] = hex(value).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047);
  const y = f(r * 0.2126 + g * 0.7152 + b * 0.0722);
  const z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
const distance = (a, b) => {
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};
const chroma = (value) => Math.hypot(lab(value)[1], lab(value)[2]);
const mix = (a, b, t) => `#${hex(a).map((v, n) => Math.round(v * (1 - t) + hex(b)[n] * t).toString(16).padStart(2, "0")).join("")}`;

const DEFAULT_THEME = "phosphor";
const THEME_KEY = "amnx.scheme";
const WORM_KEY = "amnx.worm";
let currentTheme = DEFAULT_THEME;
let openEntry = null;
let booted = false;
let cleanup = null;
let typingToken = 0;
let clearTimer = 0;
let command = null;
let watch = null;
let wheel = null;
let hero = null;
let typingBar = false;
let typingTerm = false;

function applyTheme(name, remember = false) {
  const theme = palettes.get(key(name));
  if (!theme) return false;
  const fg = theme.fg || theme.kinds.text;
  const vars = {
    "--bg": theme.bg,
    "--ink": fg,
    "--dim": theme.kinds.comment || mix(fg, theme.bg, 0.55),
    "--accent": theme.accent,
    "--line": theme.cursorline || mix(fg, theme.bg, 0.9),
    "--kw": theme.kinds.keyword,
    "--str": theme.kinds.string,
    "--fn": theme.kinds.function,
    "--ty": theme.kinds.type,
    "--num": theme.kinds.number,
    "--chrome": mix(fg, theme.bg, 0.3),
    "--color1": theme.color1,
  };
  (theme.ansi || []).forEach((value, n) => {
    vars[`--color${n}`] = value;
  });
  const links = LINK_SLOTS.map((n) => theme.ansi?.[n]).filter((value) => value && contrast(value, theme.bg) >= 3 && distance(value, fg) >= 15);
  vars["--link"] = links.sort((a, b) => chroma(b) - chroma(a))[0] || fg;
  for (const [name, value] of Object.entries(vars)) if (value) document.body.style.setProperty(name, value);
  document.documentElement.style.colorScheme = theme.light ? "light" : "dark";
  currentTheme = key(name);
  hero?.recolor?.();
  watch?.recolor();
  wheel?.recolor();
  bar?.recolor();
  if (remember) {
    try {
      localStorage.setItem(THEME_KEY, currentTheme);
    } catch {}
  }
  return true;
}

const about = (() => {
  const lines = content.about.lines;
  const links = lines.map((line) => line.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/)).filter(Boolean).map((m) => ({ name: m[1].toLowerCase(), url: m[2] }));
  const text = lines.filter((line) => line.trim() && !/^#|^\[/.test(line));
  return { name: content.about.repo, bio: text, links };
})();

const projectEntries = content.projects.map((project) => ({ id: project.repo, label: project.repo, kind: "project", data: project, section: project.section || null, parent: null }));
const workProjects = projectEntries.filter((entry) => entry.section === "work");
const shipped = themes.filter((theme) => theme.included);
const entries = [
  { id: "about", label: "whoami", kind: "about", tile: "about" },
  ...projectEntries.filter((entry) => !entry.parent && entry.section !== "work"),
  { id: "work", label: "work/", kind: "work", tile: "work" },
  { id: "talks", label: "talks/", kind: "talks", tile: "talks" },
  ...((content.content?.items || []).length ? [{ id: "content", label: "content/", kind: "content", tile: "content" }] : []),
  { id: "blog", label: "blog/", kind: "blog", tile: "blog" },
  ...(stack ? [{ id: "arsenal", label: "arsenal/", kind: "stack", tile: "stack" }] : []),
  { id: "themes", label: "themes/", kind: "themes", tile: "themes" },
  ...workProjects,
];
const items = entries.filter((entry) => !entry.parent && entry.section !== "work").map((entry) =>
  entry.kind === "project" ? { entry, label: entry.label, src: entry.data.images[0]?.file, pushed: entry.data.pushed } : { entry, label: entry.label, tile: entry.tile },
);

const bar = createBar(barHost);
let seenAt = 0;
function loadSeen() {
  if (document.hidden || Date.now() - seenAt < 600e3) return;
  seenAt = Date.now();
  load("/api/seen")
    .then((data) => bar.setSeen(data))
    .catch(() => {});
}
function markSeen() {
  let timer = 0;
  const arm = () => {
    clearTimeout(timer);
    if (document.hidden) return;
    timer = setTimeout(() => {
      if (document.hidden) return;
      document.removeEventListener("visibilitychange", arm);
      navigator.sendBeacon?.("/api/seen");
    }, 1000);
  };
  document.addEventListener("visibilitychange", arm);
  arm();
}
document.addEventListener("visibilitychange", loadSeen);
loadSeen();
markSeen();
const KEYS = { wide: "↑↓ project · ←→ shot · ↩ enter · : cmd", touch: "swipe the wheel · tap to open", closed: "tap ~/hunt ↓ to browse" };
const paintKeys = () => bar.setKeys(narrow.matches ? (editor.classList.contains("is-tree-open") ? KEYS.touch : KEYS.closed) : matchMedia("(pointer: fine)").matches ? KEYS.wide : KEYS.touch);
paintKeys();

function paintTyping() {
  bar.setTyping(typingBar || typingTerm);
}

const lightbox = createLightbox({ onOpen: () => tips.hide() });
const terminal = createTerminal(buffer, {
  lightbox,
  get watch() {
    return watch;
  },
  onTyping(on) {
    typingTerm = on;
    paintTyping();
  },
});

function clearSoon(ms = 2400) {
  clearTimeout(clearTimer);
  clearTimer = setTimeout(() => {
    if (command === null && !typingBar) cmdNode.textContent = "";
  }, ms);
}

async function typeCmd(text, pace = 11) {
  const token = ++typingToken;
  clearTimeout(clearTimer);
  typingBar = true;
  barHost.classList.add("is-typing");
  paintTyping();
  try {
    if (reduced.matches) cmdNode.textContent = text;
    else {
      cmdNode.textContent = "";
      for (let n = 1; n <= text.length; n++) {
        if (token !== typingToken) return;
        cmdNode.textContent = text.slice(0, n);
        watch?.pressChar(text[n - 1]);
        const rect = cmdNode.getBoundingClientRect();
        if (rect.width) watch?.focus(rect.right + 4, rect.top + rect.height / 2);
        await sleep(pace);
      }
    }
    await sleep(160);
    if (token !== typingToken) return;
    watch?.pressKey("Enter");
  } finally {
    if (token === typingToken) {
      typingBar = false;
      barHost.classList.remove("is-typing");
      paintTyping();
      clearSoon();
    }
  }
}

function say(text) {
  typingToken++;
  typingBar = false;
  barHost.classList.remove("is-typing");
  paintTyping();
  cmdNode.textContent = text;
  clearSoon(text ? 3200 : 0);
}

const GAUGE = 16;

const filledOf = (share, cells) => (share > 0 ? Math.max(1, Math.min(cells, Math.round(share * cells))) : 0);

function gauge(share, used) {
  const cells = room(used);
  const filled = filledOf(share, cells);
  const on = () => {
    const bar = make("span", "t-gauge", "█".repeat(filled));
    bar.dataset.share = share;
    bar.dataset.used = used;
    return bar;
  };
  return [{ node: on }, ["░".repeat(cells - filled), "t-gauge-off"]];
}

function refit() {
  for (const bar of buffer.querySelectorAll(".t-gauge[data-used]")) {
    const off = bar.nextElementSibling;
    const cells = room(Number(bar.dataset.used));
    if (!off || bar.textContent.length + off.textContent.length === cells) continue;
    const filled = filledOf(Number(bar.dataset.share), cells);
    bar.textContent = "█".repeat(filled);
    off.textContent = "░".repeat(cells - filled);
  }
}

const pad = (label) => label.padEnd(9);
const num = (value) => (value == null ? "—".padStart(6) : fmt(value).padStart(6));
const fact = (label, value, extra = []) => ({ segments: [[pad(label), "t-key"], [num(value), "md-num"], ...extra] });
const month = (iso) => iso.slice(0, 7);

function starShare(stars) {
  const total = snapshot.stars?.total || 0;
  if (!total) return { share: 0, note: "" };
  const share = Math.round((stars / total) * 100);
  return { share: share || (stars ? 0.5 : 0), note: `  ${share || (stars ? "<1" : 0)}% of all stars` };
}

function room(used) {
  const style = getComputedStyle(buffer);
  const cell = parseFloat(style.getPropertyValue("--cell-w")) || 7.2;
  const chars = Math.floor((buffer.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 1) / cell) - 3;
  return Math.max(6, Math.min(GAUGE, chars - used));
}

function projectSpec(project) {
  const { share, note } = starShare(project.stars || 0);
  const inWork = project.section === "work";
  const hasStats = [project.stars, project.forks, project.watchers, project.commits, project.files, project.created, project.pushed, project.license, ...Object.values(project.counts || {})].some((value) => value != null);
  const out = [
    { segments: [[project.repo, "md-h md-h1"]] },
    ...(project.description ? [{ segments: [project.description], className: "t-dim" }] : []),
    ...(hasStats
      ? [
          { segments: [" "] },
          fact("stars", project.stars, project.stars == null ? [] : ["  ", ...gauge(share / 100, 17 + note.length), ...(note ? [[note, "t-dim"]] : [])]),
          fact("forks", project.forks),
          fact("watch", project.watchers),
          fact("commits", project.commits),
          ...Object.entries(project.counts || {}).map(([name, value]) => fact(name, value)),
          fact("files", project.files),
          { segments: [[pad("lang"), "t-key"], [project.language || "—", "md-code"], ...(project.license ? [["  " + project.license, "t-dim"]] : [])] },
          { segments: [[pad("since"), "t-key"], project.created || "—", ["  pushed ", "t-dim"], project.pushed || "—"] },
        ]
      : []),
  ];
  const url = project.url;
  return {
    cwd: `${inWork ? "~/work" : "~/hunt"}/${project.repo}`,
    branch: inWork ? null : project.branch || "main",
    shots: project.images.map((image, index) => ({ ...image, repo: project.repo, file: image.file, name: image.label || fileLabel(image, index) })),
    blocks: [
      { cmd: `fetch ${project.repo}`, out },
      ...(project.images.length ? [{ cmd: "ls shots/", viewer: true }] : []),
      ...(url ? [{ cmd: `open ${url.replace(/^https:\/\//, "")}`, link: { text: url.replace(/^https:\/\//, ""), href: url } }] : []),
    ],
  };
}

function calendarBlock() {
  return { cmd: `hunt --log ${snapshot.contributions.from.slice(0, 4)}`, calendar: { days, months: months && months.from === snapshot.contributions.from && months.to === snapshot.contributions.to ? months.months : [], done: `// done · ${new Set(days.map((day) => day.date.slice(0, 7))).size} months · ${fmt(snapshot.contributions.total)} commits logged` } };
}

function aboutSpec() {
  return {
    cwd: "~",
    branch: null,
    hero: (host) =>
      createBlueprint(host, {
        points: snapshot.contributions.total,
        from: snapshot.contributions.from,
        to: snapshot.contributions.to,
        owner: about.name,
        family: false,
      }),
    blocks: [
      {
        cmd: "whoami",
        out: [
          ...about.bio.map((line) => ({ segments: [line], className: "t-dim" })),
        ],
      },
      {
        cmd: `dossier ${snapshot.hacker.handle}`,
        out: [
          { segments: [[pad("handle"), "t-key"], snapshot.hacker.handle, ["  · " + snapshot.hacker.bio, "t-dim"]] },
          ...(snapshot.handles ? [{ segments: [[pad("platforms"), "t-key"], Object.entries(snapshot.handles).map(([name, value]) => `${name} @${value}`).join(" · ")] }] : []),
          fact("reputation", snapshot.hacker.reputation, [["  hackerone", "t-dim"]]),
          { segments: [[pad("member"), "t-key"], snapshot.hacker.memberSince, ["  hackerone account", "t-dim"]] },
          fact("commits", snapshot.contributions.total, [[`  ${snapshot.contributions.from} → ${snapshot.contributions.to}`, "t-dim"]]),
          fact("repos", snapshot.stars.repositoryCount, [["  github · " + fmt(snapshot.stars.total) + " stars", "t-dim"]]),
        ],
      },
      { cmd: "ls links/", out: [{ segments: about.links.flatMap((link, k) => [...(k ? ["   "] : []), [link.name, "", link.url]]) }] },
      ...(stack ? [] : [calendarBlock()]),
    ],
  };
}

function stackSpec() {
  const cols = narrow.matches ? 2 : 3;
  const unit = (l) => ` repo${l.repos === 1 ? "" : "s"}`;
  const used = Math.max(0, ...stack.languages.map((l) => 3 + Math.max(11, l.name.length) + 4 + unit(l).length));
  const lang = stack.languages.map((l) => ({ segments: [{ icon: l.icon, letter: l.name }, " ", [l.name.padEnd(11), "md-code"], ...gauge(l.repos / stack.repos, used), [String(l.repos).padStart(4), "md-num"], [unit(l), "t-dim"]] }));
  const grid = (list, width) => {
    const rows = [];
    for (let k = 0; k < list.length; k += cols) {
      rows.push({
        segments: list.slice(k, k + cols).flatMap((tool, j) => [...(j ? ["  "] : []), { icon: tool.icon, letter: tool.name }, " ", [tool.name.padEnd(width)]]),
      });
    }
    return rows;
  };
  return {
    cwd: "~",
    branch: null,
    blocks: [
      ...(stack.skills?.length ? [{ cmd: "arsenal --skills", out: stack.skills.map((skill) => ({ segments: [["· ", "t-dim"], [skill, "md-code"]] })) }] : []),
      { cmd: "arsenal --languages", out: lang },
      {
        cmd: "arsenal --tools",
        out: [...grid(stack.tools, 12), { segments: ["curated toolset · listed by the owner"], className: "t-dim" }],
      },
      ...(stack.ai?.length ? [{ cmd: "arsenal --ai-tools", out: [...grid(stack.ai, 12), { segments: ["listed by the owner"], className: "t-dim" }] }] : []),
      calendarBlock(),
    ],
  };
}


function themesSpec() {
  const out = [{ segments: [[pad("palettes"), "t-key"], [String(themes.length), "md-num"], ["  click one to recolor the editor", "t-dim"]] }];
  return {
    cwd: "~/themes",
    branch: null,
    blocks: [
      { cmd: "fetch themes/", out },
      {
        cmd: "git log --graph themes/",
        mount(host) {
          const archive = createArchive(host, themes, {
            stats: content.themeStats || {},
            thumbs: content.themeThumbs || {},
            current: themes.find((theme) => key(theme.slug) === currentTheme)?.slug,
            viewport: buffer,
            lightbox,
            onPick(theme) {
              if (applyTheme(theme.slug, true)) typeCmd(`:colorscheme ${key(theme.slug)}`);
            },
          });
          return archive.destroy;
        },
      },
    ],
  };
}

function openShots(project, index, frames) {
  lightbox.open({
    items: project.images.map((image, k) => ({
      src: image.file,
      alt: `${project.name || project.repo} workflow ${k + 1}`,
      left: [[`${project.name || project.repo} · `], [image.file.split("/").pop(), "lb-b"]],
      right: [[matchMedia("(pointer: fine)").matches ? "esc" : "tap closes"]],
    })),
    index,
    from: (k) => frames[k]?.getBoundingClientRect() || null,
  });
}

function inlineShots(host, project) {
  const frames = project.images.map((image, index) => {
    const figure = make("figure", "term-shot");
    const cap = make("figcaption");
    cap.append(make("span", "t-name", image.file.split("/").pop() || `shot ${index + 1}`), make("span", "t-help", "click to zoom"));
    const frame = make("div", "frame");
    const img = make("img");
    img.alt = project.images.length > 1 ? `${project.name || project.repo} screenshot ${index + 1}` : `${project.name || project.repo} workflow`;
    img.decoding = "async";
    img.draggable = false;
    img.className = "is-on";
    img.src = image.file;
    const lens = zoomButton("t-zoom");
    frame.append(img, lens);
    frame.addEventListener("click", (event) => {
      if (event.target.closest("button")) return;
      openShots(project, index, frames);
    });
    lens.addEventListener("click", () => openShots(project, index, frames));
    figure.append(cap, frame);
    host.append(figure);
    return frame;
  });
}

const WHEN_W = 24;
function workSpec() {
  const list = content.work || [];
  const jobs = list.filter((item) => item.kind !== "talk");
  const projects = workProjects.map((entry) => entry.data);
  const out = list.filter((item) => item.kind !== "talk").flatMap((item) => [
    { segments: [[item.when.padEnd(WHEN_W), "t-dim"], item.url ? [item.title, "", item.url] : [item.title, "t-key"], ...(item.org ? [["  @ " + item.org, "t-dim"]] : []), ...(item.where ? [["  · " + item.where, "t-dim"]] : [])] },
    { segments: [[" ".repeat(WHEN_W)], [item.desc || ""]], className: "t-hang" },
  ]);
  return {
    cwd: "~/work",
    branch: null,
    blocks: [
      { cmd: "fetch work/", out: [fact("entries", jobs.length), fact("projects", projects.length), fact("programs", jobs.filter((item) => /summer of|google summer/i.test(item.title)).length)] },
      { cmd: "git log --format='%ad  %s' work/", out },
      ...projects.map((project) => ({
        cmd: `cat projects/${project.repo}`,
        out: [
          { segments: [[project.name || project.repo, "", `#${project.repo}`], ...(project.tag ? [["  · " + project.tag, "t-dim"]] : [])] },
          ...(project.description ? [{ segments: [project.description], className: "t-dim" }] : []),
        ],
        mount: project.images.length ? (host) => inlineShots(host, project) : undefined,
      })),
    ],
  };
}

function talksSpec() {
  const list = content.talks || [];
  const out = list.flatMap((talk) => [
    { segments: [[talk.when.padEnd(10), "t-dim"], talk.url ? [talk.name, "", talk.url] : [talk.name, "t-key"], ["  · " + talk.place, "t-dim"]] },
    { segments: [[" ".repeat(10)], [talk.desc || ""]], className: "t-hang" },
  ]);
  return {
    cwd: "~/talks",
    branch: null,
    blocks: [
      { cmd: "fetch talks/", out: [fact("talks", list.length), { segments: [[pad("places"), "t-key"], [[...new Set(list.map((talk) => talk.place.split(", ").pop()))].join(", ")]] }] },
      { cmd: "git log --format='%ad  %s' talks/", out },
      {
        cmd: "ls photos/",
        mount(host) {
          const cards = list.map((talk) => ({ repo: talk.name, slug: talk.name, name: talk.name, description: talk.place, included: false, palette: [], note: talk.when }));
          const archive = createArchive(host, cards, {
            stats: {},
            thumbs: Object.fromEntries(list.map((talk) => [talk.name, talk.photo])),
            current: "",
            viewport: buffer,
            lightbox,
            onPick(card) {
              const talk = list.find((item) => item.name === card.slug);
              if (talk?.url) window.open(talk.url, "_blank", "noopener");
            },
          });
          return archive.destroy;
        },
      },
    ],
  };
}

function contentSpec() {
  const data = content.content || {};
  const list = data.items || [];
  const out = list.flatMap((item) => [
    { segments: [[(item.kind || "video").toLowerCase().padEnd(10), "t-dim"], item.url ? [item.title, "", item.url] : [item.title, "t-key"]] },
    ...(item.desc ? [{ segments: [[" ".repeat(10)], [item.desc]], className: "t-hang" }] : []),
  ]);
  const channel = data.channel || "";
  return {
    cwd: "~/content",
    branch: null,
    blocks: [
      {
        cmd: "fetch content/",
        out: [fact("items", list.length), ...(channel ? [{ segments: [[pad("channel"), "t-key"], [channel.replace(/^https:\/\//, ""), "", channel]] }] : [])],
      },
      { cmd: "git log --format='%ad  %s' content/", out: out.length ? out : [{ segments: ["no content yet"], className: "t-dim" }] },
    ],
  };
}

function postSpec(post) {
  return {
    cwd: "~/blog",
    branch: null,
    blocks: [
      {
        cmd: `cat posts/${post.slug}.md`,
        mount(host) {
          return blog.renderArticle(host, post);
        },
      },
    ],
  };
}

function blogSpec() {
  const list = [...blog.list()].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  const latest = list.map((post) => post.date).filter(Boolean).sort().at(-1);
  const tags = [...new Set(list.flatMap((post) => post.tags || []))];
  const out = list.length
    ? list.flatMap((post) => [
        { segments: [[String(post.date || "").padEnd(12), "t-dim"], [post.title, "t-post-title", `#blog/${post.slug}`]], className: "t-post-head" },
        ...(post.excerpt ? [{ segments: [[post.excerpt, "t-dim"]], className: "t-post-sub" }] : []),
        ...(post.tags?.length ? [{ segments: [["#" + post.tags.join("  #"), "t-post-tags"]], className: "t-post-sub" }] : []),
      ])
    : [{ segments: [["no posts yet", "t-dim"]] }];
  return {
    cwd: "~/blog",
    branch: null,
    blocks: [
      {
        cmd: "blog --list",
        out: [
          fact("posts", list.length),
          ...(tags.length ? [fact("tags", tags.length)] : []),
          { segments: [[pad("updated"), "t-key"], [latest || "—", "t-dim"]] },
        ],
      },
      {
        cmd: "ls posts/",
        out: [...out, ...(list.length ? [{ segments: [["↳ click a post title to read it · full screen and share are inside", "t-dim"]], className: "t-post-tip" }] : [])],
      },
      ...(blog.isOwner()
        ? [
            {
              cmd: "blog --new",
              mount(host) {
                const write = make("button", "t-btn", "✎ write a post");
                write.type = "button";
                write.addEventListener("click", () => blog.openWriter(null));
                const hint = make("span", "t-btn-hint", "  markdown · live preview · publish to github");
                const row = make("p", "t-btn-row");
                row.append(write, hint);
                host.append(row);
                return () => {};
              },
            },
          ]
        : []),
    ],
  };
}

function textOf(entry) {
  if (entry.kind === "work") return [...(content.work || []).map((item) => `${item.title} ${item.org || ""} ${item.desc || ""}`), ...workProjects.map((item) => `${item.data.name || item.data.repo} ${item.data.description || ""}`)].join(" ");
  if (entry.kind === "talks") return (content.talks || []).map((item) => `${item.name} ${item.place} ${item.desc || ""}`).join(" ");
  if (entry.kind === "blog") return blog.list().map((post) => `${post.title} ${post.tags.join(" ")} ${post.excerpt}`).join(" ");
  if (entry.kind === "post") return `${entry.data.title} ${entry.data.body}`;
  if (entry.kind === "project") return [entry.data.repo, entry.data.description, entry.data.language, entry.data.lines.join(" ")].join(" ");
  if (entry.kind === "content") return ((content.content?.items) || []).map((item) => `${item.title} ${item.desc || ""}`).join(" ");
  if (entry.kind === "about") return content.about.lines.join(" ");
  if (entry.kind === "themes") return themes.map((theme) => `${theme.name} ${theme.description}`).join(" ");
  return [...stack.languages, ...stack.tools, ...(stack.ai || [])].map((item) => item.name).concat(stack.skills || []).join(" ");
}

function barView(entry) {
  if (entry.kind === "project") {
    const p = entry.data;
    const has = [p.stars, p.forks, p.watchers].some((value) => value != null);
    if (!has) return p.stack?.length ? [["STACK", p.stack.join(" · ")]] : [];
    const show = (value) => (value == null ? "—" : fmt(value));
    return [["STARS", show(p.stars)], ["FORKS", show(p.forks)], ["WATCH", show(p.watchers)]];
  }
  if (entry.kind === "themes") return [["THEMES", String(themes.length)], ["BUILT-IN", String(themes.filter((theme) => theme.included).length)]];
  if (entry.kind === "work") return [["ROLES", String((content.work || []).filter((item) => item.kind !== "talk").length)], ["PROJECTS", String(workProjects.length)]];
  if (entry.kind === "talks") return [["TALKS", String((content.talks || []).length)]];
  if (entry.kind === "content") return [["ITEMS", String((content.content?.items || []).length)], ["PLATFORM", "YouTube"]];
  if (entry.kind === "blog") return [["POSTS", String(blog.list().length)]];
  if (entry.kind === "post") return [["READ", `${readMinutes(entry.data.body)} MIN`], ["DATE", entry.data.date || "—"]];
  if (entry.kind === "stack") return [["LANGS", String(stack.languages.length)], ["TOOLS", String(stack.tools.length)], ["SKILLS", String(stack.skills?.length ?? 0)]];
  return [["REP", fmt(snapshot.hacker.reputation)], ["HANDLE", snapshot.hacker.handle.toUpperCase()], ["COMMITS", fmt(snapshot.contributions.total)]];
}

function refreshView() {
  const entry = openEntry;
  if (!entry) return;
  if (entry.kind === "blog") open(entry, true);
  else if (entry.kind === "post") {
    const id = entry.id;
    const fresh = blog.get(entry.data.slug);
    if (fresh) open(blog.entryFor(id), true);
    else open(entries.find((candidate) => candidate.kind === "blog"), true);
  }
}

function open(entry, force = false) {
  if (entry === openEntry && !force) return;
  if (cleanup) cleanup();
  cleanup = null;
  hero = null;
  openEntry = entry;
  if (entry.parent) lastChild = entry.id;
  history.replaceState(null, "", `#${entry.id}`);
  buffer.scrollTop = 0;
  buffer.dataset.kind = entry.kind;
  watch?.setText(textOf(entry));
  bar.setView(barView(entry));
  if (entry.kind === "project") {
    const project = entry.data;
    winbar.textContent = `zsh — ${project.section === "work" ? "~/work" : "~/hunt"}/${project.repo}`;
    tabFile.textContent = `/${project.repo}`;
    terminal.show(projectSpec(project));
    cleanup = () => terminal.destroy();
  } else if (entry.kind === "about") {
    winbar.textContent = `zsh — ~ · ${about.name}`;
    tabFile.textContent = "/";
    hero = terminal.show(aboutSpec());
    cleanup = () => {
      terminal.destroy();
      hero = null;
    };
  } else if (entry.kind === "stack") {
    winbar.textContent = `zsh — ~ · arsenal`;
    tabFile.textContent = "/arsenal/";
    terminal.show(stackSpec());
    cleanup = () => terminal.destroy();
  } else if (entry.kind === "work") {
    const orgs = (content.work || []).map((w) => w.org).filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).slice(0, 4);
    winbar.textContent = orgs.length ? `work/ — ${orgs.join(" · ")}` : "work/";
    tabFile.textContent = "/work/";
    terminal.show(workSpec());
    cleanup = () => terminal.destroy();
  } else if (entry.kind === "talks") {
    winbar.textContent = `talks/ — ${(content.talks || []).length} talks`;
    tabFile.textContent = "/talks/";
    terminal.show(talksSpec());
    cleanup = () => terminal.destroy();
  } else if (entry.kind === "content") {
    const total = (content.content?.items || []).length;
    winbar.textContent = `content/ — ${total} item${total === 1 ? "" : "s"} · youtube`;
    tabFile.textContent = "/content/";
    terminal.show(contentSpec());
    cleanup = () => terminal.destroy();
  } else if (entry.kind === "blog") {
    const total = blog.list().length;
    winbar.textContent = `blog/ — ${total} post${total === 1 ? "" : "s"}`;
    tabFile.textContent = "/blog/";
    terminal.show(blogSpec());
    cleanup = () => terminal.destroy();
  } else if (entry.kind === "post") {
    winbar.textContent = `blog/ — ${entry.data.title}`;
    tabFile.textContent = `/blog/${entry.data.slug}`;
    terminal.show(postSpec(entry.data));
    cleanup = () => terminal.destroy();
  } else if (entry.kind === "themes") {
    const included = themes.filter((theme) => theme.included).length;
    winbar.textContent = `themes/ — ${themes.length} themes · ${included} built-in`;
    tabFile.textContent = "/themes/";
    terminal.show(themesSpec());
    cleanup = () => terminal.destroy();
    typeCmd(":e themes/");
  }
}

function openDrawer() {
  editor.classList.add("is-tree-open");
  tabline.setAttribute("aria-expanded", "true");
  tabToggle.textContent = "↑";
  paintKeys();
  requestAnimationFrame(() => wheel?.layout());
}

function closeDrawer() {
  editor.classList.remove("is-tree-open");
  tabline.setAttribute("aria-expanded", "false");
  tabToggle.textContent = "↓";
  paintKeys();
}

function paintFade() {
  const rest = narrow.matches ? buffer.scrollHeight - buffer.clientHeight - buffer.scrollTop - parseFloat(getComputedStyle(buffer).paddingBottom) : 0;
  buffer.classList.toggle("is-cut", rest > 1);
  buffer.style.setProperty("--fade", `${Math.round(Math.min(40, Math.max(0, rest)))}px`);
}

let fadeFrame = 0;
const queueFade = () => {
  if (fadeFrame) return;
  fadeFrame = requestAnimationFrame(() => {
    fadeFrame = 0;
    paintFade();
  });
};
new MutationObserver(queueFade).observe(buffer, { childList: true });
buffer.addEventListener("scroll", queueFade, { passive: true });
window.addEventListener("resize", queueFade);

let fitFrame = 0;
const queueFit = () => {
  if (fitFrame) return;
  fitFrame = requestAnimationFrame(() => {
    fitFrame = 0;
    refit();
  });
};
window.addEventListener("resize", queueFit);

tabline.addEventListener("click", () => (editor.classList.contains("is-tree-open") ? closeDrawer() : openDrawer()));

function findEntry(name) {
  const wanted = key(name.replace(/\/README\.md$/i, "").replace(/^~\/hunt\/?/, ""));
  if (!wanted || ["readmemd", "about", "whoami", "home"].includes(wanted)) return entries.find((entry) => entry.kind === "about");
  if (["git", "gitlog", "log"].includes(wanted)) return entries.find((entry) => entry.kind === "stack") || entries.find((entry) => entry.kind === "about");
  return entries.find((entry) => key(entry.id) === wanted || key(entry.label) === wanted);
}

let child = null;
let lastChild = "";
function goTo(entry) {
  const parent = entries.find((candidate) => candidate.id === entry.parent);
  const k = items.findIndex((item) => item.entry === (parent || entry));
  if (k < 0) {
    open(entry);
    return;
  }
  child = parent ? entry : null;
  wheel.select(k);
  wheel.commitNow();
  child = null;
  open(entry);
}

function schemes(name) {
  const wanted = key(name);
  if (!wanted) return [];
  if (palettes.has(wanted)) return [wanted];
  return [...palettes.keys()].filter((candidate) => candidate.startsWith(wanted));
}

function scheme(name) {
  const found = schemes(name);
  if (found.length === 1 && applyTheme(found[0], true)) return say(`:colorscheme ${found[0]}`);
  if (found.length > 1) return say(`E185: ${found.slice(0, 4).join(" · ")}${found.length > 4 ? " …" : ""}`);
  return say(`E185: Cannot find color scheme '${name}'`);
}

function run(text) {
  const [name, ...rest] = text.trim().split(/\s+/);
  const arg = rest.join(" ");
  if (!name) return say("");
  if (/^q(a|all)?!?$/.test(name) || name === "wq" || name === "x") {
    location.href = "/";
    return;
  }
  if (name === "colorscheme" || name === "colo" || name === "theme") {
    if (!arg) {
      if (name === "theme") return goTo(entries.find((entry) => entry.kind === "themes"));
      return say(currentTheme);
    }
    return scheme(arg);
  }
  if (name === "e" || name === "edit" || name === "cd") {
    if (arg === ".." && openEntry?.parent) return goTo(entries.find((entry) => entry.id === openEntry.parent));
    const entry = findEntry(arg);
    if (entry) {
      say("");
      return goTo(entry);
    }
    return say(`E484: Can't open file ${arg}`);
  }
  if (name === "Git" || name === "git") return goTo(entries.find((entry) => entry.kind === "stack") || entries.find((entry) => entry.kind === "about"));
  const entry = !arg && key(name) && findEntry(name);
  if (entry) {
    say("");
    return goTo(entry);
  }
  if (!arg && schemes(name).length) return scheme(name);
  return say(`E492: Not an editor command: ${text.trim()}`);
}

function startCommand() {
  typingToken++;
  clearTimeout(clearTimer);
  command = "";
  typingBar = false;
  barHost.classList.add("is-typing");
  cmdNode.textContent = ":";
}

function commandKey(event) {
  event.preventDefault();
  if (event.key === "Escape") {
    command = null;
    barHost.classList.remove("is-typing");
    say("");
  } else if (event.key === "Enter") {
    const text = command;
    command = null;
    barHost.classList.remove("is-typing");
    run(text);
  } else if (event.key === "Backspace") {
    if (!command) {
      command = null;
      barHost.classList.remove("is-typing");
      say("");
      return;
    }
    command = command.slice(0, -1);
    cmdNode.textContent = `:${command}`;
  } else if (event.key.length === 1) {
    command += event.key;
    cmdNode.textContent = `:${command}`;
  }
}

document.addEventListener("keydown", (event) => {
  if (event.target instanceof Element && event.target.closest(".bw, .rm")) return;
  if (!event.repeat) watch?.pressKey(event.code, event.shiftKey);
  if (event.ctrlKey || event.metaKey || event.altKey || !booted) return;
  if (command !== null) {
    commandKey(event);
    return;
  }
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest(".rack") || (target?.closest(".frame.is-xray") && ["Escape", "Enter", " "].includes(event.key))) return;
  if (event.key === ":") {
    event.preventDefault();
    startCommand();
    return;
  }
  const inBuffer = target && (target === buffer || buffer.contains(target));
  if (event.key === "Tab" && !event.shiftKey) {
    event.preventDefault();
    if (inBuffer) wheel.focus();
    else buffer.focus({ preventScroll: true });
    return;
  }
  if (inBuffer) {
    const scroller = buffer.querySelector(".arc") || buffer;
    const lines = { j: 13, ArrowDown: 13, k: -13, ArrowUp: -13, d: scroller.clientHeight / 2, u: -scroller.clientHeight / 2 };
    if (event.key in lines) {
      event.preventDefault();
      scroller.scrollBy({ top: lines[event.key] });
    } else if (event.key === "g") scroller.scrollTo({ top: 0 });
    else if (event.key === "G") scroller.scrollTo({ top: scroller.scrollHeight });
    else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      terminal.step(event.key === "ArrowRight" ? 1 : -1);
    } else if (event.key === " " && !target.closest("button, a") && terminal.toggle()) event.preventDefault();
    else if (event.key === "Enter" && !target.closest("button, a") && terminal.zoom()) event.preventDefault();
    else if (event.key === "h" || event.key === "Escape") wheel.focus();
    return;
  }
  if (target?.closest("a, button:not(.wheel-item)") && event.key === "Enter") return;
  if (event.key === "j" || event.key === "ArrowDown") {
    event.preventDefault();
    wheel.step(1);
  } else if (event.key === "k" || event.key === "ArrowUp") {
    event.preventDefault();
    wheel.step(-1);
  } else if (event.key === "l" || event.key === "ArrowRight") {
    event.preventDefault();
    terminal.step(1);
  } else if (event.key === "h" || event.key === "ArrowLeft") {
    event.preventDefault();
    terminal.step(-1);
  } else if (event.key === "Enter") {
    event.preventDefault();
    wheel.commitNow();
    const { item } = wheel.current();
    if (openEntry?.parent === item.entry.id) open(item.entry);
    if (openEntry?.kind === "talks") (buffer.querySelector(".arc-card") || buffer).focus({ preventScroll: true });
    else if (openEntry?.kind !== "themes") buffer.focus({ preventScroll: true });
    closeDrawer();
  } else if (event.key === "Escape") closeDrawer();
});

window.addEventListener("hashchange", () => {
  const id = decodeURIComponent(location.hash.slice(1));
  if (id === "blog/write") {
    blog.unlockOwner();
    history.replaceState(null, "", "#blog");
    const blogEntry = entries.find((item) => item.id === "blog");
    if (blogEntry) goTo(blogEntry);
    blog.openWriter(null);
    return;
  }
  const entry = entries.find((item) => item.id === id) || blog.entryFor(id);
  if (entry && entry !== openEntry) goTo(entry);
});

narrow.addEventListener("change", () => {
  closeDrawer();
  paintKeys();
});

const tips = createTips();
const family = { box: () => (openEntry?.kind === "about" && hero?.family?.()) || null, fire: (ms) => hero?.fire?.(ms) };
const den = $(".den");
let wormOn = false;
try {
  wormOn = localStorage.getItem(WORM_KEY) === "on";
} catch {}
const paintDen = () => {
  den.setAttribute("aria-pressed", String(wormOn));
  den.dataset.tip = wormOn ? "switch the worm off" : "wake the worm";
};
paintDen();
den.addEventListener("click", () => {
  wormOn = !wormOn;
  paintDen();
  watch?.setWorm(wormOn);
  try {
    if (wormOn) localStorage.setItem(WORM_KEY, "on");
    else localStorage.removeItem(WORM_KEY);
  } catch {}
});
watch = createWatch({ layer: $(".overlay"), deskHost: $(".desk"), eyeHost: $(".eye-host"), buffer, status: barHost, onState: (state) => bar.setState(state), family, den, wormOn });
let saved = null;
try {
  saved = localStorage.getItem(THEME_KEY);
} catch {}
applyTheme(saved && palettes.has(saved) ? saved : DEFAULT_THEME);

let hashId = decodeURIComponent(location.hash.slice(1));
const ownerWrite = hashId === "blog/write";
if (ownerWrite) {
  blog.unlockOwner();
  hashId = "blog";
}
if (hashId.startsWith("blog/")) await blog.refresh().catch(() => {});
const initialEntry = entries.find((entry) => entry.id === hashId) || blog.entryFor(hashId) || entries[0];
const initialItem = entryOf(initialEntry);
function entryOf(entry) {
  return entries.find((candidate) => candidate.id === entry.parent) || (entry.section === "work" ? entries.find((candidate) => candidate.kind === "work") : null) || entry;
}
wheel = createWheel(wheelHost, {
  items,
  days,
  palettes: content.palettes,
  stack,
  initial: Math.max(0, items.findIndex((item) => item.entry === initialItem)),
  onChange(item) {
    tabFile.textContent = `/${item.entry.kind === "project" ? item.entry.id : item.label}`;
  },
  onCommit(item) {
    if (!booted) return;
    open(child?.parent === item.entry.id ? child : item.entry);
    const center = wheel.centerOf();
    if (center) watch?.focus(center.x, center.y);
  },
  onPick(item) {
    if (openEntry?.parent === item.entry.id) open(item.entry);
    if (!narrow.matches) return;
    setTimeout(() => {
      wheel.commitNow();
      closeDrawer();
    }, reduced.matches ? 0 : 170);
  },
});
if (!reduced.matches) await typeCmd(":e ~/hunt", 18);
wheelHost.classList.add("is-in");
wheel.form();
booted = true;
child = initialEntry.parent ? initialEntry : null;
wheel.commitNow();
child = null;
if (!openEntry) {
  const { item } = wheel.current();
  open(item.entry);
}
if (openEntry !== initialEntry) open(initialEntry);
if (ownerWrite) {
  history.replaceState(null, "", "#blog");
  blog.openWriter(null);
}
blog.refresh().catch(() => {});
