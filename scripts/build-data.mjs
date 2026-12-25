// Bakes static JSON and syncs identity across the portfolio from portfolio.config.json.
// Usage:
//   node scripts/build-data.mjs                 # offline mode: applies portfolio.config.json using sample/existing GitHub stats
//   node scripts/build-data.mjs --fetch-github  # online mode: also fetches live GitHub stats, calendar & code wall via `gh` CLI
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const CONFIG = JSON.parse(fs.readFileSync(path.join(ROOT, "portfolio.config.json"), "utf8"));
const FETCH_GH = process.argv.includes("--fetch-github");

const ID = CONFIG.identity;
const OWNER = ID.github;
const now = new Date();
const iso = now.toISOString();
const YEAR = now.getUTCFullYear();
const TODAY = iso.slice(0, 10);

const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
const readJson = (file) => JSON.parse(read(file));
const write = (file, value) => {
  fs.mkdirSync(path.dirname(path.join(ROOT, file)), { recursive: true });
  fs.writeFileSync(path.join(ROOT, file), typeof value === "string" ? value : JSON.stringify(value, null, 1));
  console.log("wrote", file);
};
const slug = (s) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9.]+/g, "-").replace(/^-|-$/g, "");
const wrap = (text, width = 76) => {
  const out = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if ((line + " " + word).trim().length > width) {
      out.push(line);
      line = word;
    } else {
      line = (line + " " + word).trim();
    }
  }
  if (line) out.push(line);
  return out;
};

// ---------- 1. Sync HTML / JS / SVG identity ----------
function syncIdentity() {
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const domain = esc(ID.domain);
  const tagline = esc(ID.tagline);
  const ghUrl = `https://github.com/${encodeURIComponent(OWNER)}`;
  const xUrl = esc(CONFIG.links.find((l) => /x\.com|twitter/i.test(l.label) || /(^|\.)x\.com\//.test(l.url))?.url || `https://x.com/${OWNER}`);
  const barTitle = esc(ID.barTitle || ID.name.toUpperCase());

  // favicon.svg
  let fav = read("favicon.svg");
  fav = fav.replace(/<title>[^<]*<\/title>/, `<title>${domain}</title>`);
  write("favicon.svg", fav);

  const descRoot = `${esc(ID.name)} (${barTitle}) — ${tagline}`;
  const descSite = `${esc(ID.name)} (${barTitle}) — Application security research, projects, writing, tools and courses.`;
  const ogTitle = `${esc(ID.name)} (${barTitle}) — Application Security Research`;
  // Analytics (free, cookieless). Set portfolio.config.json → analytics.goatcounter = "<code>".
  const gcCode = String(CONFIG.analytics?.goatcounter || "").trim().replace(/[^a-z0-9-]/gi, "");
  const analyticsSnippet = gcCode
    ? `<script data-goatcounter="https://${gcCode}.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>`
    : "";
  const injectAnalytics = (html) => html.replace(/<!-- analytics:start -->[\s\S]*?<!-- analytics:end -->/, `<!-- analytics:start -->${analyticsSnippet}<!-- analytics:end -->`);

  // index.html
  let idx = read("index.html");
  idx = idx
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(ID.name)} — ${barTitle} · Application Security Research</title>`)
    .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${descRoot}">`)
    .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${ogTitle}">`)
    .replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${descRoot}">`)
    .replace(/<meta name="twitter:title" content="[^"]*">/, `<meta name="twitter:title" content="${ogTitle}">`)
    .replace(/<meta name="twitter:description" content="[^"]*">/, `<meta name="twitter:description" content="${descRoot}">`)
    .replace(/(<a class="brand"[^>]*>.*?<span>)[^<]*(<\/span><\/a>)/s, `$1${domain}$2`)
    .replace(/<a href="https:\/\/x\.com\/[^"]*" rel="me">twitter<\/a>/, `<a href="${xUrl}" rel="me">twitter</a>`)
    .replace(/<h1 class="sr-only">[^<]*<\/h1>/, `<h1 class="sr-only">${domain} — ${tagline}</h1>`)
    .replace(/<p class="note" aria-hidden="true">\/\/ [^<]*<\/p>/, `<p class="note" aria-hidden="true">// ${tagline}</p>`);
  write("index.html", injectAnalytics(idx));

  // site/index.html
  let sIdx = read("site/index.html");
  sIdx = sIdx
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(ID.name)} — ${barTitle} · Security Researcher</title>`)
    .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${descSite}">`)
    .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${ogTitle}">`)
    .replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${descSite}">`)
    .replace(/<meta name="twitter:title" content="[^"]*">/, `<meta name="twitter:title" content="${ogTitle}">`)
    .replace(/<meta name="twitter:description" content="[^"]*">/, `<meta name="twitter:description" content="${descSite}">`)
    .replace(/(<a class="brand"[^>]*>.*?<span>)[^<]*(<\/span><\/a>)/s, `$1${domain}$2`)
    .replace(/<a href="https:\/\/x\.com\/[^"]*" rel="me">twitter<\/a>/, `<a href="${xUrl}" rel="me">twitter</a>`)
    .replace(/<h1 class="sr-only">[^<]*<\/h1>/, `<h1 class="sr-only">${domain} — recon, projects, notes and themes.</h1>`)
    .replace(/<span class="bar-title">[^<]*<\/span>/, `<span class="bar-title">${barTitle}</span>`);
  write("site/index.html", injectAnalytics(sIdx));

  // glimpse.js
  let glimpse = read("glimpse.js");
  glimpse = glimpse.replace(/const NOTE_TEXT = "[^"]*";/, `const NOTE_TEXT = "// ${ID.tagline.replace(/"/g, '\\"')}";`);
  write("glimpse.js", glimpse);

  // site/terminal.js
  let term = read("site/terminal.js");
  const host = ID.host || ID.storagePrefix || "amnx";
  term = term
    .replace(/return \[\["[^"]*", "t-user"\], \["@[^"]*", "t-host"\]/, `return [[${JSON.stringify(ID.terminalUser || "root")}, "t-user"], [${JSON.stringify(`@${host}`)}, "t-host"]`)
    .replace(/item\.owner !== "[^"]*"/, `item.owner !== ${JSON.stringify(OWNER)}`);
  write("site/terminal.js", term);

  // site/editor.js
  const prefix = ID.storagePrefix || "portfolio";
  let ed = read("site/editor.js");
  ed = ed
    .replace(/const THEME_KEY = "[^"]*";/, `const THEME_KEY = "${prefix}.scheme";`)
    .replace(/const WORM_KEY = "[^"]*";/, `const WORM_KEY = "${prefix}.worm";`);
  write("site/editor.js", ed);
}

