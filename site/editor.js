import { createBar } from "./bar.js";
import { createTips } from "./tip.js";
import { createBlog } from "./blog.js";
import { readMinutes } from "./markdown.js";
import { createArtifacts } from "./artifacts.js";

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
const ovBack = $("#ovBack");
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

const DEFAULT_THEME = "crimson";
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
let terminal = null;
let lightbox = null;
let createWatch = null;
let createWheel = null;
let createTerminal = null;
let createLightbox = null;
let createArchive = null;
let zoomButton = null;
let enginePromise = null;
let engineInitial = 0;
let hero = null;
let typingBar = false;
let overviewArtifacts = null;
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
  syncThemeBar();
  overviewArtifacts?.recolor?.();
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
  return {
    name: content.about.name || content.about.repo,
    bio: text,
    story: content.about.story || [],
    focus: content.about.focus || [],
    roles: content.about.roles || [],
    links,
  };
})();

const projectEntries = content.projects.map((project) => ({ id: project.repo, label: project.repo, kind: "project", data: project, section: project.section || null, parent: null }));
const workProjects = projectEntries.filter((entry) => entry.section === "work");
const shipped = themes.filter((theme) => theme.included);
const entries = [
  { id: "overview", label: "overview", kind: "overview", tile: "about" },
  { id: "about", label: "whoami", kind: "about", tile: "about" },
  ...projectEntries.filter((entry) => !entry.parent && entry.section !== "work"),
  { id: "work", label: "work/", kind: "work", tile: "work" },
  { id: "talks", label: "talks/", kind: "talks", tile: "talks" },
  ...((content.content?.items || []).length ? [{ id: "content", label: "content/", kind: "content", tile: "content" }] : []),
  ...((content.courses || []).length ? [{ id: "courses", label: "courses/", kind: "courses", tile: "courses" }] : []),
  { id: "blog", label: "blog/", kind: "blog", tile: "blog" },
  ...(stack ? [{ id: "arsenal", label: "arsenal/", kind: "stack", tile: "stack" }] : []),
  { id: "themes", label: "themes/", kind: "themes", tile: "themes" },
  ...workProjects,
  // Normal-mode standalone pages (opened from the navbar; not in the terminal wheel)
  { id: "about/", label: "about", kind: "page-about", page: true },
  { id: "work/", label: "work", kind: "page-work", page: true },
  { id: "blog/", label: "blog", kind: "page-blog", page: true },
  ...((content.content?.items || []).length ? [{ id: "content/", label: "content", kind: "page-content", page: true }] : []),
  ...((content.courses || []).length ? [{ id: "courses/", label: "courses", kind: "page-courses", page: true }] : []),
  ...(stack ? [{ id: "arsenal/", label: "arsenal", kind: "page-arsenal", page: true }] : []),
  { id: "contact/", label: "contact", kind: "page-contact", page: true },
];
const items = entries.filter((entry) => !entry.parent && entry.section !== "work" && entry.kind !== "overview" && !entry.page).map((entry) =>
  entry.kind === "project" ? { entry, label: entry.label, src: entry.data.images[0]?.file, pushed: entry.data.pushed } : { entry, label: entry.label, tile: entry.tile },
);

const bar = createBar(barHost);
// Visitor counter is local-only (static host: there is no /api/seen backend).
const KEYS = { wide: "↑↓ project · ←→ shot · ↩ enter · : cmd", touch: "swipe the wheel · tap to open", closed: "tap ~/hunt ↓ to browse" };
const paintKeys = () => bar.setKeys(narrow.matches ? (editor.classList.contains("is-tree-open") ? KEYS.touch : KEYS.closed) : matchMedia("(pointer: fine)").matches ? KEYS.wide : KEYS.touch);
paintKeys();

function paintTyping() {
  bar.setTyping(typingBar || typingTerm);
}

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
  // Clean, minimal whoami: short intro, links and research areas.
  // No chart, no dossier — terminal mode stays light and to the point.
  const work0 = (content.work || [])[0];
  const role = work0 ? `${work0.title} · ${work0.org}` : "Security Researcher";
  const intro = about.bio[0] || "";
  const tagline = about.bio[1] || "";
  const name = about.name || "AMNX";
  return {
    cwd: "~",
    branch: null,
    blocks: [
      {
        cmd: "whoami",
        out: [
          { segments: [[name, "t-key"], ["  ·  ", "t-dim"], [role, "t-post-tags"]] },
          ...(intro ? [{ segments: [["", ""]] }, { segments: [[intro, "t-dim"]] }] : []),
          ...(tagline ? [{ segments: [[tagline, "md-code"]], className: "t-dim" }] : []),
        ],
      },
      { cmd: "ls links/", out: [{ segments: about.links.flatMap((link, k) => [...(k ? ["   "] : []), [link.name, "", link.url]]) }] },
      ...((content.research || []).length
        ? [{ cmd: "research --areas", out: content.research.map((area) => ({ segments: [["▹ ", "t-key"], [area.title, "md-code"], ...(area.desc ? [[" — " + area.desc, "t-dim"]] : [])] })) }]
        : []),
      ...(stack ? [] : [calendarBlock()]),
    ],
  };
}

function stackSpec() {
  // Clean terminal arsenal: slim bars for languages, aligned tool columns,
  // framework domains (OWASP Top 10, API Top 10, AI security, …).
  const frameworks = arsenalFrameworks();
  const skillRows = frameworks.map((fw) => ({
    segments: [["▹ ", "t-key"], [String(fw.title).padEnd(30), "md-code"], [String((fw.items || []).length).padStart(2), "md-num"], ["  areas", "t-dim"]],
  }));
  const languages = stack.languages || [];
  const langRows = languages.map((l) => ({
    segments: [...(l.icon ? [{ icon: l.icon, letter: l.name }, " "] : []), [l.name, "md-code"]],
  }));
  const groups = arsenalToolGroups();
  const toolObjs = groups.flatMap((group) => group.tools);
  const toolRows = [];
  const cols = narrow.matches ? 2 : 3;
  const colW = Math.min(14, Math.max(0, ...toolObjs.map((tool) => tool.name.length)) + 2);
  for (const group of groups) {
    toolRows.push({ segments: [["▹ ", "t-key"], [group.name, "t-key"]] });
    for (let k = 0; k < group.tools.length; k += cols) {
      toolRows.push({
        segments: group.tools.slice(k, k + cols).flatMap((tool, j) => [
          ...(j ? ["   "] : []),
          ...(tool.icon ? [{ icon: tool.icon, letter: tool.name }, " "] : [["▸ ", "t-key"]]),
          [tool.name.padEnd(colW), "md-code"],
        ]),
      });
    }
  }
  return {
    cwd: "~",
    branch: null,
    blocks: [
      ...(frameworks.length ? [{ cmd: "arsenal --frameworks", out: skillRows }] : []),
      ...(languages.length ? [{ cmd: "arsenal --languages", out: langRows }] : []),
      ...(toolObjs.length ? [{ cmd: "arsenal --tools", out: [...toolRows, { segments: ["curated toolset · listed by the owner"], className: "t-dim" }] }] : []),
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
        out: [...out, ...(list.length ? [{ segments: [["→ click a post title to read it · full screen and share are inside", "t-dim"]], className: "t-post-tip" }] : [])],
      },
    ],
  };
}

function coursesSpec() {
  const list = content.courses || [];
  const soon = list.filter((course) => !course.url || /coming/i.test(course.status || "")).length;
  const out = [];
  const LEFT = 16; // price (6) + platform (10)
  for (const course of list) {
    const isSoon = !course.url || /coming/i.test(course.status || "");
    out.push({
      segments: [
        [String(course.price || "").padEnd(6), "t-key"],
        [String(course.platform || "").padEnd(10), "t-dim"],
        [course.title, "t-post-title", isSoon ? undefined : course.url],
      ],
    });
    out.push({
      segments: [
        [" ".repeat(LEFT), ""],
        [String(course.level || "").padEnd(12), "t-dim"],
        [isSoon ? "· coming soon" : "· view course ↗", isSoon ? "t-dim" : "t-post-tags"],
      ],
    });
  }
  const anyOpen = list.some((course) => course.url && !/coming/i.test(course.status || ""));
  return {
    cwd: "~/courses",
    branch: null,
    blocks: [
      {
        cmd: "courses --list",
        out: [
          fact("courses", list.length),
          ...(list.length - soon ? [fact("open", list.length - soon)] : []),
          ...(soon ? [fact("soon", soon)] : []),
        ],
      },
      {
        cmd: "ls courses/",
        out: out.length
          ? [...out, ...(anyOpen ? [{ segments: [["→ click a course title to open it", "t-dim"]], className: "t-post-tip" }] : [])]
          : [{ segments: [["no courses yet", "t-dim"]] }],
      },
    ],
  };
}

/* ---------- Normal-mode UI helpers (home teasers + standalone pages) ---------- */
let ovSpy = null; // reserved cleanup hook

function ovSection(id, title, sub, more = null) {
  const sec = make("section", "ov-sec");
  if (id) sec.id = id;
  const head = make("div", "hs-head");
  const titles = make("div", "hs-titles");
  titles.append(make("h2", "ov-h", title));
  if (sub) titles.append(make("p", "ov-sub", sub));
  head.append(titles);
  if (more) {
    const [label, href] = more;
    const link = make("a", "ov-more hs-more", label);
    link.href = href;
    head.append(link);
  }
  sec.append(head);
  return sec;
}

function ovChips(parent, values) {
  if (!values?.length) return;
  const row = make("span", "ov-chips");
  for (const value of values) row.append(make("span", "ov-chip", value));
  parent.append(row);
}

function ovCard(href, search, cards) {
  const link = make("a", "ov-card");
  link.href = href;
  link.dataset.search = search || "";
  if (cards) cards.push(link);
  return link;
}

function ovSpotlight(rootEl) {
  rootEl.addEventListener("pointermove", (event) => {
    const target = event.target instanceof Element ? event.target.closest(".ov-card, .ars-fw, .ars-tool, .pg-project, .ov-rcard, .ars-fw-item") : null;
    if (!target) return;
    const rect = target.getBoundingClientRect();
    target.style.setProperty("--mx", `${event.clientX - rect.left}px`);
    target.style.setProperty("--my", `${event.clientY - rect.top}px`);
  }, { passive: true });
}

function socialIconSvg(label) {
  const l = String(label).toLowerCase();
  if (/twitter|^x$|x\.com/.test(l)) return '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M18.9 1.15h3.68l-8.04 9.19L24 22.85h-7.4l-5.8-7.58-6.64 7.58H.47l8.6-9.83L0 1.15h7.59l5.24 6.93 6.07-6.93Zm-1.3 19.5h2.04L6.49 3.24H4.3l13.3 17.41Z"/></svg>';
  if (/github/.test(l)) return '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 .3a12 12 0 0 0-3.8 23.38c.6.12.82-.26.82-.57v-2c-3.34.72-4.04-1.61-4.04-1.61-.55-1.39-1.34-1.76-1.34-1.76-1.08-.74.09-.73.09-.73 1.2.09 1.84 1.24 1.84 1.24 1.07 1.83 2.8 1.3 3.49 1 .1-.78.42-1.31.76-1.61-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.14-.3-.54-1.52.1-3.18 0 0 1-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.28-1.55 3.29-1.23 3.29-1.23.64 1.66.24 2.88.12 3.18a4.65 4.65 0 0 1 1.23 3.22c0 4.61-2.8 5.62-5.48 5.92.42.36.81 1.1.81 2.22v3.29c0 .32.21.7.82.57A12 12 0 0 0 12 .3Z"/></svg>';
  if (/you\s*tube|yt/.test(l)) return '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2 31 31 0 0 0 0 12a31 31 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1A31 31 0 0 0 24 12a31 31 0 0 0-.5-5.8ZM9.6 15.6V8.4l6.2 3.6-6.2 3.6Z"/></svg>';
  const mono = /hacker\s*one/.test(l) ? "H1" : /bugcrowd/.test(l) ? "BC" : String(label).slice(0, 2).toUpperCase();
  return `<svg viewBox="0 0 24 24"><rect x="1.6" y="1.6" width="20.8" height="20.8" rx="6" fill="none" stroke="currentColor" stroke-width="1.6"/><text x="12" y="15.6" text-anchor="middle" font-size="${mono.length > 1 ? 9 : 11}" font-weight="700" font-family="'Plex Mono',ui-monospace,monospace" fill="currentColor">${mono}</text></svg>`;
}

function socialLinks() {
  return [...about.links.map((link) => [link.name, link.url]), ...(content.content?.channel ? [["YouTube", content.content.channel]] : [])];
}

