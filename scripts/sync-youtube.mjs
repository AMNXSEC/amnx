#!/usr/bin/env node
// Syncs the AMNXSEC YouTube channel into youtube.json (RSS feed — no API key).
// Runs locally and from .github/workflows/sync-youtube.yml (daily / manual).
// scripts/build-data.mjs merges youtube.json with the manual items in
// portfolio.config.json → site/content.json.
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const CONFIG = JSON.parse(fs.readFileSync(path.join(ROOT, "portfolio.config.json"), "utf8"));
const OUT = path.join(ROOT, "youtube.json");
const CHANNEL_URL = String(CONFIG.content?.channel || CONFIG.links?.find((l) => /yout/i.test(l.label))?.url || "").trim().replace(/\/$/, "");
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36";

const decode = (value) =>
  String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(Number(num)));

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9", Accept: "text/html,application/xml,*/*" },
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.text();
}

let channelId = String(CONFIG.content?.channelId || "").trim();
if (!channelId && fs.existsSync(OUT)) {
  try {
    channelId = String(JSON.parse(fs.readFileSync(OUT, "utf8")).channelId || "").trim();
  } catch {}
}
if (!channelId && CHANNEL_URL) {
  const html = await fetchText(CHANNEL_URL);
  const m = html.match(/"(?:externalId|channelId|browseId)":"(UC[A-Za-z0-9_-]{22})"/);
  if (m) channelId = m[1];
}
if (!/^UC[A-Za-z0-9_-]{22}$/.test(channelId)) throw new Error("Could not resolve the YouTube channel id (set content.channelId in portfolio.config.json)");

const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
const xml = await fetchText(feedUrl);
const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => m[1]);
const items = entries
  .map((entry) => {
    const pick = (re) => (entry.match(re) || [])[1] || "";
    const videoId = pick(/<yt:videoId>([^<]+)<\/yt:videoId>/);
    const title = decode(pick(/<title>([\s\S]*?)<\/title>/)).trim();
    const url = pick(/<link rel="alternate" href="([^"]+)"/) || (videoId ? `https://www.youtube.com/watch?v=${videoId}` : "");
    const published = pick(/<published>([^<]+)<\/published>/).slice(0, 10);
    if (!videoId || !title || !url) return null;
    const short = /\/shorts\//.test(url) || /#shorts?\b/i.test(title);
    const cleanTitle = title.replace(/\s*#[\w-]+/g, "").trim() || title;
    return {
      kind: short ? "Shorts" : "Video",
      title: cleanTitle,
      url,
      desc: published ? `Published ${published}` : "",
      published,
      videoId,
    };
  })
  .filter(Boolean)
  .sort((a, b) => String(b.published).localeCompare(String(a.published)));

if (!items.length) throw new Error("YouTube feed returned no entries");

// ---------- channel info (subscribers / videos / views / joined / avatar) ----------
const cleanText = (value) => decode(String(value || "")).replace(/\s+/g, " ").trim();
const parseCount = (value) => {
  const m = String(value || "").match(/([\d.,]+)\s*([KMB])?/i);
  if (!m) return null;
  const num = parseFloat(m[1].replace(/,/g, ""));
  if (!Number.isFinite(num)) return null;
  return Math.round(num * ({ K: 1e3, M: 1e6, B: 1e9 }[(m[2] || "").toUpperCase()] || 1));
};
const jsonString = (raw) => {
  try {
    return JSON.parse(`"${raw}"`);
  } catch {
    return raw;
  }
};

let channelInfo = null;
try {
  const home = await fetchText(CHANNEL_URL);
  let about = "";
  for (let attempt = 0; attempt < 3 && !about; attempt++) {
    about = await fetchText(`${CHANNEL_URL}/about`).catch(() => "");
    if (!about) await new Promise((resolve) => setTimeout(resolve, 600));
  }
  if (!about) about = home;
  const meta = home.match(/"channelMetadataRenderer":\{"title":"((?:\\.|[^"\\])*)","description":"((?:\\.|[^"\\])*)"/);
  const name = cleanText(meta ? jsonString(meta[1]) : "") || "YouTube";
  const descriptionRaw = decode(meta ? jsonString(meta[2]) : "").trim();
  const description = descriptionRaw.replace(/\s+/g, " ");
  const handleM = home.match(/"vanityChannelUrl":"[^"]*\/@([\w.-]+)"/) || about.match(/"canonicalChannelUrl":"[^"]*\/@([\w.-]+)"/);
  const handle = handleM ? `@${handleM[1]}` : "";
  const subsRaw = cleanText((about.match(/"subscriberCountText":"([^"]+)"/) || [])[1] || "");
  const viewsRaw = cleanText((about.match(/"viewCountText":"([^"]+)"/) || [])[1] || "");
  const joinedRaw = cleanText((about.match(/"joinedDateText":\{"content":"([^"]+)"/) || [])[1] || "");
  const videosLabel = (home.match(/"accessibilityLabel":"[^"]*?([\d.,]+\s*[KMB]?\s*videos?)"/) || [])[1] || "";
  const avatarRaw =
    (home.match(/"channelMetadataRenderer":[^]*?"avatar":\{"thumbnails":\[\{"url":"(https:\/\/yt3[^"]+)"/) || [])[1] ||
    (home.match(/"avatar":\{"thumbnails":\[\{"url":"(https:\/\/yt3[^"]+)"/) || [])[1] ||
    "";
  const avatarUrl = avatarRaw.replace(/=s\d+[^/]*$/, "=s240-c-k-c0x00ffffff-no-rj");
  let avatar = avatarUrl;
  if (avatarUrl) {
    try {
      const res = await fetch(avatarUrl, { headers: { "User-Agent": UA, Accept: "image/*" }, redirect: "follow" });
      if (res.ok) {
        const bytes = Buffer.from(await res.arrayBuffer());
        if (bytes.length > 1000) {
          fs.mkdirSync(path.join(ROOT, "site", "assets"), { recursive: true });
          fs.writeFileSync(path.join(ROOT, "site", "assets", "youtube-avatar.jpg"), bytes);
          avatar = "assets/youtube-avatar.jpg";
        }
      }
    } catch {}
  }
  // tagline = first paragraph of the description that isn't a heading
  const paragraph =
    descriptionRaw
      .split(/\r?\n+/)
      .map((line) => line.trim())
      .find((line) => line && !line.startsWith("#")) ||
    descriptionRaw
      .split(/\r?\n+/)
      .map((line) => line.replace(/^#+\s*/, "").trim())
      .find(Boolean) ||
    description.slice(0, 160);
  channelInfo = {
    name,
    handle,
    tagline: paragraph.slice(0, 220),
    description: description.slice(0, 600),
    subscribers: parseCount(subsRaw),
    subscribersText: subsRaw,
    videos: parseCount(videosLabel),
    videosText: videosLabel,
    views: parseCount(viewsRaw),
    viewsText: viewsRaw,
    joined: joinedRaw.replace(/^Joined\s+/i, ""),
    joinedText: joinedRaw,
    avatar,
    url: CHANNEL_URL,
    subscribeUrl: CHANNEL_URL ? `${CHANNEL_URL}?sub_confirmation=1` : "",
  };
} catch (error) {
  console.warn("channel info fetch skipped:", error.message);
}

fs.writeFileSync(OUT, JSON.stringify({ channelId, channel: CHANNEL_URL, syncedAt: new Date().toISOString(), channelInfo, items }, null, 2) + "\n");
console.log(
  `synced ${items.length} video${items.length === 1 ? "" : "s"} from ${channelId}${channelInfo ? ` · ${channelInfo.subscribers ?? "?"} subs · ${channelInfo.views ?? "?"} views · ${channelInfo.videos ?? "?"} videos` : ""}: ${items.map((i) => i.kind).join(", ")}`
);