syncIdentity();

// ---------- 2. Themes ----------
const mixHex = (a, b, t) =>
  "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, "0")).join("");
const T = (name, description, light, bg, fg, accent, kw, str, num, fn, type, comment) => ({
  name,
  description,
  light,
  bg,
  fg,
  accent,
  kinds: { keyword: kw, string: str, number: num, function: fn, type, comment, text: fg, ident: mixHex(fg, kw, 0.3), member: fn, punct: mixHex(fg, bg, 0.45) },
});
const THEME_DEFS = [
  // Default: AMNXSEC's black + muted crimson identity.
  T("Crimson", "Muted crimson on black", false, "#090607", "#f0e2e5", "#d9536a", "#cf566d", "#e3b37a", "#ef9490", "#b28fd6", "#7fa9c9", "#967780"),
  T("Phosphor", "Green phosphor on black", false, "#050806", "#c9f2d9", "#00ff9d", "#00e58a", "#ffd166", "#ff7b72", "#5cd7ff", "#c792ea", "#668674"),
  T("Zero Day", "Red alert on black", false, "#0b0507", "#f3d9df", "#ff2e63", "#ff5c7a", "#ffb86b", "#ff8fab", "#7bdff2", "#d0a9ff", "#97767f"),
  T("Ghost", "Cold cyan shell", false, "#04090f", "#d6ecf7", "#38d6ff", "#38d6ff", "#9be7ff", "#ffb86b", "#6ee7b7", "#b39ddb", "#6a838f"),
  T("Amber CRT", "Warm CRT amber", false, "#0c0904", "#f3dfb7", "#ffb000", "#ffb000", "#ffe0a3", "#ff8c42", "#e8c170", "#d0b3ff", "#8f7e61"),
  T("Hex", "Violet exploit shell", false, "#0a0710", "#e4d8f7", "#b26bff", "#c77dff", "#ffd6a5", "#ff6ec7", "#6ee7ff", "#9d8cff", "#87799f"),
  T("Ransom", "Pink payload on black", false, "#0d0710", "#f2d9ee", "#ff2fb3", "#ff5cc8", "#ffd166", "#ff7a59", "#4fd1ff", "#c9a0e8", "#97768f"),
  T("Cobalt", "Blue team terminal", false, "#060b14", "#d8e6ff", "#4c8dff", "#6aa7ff", "#9be7ff", "#ffb86b", "#6ee7b7", "#b39ddb", "#71829b"),
  T("Synthwave", "Neon dusk on violet", false, "#0b0614", "#f5e9ff", "#ff4fd8", "#e879f9", "#ffd166", "#ff6b9d", "#5ce1e6", "#a78bfa", "#9b7fb8"),
  T("Toxic", "Acid lime on black", false, "#060a03", "#ebffd6", "#a3ff12", "#b6ff3b", "#ffe066", "#ff9f6b", "#4ade80", "#7dd3fc", "#7f9a63"),
  T("Abyss", "Deep teal ocean", false, "#040a0e", "#d9fbf7", "#2dd4bf", "#5eead4", "#7dd3fc", "#fde68a", "#38bdf8", "#a5b4fc", "#6b9799"),
  T("Indigo", "Midnight indigo and ice", false, "#070818", "#e0e7ff", "#818cf8", "#a5b4fc", "#bae6fd", "#f0abfc", "#7dd3fc", "#c4b5fd", "#8f97c2"),
  T("Bloodmoon", "Ember orange on black", false, "#0b0604", "#ffe9dd", "#ff7a3d", "#ff9a5c", "#ffd166", "#ffa37a", "#7dd3fc", "#c4b5fd", "#a3806f"),
  T("Onyx", "Monochrome terminal", false, "#080808", "#f5f5f5", "#d4d4d8", "#e5e5e5", "#bdbdbd", "#d4d4d8", "#ffffff", "#a3a3a3", "#9e9e9e"),
  T("Dossier", "Leaked docs on paper", true, "#f4f0e6", "#16231b", "#0a7a4a", "#0a6b4a", "#8a5a1a", "#b4532a", "#2c5d8a", "#5a4a8a", "#5d6960"),
];
const shade = (hex, f) =>
  "#" + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * f))).toString(16).padStart(2, "0")).join("");