function socialIconRow() {
  const icons = make("div", "ov-pcard-icons");
  for (const [label, url] of socialLinks()) {
    const anchor = make("a", "ov-sicon");
    anchor.href = url;
    anchor.target = "_blank";
    anchor.rel = "noopener me";
    anchor.title = label;
    anchor.setAttribute("aria-label", label);
    anchor.innerHTML = socialIconSvg(label);
    icons.append(anchor);
  }
  return icons;
}

function handleOf(label, url) {
  const seg = String(url).split("/").filter(Boolean).pop() || label;
  return seg.startsWith("@") ? seg : `@${seg}`;
}

function iconSvg(icon, className = "") {
  if (!icon?.path) return null;
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${icon.box || 24} ${icon.box || 24}`);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", className);
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", icon.path);
  path.setAttribute("fill", "currentColor");
  if (icon.eo) path.setAttribute("fill-rule", "evenodd");
  svg.append(path);
  return svg;
}

const arsenalFrameworks = () =>
  Array.isArray(content.arsenal?.frameworks) && content.arsenal.frameworks.length
    ? content.arsenal.frameworks
    : stack?.skills?.length
      ? [{ title: "Core Skills", desc: "Security testing, automation and reporting.", items: stack.skills }]
      : [];

const arsenalSkillCount = () => arsenalFrameworks().reduce((n, fw) => n + (fw.items?.length || 0), 0);

const arsenalToolGroups = () => {
  const all = [...(stack?.tools || []), ...(stack?.ai || [])];
  const find = (name) => all.find((tool) => tool.name === name) || { name };
  if (Array.isArray(stack?.toolGroups) && stack.toolGroups.length) {
    return stack.toolGroups.map((group) => ({ name: group.name || "Tools", tools: (group.tools || []).map(find) }));
  }
  return all.length ? [{ name: "Tools", tools: all }] : [];
};

function toolChip(tool) {
  const chip = make("button", "ars-tool");
  chip.type = "button";
  chip.title = `Copy “${tool.name}”`;
  chip.setAttribute("aria-label", `${tool.name} — copy name`);
  const toolIcon = iconSvg(tool.icon, "ars-tool-icon");
  if (toolIcon) chip.append(toolIcon);
  chip.append(make("span", "", tool.name));
  chip.addEventListener("click", () => {
    copyToClipboard(tool.name, `Copied “${tool.name}”`);
    chip.classList.add("is-copied");
    clearTimeout(chip._t);
    chip._t = setTimeout(() => chip.classList.remove("is-copied"), 900);
  });
  return chip;
}

function buildArsenalBoard() {
  const board = make("div", "ars-board");

  // Tabs: Languages + every tool group (click to switch — only active panel shows)
  const tabs = make("div", "ars-tabs");
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "Arsenal categories");
  const tabInk = make("span", "ars-tab-ink");
  tabInk.setAttribute("aria-hidden", "true");
  tabs.append(tabInk);
  const body = make("div", "ars-tab-body");
  const tabButtons = [];
  const panels = [];

  const addTab = (id, label, fill, count = 0) => {
    const tab = make("button", "ars-tab");
    tab.type = "button";
    tab.dataset.tab = id;
    tab.dataset.tabName = label;
    if (count) tab.dataset.n = String(count);
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", "false");
    tab.textContent = label;
    tabs.append(tab);
    const panel = make("div", "ars-panel");
    panel.dataset.tab = id;
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-label", label);
    panel.hidden = true;
    fill(panel);
    body.append(panel);
    tabButtons.push(tab);
    panels.push(panel);
  };

  const syncTabInk = () => {
    const on = tabButtons.find((tab) => tab.classList.contains("is-on"));
    if (!on || !on.isConnected || !tabs.isConnected) {
      tabInk.style.opacity = "0";
      return;
    }
    tabInk.style.opacity = "1";
    tabInk.style.width = `${on.offsetWidth}px`;
    tabInk.style.height = `${on.offsetHeight}px`;
    tabInk.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
  };
  window.addEventListener("resize", syncTabInk, { passive: true });

  let tessPulseReady = false;
  let tessPulseTimer = 0;
  const select = (id) => {
    for (const tab of tabButtons) {
      const on = tab.dataset.tab === id;
      tab.classList.toggle("is-on", on);
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
    }
    for (const panel of panels) {
      panel.hidden = panel.dataset.tab !== id;
      if (panel.dataset.tab === id) {
        panel.classList.remove("ars-anim");
        void panel.offsetWidth;
        panel.classList.add("ars-anim");
      }
    }
    requestAnimationFrame(syncTabInk);
    if (tessPulseReady) {
      board.classList.remove("is-pulse");
      void board.offsetWidth;
      board.classList.add("is-pulse");
      clearTimeout(tessPulseTimer);
      tessPulseTimer = setTimeout(() => board.classList.remove("is-pulse"), 520);
    }
  };

  // Languages tab: icon + name + repo count only (no bars)
  addTab("languages", "Languages", (panel) => {
    const list = make("ul", "ars-langs");
    for (const lang of stack?.languages || []) {
      const li = make("li", "ars-lang");
      const label = make("span", "ars-lang-label");
      const langIcon = iconSvg(lang.icon, "ars-lang-icon");
      if (langIcon) label.append(langIcon);
      label.append(make("span", "ars-lang-name", lang.name));
      li.append(label);
      list.append(li);
    }
    panel.append(list);
  }, (stack?.languages || []).length);

  // One tab per tool category
  for (const group of arsenalToolGroups()) {
    addTab(`tools-${group.name}`, group.name, (panel) => {
      const list = make("div", "ars-tools");
      for (const tool of group.tools) list.append(toolChip(tool));
      panel.append(list);
    }, group.tools.length);
  }

  tabs.addEventListener("click", (event) => {
    const tab = event.target instanceof Element ? event.target.closest(".ars-tab") : null;
    if (tab) select(tab.dataset.tab);
  });
  tabs.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    const index = tabButtons.findIndex((tab) => tab.classList.contains("is-on"));
    if (index < 0) return;
    event.preventDefault();
    const next = (index + (event.key === "ArrowRight" ? 1 : -1) + tabButtons.length) % tabButtons.length;
    select(tabButtons[next].dataset.tab);
    tabButtons[next].focus();
  });
  select(tabButtons[0]?.dataset.tab || "languages");

  const tessCol = make("div", "ars-col is-tess");
  const tess = make("canvas", "ov-art ov-tess");
  tess.setAttribute("aria-hidden", "true");
  tessCol.append(tess);

  const fwCol = make("div", "ars-col is-skills");
  fwCol.append(make("h3", "ars-h", "frameworks & domains"));
  const fwGrid = make("div", "ars-fw-grid");
  for (const fw of arsenalFrameworks()) {
    const cardEl = make("div", "ars-fw");
    cardEl.append(make("h4", "ars-fw-title", fw.title));
    if (fw.desc) cardEl.append(make("p", "ars-fw-desc", fw.desc));
    const tags = make("div", "ars-fw-tags");
    for (const item of fw.items || []) tags.append(make("span", "ars-fw-tag", item));
    if (tags.childNodes.length) cardEl.append(tags);
    fwGrid.append(cardEl);
  }
  fwCol.append(fwGrid);

  board.append(tabs, tessCol, body, fwCol);
  tessPulseReady = true;
  requestAnimationFrame(() => requestAnimationFrame(syncTabInk));
  return board;
}

function courseCardEl(course, cards) {
  const soon = !course.url || /coming/i.test(course.status || "");
  const link = make("a", "ov-card ov-course" + (soon ? " is-soon" : ""));
  if (!soon) {
    link.href = course.url;
    link.target = "_blank";
    link.rel = "noopener";
  }
  link.dataset.search = `${course.title} ${course.platform || ""} ${course.price || ""} ${course.level || ""} ${course.description || ""} course courses`;
  if (cards) cards.push(link);
  const meta = make("span", "ov-course-meta");
  if (course.platform) meta.append(make("span", "ov-chip", course.platform));
  if (course.price) meta.append(make("span", "ov-chip is-price", course.price));
  if (course.level) meta.append(make("span", "ov-chip", course.level));
  link.append(meta);
  link.append(make("h3", "ov-card-t", course.title));
  if (course.description) link.append(make("p", "ov-card-p", course.description));
  link.append(make("span", `ov-go${soon ? " is-soon" : ""}`, soon ? "Coming soon" : "View course ↗"));
  return link;
}

/* ---------- Toast + clipboard + count-up helpers ---------- */
let toastTimer = 0;

function showToast(text) {
  let el = document.querySelector(".toast");
  if (!el) {
    el = make("div", "toast");
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    document.body.append(el);
  }
  el.textContent = text;
  el.classList.add("is-on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("is-on"), 1700);
}

function fallbackCopy(text, done) {
  const area = document.createElement("textarea");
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
}

function copyToClipboard(text, ok = "Copied ✓") {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(
      () => showToast(ok),
      () => fallbackCopy(text, () => showToast(ok)),
    );
  } else {
    fallbackCopy(text, () => showToast(ok));
  }
}

function setupCounters(root) {
  const els = [...root.querySelectorAll(".pg-stats [data-count]")];
  if (!els.length) return;
  const finish = (el) => {
    el.textContent = el.dataset.count;
  };
  if (reduced.matches || !("IntersectionObserver" in window)) {
    els.forEach(finish);
    return;
  }
  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      io.unobserve(entry.target);
      const el = entry.target;
      const target = Number(el.dataset.count) || 0;
      const start = performance.now();
      const ms = 620;
      const tick = (now) => {
        if (!el.isConnected) return;
        const t = Math.min(1, (now - start) / ms);
        el.textContent = String(Math.round(target * (1 - (1 - t) * (1 - t) * (1 - t))));
        if (t < 1) requestAnimationFrame(tick);
        else finish(el);
      };
      requestAnimationFrame(tick);
    }
  }, { threshold: 0.3 });
  els.forEach((el) => io.observe(el));
}

/* ---------- Motion helpers (all respect prefers-reduced-motion) ---------- */
let revealObserver = null;

function setupReveal(root) {
  if (reduced.matches || !("IntersectionObserver" in window)) return;
  revealObserver?.disconnect();
  const targets = [];
  const add = (el, index = 0) => {
    if (!el || el.closest(".pg-head") || el.closest(".ov-hero") || el.closest(".ov-searchwrap")) return;
    el.classList.add("rv");
    el.style.setProperty("--i", String(index % 6));
    targets.push(el);
  };
  root.querySelectorAll(".ov-sec, .ov-teaser, .pg-h3, .pg-about-main > *, .pg-side, .pg-project, .pg-exp, .pg-contact, .pg .ars-board, .pg .ov-rcard").forEach((el) => add(el));
  root.querySelectorAll(".ov-grid > *, .pg-contacts > *, .ov-research > *, .ars-fw-grid > *, .ars-tgroups > *").forEach((el, i) => add(el, i));
  if (!targets.length) return;
  revealObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add("is-in");
      revealObserver.unobserve(entry.target);
    }
  }, { rootMargin: "0px 0px -6% 0px", threshold: 0.01 });
  for (const el of new Set(targets)) revealObserver.observe(el);
}

function typeKicker(el) {
  if (!el || reduced.matches) return;
  const full = el.textContent || "";
  if (!full || full.length > 90) return;
  el.setAttribute("aria-label", full);
  el.textContent = "";
  let i = 0;
  const step = () => {
    if (!el.isConnected) return;
    i = Math.min(full.length, i + 2);
    el.textContent = full.slice(0, i);
    if (i < full.length) setTimeout(step, 14);
  };
  setTimeout(step, 120);
}

let refreshScrollUI = () => {};

function setupScrollProgress() {
  const bar = document.createElement("div");
  bar.className = "scroll-progress";
  bar.setAttribute("aria-hidden", "true");
  document.body.prepend(bar);
  const header = document.querySelector(".frame-top");
  const update = () => {
    const normal = document.body.classList.contains("is-normal");
    if (header) header.classList.toggle("is-scrolled", normal && window.scrollY > 8);
    if (!normal) return;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    bar.style.transform = `scaleX(${max > 0 ? Math.max(0, Math.min(1, window.scrollY / max)) : 0})`;
  };
  refreshScrollUI = update;
  window.addEventListener("scroll", update, { passive: true });
  window.addEventListener("resize", update, { passive: true });
  update();
}

/* ---------- Video modal (lazy YouTube embeds) + cards ---------- */
let videoModal = null;

function videoId(url) {
  const m = String(url || "").match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : "";
}

function closeVideoModal() {
  if (!videoModal) return;
  const { overlay, onKey } = videoModal;
  videoModal = null;
  document.removeEventListener("keydown", onKey);
  overlay.remove();
}

function openVideoModal(item) {
  const id = videoId(item.url);
  if (!id) {
    window.open(item.url, "_blank", "noopener");
    return;
  }
  closeVideoModal();
  const overlay = make("div", "vm");
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", item.title || "Video");
  const panel = make("div", "vm-panel");
  const bar = make("div", "vm-bar");
  bar.append(make("span", "vm-title", item.title || "Video"));
  const watch = make("a", "vm-link", "Open on YouTube ↗");
  watch.href = item.url;
  watch.target = "_blank";
  watch.rel = "noopener";
  const close = make("button", "vm-close", "esc");
  close.type = "button";
  close.setAttribute("aria-label", "Close video");
  bar.append(watch, close);
  const frameWrap = make("div", "vm-frame");
  const iframe = document.createElement("iframe");
  iframe.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
  iframe.title = item.title || "YouTube video";
  iframe.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
  iframe.allowFullscreen = true;
  frameWrap.append(iframe);
  panel.append(bar, frameWrap);
  overlay.append(panel);
  const onKey = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeVideoModal();
    }
  };
  document.addEventListener("keydown", onKey);
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) closeVideoModal();
  });
  close.addEventListener("click", closeVideoModal);
  videoModal = { overlay, onKey };
  document.body.append(overlay);
}

function videoThumb(item) {
  const id = videoId(item.url);
  if (!id) return make("span", "ov-vthumb");
  const thumb = make("span", "ov-vthumb");
  const img = make("img");
  img.src = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
  img.alt = "";
  img.loading = "lazy";
  img.decoding = "async";
  img.referrerPolicy = "no-referrer";
  img.addEventListener("error", () => img.remove());
  thumb.append(img);
  thumb.append(make("span", "ov-vplay", "▶"));
  return thumb;
}

function videoCard(item, cards) {
  const id = videoId(item.url);
  const link = make("a", "ov-card ov-video");
  link.href = item.url || "#";
  link.target = "_blank";
  link.rel = "noopener";
  link.dataset.search = `${item.kind || ""} ${item.title} ${item.desc || ""} youtube video`;
  if (cards) cards.push(link);
  link.dataset.kind = item.kind || "Video";
  if (id) link.append(videoThumb(item));
  link.append(make("span", "ov-date", item.kind || "video"));
  link.append(make("h3", "ov-card-t", item.title));
  if (item.desc) link.append(make("p", "ov-card-p", item.desc));
  link.append(make("span", "ov-go", id ? "Watch video →" : "Watch on YouTube ↗"));
  if (id) {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      openVideoModal(item);
    });
  }
  return link;
}

/* ---------- Command palette (Ctrl/Cmd+K anywhere) ---------- */
function gotoArsenalTab(name) {
  const go = () => {
    if (name === "__frameworks") {
      document.querySelector(".pg .ars-col.is-skills")?.scrollIntoView({ behavior: reduced.matches ? "auto" : "smooth", block: "center" });
      return;
    }
    const tab = [...document.querySelectorAll(".ars-tab")].find((btn) => btn.dataset.tabName === name);
    if (tab) tab.click();
    else document.querySelector(".pg .ars-col.is-skills")?.scrollIntoView({ behavior: reduced.matches ? "auto" : "smooth", block: "center" });
  };
  if (openEntry?.kind === "page-arsenal") {
    go();
    return;
  }
  location.hash = "#arsenal/";
  setTimeout(go, 160);
}

function setupPalette() {
  const overlay = make("div", "pal");
  overlay.hidden = true;
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "Search AMNXSEC");
  const panel = make("div", "pal-panel");
  const head = make("div", "pal-head");
  head.append(make("span", "pal-glyph", ">_"));
  const input = make("input", "pal-input");
  input.type = "search";
  input.placeholder = "Search pages, posts, tools, frameworks…";
  input.setAttribute("aria-label", "Search pages, posts, tools and frameworks");
  input.autocomplete = "off";
  input.spellcheck = false;
  head.append(input, make("kbd", "pal-kbd", "esc"));
  const list = make("div", "pal-results");
  list.setAttribute("role", "listbox");
  const foot = make("div", "pal-foot");
  foot.innerHTML = "<span><kbd>↑↓</kbd> move</span><span><kbd>↵</kbd> open</span><span><kbd>esc</kbd> close</span>";
  panel.append(head, list, foot);
  overlay.append(panel);
  document.body.append(overlay);

  let items = null;
  let results = [];
  let active = 0;

  function buildIndex() {
    if (items) return;
    items = [];
    const add = (group, title, sub, action, search = "") => items.push({ group, title, sub: sub || "", action, search: `${group} ${title} ${sub || ""} ${search}`.toLowerCase() });
    for (const [label, desc, href] of [
      ["Home", "Overview and highlights", "#overview"],
      ["About", "Story, focus, roles, research areas", "#about/"],
      ["Work & Projects", "Experience and case studies", "#work/"],
      ["Blog", "Write-ups and research notes", "#blog/"],
      ["Content", "Videos and shorts", "#content/"],
      ["Courses", "Courses and guides", "#courses/"],
      ["Arsenal", "Languages, tools and frameworks", "#arsenal/"],
      ["Contact", "Profiles, code and socials", "#contact/"],
      ["Terminal mode", "Classic zsh editor experience", "#about"],
    ]) {
      if (href === "#content/" && !(content.content?.items || []).length) continue;
      if (href === "#courses/" && !(content.courses || []).length) continue;
      if (href === "#arsenal/" && !stack) continue;
      add("Page", label, desc, () => { location.hash = href; });
    }
    for (const post of blog.list())
      add(
        "Post",
        post.title,
        `${post.kind || "Write-up"} · ${post.excerpt || (post.tags || []).join(" · ")}`,
        () => openPostReader(post),
        `${post.kind || ""} ${(post.tags || []).join(" ")} ${(post.tools || []).join(" ")} ${(post.tldr || []).join(" ")} ${post.severity || ""}`,
      );
    for (const entry of projectEntries) add("Project", entry.data.name, entry.data.tag || entry.data.description || "", () => { location.hash = "#work/"; }, (entry.data.stack || []).join(" "));
    for (const item of content.content?.items || []) {
      const id = videoId(item.url);
      if (!id) continue;
      add("Video", item.title, item.desc || item.kind || "", () => openVideoModal(item), item.kind || "");
    }
    for (const course of content.courses || []) add("Course", course.title, [course.platform, course.price, course.level].filter(Boolean).join(" · "), () => { location.hash = "#courses/"; }, course.description || "");
    for (const group of arsenalToolGroups()) for (const tool of group.tools) add("Tool", tool.name, group.name, () => gotoArsenalTab(group.name));
    for (const fw of arsenalFrameworks()) add("Framework", fw.title, fw.desc || "", () => gotoArsenalTab("__frameworks"), (fw.items || []).join(" "));
    for (const area of content.research || []) add("Research", area.title, area.desc || "", () => { location.hash = "#about/"; });
    for (const role of about.roles || []) add("Role", role, "Profile", () => { location.hash = "#about/"; });
  }

  const paint = () => {
    const rows = list.querySelectorAll(".pal-row");
    rows.forEach((row, i) => {
      const on = i === active;
      row.classList.toggle("is-on", on);
      row.setAttribute("aria-selected", String(on));
      if (on) row.scrollIntoView({ block: "nearest" });
    });
  };

  function render() {
    const q = input.value.trim().toLowerCase();
    const words = q.split(/\s+/).filter(Boolean);
    let pool = items.filter((it) => words.every((w) => it.search.includes(w)));
    if (!q) pool = pool.filter((it) => it.group === "Page" || it.group === "Post").slice(0, 12);
    results = pool.slice(0, 24);
    active = Math.min(active, Math.max(0, results.length - 1));
    list.replaceChildren();
    if (!results.length) {
      list.append(make("p", "pal-empty", "No matches — try “idor”, “owasp”, “nmap”, “blog” or “ruby”."));
      return;
    }
    results.forEach((it, i) => {
      const row = make("button", "pal-row" + (i === active ? " is-on" : ""));
      row.type = "button";
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", String(i === active));
      row.append(make("span", "pal-tag", it.group), make("span", "pal-title", it.title), make("span", "pal-sub", it.sub));
      row.addEventListener("pointermove", () => {
        if (active !== i) {
          active = i;
          paint();
        }
      });
      row.addEventListener("click", () => run(i));
      list.append(row);
    });
  }

  function run(index) {
    const it = results[index];
    if (!it) return;
    close();
    it.action();
  }

  function open() {
    buildIndex();
    overlay.hidden = false;
    document.documentElement.classList.add("pal-open");
    input.value = "";
    active = 0;
    render();
    setTimeout(() => input.focus(), 20);
  }

  function close() {
    overlay.hidden = true;
    document.documentElement.classList.remove("pal-open");
  }

  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) close();
  });
  input.addEventListener("input", () => {
    active = 0;
    render();
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      active = Math.min(results.length - 1, active + 1);
      paint();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      active = Math.max(0, active - 1);
      paint();
    } else if (event.key === "Enter") {
      event.preventDefault();
      run(active);
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  });
  window.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (overlay.hidden) open();
      else close();
    } else if (event.key === "Escape" && !overlay.hidden) {
      close();
    }
  });
}

/* ---------- Meta / reader route / site footer ---------- */
let readerReturnHash = "#overview";
let suppressReaderHash = false;

function metaFor(entry) {
  const baseTitle = `${about.name} — AMNXSEC · Application Security Research`;
  const baseDesc = `${about.name} (AMNXSEC) — ${about.bio[1] || "Application Security Research"}. ${about.bio[0] || ""}`.trim();
  if (!entry) return [baseTitle, baseDesc];
  const map = {
    overview: [baseTitle, baseDesc],
    "page-about": [`About — ${about.name} · AMNXSEC`, about.bio[0] || baseDesc],
    "page-work": [`Work & Projects — ${about.name} · AMNXSEC`, `Projects and experience — ${content.projects.map((p) => p.name).join(" · ")}`],
    "page-blog": [`Blog — ${about.name} · AMNXSEC`, `Security write-ups — ${blog.list().map((p) => p.title).join(" · ")}`],
    "page-content": [`Content — ${about.name} · AMNXSEC`, "Videos and shorts on web and API security, recon and tooling."],
    "page-courses": [`Courses — ${about.name} · AMNXSEC`, "Courses on application security, recon and security automation."],
    "page-arsenal": [`Arsenal — ${about.name} · AMNXSEC`, `Languages, tools and frameworks — ${arsenalFrameworks().map((f) => f.title).join(" · ")}`],
    "page-contact": [`Contact — ${about.name} · AMNXSEC`, "Get in touch with AMAN (AMNXSEC) — profiles, code and socials."],
    about: [`whoami — ${about.name} · AMNXSEC`, about.bio[0] || baseDesc],
    work: [`work/ — ${about.name} · AMNXSEC`, "Work and projects in the terminal."],
    blog: [`blog/ — ${about.name} · AMNXSEC`, "Writing in the terminal."],
    content: [`content/ — ${about.name} · AMNXSEC`, "Videos in the terminal."],
    courses: [`courses/ — ${about.name} · AMNXSEC`, "Courses in the terminal."],
    stack: [`arsenal/ — ${about.name} · AMNXSEC`, "Toolkit in the terminal."],
    themes: [`themes/ — ${about.name} · AMNXSEC`, "Color themes in the terminal."],
    talks: [`talks/ — ${about.name} · AMNXSEC`, "Talks in the terminal."],
    project: [`${entry.data?.name || entry.label} — ${about.name} · AMNXSEC`, entry.data?.description || baseDesc],
    post: [`${entry.data?.title || "Post"} — ${about.name} · AMNXSEC`, entry.data?.excerpt || baseDesc],
  };
  return map[entry.kind] || [baseTitle, baseDesc];
}

function setMetaContent(selector, value) {
  const el = document.querySelector(selector);
  if (el) el.setAttribute("content", value);
}

function applyMeta(entry) {
  const [title, desc] = metaFor(entry);
  document.title = title;
  setMetaContent('meta[name="description"]', desc);
  setMetaContent('meta[property="og:title"]', title);
  setMetaContent('meta[name="twitter:title"]', title);
  setMetaContent('meta[property="og:description"]', desc);
  setMetaContent('meta[name="twitter:description"]', desc);
  const canonical = document.querySelector('link[rel="canonical"]');
  if (canonical) {
    const url = entry?.page || entry?.kind === "overview" ? `https://amnxsec.github.io/amnx/site/#${entry.page || "overview"}` : "https://amnxsec.github.io/amnx/site/";
    canonical.setAttribute("href", url);
  }
}

