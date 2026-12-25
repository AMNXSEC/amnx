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
fs.writeFileSync(OUT, JSON.stringify({ channelId, channel: CHANNEL_URL, syncedAt: new Date().toISOString(), items }, null, 2) + "\n");
console.log(`synced ${items.length} video${items.length === 1 ? "" : "s"} from ${channelId}: ${items.map((i) => i.kind).join(", ")}`);