const palettes = THEME_DEFS.map((t) => ({
  ...t,
  cursorline: shade(t.bg, t.light ? 0.96 : 1.5),
  ansi: [t.bg, t.kinds.keyword, t.kinds.string, t.kinds.number, t.kinds.function, t.kinds.type, t.accent, t.fg, t.kinds.comment, t.kinds.keyword, t.kinds.string, t.kinds.number, t.kinds.function, t.kinds.type, t.accent, t.fg],
  color1: t.kinds.keyword,
}));
const themes = palettes.map((t) => ({
  slug: slug(t.name),
  name: t.name,
  description: t.description,
  image: `/site/assets/themes/${slug(t.name)}.svg`,
  palette: t.ansi.slice(0, 8),
  repo: `https://github.com/${OWNER}`,
  included: true,
  source: "built-in palette",
}));
for (const t of palettes) {
  const k = t.kinds;
  const row = (y, w, c) => `<rect x="14" y="${y}" width="${w}" height="5" rx="2" fill="${c}" opacity=".9"/>`;
  write(
    `site/assets/themes/${slug(t.name)}.svg`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100"><rect width="160" height="100" fill="${t.bg}"/><rect y="0" width="160" height="9" fill="${t.cursorline}"/>${row(18, 50, k.keyword)}${row(30, 90, k.string)}${row(42, 36, k.function)}${row(54, 70, t.fg)}${row(66, 28, k.number)}${row(78, 100, k.comment)}<rect x="130" y="30" width="16" height="16" rx="3" fill="${t.accent}"/></svg>`
  );
}

// ---------- 3. GitHub helpers (only used with --fetch-github) ----------
const gh = (...args) => JSON.parse(execFileSync("gh", ["api", ...args], { encoding: "utf8", maxBuffer: 1 << 28 }));
const ghTry = (...args) => { try { return gh(...args); } catch { return null; } };
const ghRaw = (url) => execFileSync("gh", ["api", url, "-H", "Accept: application/vnd.github.raw"], { encoding: "utf8", maxBuffer: 1 << 26 });
const gql = (query) => gh("graphql", "-f", `query=${query}`).data;

function repoFacts(full) {
  if (!FETCH_GH || !full) return {};
  const r = ghTry(`repos/${full}`);
  if (!r) return {};
  let commits = null;
  try {
    const out = execFileSync("gh", ["api", `repos/${full}/commits?per_page=1`, "--include"], { encoding: "utf8", maxBuffer: 1 << 24 });
    const m = out.match(/page=(\d+)>; rel="last"/i);
    commits = m ? Number(m[1]) : 1;
  } catch {}
  const tree = ghTry(`repos/${full}/git/trees/${r.default_branch}?recursive=1`);
  return {
    stars: r.stargazers_count,
    forks: r.forks_count,
    watchers: r.subscribers_count ?? r.watchers_count,
    issues: r.open_issues_count,
    license: r.license?.spdx_id ?? null,
    language: r.language,
    pushed: r.pushed_at.slice(0, 10),
    created: r.created_at.slice(0, 10),
    branch: r.default_branch,
    commits,
    files: tree?.tree?.filter((n) => n.type === "blob").length ?? null,
  };
}