// Open a post in the reader overlay with a shareable URL: #read/<slug>
function openPostReader(post) {
  if (!post) return;
  const here = location.hash || "#overview";
  if (!here.startsWith("#read/")) readerReturnHash = here;
  history.replaceState(null, "", `#read/${post.slug}`);
  document.title = `${post.title} — ${about.name} · AMNXSEC`;
  const desc = post.excerpt || post.title;
  setMetaContent('meta[name="description"]', desc);
  setMetaContent('meta[property="og:title"]', document.title);
  setMetaContent('meta[name="twitter:title"]', document.title);
  setMetaContent('meta[property="og:description"]', desc);
  setMetaContent('meta[name="twitter:description"]', desc);
  suppressReaderHash = true;
  blog.openReader(post, {
    onClose: () => {
      if (suppressReaderHash) {
        suppressReaderHash = false;
        return;
      }
      const back = readerReturnHash || "#overview";
      if (location.hash.startsWith("#read/")) history.replaceState(null, "", back);
      applyMeta(openEntry || entries[0]);
    },
  });
  suppressReaderHash = false;
}

function siteFooter() {
  const foot = make("footer", "site-foot");
  const top = make("div", "site-foot-top");
  const brandLink = make("a", "site-foot-brand", ">_ amnxsec");
  brandLink.href = "#overview";
  const tag = make("span", "site-foot-tag", about.bio[1] || "Application Security Research. Built Through Curiosity.");
  top.append(brandLink, tag);

  const links = make("nav", "site-foot-links");
  links.setAttribute("aria-label", "Site pages");
  const pages = [["home", "#overview"], ["about", "#about/"]];
  if (stack) pages.push(["arsenal", "#arsenal/"]);
  pages.push(["work", "#work/"], ["blog", "#blog/"]);
  if ((content.content?.items || []).length) pages.push(["content", "#content/"]);
  if ((content.courses || []).length) pages.push(["courses", "#courses/"]);
  pages.push(["contact", "#contact/"]);
  for (const [label, href] of pages) {
    const a = make("a", "", label);
    a.href = href;
    links.append(a);
  }

  const ext = make("nav", "site-foot-ext");
  ext.setAttribute("aria-label", "Elsewhere");
  for (const [label, url] of socialLinks()) {
    const a = make("a", "", label);
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener me";
    ext.append(a);
  }
  const rss = make("a", "site-foot-rss", "RSS");
  rss.href = "../rss.xml";
  rss.target = "_blank";
  rss.rel = "noopener";
  ext.append(rss);
  top.append(links, ext);

  const bottom = make("div", "site-foot-bottom");
  bottom.append(make("span", "", `© ${new Date().getFullYear()} ${about.name} · AMNXSEC · Application Security Research`));
  const up = make("a", "site-foot-top-link", "back to top ↑");
  up.href = "#overview";
  bottom.append(up);
  foot.append(top, bottom);
  return foot;
}

