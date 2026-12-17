const crypto = require("crypto");
const fs = require("fs").promises;
const path = require("path");
const sharp = require("sharp");
const { getDataPath } = require("../utils/paths");

function getInitial(name) {
  const trimmed = String(name || "Profile").trim();
  const first = Array.from(trimmed)[0] || "P";
  return first.toLocaleUpperCase();
}

function hashText(value) {
  return crypto.createHash("sha1").update(String(value)).digest("hex");
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const ICON_STYLE_VERSION = "hs-green-text-v1";

function buildIconSvg(initial) {
  const safeInitial = escapeXml(initial);

  return `
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="hsGreen" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#11946b"/>
      <stop offset="1" stop-color="#0e7c5b"/>
    </linearGradient>
  </defs>
  <rect width="256" height="256" rx="44" fill="url(#hsGreen)"/>
  <text x="128" y="132"
    text-anchor="middle"
    dominant-baseline="central"
    font-family="Segoe UI, Arial, sans-serif"
    font-size="132"
    font-weight="900"
    fill="#ffffff">${safeInitial}</text>
</svg>`;
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

function pngToIcoBuffer(pngBuffer) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // icon type
  header.writeUInt16LE(1, 4); // image count

  const directory = Buffer.alloc(16);
  directory.writeUInt8(0, 0); // 256px width
  directory.writeUInt8(0, 1); // 256px height
  directory.writeUInt8(0, 2); // color count
  directory.writeUInt8(0, 3); // reserved
  directory.writeUInt16LE(1, 4); // color planes
  directory.writeUInt16LE(32, 6); // bits per pixel
  directory.writeUInt32LE(pngBuffer.length, 8);
  directory.writeUInt32LE(header.length + directory.length, 12);

  return Buffer.concat([header, directory, pngBuffer]);
}

async function ensureProfileIcon(profile) {
  if (!profile?.id) return null;

  const profileName = String(profile.name || "Profile").trim() || "Profile";
  const initial = getInitial(profileName);
  const signature = hashText(`${ICON_STYLE_VERSION}:${profile.id}:${profileName}:${initial}`).slice(0, 12);
  const iconDir = getDataPath("profile-icons");
  const icoPath = path.join(iconDir, `${profile.id}-${signature}.ico`);
  const metaPath = path.join(iconDir, `${profile.id}.json`);

  try {
    const meta = JSON.parse(await fs.readFile(metaPath, "utf8"));
    if (meta.signature === signature && meta.icoPath && (await fileExists(meta.icoPath))) {
      return meta.icoPath;
    }
  } catch {}

  await fs.mkdir(iconDir, { recursive: true });

  const svg = buildIconSvg(initial);
  const pngBuffer = await sharp(Buffer.from(svg)).png().resize(256, 256).toBuffer();
  const icoBuffer = pngToIcoBuffer(pngBuffer);
  await fs.writeFile(icoPath, icoBuffer);
  await fs.writeFile(
    metaPath,
    JSON.stringify({ profileId: profile.id, profileName, initial, signature, styleVersion: ICON_STYLE_VERSION, icoPath }, null, 2),
    "utf8",
  );

  return icoPath;
}

module.exports = {
  ensureProfileIcon,
  getInitial,
  buildIconSvg,
  ICON_STYLE_VERSION,
};