// ---------- 4. Projects ----------
const projects = CONFIG.projects.map((p) => {
  const id = slug(p.name);
  const urlRepo = p.url?.match(/^https:\/\/github\.com\/([^/]+)\/([^/#?]+)\/?(?:#.*)?$/);
  const full = p.githubRepo || (urlRepo ? `${urlRepo[1]}/${urlRepo[2]}` : null);
  const facts = repoFacts(full);
  const images = (p.shots || []).map((s, i) => ({
    file: s.startsWith("shots/") ? s : `shots/${path.basename(s)}`,
    source: s,
    alt: `${p.name} screenshot ${i + 1}`,
    xray: false,
  }));
  const lines = [
    `# ${p.name}`,
    "",
    ...images.slice(0, 1).map((_, i) => `\u0001IMG${i}\u0001`),
    "",
    `### ${p.desc}`,
    "",
    ...wrap(p.long || p.desc),
    "",
    ...(p.stack?.length ? ["Built with " + p.stack.join(" · "), ""] : []),
    ...images.slice(1).flatMap((_, i) => [`\u0001IMG${i + 1}\u0001`, ""]),
    ...(p.url ? [`[Visit](${p.url})`] : []),
    ...(p.links || []).map((l) => `[${l.label}](${l.url})`),
  ];
  return {
    repo: id,
    name: p.name,
    section: p.section || null,
    url: p.url || null,
    description: p.desc,
    long: p.long || "",
    tag: p.tag || null,
    stars: facts.stars ?? p.stars ?? null,
    language: facts.language ?? p.language ?? p.stack?.[0] ?? null,
    pushed: facts.pushed ?? p.pushed ?? null,
    forks: facts.forks ?? p.forks ?? null,
    watchers: facts.watchers ?? p.watchers ?? null,
    issues: facts.issues ?? p.issues ?? null,
    license: facts.license ?? p.license ?? null,
    created: facts.created ?? p.created ?? null,
    branch: facts.branch ?? p.branch ?? "main",
    commits: facts.commits ?? p.commits ?? null,
    files: facts.files ?? p.files ?? null,
    counts: {},
    github: full ? `https://github.com/${full}` : null,
    stack: p.stack || [],
    images,
    lines,
  };
});

// ---------- 5. GitHub Stats, Months, Wall ----------
const ICON_SLUG = { "C#": "csharp", "C++": "cplusplus", HTML: "html5", "Jupyter Notebook": "jupyter", "Objective-C": "apple", Shell: "gnubash", Vue: "vuedotjs", "Next.js": "nextdotjs", "Node.js": "nodedotjs", "React Native": "react", "Socket.io": "socketdotio", Rails: "rubyonrails", "Three.js": "threedotjs", Vercel: "vercel", Android: "android", Flutter: "flutter", PostgreSQL: "postgresql", Prisma: "prisma", Express: "express", React: "react", "Vanilla JS": "javascript", "Canvas 2D": "html5" };
const iconCache = new Map();
async function icon(name) {
  const s = ICON_SLUG[name] || name.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (iconCache.has(s)) return iconCache.get(s);
  let out = null;
  try {
    const r = await fetch(`https://cdn.jsdelivr.net/npm/simple-icons@13.21.0/icons/${s}.svg`);
    if (r.ok) {
      const m = (await r.text()).match(/<path d="([^"]+)"/);
      if (m) out = { slug: s, path: m[1] };
    }
  } catch {}
  iconCache.set(s, out);
  return out;
}

if (FETCH_GH) {
  const owned = gh("--paginate", `users/${OWNER}/repos?per_page=100&type=owner`).filter((r) => !r.fork);
  const langBytes = new Map();
  for (const r of owned.slice(0, 80)) {
    const l = ghTry(`repos/${r.full_name}/languages`) || {};
    for (const [name, bytes] of Object.entries(l)) {
      const e = langBytes.get(name) || { name, bytes: 0, repos: 0 };
      e.bytes += bytes;
      e.repos += 1;
      langBytes.set(name, e);
    }
  }
  const totalBytes = [...langBytes.values()].reduce((s, l) => s + l.bytes, 0) || 1;
  const languages = [];
  for (const l of [...langBytes.values()].sort((a, b) => b.bytes - a.bytes).slice(0, 12)) {
    languages.push({ ...l, share: l.bytes / totalBytes, icon: await icon(l.name) });
  }
  const toolCount = new Map();
  for (const p of CONFIG.projects) for (const s of p.stack || []) toolCount.set(s, (toolCount.get(s) || 0) + 1);
  const tools = [];
  for (const [name, repos] of [...toolCount].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 18)) {
    tools.push({ name, repos, via: ["projects"], icon: await icon(name) });
  }
  const site = [];
  for (const s of CONFIG.siteStack || []) site.push({ ...s, icon: await icon(s.name) });
  write("site/stack.json", { fetchedAt: iso, owner: OWNER, repos: Math.min(owned.length, 80), languages, tools, ai: [], site, source: "GitHub languages API + project stacks" });

  const LEVEL = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
  const cal = gql(`{user(login:"${OWNER}"){followers{totalCount} contributionsCollection(from:"${YEAR}-01-01T00:00:00Z",to:"${iso}"){contributionCalendar{totalContributions weeks{contributionDays{date contributionCount contributionLevel}}}}}}`).user;
  const days = cal.contributionsCollection.contributionCalendar.weeks.flatMap((w) => w.contributionDays).filter((d) => d.date <= TODAY).map((d) => ({ date: d.date, count: d.contributionCount, level: LEVEL[d.contributionLevel] ?? 0 }));
  const starRepos = owned.filter((r) => r.stargazers_count > 0).sort((a, b) => b.stargazers_count - a.stargazers_count);
  const ownStars = starRepos.reduce((s, r) => s + r.stargazers_count, 0);
  const snapshot = {
    account: OWNER,
    followers: cal.followers.totalCount,
    profile: `https://github.com/${OWNER}`,
    stars: { total: ownStars, own: ownStars, marketplace: 0, repositoryCount: owned.length, scope: "Public owned non-fork repositories", repositories: starRepos.map((r) => ({ name: r.full_name, url: r.html_url, stars: r.stargazers_count, extra: false })) },
    contributions: { from: `${YEAR}-01-01`, to: TODAY, year: YEAR, total: cal.contributionsCollection.contributionCalendar.totalContributions, source: "GitHub GraphQL contributionCalendar", days },
    sources: ["GitHub REST + GraphQL via gh"],
    fetchedAt: iso,
  };
  write("github-snapshot.json", snapshot);

  const months = [];
  for (let m = 0; m <= now.getUTCMonth(); m++) {
    const from = new Date(Date.UTC(YEAR, m, 1)).toISOString();
    const to = new Date(Math.min(Date.UTC(YEAR, m + 1, 1) - 1, now.getTime())).toISOString();
    const r = gql(`{user(login:"${OWNER}"){contributionsCollection(from:"${from}",to:"${to}"){commitContributionsByRepository(maxRepositories:5){repository{name owner{login}} contributions{totalCount}}}}}`).user.contributionsCollection.commitContributionsByRepository;
    months.push({ month: from.slice(0, 7), top: r.map((x) => ({ repo: x.repository.name, owner: x.repository.owner.login, commits: x.contributions.totalCount })) });
  }
  write("site/months.json", { from: snapshot.contributions.from, to: TODAY, fetchedAt: iso, scope: "GitHub-attributed public commit contributions per repository and month", months });

  const LANG = { ts: "js", tsx: "js", js: "js", jsx: "js", mjs: "js", rs: "rust", go: "c", cs: "c", kt: "c", java: "c", rb: "ruby", py: "python" };
  const wallRepos = CONFIG.wallRepos?.length ? CONFIG.wallRepos : owned.slice(0, 5).map((r) => [r.full_name, 2]);
  const files = [];
  for (const [full, n] of wallRepos) {
    const r = ghTry(`repos/${full}`);
    if (!r) continue;
    const tree = ghTry(`repos/${full}/git/trees/${r.default_branch}?recursive=1`)?.tree || [];
    const pick = tree.filter((f) => f.type === "blob" && LANG[f.path.split(".").pop()] && f.size > 800 && f.size < 8000 && !/test|spec|mock|node_modules|dist|vendor|\.min\.|generated/i.test(f.path)).slice(0, n);
    for (const f of pick) {
      const text = ghRaw(`repos/${full}/git/blobs/${f.sha}`);
      files.push({ repo: full.split("/")[1], path: f.path, sha: f.sha, lang: LANG[f.path.split(".").pop()], firstLine: 1, url: `https://github.com/${full}/blob/${f.sha}/${f.path}`, lines: text.replace(/\t/g, "  ").split("\n").slice(0, 80).map((l) => l.replace(/\s+$/, "")) });
    }
  }
  const wallThemes = palettes.map((t) => ({ name: slug(t.name), light: t.light, source: "built-in palette", accent: t.accent, bg: t.bg, fg: t.fg, selection: t.accent, selectionText: t.bg, kinds: t.kinds, cursorline: t.cursorline }));
  if (files.length) {
    write("wall.json", { files, themes: wallThemes });
    write("wall.txt", files.flatMap((f) => f.lines).filter(Boolean).join("\n"));
  }
} else {
  // Offline mode: update wall.json themes + keep existing/sample code wall
  const wall = readJson("wall.json");
  wall.themes = palettes.map((t) => ({ name: slug(t.name), light: t.light, source: "built-in palette", accent: t.accent, bg: t.bg, fg: t.fg, selection: t.accent, selectionText: t.bg, kinds: t.kinds, cursorline: t.cursorline }));
  write("wall.json", wall);
}

// ---------- 6. content.json & themes.json ----------
const aboutLines = [
  `# ${ID.name}`,
  "",
  CONFIG.about.bio,
  ...(CONFIG.about.extra ? ["", CONFIG.about.extra] : []),
  "",
  ...CONFIG.links.filter((l) => !l.url.startsWith("mailto:")).map((l) => `[${l.label}](${l.url})`),
];
const about = {
  repo: OWNER,
  name: ID.name,
  lines: aboutLines,
  story: CONFIG.about.story || [],
  focus: CONFIG.about.focus || [],
  roles: CONFIG.about.roles || [],
};
// Blog posts: one markdown file per post in blog/posts/*.md (written by the
// Sveltia CMS admin panel, or by hand). The legacy blog/posts.json list is
// only a fallback — markdown posts win on slug conflicts.
function parseScalar(value) {
  const v = String(value).trim();
  if (v.startsWith('"') && v.endsWith('"')) {
    try {
      return JSON.parse(v);
    } catch {}
  }
  if (v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
  if (v.startsWith("[") && v.endsWith("]")) {
    const inner = v.slice(1, -1).trim();
    return inner ? inner.split(",").map((item) => parseScalar(item)) : [];
  }
  return v;
}

function parseFrontmatter(text) {
  const match = String(text).match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return { fm: {}, body: String(text) };
  const fm = {};
  let listKey = null;
  for (const line of match[1].split(/\r?\n/)) {
    const item = line.match(/^\s+-\s+(.*)$/);
    if (item && listKey) {
      if (!Array.isArray(fm[listKey])) fm[listKey] = [];
      fm[listKey].push(parseScalar(item[1]));
      continue;
    }
    const kv = line.match(/^([\w-]+):\s*(.*)$/);
    if (!kv) continue;
    listKey = kv[2].trim() === "" ? kv[1] : null;
    fm[kv[1]] = kv[2].trim() === "" ? [] : parseScalar(kv[2]);
  }
  return { fm, body: text.slice(match[0].length) };
}

function readMarkdownPosts() {
  const dir = path.join(ROOT, "blog", "posts");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.toLowerCase().endsWith(".md"))
    .sort()
    .flatMap((name) => {
      const { fm, body } = parseFrontmatter(read(`blog/posts/${name}`));
      const title = String(fm.title || "").trim();
      if (!title) return [];
      const date = String(fm.date || TODAY).slice(0, 10);
      const tags = Array.isArray(fm.tags) ? fm.tags.map(String).filter(Boolean) : String(fm.tags || "").split(",").map((t) => t.trim()).filter(Boolean);
      const list = (value) => (Array.isArray(value) ? value.map(String).filter(Boolean) : String(value || "").split(",").map((t) => t.trim()).filter(Boolean));
      return [{
        slug: name.replace(/\.md$/i, ""),
        title,
        date,
        kind: String(fm.kind || "Write-up").trim(),
        tags,
        tools: list(fm.tools),
        tldr: list(fm.tldr),
        severity: String(fm.severity || "").trim(),
        cover: String(fm.cover || "").trim(),
        excerpt: String(fm.excerpt || "").trim(),
        body: body.replace(/^\n+/, ""),
        updated: String(fm.updated || date),
      }];
    });
}

let blogPosts = [];
try {
  const blogFile = readJson("blog/posts.json");
  blogPosts = Array.isArray(blogFile) ? blogFile : blogFile.posts || [];
} catch {}
{
  const bySlug = new Map(blogPosts.map((post) => [post.slug, post]));
  for (const post of readMarkdownPosts()) bySlug.set(post.slug, post);
  blogPosts = [...bySlug.values()].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || String(b.updated || "").localeCompare(String(a.updated || "")));
}
// ---------- 6.5. Courses (courses/*.md, editable in /admin/) ----------
// Each course gets a generated SVG cover when no cover is set, so a course
// can be added from the CMS with only a title — covers are drawn here.
const escXml = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const COVER_ACCENTS = ["#00ff9d", "#38d6ff", "#b26bff", "#ffb000", "#ff2e63", "#4c8dff"];