function contributionHeatmap() {
  const days = snapshot?.contributions?.days || [];
  if (!days.length) return null;
  const wrap = make("section", "heat");
  const head = make("div", "heat-head");
  head.append(make("h3", "ars-h", "github activity"), make("span", "heat-sum", `${fmt(snapshot.contributions.total)} contributions · ${snapshot.contributions.from} → ${snapshot.contributions.to}`));
  wrap.append(head);
  const grid = make("div", "heat-grid");
  grid.setAttribute("role", "img");
  grid.setAttribute("aria-label", `GitHub contributions ${snapshot.contributions.from} to ${snapshot.contributions.to}, ${snapshot.contributions.total} total`);
  const first = new Date(`${days[0].date}T00:00:00Z`);
  const offset = (first.getUTCDay() + 6) % 7;
  days.forEach((day, i) => {
    const slot = i + offset;
    const cell = make("i", "heat-cell");
    cell.dataset.l = String(day.level || (day.count ? 1 : 0));
    cell.style.gridRow = String((slot % 7) + 1);
    cell.style.gridColumn = String(Math.floor(slot / 7) + 1);
    cell.title = `${day.date} · ${day.count} contribution${day.count === 1 ? "" : "s"}`;
    grid.append(cell);
  });
  wrap.append(grid);
  const legend = make("div", "heat-legend");
  legend.append(make("span", "", "less"));
  for (let l = 0; l <= 4; l++) {
    const c = make("i", "heat-cell");
    c.dataset.l = String(l);
    legend.append(c);
  }
  legend.append(make("span", "", "more"));
  wrap.append(legend);
  return wrap;
}

function youtubeChannelCard(compact = false) {
  const info = content.content?.channelInfo || null;
  const channelUrl = info?.url || content.content?.channel || "";
  const subscribeUrl = info?.subscribeUrl || (channelUrl ? `${channelUrl.replace(/\/$/, "")}?sub_confirmation=1` : "");
  const card = make("div", "yt-card" + (compact ? " is-compact" : ""));
  const avatar = make("span", "yt-avatar");
  if (info?.avatar) {
    const img = make("img");
    img.src = info.avatar;
    img.alt = `${info.name || "AMNXSEC"} on YouTube`;
    img.loading = "lazy";
    img.decoding = "async";
    img.addEventListener("error", () => img.remove());
    avatar.append(img);
  }
  avatar.append(make("span", "yt-play", "▶"));
  const main = make("div", "yt-main");
  const nameRow = make("div", "yt-name-row");
  nameRow.append(make("b", "yt-name", info?.name || "AMNXSEC"));
  if (info?.handle) nameRow.append(make("span", "yt-handle", info.handle));
  nameRow.append(make("span", "yt-tag", "YouTube"));
  main.append(nameRow);
  if (!compact && info?.tagline) main.append(make("p", "yt-desc", info.tagline));
  const stats = make("div", "yt-stats");
  const count = (value) => (value == null || value === "" ? "" : Number(value).toLocaleString("en-US"));
  const addStat = (value, label) => {
    if (value == null || value === "") return;
    const cell = make("span", "yt-stat");
    cell.append(make("b", "", value), make("span", "", label));
    stats.append(cell);
  };
  const plus = (value) => (value ? `${value}+` : "");
  addStat(plus(count(info?.subscribers)), "Subscribers");
  addStat(plus(count(info?.views)), compact ? "Views" : "Lifetime views");
  addStat(count(info?.videos), "Videos");
  main.append(stats);
  card.append(avatar, main);
  if (subscribeUrl) {
    const sub = make("a", "yt-sub");
    sub.href = subscribeUrl;
    sub.target = "_blank";
    sub.rel = "noopener";
    sub.title = "Subscribe on YouTube";
    sub.append(make("span", "yt-sub-ico", "▶"), make("span", "", compact ? "Subscribe" : "Subscribe on YouTube"));
    card.append(sub);
  }
  return card;
}

/* ---------- Home: hero + compact teasers for every section ---------- */
function buildOverview(host) {
  const rootEl = make("div", "ov");
  const cards = [];
  const card = (href, search) => ovCard(href, search, cards);
  const work0 = (content.work || [])[0];
  const story = about.story || [];
  const frameworks = arsenalFrameworks();

  // Hero — minimal intro (tagline + one line + 2 CTAs) with the glowing
  // profile card (roles + social icons) on the right, globe artifact behind.
  const heroEl = make("div", "ov-hero");
  const globe = make("canvas", "ov-art ov-globe");
  globe.setAttribute("aria-hidden", "true");
  heroEl.append(globe);
  const heroMain = make("div", "ov-hero-main");
  heroMain.append(make("p", "ov-kicker", work0 ? `// ${work0.title} · ${work0.org}` : `// ${about.name}`));
  heroMain.append(make("h1", "ov-title", about.bio[1] || about.name));
  heroMain.append(make("p", "ov-sub", about.bio[0] || ""));
  const ctas = make("div", "ov-ctas");
  const workBtn = make("a", "ov-btn is-primary", "Explore my work");
  workBtn.href = "#work/";
  const researchBtn = make("a", "ov-btn", "Read my research");
  researchBtn.href = "#about/";
  ctas.append(workBtn, researchBtn);
  heroMain.append(ctas);
  heroEl.append(heroMain);

  // Glossy profile card
  const profileCard = make("aside", "ov-pcard");
  profileCard.setAttribute("aria-label", "Profile");
  const cardHead = make("div", "ov-pcard-head");
  const avatar = make("img", "ov-avatar");
  avatar.src = "assets/avatar.jpg";
  avatar.alt = `${about.name} portrait`;
  avatar.width = 56;
  avatar.height = 56;
  avatar.decoding = "async";
  cardHead.append(avatar);
  const cardName = make("div");
  cardName.append(make("h2", "ov-pcard-name", about.name));
  if (work0) cardName.append(make("p", "ov-pcard-role", `${work0.title} · ${work0.org}`));
  cardHead.append(cardName);
  profileCard.append(cardHead);
  profileCard.append(make("p", "ov-pcard-bio", about.bio[0] || ""));
  if (about.roles?.length) {
    const rolesRow = make("div", "ov-pcard-roles");
    for (const role of about.roles) rolesRow.append(make("span", "ov-pcard-role-chip", role));
    profileCard.append(rolesRow);
  }
  profileCard.append(socialIconRow());
  heroEl.append(profileCard);
  rootEl.append(heroEl);

  // Scroll cue (button — does not touch the hash route)
  const scrollCue = make("button", "ov-scrollcue");
  scrollCue.type = "button";
  scrollCue.setAttribute("aria-label", "Scroll to the overview sections");
  scrollCue.innerHTML = '<span>scroll</span><i aria-hidden="true">↓</i>';
  scrollCue.addEventListener("click", () => {
    document.getElementById("ov-about")?.scrollIntoView({ behavior: reduced.matches ? "auto" : "smooth", block: "start" });
  });
  rootEl.append(scrollCue);

  // Search (Ctrl/Cmd+K) — filters the teaser cards on this page
  const searchWrap = make("div", "ov-searchwrap");
  const input = make("input", "ov-search");
  input.type = "search";
  input.placeholder = "Search posts, projects, courses, research…  ( Ctrl+K )";
  input.setAttribute("aria-label", "Search posts, projects and sections");
  const noHit = make("p", "ov-nohit", "Nothing matches your search on this page.");
  noHit.hidden = true;
  searchWrap.append(input, noHit);
  rootEl.append(searchWrap);

  // About — editorial split: story + focus on the left, quick numbers on the right
  const aboutSec = ovSection("ov-about", "About", work0 ? `${work0.title} · ${work0.org}` : "Security researcher", ["Read more →", "#about/"]);
  const aboutGrid = make("div", "home-about");
  const aboutCopy = make("div", "home-about-copy");
  if (story[0]) aboutCopy.append(make("p", "ov-teaser-text", story[0]));
  const focusRow = make("div", "ov-focus");
  for (const area of about.focus || []) focusRow.append(make("span", "ov-chip", area));
  if (focusRow.childNodes.length) aboutCopy.append(focusRow);
  aboutGrid.append(aboutCopy);
  const homeStats = make("div", "home-stats");
  for (const [value, label] of [
    [content.projects.length, "Projects"],
    [(content.research || []).length, "Research areas"],
    [arsenalFrameworks().length ? arsenalToolGroups().reduce((n, group) => n + group.tools.length, 0) : 0, "Tools"],
    [blog.list().length, "Write-ups"],
  ]) {
    const stat = make("div", "home-stat");
    stat.append(make("b", "", String(value)), make("span", "", label));
    homeStats.append(stat);
  }
  aboutGrid.append(homeStats);
  aboutSec.append(aboutGrid);
  rootEl.append(aboutSec);

  // Work & projects — slim role strip + project cards with covers
  const workSec = ovSection("ov-work", "Work & projects", "Roles and the tools built along the way.", ["View all work →", "#work/"]);
  if (work0) {
    const roleBar = make("a", "home-role");
    roleBar.href = "#work/";
    roleBar.dataset.search = `${work0.title} ${work0.org || ""} ${work0.where || ""} work`;
    cards.push(roleBar);
    const roleMain = make("span", "home-role-main");
    roleMain.append(make("b", "", work0.title), make("span", "home-role-where", work0.where || ""));
    roleBar.append(roleMain, make("span", "home-role-meta", [work0.when, work0.org].filter(Boolean).join(" · ")));
    workSec.append(roleBar);
  }
  const workGrid = make("div", "ov-grid home-projects");
  for (const entry of projectEntries.slice(0, 2)) {
    const project = entry.data;
    const link = card("#work/", `${project.name} ${project.tag || ""} ${(project.stack || []).join(" ")}`);
    link.append(make("span", "home-proj-tag", project.tag || "Project"));
    link.append(make("h3", "ov-card-t", project.name));
    link.append(make("p", "ov-card-p", project.description || ""));
    ovChips(link, project.stack || []);
    link.append(make("span", "ov-go", "View project →"));
    workGrid.append(link);
  }
  if (projectEntries.length) workSec.append(workGrid);
  rootEl.append(workSec);

  // Latest from the blog — compact cover cards + "view all" tile
  const posts = blog.list();
  const postSec = ovSection("ov-posts", "Latest from the blog", "Write-ups, methodologies and reports — not tweets.", ["View all posts →", "#blog/"]);
  const postGrid = make("div", "ov-grid bp-grid bp-home-grid");
  const homePosts = posts.slice(0, 2);
  for (const post of homePosts) {
    const link = make("a", "ov-card bp-home-card");
    link.href = `#read/${post.slug}`;
    link.dataset.search = `${post.kind || ""} ${post.title} ${post.excerpt || ""} ${post.tags.join(" ")} ${(post.tools || []).join(" ")} ${(post.tldr || []).join(" ")} blog`;
    cards.push(link);
    link.addEventListener("click", (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      openPostReader(post);
    });
    const meta = make("span", "bp-meta");
    meta.append(make("span", "bp-kind", post.kind || "Write-up"), make("span", "ov-date", `${blog.formatDate(post.date)} · ${readMinutes(post.body)} min read`));
    link.append(meta);
    link.append(make("h3", "ov-card-t", post.title));
    if (post.excerpt) link.append(make("p", "ov-card-p", post.excerpt));
    ovChips(link, post.tags.map((tag) => `#${tag}`));
    link.append(make("span", "ov-go", "Read post →"));
    postGrid.append(link);
  }
  if (posts.length) postSec.append(postGrid);
  else postSec.append(make("p", "ov-nohit", "No posts yet."));
  rootEl.append(postSec);

  // Content — up to 3 videos + CTA tile when fewer
  const contentItems = content.content?.items || [];
  if (contentItems.length) {
    const channel = content.content?.channel || "";
    const contentSec = ovSection("ov-content", "Content", channel ? `Videos and shorts — ${channel.replace(/^https:\/\//, "")}` : "Videos and shorts.", [`View all videos (${contentItems.length}) →`, "#content/"]);
    contentSec.append(youtubeChannelCard(true));
    const contentGrid = make("div", "ov-grid home-content");
    const shownVideos = contentItems.slice(0, 3);
    for (const item of shownVideos) contentGrid.append(videoCard(item, cards));
    contentSec.append(contentGrid);
    rootEl.append(contentSec);
  }

  // Courses — up to 2 + CTA tile
  const courses = content.courses || [];
  if (courses.length) {
    const coursesSec = ovSection("ov-courses", "Courses", "Step-by-step courses built from real testing workflows.", [`View all courses →`, "#courses/"]);
    const coursesGrid = make("div", "ov-grid ov-courses home-courses");
    const shownCourses = courses.slice(0, 2);
    for (const course of shownCourses) coursesGrid.append(courseCardEl(course, cards));
    coursesSec.append(coursesGrid);
    rootEl.append(coursesSec);
  }

  // Arsenal — two-column bento: frameworks left, stack right
  if (stack) {
    const arsenalSec = ovSection("ov-arsenal", "Arsenal", "Languages, tools and framework domains in daily use.", ["Explore arsenal →", "#arsenal/"]);
    const teaser = make("div", "ov-teaser home-arsenal");
    const left = make("div", "home-arsenal-col");
    left.append(make("span", "home-mini-label", "Frameworks & domains"));
    const fwWrap = make("div", "ov-focus home-fw-chips");
    for (const fw of frameworks) fwWrap.append(make("span", "ov-chip", fw.title));
    left.append(fwWrap);
    const right = make("div", "home-arsenal-col");
    right.append(make("span", "home-mini-label", "Stack"));
    const langRow = make("div", "home-langs");
    for (const lang of stack.languages || []) {
      const chip = make("span", "home-lang");
      const langIcon = iconSvg(lang.icon, "home-lang-icon");
      if (langIcon) chip.append(langIcon);
      chip.append(make("span", "", lang.name));
      langRow.append(chip);
    }
    if (langRow.childNodes.length) right.append(langRow);
    const groups = arsenalToolGroups();
    const toolCount = groups.reduce((n, group) => n + group.tools.length, 0);
    right.append(make("p", "home-tool-groups", `${toolCount} tools — ${groups.map((group) => `${group.name} (${group.tools.length})`).join(" · ")}`));
    teaser.append(left, right);
    arsenalSec.append(teaser);
    rootEl.append(arsenalSec);
  }

  // Contact — compact banner with social icons
  const contactSec = ovSection("ov-elsewhere", "Contact", "Open to collaboration & responsible disclosure.", ["Contact →", "#contact/"]);
  const contactWrap = make("div", "ov-teaser home-contact");
  const contactCopy = make("div", "home-contact-copy");
  contactCopy.append(make("b", "", "Let’s talk security"), make("span", "", "Reach out on any profile — or follow new research via RSS."));
  contactWrap.append(contactCopy, socialIconRow());
  contactSec.append(contactWrap);
  rootEl.append(contactSec);

  // Terminal CTA with the 3D CRT artifact
  const termSec = make("section", "ov-sec ov-crtsec");
  const crtBtn = make("button", "ov-crt");
  crtBtn.type = "button";
  crtBtn.setAttribute("aria-label", "Enter terminal mode");
  const crtCanvas = make("canvas", "ov-art ov-crt-canvas");
  crtCanvas.setAttribute("aria-hidden", "true");
  crtBtn.append(crtCanvas);
  const crtCopy = make("span", "ov-crt-copy");
  crtCopy.append(make("b", "", "$ prefer the terminal?"), make("span", "", "Enter the classic zsh editor — wheel, notes, worm and themes."));
  crtBtn.append(crtCopy);
  crtBtn.addEventListener("click", () => goEntry("about"));
  termSec.append(crtBtn);
  rootEl.append(termSec);

  rootEl.append(siteFooter());

  const applyFilter = () => {
    const needle = input.value.trim().toLowerCase();
    let visiblePosts = 0;
    let anyVisible = 0;
    for (const link of cards) {
      const hit = !needle || `${link.textContent} ${link.dataset.search}`.toLowerCase().includes(needle);
      link.hidden = !hit;
      if (hit) {
        anyVisible++;
        if (link.closest("#ov-posts")) visiblePosts++;
      }
    }
    if (postNoHit) postNoHit.hidden = visiblePosts > 0;
    noHit.hidden = !needle || anyVisible > 0;
  };
  const postNoHit = noHit;
  input.addEventListener("input", applyFilter);

  setupReveal(rootEl);
  ovSpotlight(rootEl);
  host.append(rootEl);
  typeKicker(heroMain.querySelector(".ov-kicker"));

  // Hide navbar links whose page data doesn't exist
  const hideNav = (href, hideIt) => {
    const a = document.querySelector(`.ovnav-link[href="${href}"]`);
    if (a) a.hidden = hideIt;
  };
  hideNav("#content/", !contentItems.length);
  hideNav("#courses/", !courses.length);
  hideNav("#arsenal/", !stack);
}