function wrapLabel(text, maxChars) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    if (line && (line + " " + word).length > maxChars) {
      lines.push(line);
      line = word;
    } else {
      line = (line + " " + word).trim();
    }
  }
  if (line) lines.push(line);
  return lines;
}

function coverGlyph(text) {
  const t = String(text).toLowerCase();
  if (/recon|network|subdomain|dns|scan/.test(t)) return "recon";
  if (/web|api|owasp|idor|auth|access|security|shield/.test(t)) return "shield";
  if (/exploit|bug|vuln|hunt|fuzz/.test(t)) return "bug";
  return "terminal";
}

function courseCoverSvg(course, index) {
  const accent = COVER_ACCENTS[index % COVER_ACCENTS.length];
  const glyph = coverGlyph(`${course.title} ${course.description}`);
  const title = String(course.title || "Course");
  let lines = wrapLabel(title, 24);
  if (lines.length > 2) lines = wrapLabel(title, 33);
  const titleSize = lines.length > 2 || title.length > 44 ? 34 : 42;
  const platform = (course.platform || "Course").toUpperCase();
  const meta = [course.price, course.level].filter(Boolean).map((v) => String(v).toUpperCase()).join("  ·  ");
  const number = String(index + 1).padStart(2, "0");
  const titleSpans = lines
    .slice(0, 3)
    .map((line, i) => `<tspan x="64" dy="${i === 0 ? 0 : Math.round(titleSize * 1.16)}">${escXml(line)}</tspan>`)
    .join("");
  const glyphs = {
    recon: `<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3"/><path d="M12 1.5v5M12 17.5v5M1.5 12h5M17.5 12h5"/>`,
    shield: `<path d="M12 2l9 4v6c0 5-4 9-9 10-5-1-9-5-9-10V6z"/><path d="M8.5 12.2l2.4 2.4 4.6-4.8"/>`,
    bug: `<rect x="7.5" y="8" width="9" height="10" rx="4.5"/><path d="M9.5 8L7.5 4.5M14.5 8l2-3.5M7 12H3.5M17 12h3.5M7 16l-3 2M17 16l3 2M12 8v10"/>`,
    terminal: "",
  };
  const glyphBody =
    glyph === "terminal"
      ? `<text x="112" y="185" text-anchor="middle" font-family="'IBM Plex Mono','DejaVu Sans Mono',monospace" font-size="44" font-weight="700" fill="${accent}">&gt;_</text>`
      : `<g transform="translate(82 140) scale(2.5)" fill="none" stroke="${accent}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${glyphs[glyph]}</g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450" role="img" aria-label="${escXml(title)} cover">
<defs>
<radialGradient id="glow" cx="82%" cy="18%" r="70%"><stop offset="0" stop-color="${accent}" stop-opacity=".22"/><stop offset=".55" stop-color="${accent}" stop-opacity="0"/></radialGradient>
<linearGradient id="shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#050806" stop-opacity=".1"/><stop offset="1" stop-color="#050806" stop-opacity=".92"/></linearGradient>
<pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#c9f2d9" stroke-opacity=".055"/></pattern>
<pattern id="scan" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="1" fill="#000" fill-opacity=".22"/></pattern>
</defs>
<rect width="800" height="450" fill="#050806"/>
<rect width="800" height="450" fill="#0a120c"/>
<rect width="800" height="450" fill="url(#glow)"/>
<rect width="800" height="450" fill="url(#grid)"/>
<rect width="800" height="450" fill="url(#shade)"/>
<text x="640" y="392" font-family="'IBM Plex Mono','DejaVu Sans Mono',monospace" font-size="230" font-weight="700" fill="none" stroke="${accent}" stroke-opacity=".16" text-anchor="end">${number}</text>
<rect x="64" y="44" width="${18 + platform.length * 10.5}" height="32" rx="16" fill="none" stroke="${accent}" stroke-opacity=".65"/>
<text x="${73 + (platform.length * 10.5) / 2}" y="65" text-anchor="middle" font-family="'IBM Plex Mono','DejaVu Sans Mono',monospace" font-size="13" letter-spacing="1.6" fill="${accent}">${escXml(platform)}</text>
<text x="736" y="65" text-anchor="end" font-family="'IBM Plex Mono','DejaVu Sans Mono',monospace" font-size="12" letter-spacing="2" fill="#6f9a86">AMNX // COURSES</text>
<rect x="64" y="122" width="96" height="96" rx="22" fill="${accent}" fill-opacity=".07" stroke="${accent}" stroke-opacity=".55"/>
${glyphBody}
<text x="64" y="330" font-family="'IBM Plex Mono','DejaVu Sans Mono',monospace" font-size="${titleSize}" font-weight="700" fill="#e8fff3" letter-spacing="-.5">${titleSpans}</text>
<rect x="64" y="372" width="672" height="1.5" fill="${accent}" fill-opacity=".28"/>
<text x="64" y="404" font-family="'IBM Plex Mono','DejaVu Sans Mono',monospace" font-size="13" letter-spacing="1.8" fill="${accent}">${escXml(meta)}</text>
<circle cx="736" cy="400" r="5" fill="${accent}"/>
<rect width="800" height="450" fill="url(#scan)"/>
<rect x=".75" y=".75" width="798.5" height="448.5" fill="none" stroke="#c9f2d9" stroke-opacity=".14"/>
</svg>
`;
}

function readCourses() {
  const dir = path.join(ROOT, "courses");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.toLowerCase().endsWith(".md"))
    .sort()
    .flatMap((name) => {
      const { fm } = parseFrontmatter(read(`courses/${name}`));
      const title = String(fm.title || "").trim();
      if (!title) return [];
      const order = Number(fm.order);
      return [{
        slug: name.replace(/\.md$/i, ""),
        title,
        platform: String(fm.platform || "").trim(),
        url: String(fm.url || "").trim(),
        price: String(fm.price || "").trim(),
        level: String(fm.level || "").trim(),
        status: String(fm.status || "available").trim() || "available",
        description: String(fm.description || "").trim(),
        cover: String(fm.cover || "").trim(),
        order: Number.isFinite(order) ? order : 99,
      }];
    })
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
}

const courses = readCourses().map((course, index) => {
  // Generated cover (when none uploaded via CMS). Always refreshed at build.
  const autoCover = `assets/courses/${course.slug}.svg`;
  write(`site/${autoCover}`, courseCoverSvg(course, index));
  const custom = course.cover && !/^https?:\/\//i.test(course.cover) ? course.cover.replace(/^(?:\.\.\/)+/, "") : "";
  return { ...course, cover: custom || autoCover };
});

// ---------- 6.6. Blog covers (auto-generated when a post has no cover) ----------
function postGlyph(kind) {
  const k = String(kind || "").toLowerCase();
  if (/method/.test(k)) return "layers";
  if (/report|vuln/.test(k)) return "shield";
  if (/achiev/.test(k)) return "star";
  if (/research/.test(k)) return "recon";
  return "terminal";
}