/* ---------- Standalone normal-mode pages (one per navbar item) ---------- */
function pgHeader(root, { kicker, title, sub }) {
  const head = make("header", "pg-head");
  head.append(make("p", "ov-kicker", kicker));
  head.append(make("h1", "pg-title", title));
  if (sub) head.append(make("p", "ov-sub", sub));
  const back = make("a", "pg-back", "← back to overview");
  back.href = "#overview";
  head.append(back);
  root.append(head);
}

function renderPage(entry, host) {
  const root = make("div", "pg");
  const kind = entry.kind;
  const work0 = (content.work || [])[0];

  if (kind === "page-about") {
    pgHeader(root, { kicker: `// ${about.name} · ${work0?.org || "AMNXSEC"}`, title: "About me", sub: about.bio[0] });
    const layout = make("div", "pg-about");
    const main = make("div", "pg-about-main");
    const story = make("div", "ov-story");
    for (const para of about.story || []) story.append(make("p", "", para));
    main.append(story);
    const focus = make("div", "ov-focus");
    for (const area of about.focus || []) focus.append(make("span", "ov-chip", area));
    if (focus.childNodes.length) main.append(focus);
    const research = content.research || [];
    if (research.length) {
      main.append(make("h3", "pg-h3", "Research areas"));
      const grid = make("div", "ov-research");
      for (const area of research) {
        const c = make("div", "ov-rcard");
        c.append(make("h4", "ov-rtitle", area.title), make("p", "ov-rdesc", area.desc || ""));
        grid.append(c);
      }
      main.append(grid);
    }
    layout.append(main);

    const side = make("aside", "pg-side");
    const profileBox = make("div", "pg-card pg-profile");
    const portrait = make("img", "pg-avatar");
    portrait.src = "assets/avatar.jpg";
    portrait.alt = `${about.name} portrait`;
    portrait.width = 112;
    portrait.height = 112;
    portrait.decoding = "async";
    profileBox.append(portrait);
    const who = make("div", "pg-who");
    who.append(make("span", "pg-who-name", about.name));
    if (work0) who.append(make("span", "pg-who-role", `${work0.title} · ${work0.org}`));
    profileBox.append(who);
    if (about.roles?.length) {
      const roles = make("div", "ov-focus pg-roles");
      for (const role of about.roles) roles.append(make("span", "ov-chip", role));
      profileBox.append(roles);
    }
    profileBox.append(socialIconRow());
    side.append(profileBox);
    layout.append(side);
    root.append(layout);
    const heat = contributionHeatmap();
    if (heat) root.append(heat);
    const statDefs = [
      [content.projects.length, "Projects"],
      [blog.list().length, "Posts"],
      [(content.content?.items || []).length, "Videos"],
      [arsenalToolGroups().reduce((n, group) => n + group.tools.length, 0), "Tools"],
      [(content.research || []).length, "Research"],
      [themes.length, "Themes"],
    ];
    const statsEl = make("div", "pg-stats");
    statsEl.setAttribute("role", "list");
    for (const [value, label] of statDefs) {
      const cell = make("div", "pg-stat");
      cell.setAttribute("role", "listitem");
      cell.append(make("b", "", "0"), make("span", "", label));
      const b = cell.firstChild;
      b.dataset.count = String(value);
      statsEl.append(cell);
    }
    root.insertBefore(statsEl, layout);
  } else if (kind === "page-work") {
    pgHeader(root, { kicker: "// work & projects", title: "Work & projects", sub: "Roles and the tools built along the way." });
    if ((content.work || []).length) {
      root.append(make("h3", "pg-h3", "Experience"));
      const expGrid = make("div", "pg-experience");
      for (const job of content.work) {
        const cardEl = make("article", "pg-exp");
        cardEl.append(make("span", "ov-date", [job.when, job.org].filter(Boolean).join(" · ")));
        cardEl.append(make("h3", "ov-card-t", job.title));
        if (job.where) cardEl.append(make("p", "pg-exp-where", job.where));
        if (job.desc) cardEl.append(make("p", "ov-card-p", job.desc));
        expGrid.append(cardEl);
      }
      root.append(expGrid);
    }
    root.append(make("h3", "pg-h3", "Projects"));
    const list = make("div", "pg-projects");
    for (const entryP of projectEntries) {
      const project = entryP.data;
      const cardEl = make("article", "pg-project");
      const body = make("div", "pg-pbody");
      body.append(make("span", "ov-date", project.tag || ""));
      body.append(make("h3", "ov-card-t", project.name));
      if (project.description) body.append(make("p", "pg-pdesc", project.description));
      if (project.long) {
        const long = make("p", "pg-plong is-clamped", project.long);
        const expand = make("button", "pg-expand", "Read case study ↓");
        expand.type = "button";
        expand.setAttribute("aria-expanded", "false");
        expand.addEventListener("click", () => {
          const open = long.classList.toggle("is-open");
          expand.setAttribute("aria-expanded", String(open));
          expand.textContent = open ? "Show less ↑" : "Read case study ↓";
        });
        body.append(long, expand);
      }
      ovChips(body, project.stack || []);
      cardEl.append(body);
      list.append(cardEl);
    }
    if (projectEntries.length) root.append(list);
    if (content.projectsNote) root.append(make("p", "ov-note", content.projectsNote));
  } else if (kind === "page-blog") {
    const posts = blog.list();
    const kinds = [...new Set(posts.map((post) => post.kind || "Write-up"))];
    const tags = [...new Set(posts.flatMap((post) => post.tags || []))];
    pgHeader(root, { kicker: "// writing & research", title: "Blog", sub: "Write-ups, methodologies, vulnerability notes and reports — with the evidence each one needs." });

    const state = { kind: "", tag: "", q: "", saved: false };
    const controls = make("div", "bp-controls");
    const kindTabs = make("div", "ars-tabs bp-kinds");
    kindTabs.setAttribute("role", "tablist");
    kindTabs.setAttribute("aria-label", "Post types");
    const kindInk = make("span", "ars-tab-ink");
    kindInk.setAttribute("aria-hidden", "true");
    kindTabs.append(kindInk);
    const kindButtons = [];
    const addKindTab = (kind, label, count) => {
      const btn = make("button", "ars-tab", label);
      btn.type = "button";
      btn.dataset.kind = kind;
      if (count) btn.dataset.n = String(count);
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", "false");
      kindButtons.push(btn);
      kindTabs.append(btn);
    };
    addKindTab("", "All", posts.length);
    for (const k of kinds) addKindTab(k, k, posts.filter((post) => (post.kind || "Write-up") === k).length);

    const searchWrap = make("label", "bp-search-wrap");
    const searchInput = make("input", "bp-search");
    searchInput.type = "search";
    searchInput.placeholder = "Search posts, tags, tools…";
    searchInput.setAttribute("aria-label", "Search posts, tags and tools");
    searchInput.autocomplete = "off";
    searchWrap.append(make("span", "bp-search-glyph", "⌕"), searchInput);

    const savedBtn = make("button", "pg-filter bp-saved", "★ Saved · 0");
    savedBtn.type = "button";
    savedBtn.dataset.kind = "saved";
    controls.append(kindTabs, searchWrap, savedBtn);

    const tagRow = make("div", "pg-filters bp-tags");
    const tagButtons = [];
    const addTagBtn = (tag, label) => {
      const btn = make("button", "pg-filter", label);
      btn.type = "button";
      btn.dataset.tag = tag;
      tagButtons.push(btn);
      tagRow.append(btn);
    };
    addTagBtn("", "All tags");
    for (const tag of tags) addTagBtn(tag, `#${tag}`);

    const countEl = make("p", "pg-count", "");
    countEl.setAttribute("role", "status");

    const grid = make("div", "ov-grid pg-posts bp-grid");
    const postCards = [];
    const saveButtons = [];
    for (const post of posts) {
      const cardEl = make("article", "ov-card pg-post bp-card");
      cardEl.dataset.slug = post.slug;
      cardEl.dataset.kind = post.kind || "Write-up";
      cardEl.dataset.tags = (post.tags || []).join(" ");
      cardEl.dataset.search = `${post.kind || ""} ${post.title} ${post.excerpt || ""} ${(post.tags || []).join(" ")} ${(post.tools || []).join(" ")} ${(post.tldr || []).join(" ")}`.toLowerCase();
      const saveBtn = make("button", "bp-save", blog.isSaved(post.slug) ? "★" : "☆");
      saveBtn.type = "button";
      saveBtn.dataset.saveSlug = post.slug;
      saveBtn.dataset.saveLabel = "card";
      saveBtn.setAttribute("aria-pressed", String(blog.isSaved(post.slug)));
      saveBtn.setAttribute("aria-label", `Save ${post.title}`);
      saveBtn.title = "Save for later (this browser)";
      saveBtn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        blog.toggleSaved(post.slug);
        apply();
      });
      saveButtons.push(saveBtn);
      const link = make("a", "bp-link");
      link.href = `#read/${post.slug}`;
      link.addEventListener("click", (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        openPostReader(post);
      });
      const meta = make("span", "bp-meta");
      meta.append(make("span", "bp-kind", post.kind || "Write-up"), make("span", "ov-date", `${blog.formatDate(post.date)} · ${readMinutes(post.body)} min read`));
      link.append(meta);
      link.append(make("h3", "ov-card-t", post.title));
      if (post.excerpt) link.append(make("p", "ov-card-p", post.excerpt));
      ovChips(link, (post.tags || []).map((tag) => `#${tag}`));
      link.append(make("span", "ov-go", "Read post →"));
      cardEl.append(saveBtn, link);
      postCards.push(cardEl);
      grid.append(cardEl);
    }

    const empty = make("div", "bp-empty");
    empty.hidden = true;
    empty.append(make("b", "", "No posts match those filters."), make("span", "", "Try another type, tag or search term."));
    const resetBtn = make("button", "ov-btn", "Reset filters");
    resetBtn.type = "button";
    resetBtn.addEventListener("click", () => resetFilters());
    empty.append(resetBtn);

    const syncKindInk = () => {
      const on = kindButtons.find((btn) => btn.classList.contains("is-on"));
      if (!on || !on.isConnected) {
        kindInk.style.opacity = "0";
        return;
      }
      kindInk.style.opacity = "1";
      kindInk.style.width = `${on.offsetWidth}px`;
      kindInk.style.height = `${on.offsetHeight}px`;
      kindInk.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
    };
    window.addEventListener("resize", syncKindInk, { passive: true });

    const apply = () => {
      const words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
      let shown = 0;
      for (const card of postCards) {
        const kindOk = !state.kind || card.dataset.kind === state.kind;
        const tagOk = !state.tag || (card.dataset.tags || "").split(" ").includes(state.tag);
        const qOk = words.every((w) => (card.dataset.search || "").includes(w));
        const savedOk = !state.saved || blog.isSaved(card.dataset.slug);
        const hit = kindOk && tagOk && qOk && savedOk;
        card.hidden = !hit;
        if (hit) {
          shown++;
          card.classList.remove("pg-pop");
          void card.offsetWidth;
          card.classList.add("pg-pop");
        }
      }
      for (const btn of kindButtons) {
        const on = (btn.dataset.kind || "") === state.kind;
        btn.classList.toggle("is-on", on);
        btn.setAttribute("aria-selected", String(on));
      }
      for (const btn of tagButtons) btn.classList.toggle("is-on", (btn.dataset.tag || "") === state.tag);
      const savedCount = posts.filter((post) => blog.isSaved(post.slug)).length;
      savedBtn.textContent = `★ Saved · ${savedCount}`;
      savedBtn.classList.toggle("is-on", state.saved);
      for (const btn of saveButtons) {
        const on = blog.isSaved(btn.dataset.saveSlug);
        btn.textContent = on ? "★" : "☆";
        btn.setAttribute("aria-pressed", String(on));
        btn.classList.toggle("is-saved", on);
      }
      const bits = [];
      if (state.kind) bits.push(state.kind);
      if (state.tag) bits.push(`#${state.tag}`);
      if (state.q.trim()) bits.push(`“${state.q.trim()}”`);
      if (state.saved) bits.push("Saved");
      countEl.textContent = bits.length ? `Showing ${shown} of ${posts.length} post${posts.length === 1 ? "" : "s"} · ${bits.join(" · ")}` : `Showing all ${posts.length} post${posts.length === 1 ? "" : "s"}`;
      empty.hidden = shown > 0 || !posts.length;
      requestAnimationFrame(syncKindInk);
    };

    const resetFilters = () => {
      state.kind = "";
      state.tag = "";
      state.q = "";
      state.saved = false;
      searchInput.value = "";
      apply();
    };

    kindTabs.addEventListener("click", (event) => {
      const btn = event.target instanceof Element ? event.target.closest(".ars-tab") : null;
      if (!btn) return;
      state.kind = btn.dataset.kind || "";
      apply();
    });
    tagRow.addEventListener("click", (event) => {
      const btn = event.target instanceof Element ? event.target.closest(".pg-filter") : null;
      if (!btn) return;
      state.tag = btn.dataset.tag || "";
      apply();
    });
    savedBtn.addEventListener("click", () => {
      state.saved = !state.saved;
      apply();
    });
    searchInput.addEventListener("input", () => {
      state.q = searchInput.value;
      apply();
    });
    document.addEventListener("amnx:saved", () => {
      if (kindTabs.isConnected) apply();
    });

    root.append(controls, tagRow, countEl);
    if (posts.length) root.append(grid, empty);
    else root.append(make("p", "ov-nohit", "No posts yet."));
    apply();
    requestAnimationFrame(() => requestAnimationFrame(syncKindInk));
  } else if (kind === "page-content") {
    const items = content.content?.items || [];
    const channel = content.content?.channel || "";
    pgHeader(root, { kicker: "// youtube", title: "Content", sub: channel ? `Videos and shorts — ${channel.replace(/^https:\/\//, "")}` : "Videos and shorts." });
    root.append(youtubeChannelCard(false));

    const state = { kind: "", q: "", sort: "new" };
    const controls = make("div", "content-controls");
    const filters = make("div", "pg-filters content-filters");
    filters.setAttribute("role", "tablist");
    filters.setAttribute("aria-label", "Video type");
    const kindDefs = [["", "all", items.length], ["Video", "Videos", items.filter((item) => (item.kind || "Video") === "Video").length], ["Shorts", "Shorts", items.filter((item) => (item.kind || "Video") === "Shorts").length]];
    const filterBtns = [];
    for (const [kind, label, count] of kindDefs) {
      const btn = make("button", "pg-filter content-filter" + (kind === "" ? " is-on" : ""), `${label} · ${count}`);
      btn.type = "button";
      btn.dataset.kind = kind;
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", String(kind === ""));
      filters.append(btn);
      filterBtns.push(btn);
    }

    const searchWrap = make("label", "bp-search-wrap content-search");
    searchWrap.append(make("span", "bp-search-glyph", "⌕"));
    const searchInput = make("input", "bp-search content-search-input");
    searchInput.type = "search";
    searchInput.placeholder = "Search videos…";
    searchInput.setAttribute("aria-label", "Search videos");
    searchInput.autocomplete = "off";
    searchWrap.append(searchInput);

    const sortWrap = make("label", "content-sort-wrap");
    sortWrap.append(make("span", "content-sort-label", "Sort"));
    const sortSel = make("select", "content-sort");
    sortSel.setAttribute("aria-label", "Sort videos");
    for (const [value, label] of [["new", "Newest"], ["old", "Oldest"], ["az", "A–Z"]]) {
      const opt = make("option", "", label);
      opt.value = value;
      sortSel.append(opt);
    }
    sortWrap.append(sortSel);
    controls.append(filters, searchWrap, sortWrap);

    const countEl = make("p", "pg-count content-count", "");
    countEl.setAttribute("role", "status");
    const grid = make("div", "ov-grid home-content content-grid");
    const videoCards = [];
    const cardData = new Map();
    for (const item of items) {
      const cardEl = videoCard(item, null);
      cardEl.dataset.kind = item.kind || "Video";
      cardEl.dataset.title = String(item.title || "").toLowerCase();
      cardEl.dataset.date = String(item.published || "");
      cardEl.dataset.search = `${item.kind || ""} ${item.title} ${item.desc || ""}`.toLowerCase();
      videoCards.push(cardEl);
      cardData.set(cardEl, item);
      grid.append(cardEl);
    }

    const empty = make("div", "bp-empty content-empty");
    empty.hidden = true;
    empty.append(make("b", "", "No videos match those filters."), make("span", "", "Try another type, search word or reset."));
    const resetBtn = make("button", "ov-btn", "Reset filters");
    resetBtn.type = "button";
    empty.append(resetBtn);

    const apply = () => {
      const words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
      const sorted = [...videoCards].sort((a, b) => {
        if (state.sort === "az") return a.dataset.title.localeCompare(b.dataset.title);
        const da = a.dataset.date || "";
        const db = b.dataset.date || "";
        return state.sort === "old" ? da.localeCompare(db) || a.dataset.title.localeCompare(b.dataset.title) : db.localeCompare(da) || a.dataset.title.localeCompare(b.dataset.title);
      });
      for (const c of sorted) grid.append(c);
      let shown = 0;
      for (const c of videoCards) {
        const hit = (!state.kind || c.dataset.kind === state.kind) && words.every((w) => (c.dataset.search || "").includes(w));
        c.hidden = !hit;
        if (hit) {
          shown++;
          c.classList.remove("pg-pop");
          void c.offsetWidth;
          c.classList.add("pg-pop");
        }
      }
      for (const btn of filterBtns) {
        const on = (btn.dataset.kind || "") === state.kind;
        btn.classList.toggle("is-on", on);
        btn.setAttribute("aria-selected", String(on));
      }
      const bits = [];
      if (state.kind) bits.push(state.kind === "Video" ? "Videos" : state.kind);
      if (state.q.trim()) bits.push(`“${state.q.trim()}”`);
      countEl.textContent = bits.length ? `Showing ${shown} of ${items.length} video${items.length === 1 ? "" : "s"} · ${bits.join(" · ")}` : `Showing all ${items.length} video${items.length === 1 ? "" : "s"}`;
      empty.hidden = shown > 0 || !items.length;
    };

    const reset = () => {
      state.kind = "";
      state.q = "";
      state.sort = "new";
      searchInput.value = "";
      sortSel.value = "new";
      apply();
    };
    filters.addEventListener("click", (event) => {
      const btn = event.target instanceof Element ? event.target.closest(".content-filter") : null;
      if (!btn) return;
      state.kind = btn.dataset.kind || "";
      apply();
    });
    searchInput.addEventListener("input", () => {
      state.q = searchInput.value;
      apply();
    });
    sortSel.addEventListener("change", () => {
      state.sort = sortSel.value;
      apply();
    });
    resetBtn.addEventListener("click", reset);

    root.append(controls, countEl);
    if (items.length) root.append(grid, empty);
    else root.append(make("p", "ov-nohit", "No videos yet."));
    apply();
  } else if (kind === "page-courses") {
    const courses = content.courses || [];
    pgHeader(root, { kicker: "// courses", title: "Courses", sub: "Step-by-step courses built from real testing workflows." });
    const grid = make("div", "ov-grid ov-courses");
    for (const course of courses) grid.append(courseCardEl(course, null));
    if (courses.length) root.append(grid);
    else root.append(make("p", "ov-nohit", "No courses yet."));
  } else if (kind === "page-arsenal") {
    pgHeader(root, { kicker: "// toolkit", title: "Arsenal", sub: "Languages, tools and framework domains in daily use." });
    if (stack) root.append(buildArsenalBoard());
  } else if (kind === "page-contact") {
    pgHeader(root, { kicker: "// contact", title: "Contact", sub: "Profiles, code and videos." });
    const grid = make("div", "pg-contacts");
    for (const [label, url] of socialLinks()) {
      const a = make("a", "ov-card pg-contact");
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener me";
      const icon = make("span", "ov-sicon pg-contact-icon");
      icon.innerHTML = socialIconSvg(label);
      const txt = make("span", "pg-contact-txt");
      txt.append(make("span", "ov-date", label), make("span", "pg-contact-handle", handleOf(label, url)));
      a.append(icon, txt, make("span", "pg-contact-go", "↗"));
      grid.append(a);
    }
    root.append(grid);
    const sub = make("div", "pg-sub");
    const copy = make("div", "pg-sub-copy");
    copy.append(make("b", "", "Follow the research"), make("span", "", "New write-ups sync to RSS automatically — or reach out on any profile above."));
    const actions = make("div", "pg-sub-actions");
    const rssLink = make("a", "ov-btn is-primary", "Subscribe via RSS");
    rssLink.href = "../rss.xml";
    rssLink.target = "_blank";
    rssLink.rel = "noopener";
    const readBlog = make("a", "ov-btn", "Read the blog");
    readBlog.href = "#blog/";
    const copyLink = make("button", "ov-btn", "Copy link");
    copyLink.type = "button";
    copyLink.addEventListener("click", () => copyToClipboard(`${location.origin}${location.pathname}`, "Site link copied ✓"));
    actions.append(rssLink, readBlog, copyLink);
    sub.append(copy, actions);
    root.append(sub);
    root.append(make("p", "ov-note", "Open to research collaboration and responsible disclosure — reach out on any of the profiles above."));
  }

  root.append(siteFooter());
  setupReveal(root);
  setupCounters(root);
  ovSpotlight(root);
  host.append(root);
}