function postCoverSvg(post, index) {
  const accent = COVER_ACCENTS[index % 3 === 0 ? 0 : index % 3 === 1 ? 4 : 1]; // crimson family
  const kind = String(post.kind || "Write-up");
  const glyph = postGlyph(kind);
  const title = String(post.title || "");
  let lines = wrapLabel(title, 24);
  if (lines.length > 2) lines = wrapLabel(title, 32);
  const size = lines.length > 2 ? 31 : lines.length > 1 ? 37 : 42;
  const titleY = lines.length > 2 ? 258 : lines.length > 1 ? 292 : 316;
  const spans = lines.slice(0, 3).map((line, i) => `<tspan x="64" dy="${i === 0 ? 0 : Math.round(size * 1.16)}">${escXml(line)}</tspan>`).join("");
  const tags = (post.tags || []).slice(0, 4).map((t) => `#${t}`).join("   ");
  const num = String(index + 1).padStart(2, "0");
  const glyphs = {
    layers: `<path d="M2 8 12 3l10 5-10 5z"/><path d="M2 12l10 5 10-5"/><path d="M2 16l10 5 10-5"/>`,
    shield: `<path d="M12 2l9 4v6c0 5-4 9-9 10-5-1-9-5-9-10V6z"/><path d="M8.5 12.2l2.4 2.4 4.6-4.8"/>`,
    star: `<path d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.2 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8z"/>`,
    recon: `<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3"/><path d="M12 1.5v5M12 17.5v5M1.5 12h5M17.5 12h5"/>`,
    terminal: "",
  };
  const glyphBody = glyph === "terminal"
    ? `<text x="112" y="185" text-anchor="middle" font-family="'IBM Plex Mono','DejaVu Sans Mono',monospace" font-size="44" font-weight="700" fill="${accent}">&gt;_</text>`
    : `<g transform="translate(82 140) scale(2.5)" fill="none" stroke="${accent}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${glyphs[glyph]}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450" role="img" aria-label="${escXml(title)} cover">
<defs>
<radialGradient id="glow" cx="82%" cy="18%" r="70%"><stop offset="0" stop-color="${accent}" stop-opacity=".24"/><stop offset=".55" stop-color="${accent}" stop-opacity="0"/></radialGradient>
<linearGradient id="shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#090607" stop-opacity=".08"/><stop offset="1" stop-color="#090607" stop-opacity=".92"/></linearGradient>
<pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#f0e2e5" stroke-opacity=".055"/></pattern>
<pattern id="scan" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="1" fill="#000" fill-opacity=".22"/></pattern>
</defs>
<rect width="800" height="450" fill="#090607"/>
<rect width="800" height="450" fill="url(#glow)"/>
<rect width="800" height="450" fill="url(#grid)"/>
<rect width="800" height="450" fill="url(#shade)"/>
<text x="642" y="392" font-family="'IBM Plex Mono','DejaVu Sans Mono',monospace" font-size="230" font-weight="700" fill="none" stroke="${accent}" stroke-opacity=".16" text-anchor="end">${num}</text>
<rect x="64" y="44" width="${16 + kind.length * 10.5}" height="32" rx="16" fill="none" stroke="${accent}" stroke-opacity=".65"/>
<text x="${72 + (kind.length * 10.5) / 2}" y="65" text-anchor="middle" font-family="'IBM Plex Mono','DejaVu Sans Mono',monospace" font-size="13" letter-spacing="1.4" fill="${accent}">${escXml(kind.toUpperCase())}</text>
<text x="736" y="65" text-anchor="end" font-family="'IBM Plex Mono','DejaVu Sans Mono',monospace" font-size="12" letter-spacing="2" fill="#967780">AMNX // WRITE-UPS</text>
<rect x="64" y="122" width="96" height="96" rx="22" fill="${accent}" fill-opacity=".07" stroke="${accent}" stroke-opacity=".55"/>
${glyphBody}
<text x="64" y="${titleY}" font-family="'IBM Plex Mono','DejaVu Sans Mono',monospace" font-size="${size}" font-weight="700" fill="#f0e2e5" letter-spacing="-.5">${spans}</text>
<rect x="64" y="372" width="672" height="1.5" fill="${accent}" fill-opacity=".28"/>
<text x="64" y="404" font-family="'IBM Plex Mono','DejaVu Sans Mono',monospace" font-size="13" letter-spacing="1.4" fill="${accent}">${escXml(tags.toUpperCase())}</text>
<circle cx="736" cy="400" r="5" fill="${accent}"/>
<rect width="800" height="450" fill="url(#scan)"/>
<rect x=".75" y=".75" width="798.5" height="448.5" fill="none" stroke="#f0e2e5" stroke-opacity=".14"/>
</svg>
`;
}

blogPosts = blogPosts.map((post, index) => {
  const autoCover = `assets/blog-covers/${post.slug}.svg`;
  write(`site/${autoCover}`, postCoverSvg(post, index));
  const custom = post.cover && !/^https?:\/\//i.test(post.cover) ? String(post.cover).replace(/^(?:\.\.\/)+/, "") : "";
  return { ...post, cover: custom || autoCover };
});

// ---------- 6.8. SEO artifacts: RSS feed, sitemap, robots ----------
const SITE_URL = String(ID.siteUrl || "https://amnxsec.github.io/amnx/").replace(/\/?$/, "/");
const xmlEsc = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const siteDesc = `${ID.name} (${ID.barTitle || "AMNXSEC"}) — ${CONFIG.about?.bio || ID.tagline}`.trim();
const rssItems = blogPosts
  .map((post) => {
    const link = `${SITE_URL}site/#read/${post.slug}`;
    const date = new Date(`${post.date}T00:00:00Z`);
    const pub = Number.isNaN(date.getTime()) ? new Date().toUTCString() : date.toUTCString();
    const cats = (post.tags || []).map((tag) => `<category>${xmlEsc(tag)}</category>`).join("");
    return `    <item>\n      <title>${xmlEsc(post.title)}</title>\n      <link>${xmlEsc(link)}</link>\n      <guid isPermaLink="false">${xmlEsc(link)}</guid>\n      <pubDate>${pub}</pubDate>\n      <description>${xmlEsc(post.excerpt || post.title)}</description>\n      ${cats}\n    </item>`;
  })
  .join("\n");
write(
  "rss.xml",
  `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n  <channel>\n    <title>${xmlEsc(ID.name)} — ${xmlEsc(ID.barTitle || "AMNXSEC")}</title>\n    <link>${xmlEsc(SITE_URL)}</link>\n    <atom:link href="${xmlEsc(SITE_URL)}rss.xml" rel="self" type="application/rss+xml"/>\n    <description>${xmlEsc(siteDesc)}</description>\n    <language>en</language>\n    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>\n${rssItems}\n  </channel>\n</rss>\n`
);
const sitemapUrls = [
  [SITE_URL, TODAY],
  [`${SITE_URL}site/`, TODAY],
  ...["about", "work", "blog", "content", "courses", "arsenal", "contact"].flatMap((page) => (page === "courses" && !courses.length ? [] : [[`${SITE_URL}site/#${page}/`, TODAY]])),
  ...blogPosts.map((post) => [`${SITE_URL}site/#read/${post.slug}`, String(post.updated || post.date).slice(0, 10)]),
];
write(
  "sitemap.xml",
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapUrls
    .map(([loc, mod]) => `  <url><loc>${xmlEsc(loc)}</loc><lastmod>${mod}</lastmod></url>`)
    .join("\n")}\n</urlset>\n`
);
write("robots.txt", `User-agent: *\nAllow: /\nSitemap: ${SITE_URL}sitemap.xml\n`);

// YouTube auto-sync (scripts/sync-youtube.mjs → youtube.json), merged with manual items
let videoItems = [];
let ytChannelInfo = null;
try {
  const yt = JSON.parse(read("youtube.json"));
  videoItems = (yt.items || []).map((item) => ({ kind: item.kind || "Video", title: item.title, url: item.url, desc: item.desc || "", published: item.published || "" }));
  ytChannelInfo = yt.channelInfo || null;
} catch {}
{
  const seen = new Set(videoItems.map((item) => item.url));
  for (const item of CONFIG.content?.items || []) {
    if (item.url && seen.has(item.url)) continue;
    videoItems.push({ kind: item.kind || "Video", title: item.title, url: item.url, desc: item.desc || "" });
    if (item.url) seen.add(item.url);
  }
}
const mergedContent = {
  channel: CONFIG.content?.channel || "",
  channelInfo: ytChannelInfo,
  items: videoItems,
};

const themeThumbs = Object.fromEntries(themes.map((t) => [t.slug, `assets/themes/${t.slug}.svg`]));
write("site/content.json", {
  owner: OWNER,
  fetchedAt: iso,
  about,
  projects,
  palettes,
  themeStats: {},
  themeThumbs,
  work: CONFIG.work || [],
  talks: CONFIG.talks || [],
  content: mergedContent,
  courses,
  research: CONFIG.research || [],
  arsenal: CONFIG.arsenal || null,
  projectsNote: CONFIG.projectsNote || "",
  links: CONFIG.links || [],
  blog: { publish: CONFIG.blog?.publish || {}, posts: blogPosts },
});
write("themes.json", { source: "built-in palettes", snapshot: TODAY, themes });
console.log(`done (${FETCH_GH ? "online" : "offline"}): ${projects.length} projects, ${themes.length} themes`);