function textOf(entry) {
  if (entry.kind === "page-about") return [about.bio.join(" "), ...(about.story || []), ...(content.research || []).map((area) => `${area.title} ${area.desc || ""}`)].join(" ");
  if (entry.kind === "page-work") return [...(content.work || []).map((job) => `${job.title} ${job.org || ""} ${job.desc || ""}`), ...content.projects.map((p) => `${p.name} ${p.description} ${p.long || ""}`)].join(" ");
  if (entry.kind === "page-blog") return blog.list().map((post) => `${post.title} ${post.excerpt} ${post.tags.join(" ")}`).join(" ");
  if (entry.kind === "page-content") return ((content.content?.items) || []).map((item) => `${item.title} ${item.desc || ""}`).join(" ");
  if (entry.kind === "page-courses") return (content.courses || []).map((course) => `${course.title} ${course.description || ""}`).join(" ");
  if (entry.kind === "page-arsenal") return [...(stack?.languages || []), ...(stack?.tools || [])].map((item) => item.name).concat(arsenalFrameworks().map((fw) => `${fw.title} ${(fw.items || []).join(" ")}`)).join(" ");
  if (entry.kind === "page-contact") return socialLinks().map(([label, url]) => `${label} ${url}`).join(" ");
  if (entry.kind === "overview") return [about.bio.join(" "), ...(about.story || []), ...(content.research || []).map((area) => `${area.title} ${area.desc || ""}`), ...blog.list().map((post) => `${post.title} ${post.excerpt}`), ...content.projects.map((project) => `${project.name} ${project.description}`), ...(content.courses || []).map((course) => `${course.title} ${course.description || ""}`)].join(" ");
  if (entry.kind === "work") return [...(content.work || []).map((item) => `${item.title} ${item.org || ""} ${item.desc || ""}`), ...workProjects.map((item) => `${item.data.name || item.data.repo} ${item.data.description || ""}`)].join(" ");
  if (entry.kind === "talks") return (content.talks || []).map((item) => `${item.name} ${item.place} ${item.desc || ""}`).join(" ");
  if (entry.kind === "blog") return blog.list().map((post) => `${post.title} ${post.tags.join(" ")} ${post.excerpt}`).join(" ");
  if (entry.kind === "post") return `${entry.data.title} ${entry.data.body}`;
  if (entry.kind === "project") return [entry.data.repo, entry.data.description, entry.data.language, entry.data.lines.join(" ")].join(" ");
  if (entry.kind === "content") return ((content.content?.items) || []).map((item) => `${item.title} ${item.desc || ""}`).join(" ");
  if (entry.kind === "courses") return (content.courses || []).map((course) => `${course.title} ${course.platform || ""} ${course.price || ""} ${course.description || ""}`).join(" ");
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
  if (entry.kind === "about") return [["ROLES", String((about.roles || []).length)], ["RESEARCH", String((content.research || []).length)]];
  if (entry.kind === "themes") return [["THEMES", String(themes.length)], ["BUILT-IN", String(themes.filter((theme) => theme.included).length)]];
  if (entry.kind === "work") return [["ROLES", String((content.work || []).filter((item) => item.kind !== "talk").length)], ["PROJECTS", String(workProjects.length)]];
  if (entry.kind === "talks") return [["TALKS", String((content.talks || []).length)]];
  if (entry.kind === "content") return [["ITEMS", String((content.content?.items || []).length)], ["PLATFORM", "YouTube"]];
  if (entry.kind === "courses") return [["COURSES", String((content.courses || []).length)], ["SOON", String((content.courses || []).filter((course) => !course.url || /coming/i.test(course.status || "")).length)]];
  if (entry.kind === "blog") return [["POSTS", String(blog.list().length)]];
  if (entry.kind === "post") return [["READ", `${readMinutes(entry.data.body)} MIN`], ["DATE", entry.data.date || "—"]];
  if (entry.kind === "stack") return [["LANGS", String(stack.languages.length)], ["TOOLS", String(stack.tools.length)], ["DOMAINS", String(arsenalFrameworks().length)]];
  if (entry.kind === "page-about") return [["FOCUS", String((about.focus || []).length)], ["RESEARCH", String((content.research || []).length)], ["ROLES", String((about.roles || []).length)]];
  if (entry.kind === "page-work") return [["ROLES", String((content.work || []).length)], ["PROJECTS", String(content.projects.length)]];
  if (entry.kind === "page-blog") return [["POSTS", String(blog.list().length)], ["TAGS", String(new Set(blog.list().flatMap((p) => p.tags || [])).size)]];
  if (entry.kind === "page-content") return [["VIDEOS", String((content.content?.items || []).length)], ["PLATFORM", "YouTube"]];
  if (entry.kind === "page-courses") return [["COURSES", String((content.courses || []).length)]];
  if (entry.kind === "page-arsenal") return [["LANGS", String((stack?.languages || []).length)], ["TOOLS", String((stack?.tools || []).length)], ["DOMAINS", String(arsenalFrameworks().length)]];
  if (entry.kind === "page-contact") return [["LINKS", String(socialLinks().length)]];
  if (entry.kind === "overview") return [["POSTS", String(blog.list().length)], ["PROJECTS", String(content.projects.length)], ...((content.courses || []).length ? [["COURSES", String(content.courses.length)]] : []), ["THEMES", String(themes.length)]];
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

async function open(entry, force = false) {
  if (entry === openEntry && !force) return;
  if (entry && !entry.page && entry.kind !== "overview") await ensureEngine();
  if (cleanup) cleanup();
  cleanup = null;
  hero = null;
  openEntry = entry;
  if (entry.parent) lastChild = entry.id;
  history.replaceState(null, "", `#${entry.id}`);
  applyMeta(entry);
  buffer.scrollTop = 0;
  buffer.dataset.kind = entry.kind;
  watch?.setText(textOf(entry));
  bar.setView(barView(entry));
  const isNormal = entry.kind === "overview" || Boolean(entry.page);
  document.body.classList.toggle("is-normal", isNormal);
  document.documentElement.classList.toggle("is-normal", isNormal);
  document.querySelectorAll(".ovnav-link").forEach((link) => link.classList.toggle("is-active", link.getAttribute("href") === `#${entry.id}`));
  if (ovBack) ovBack.hidden = entry.kind === "overview";
  if (entry.kind === "project") {
    const project = entry.data;
    winbar.textContent = `zsh — ${project.section === "work" ? "~/work" : "~/hunt"}/${project.repo}`;
    tabFile.textContent = `/${project.repo}`;
    terminal?.show(projectSpec(project));
    cleanup = () => terminal?.destroy();
  } else if (entry.page) {
    winbar.textContent = `amnxsec — ~/${entry.label}`;
    tabFile.textContent = `/${entry.label}/`;
    terminal?.destroy();
    buffer.replaceChildren();
    const host = make("div", "pg-host");
    buffer.append(host);
    renderPage(entry, host);
    overviewArtifacts?.destroy();
    overviewArtifacts = createArtifacts(host);
    cleanup = () => {
      overviewArtifacts?.destroy();
      overviewArtifacts = null;
    };
    paintFade();
    buffer.scrollTop = 0;
  } else if (entry.kind === "overview") {
    winbar.textContent = `overview — ~ · ${about.name}`;
    tabFile.textContent = "/overview/";
    terminal?.destroy();
    buffer.replaceChildren();
    const host = make("div", "ov-host");
    buffer.append(host);
    buildOverview(host);
    overviewArtifacts?.destroy();
    overviewArtifacts = createArtifacts(host);
    cleanup = () => {
      overviewArtifacts?.destroy();
      overviewArtifacts = null;
    };
    paintFade();
    buffer.scrollTop = 0;
    refreshScrollUI();
  } else if (entry.kind === "about") {
    winbar.textContent = `zsh — ~ · ${about.name}`;
    tabFile.textContent = "/";
    hero = terminal?.show(aboutSpec());
    cleanup = () => {
      terminal?.destroy();
      hero = null;
    };
  } else if (entry.kind === "stack") {
    winbar.textContent = `zsh — ~ · arsenal`;
    tabFile.textContent = "/arsenal/";
    terminal?.show(stackSpec());
    cleanup = () => terminal?.destroy();
  } else if (entry.kind === "work") {
    const orgs = (content.work || []).map((w) => w.org).filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).slice(0, 4);
    winbar.textContent = orgs.length ? `work/ — ${orgs.join(" · ")}` : "work/";
    tabFile.textContent = "/work/";
    terminal?.show(workSpec());
    cleanup = () => terminal?.destroy();
  } else if (entry.kind === "talks") {
    winbar.textContent = `talks/ — ${(content.talks || []).length} talks`;
    tabFile.textContent = "/talks/";
    terminal?.show(talksSpec());
    cleanup = () => terminal?.destroy();
  } else if (entry.kind === "content") {
    const total = (content.content?.items || []).length;
    winbar.textContent = `content/ — ${total} item${total === 1 ? "" : "s"} · youtube`;
    tabFile.textContent = "/content/";
    terminal?.show(contentSpec());
    cleanup = () => terminal?.destroy();
  } else if (entry.kind === "courses") {
    const total = (content.courses || []).length;
    winbar.textContent = `courses/ — ${total} course${total === 1 ? "" : "s"}`;
    tabFile.textContent = "/courses/";
    terminal?.show(coursesSpec());
    cleanup = () => terminal?.destroy();
  } else if (entry.kind === "blog") {
    const total = blog.list().length;
    winbar.textContent = `blog/ — ${total} post${total === 1 ? "" : "s"}`;
    tabFile.textContent = "/blog/";
    terminal?.show(blogSpec());
    cleanup = () => terminal?.destroy();
  } else if (entry.kind === "post") {
    winbar.textContent = `blog/ — ${entry.data.title}`;
    tabFile.textContent = `/blog/${entry.data.slug}`;
    terminal?.show(postSpec(entry.data));
    cleanup = () => terminal?.destroy();
  } else if (entry.kind === "themes") {
    const included = themes.filter((theme) => theme.included).length;
    winbar.textContent = `themes/ — ${themes.length} themes · ${included} built-in`;
    tabFile.textContent = "/themes/";
    terminal?.show(themesSpec());
    cleanup = () => terminal?.destroy();
    typeCmd(":e themes/");
  }
  if (isNormal) {
    window.scrollTo(0, 0);
    refreshScrollUI();
    syncThemeBar();
    requestAnimationFrame(syncThemeBar);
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

ovBack?.addEventListener("click", () => {
  const overview = entries.find((entry) => entry.kind === "overview");
  if (overview) goTo(overview);
});

function syncThemeBar() {
  const palette = (content.palettes || []).find((item) => key(item.name) === currentTheme);
  const label = document.querySelector("#ovthemeLabel");
  const swatch = document.querySelector("#ovthemeSwatch");
  const btn = document.querySelector("#ovthemeBtn");
  if (label) label.textContent = currentTheme || "theme";
  if (swatch && palette) {
    swatch.style.background = palette.accent;
    swatch.style.boxShadow = `0 0 12px ${palette.accent}99`;
  }
  if (btn && palette) btn.title = `Theme: ${palette.name} — click to change`;
  document.querySelectorAll(".ovtheme-item").forEach((item) => {
    const on = item.dataset.theme === currentTheme;
    item.classList.toggle("is-on", on);
    item.setAttribute("aria-selected", String(on));
  });
}

// Normal-mode navbar: section links scroll, dots recolor, button opens the terminal.
function setupOverviewNav() {
  const nav = document.querySelector(".ovnav");
  if (!nav) return;
  const themeWrap = nav.querySelector(".ovtheme");
  const themeBtn = themeWrap?.querySelector(".ovtheme-btn");
  const themeMenu = themeWrap?.querySelector(".ovtheme-menu");
  const themeList = themeWrap?.querySelector(".ovtheme-list");
  if (themeWrap && themeBtn && themeMenu && themeList) {
    for (const palette of content.palettes || []) {
      const item = make("button", "ovtheme-item");
      item.type = "button";
      item.dataset.theme = key(palette.name);
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", "false");
      const sw = make("span", "ovtheme-swatch");
      sw.style.background = palette.accent;
      sw.style.boxShadow = `0 0 10px ${palette.accent}80`;
      const txt = make("span", "ovtheme-text");
      txt.append(make("b", "ovtheme-name", palette.name), make("span", "ovtheme-desc", palette.description || ""));
      item.append(sw, txt, make("span", "ovtheme-tick", "✓"));
      item.addEventListener("click", () => {
        applyTheme(palette.name, true);
        closeThemeMenu(true);
      });
      themeList.append(item);
    }
    const items = () => [...themeList.querySelectorAll(".ovtheme-item")];
    const closeThemeMenu = (focusBtn = false) => {
      if (!themeWrap.classList.contains("is-open")) return;
      themeWrap.classList.remove("is-open");
      themeBtn.setAttribute("aria-expanded", "false");
      clearTimeout(themeMenu._t);
      themeMenu._t = setTimeout(() => {
        if (!themeWrap.classList.contains("is-open")) themeMenu.hidden = true;
      }, 190);
      if (focusBtn) themeBtn.focus({ preventScroll: true });
    };
    const openThemeMenu = (focusCurrent = false) => {
      clearTimeout(themeMenu._t);
      themeMenu.hidden = false;
      requestAnimationFrame(() => themeWrap.classList.add("is-open"));
      themeBtn.setAttribute("aria-expanded", "true");
      if (focusCurrent) {
        const on = themeList.querySelector(".ovtheme-item.is-on") || items()[0];
        on?.focus({ preventScroll: true });
      }
    };
    themeBtn.addEventListener("click", () => {
      if (themeWrap.classList.contains("is-open")) closeThemeMenu();
      else openThemeMenu();
    });
    themeBtn.addEventListener("keydown", (event) => {
      if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !themeWrap.classList.contains("is-open")) {
        event.preventDefault();
        openThemeMenu(true);
      }
    });
    themeWrap.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && themeWrap.classList.contains("is-open")) {
        event.preventDefault();
        closeThemeMenu(true);
      }
    });
    themeMenu.addEventListener("keydown", (event) => {
      const list = items();
      const at = list.indexOf(document.activeElement);
      if (event.key === "Escape") {
        event.preventDefault();
        closeThemeMenu(true);
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        list[(at + 1 + list.length) % list.length]?.focus();
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        list[(at - 1 + list.length) % list.length]?.focus();
      } else if (event.key === "Home") {
        event.preventDefault();
        list[0]?.focus();
      } else if (event.key === "End") {
        event.preventDefault();
        list[list.length - 1]?.focus();
      } else if (event.key === "Enter" && at >= 0) {
        event.preventDefault();
        list[at].click();
      } else if (event.key === "Tab") {
        closeThemeMenu();
      }
    });
    document.addEventListener("pointerdown", (event) => {
      if (themeWrap.classList.contains("is-open") && !themeWrap.contains(event.target)) closeThemeMenu();
    });
    themeWrap.addEventListener("focusout", () => {
      setTimeout(() => {
        if (!themeWrap.contains(document.activeElement)) closeThemeMenu();
      }, 10);
    });
    syncThemeBar();
  }
  nav.querySelector(".ovnav-term")?.addEventListener("click", () => {
    const aboutEntry = entries.find((entry) => entry.kind === "about");
    if (aboutEntry) goTo(aboutEntry);
  });
  // Brand = home in normal mode (pages/overview); terminal mode keeps the intro link.
  document.querySelector(".brand")?.addEventListener("click", (event) => {
    if (!document.body.classList.contains("is-normal")) return;
    event.preventDefault();
    const overview = entries.find((entry) => entry.kind === "overview");
    if (overview) goTo(overview);
  });
}

function findEntry(name) {
  const wanted = key(name.replace(/\/README\.md$/i, "").replace(/^~\/hunt\/?/, ""));
  if (!wanted || ["readmemd", "about", "whoami"].includes(wanted)) return entries.find((entry) => entry.kind === "about");
  if (["overview", "home"].includes(wanted)) return entries.find((entry) => entry.kind === "overview");
  if (["git", "gitlog", "log"].includes(wanted)) return entries.find((entry) => entry.kind === "stack") || entries.find((entry) => entry.kind === "about");
  return entries.find((entry) => key(entry.id) === wanted || key(entry.label) === wanted);
}

let child = null;
let lastChild = "";
async function goTo(entry) {
  if (!entry) return;
  if (!entry.page && entry.kind !== "overview") await ensureEngine();
  const parent = entries.find((candidate) => candidate.id === entry.parent);
  const k = items.findIndex((item) => item.entry === (parent || entry));
  if (k < 0 || !wheel) {
    await open(entry);
    return;
  }
  child = parent ? entry : null;
  wheel?.select(k);
  wheel?.commitNow();
  child = null;
  await open(entry);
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
  // Form fields (e.g. the overview search box) keep native typing: the
  // single-key editor shortcuts below must not swallow j/k/d/space/etc.
  if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable='true']")) return;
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
    if (inBuffer) wheel?.focus();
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
      terminal?.step(event.key === "ArrowRight" ? 1 : -1);
    } else if (event.key === " " && !target.closest("button, a") && terminal?.toggle()) event.preventDefault();
    else if (event.key === "Enter" && !target.closest("button, a") && terminal?.zoom()) event.preventDefault();
    else if (event.key === "h" || event.key === "Escape") wheel?.focus();
    return;
  }
  if (target?.closest("a, button:not(.wheel-item)") && event.key === "Enter") return;
  if (event.key === "j" || event.key === "ArrowDown") {
    event.preventDefault();
    wheel?.step(1);
  } else if (event.key === "k" || event.key === "ArrowUp") {
    event.preventDefault();
    wheel?.step(-1);
  } else if (event.key === "l" || event.key === "ArrowRight") {
    event.preventDefault();
    terminal?.step(1);
  } else if (event.key === "h" || event.key === "ArrowLeft") {
    event.preventDefault();
    terminal?.step(-1);
  } else if (event.key === "Enter") {
    event.preventDefault();
    wheel?.commitNow();
    const { item } = wheel?.current();
    if (openEntry?.parent === item.entry.id) open(item.entry);
    if (openEntry?.kind === "talks") (buffer.querySelector(".arc-card") || buffer).focus({ preventScroll: true });
    else if (openEntry?.kind !== "themes") buffer.focus({ preventScroll: true });
    closeDrawer();
  } else if (event.key === "Escape") closeDrawer();
});

window.addEventListener("hashchange", () => {
  const id = decodeURIComponent(location.hash.slice(1));
  if (id.startsWith("read/")) {
    const post = blog.get(id.slice(5));
    if (post) {
      if (blog.isReading()) {
        suppressReaderHash = true;
        blog.closeReader();
        suppressReaderHash = false;
      }
      readerReturnHash = entries.some((item) => `#${item.id}` === (readerReturnHash || "")) ? readerReturnHash : "#overview";
      openPostReader(post);
    }
    return;
  }
  if (blog.isReading()) {
    suppressReaderHash = true;
    blog.closeReader();
  }
  const entry = entries.find((item) => item.id === id) || blog.entryFor(id);
  if (entry && entry !== openEntry) goTo(entry);
});



narrow.addEventListener("change", () => {
  closeDrawer();
  paintKeys();
});

/* ---------- Lazy terminal engine (watch/worm + wheel + terminal + lightbox) ---------- */
function initWheelEngine(initialIndex = 0) {
  wheel = createWheel(wheelHost, {
    items,
    days,
    palettes: content.palettes,
    stack,
    initial: initialIndex,
    onChange(item) {
      tabFile.textContent = `/${item.entry.kind === "project" ? item.entry.id : item.label}`;
    },
    onCommit(item) {
      if (!booted) return;
      open(child?.parent === item.entry.id ? child : item.entry);
      const center = wheel?.centerOf();
      if (center) watch?.focus(center.x, center.y);
    },
    onPick(item) {
      if (openEntry?.parent === item.entry.id) open(item.entry);
      if (!narrow.matches) return;
      setTimeout(() => {
        wheel?.commitNow();
        closeDrawer();
      }, reduced.matches ? 0 : 170);
    },
  });
  wheelHost.classList.add("is-in");
  wheel?.form();
}

function ensureEngine(initialIndex) {
  if (typeof initialIndex === "number" && Number.isFinite(initialIndex)) engineInitial = initialIndex;
  if (enginePromise) return enginePromise;
  enginePromise = (async () => {
    const [watchMod, wheelMod, terminalMod, lightboxMod, archiveMod] = await Promise.all([
      import("./watch.js"),
      import("./wheel.js"),
      import("./terminal.js"),
      import("./lightbox.js"),
      import("./archive.js"),
    ]);
    createWatch = watchMod.createWatch;
    createWheel = wheelMod.createWheel;
    createTerminal = terminalMod.createTerminal;
    createLightbox = lightboxMod.createLightbox;
    createArchive = archiveMod.createArchive;
    zoomButton = lightboxMod.zoomButton;
    lightbox = createLightbox({ onOpen: () => tips.hide() });
    terminal = createTerminal(buffer, {
      lightbox,
      get watch() {
        return watch;
      },
      onTyping(on) {
        typingTerm = on;
        paintTyping();
      },
    });
    watch = createWatch({
      layer: $(".overlay"),
      deskHost: $(".desk"),
      eyeHost: $(".eye-host"),
      buffer,
      status: barHost,
      onState: (state) => bar.setState(state),
      family,
      den,
      wormOn,
    });
    initWheelEngine(engineInitial);
  })();
  return enginePromise;
}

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
let saved = null;
try {
  saved = localStorage.getItem(THEME_KEY);
} catch {}
applyTheme(saved && palettes.has(saved) ? saved : DEFAULT_THEME);
setupOverviewNav();
setupScrollProgress();
setupPalette();
window.addEventListener("amnx:toast", (event) => showToast(String(event.detail || "")));

const hashId = decodeURIComponent(location.hash.slice(1));
const isReadHash = hashId.startsWith("read/");
if (hashId.startsWith("blog/")) await blog.refresh().catch(() => {});
const initialEntry = entries.find((entry) => entry.id === hashId) || blog.entryFor(hashId) || entries[0];
const initialItem = entryOf(initialEntry);
function entryOf(entry) {
  return entries.find((candidate) => candidate.id === entry.parent) || (entry.section === "work" ? entries.find((candidate) => candidate.kind === "work") : null) || entry;
}
const terminalStart = !(initialEntry.kind === "overview" || initialEntry.page);
if (terminalStart) {
  await ensureEngine(Math.max(0, items.findIndex((item) => item.entry === initialItem)));
  if (!reduced.matches) await typeCmd(":e ~/hunt", 18);
  booted = true;
  child = initialEntry.parent ? initialEntry : null;
  wheel?.commitNow();
  child = null;
  if (!openEntry) {
    const current = wheel?.current();
    if (current) open(current.item.entry);
  }
  if (openEntry !== initialEntry) open(initialEntry);
} else {
  booted = true;
  await open(initialEntry);
}
if (isReadHash) {
  const bootPost = blog.get(hashId.slice(5));
  if (bootPost) openPostReader(bootPost);
}
blog.refresh().catch(() => {});
