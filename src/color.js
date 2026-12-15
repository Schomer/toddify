// Artwork color extraction and dynamic UI palette generation.
// Samples primary and accent hues from album art and derives contrast-safe
// CSS custom properties for dark/light themes in subtle or vivid intensity.

const ART_PALETTE_CACHE = new Map();
const ART_PALETTE_CACHE_MAX = 100;
const SAMPLE_SIZE = 32;
const HUE_BINS = 24;

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const l = (max + min) / 2;
  if (d === 0) return { h: 0, s: 0, l };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
  else if (max === gn) h = ((bn - rn) / d + 2) * 60;
  else h = ((rn - gn) / d + 4) * 60;
  return { h: (h + 360) % 360, s, l };
}

function hslToRgb(h, s, l) {
  const hn = ((h % 360) + 360) % 360;
  const sn = clamp(s, 0, 1);
  const ln = clamp(l, 0, 1);
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hn < 60) [r, g, b] = [c, x, 0];
  else if (hn < 120) [r, g, b] = [x, c, 0];
  else if (hn < 180) [r, g, b] = [0, c, x];
  else if (hn < 240) [r, g, b] = [0, x, c];
  else if (hn < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

function rgbToHex(r, g, b) {
  return (
    "#" +
    [r, g, b]
      .map((n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0"))
      .join("")
  );
}

function relativeLuminance(r, g, b) {
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function hueDistance(a, b) {
  const diff = Math.abs((((a - b) % 360) + 360) % 360);
  return diff > 180 ? 360 - diff : diff;
}

export function extractPaletteFromPixels(rgbaData) {
  if (!rgbaData || rgbaData.length < 4) return null;

  const bins = Array.from({ length: HUE_BINS }, () => ({
    weight: 0,
    vibrantWeight: 0,
    sinSum: 0,
    cosSum: 0,
    satSum: 0,
    lumSum: 0,
    count: 0,
  }));

  let totalPixels = 0;
  let chromaticPixels = 0;

  for (let i = 0; i < rgbaData.length; i += 4) {
    const a = rgbaData[i + 3];
    if (a < 128) continue;
    totalPixels++;

    const { h, s, l } = rgbToHsl(rgbaData[i], rgbaData[i + 1], rgbaData[i + 2]);
    // Skip near-black, near-white, and desaturated neutral pixels
    if (l < 0.09 || l > 0.92 || s < 0.14) continue;

    chromaticPixels++;
    const midL = 1 - Math.min(1, Math.abs(l - 0.5) * 1.7);
    const weight = (0.35 + s * 1.45) * (0.25 + midL * 0.75);
    const vibrantWeight = s * s * (0.2 + midL * 0.8);

    const binIdx = Math.floor((h / 360) * HUE_BINS) % HUE_BINS;
    const bin = bins[binIdx];
    const rad = (h * Math.PI) / 180;
    bin.weight += weight;
    bin.vibrantWeight += vibrantWeight;
    bin.sinSum += Math.sin(rad) * weight;
    bin.cosSum += Math.cos(rad) * weight;
    bin.satSum += s * weight;
    bin.lumSum += l * weight;
    bin.count++;
  }

  // If the artwork is predominantly monochrome/achromatic, fall back to default neutral palette
  if (!totalPixels || chromaticPixels < Math.max(12, totalPixels * 0.03)) {
    return { isMonochrome: true };
  }

  // Score each bin with a light neighborhood smoothing (prevents split across bin boundaries)
  const smoothed = bins.map((b, idx) => {
    const prev = bins[(idx - 1 + HUE_BINS) % HUE_BINS];
    const next = bins[(idx + 1) % HUE_BINS];
    const score = b.weight + 0.35 * (prev.weight + next.weight);
    const vibScore = b.vibrantWeight + 0.3 * (prev.vibrantWeight + next.vibrantWeight);
    const sin = b.sinSum + 0.35 * (prev.sinSum + next.sinSum);
    const cos = b.cosSum + 0.35 * (prev.cosSum + next.cosSum);
    const wSum = b.weight + 0.35 * (prev.weight + next.weight);
    const hue = wSum > 0 ? ((Math.atan2(sin, cos) * 180) / Math.PI + 360) % 360 : (idx + 0.5) * (360 / HUE_BINS);
    const sat = wSum > 0 ? (b.satSum + 0.35 * (prev.satSum + next.satSum)) / wSum : 0.4;
    return { idx, score, vibScore, hue, sat };
  });

  smoothed.sort((a, b) => b.score - a.score);
  const primary = smoothed[0];
  if (!primary || primary.score <= 0) {
    return { isMonochrome: true };
  }

  // Pick a secondary accent hue if a distinct, vibrant cluster has meaningful presence;
  // otherwise derive the accent from the primary hue.
  let accent = primary;
  const distinctCandidates = smoothed.filter(
    (c) =>
      c.score >= primary.score * 0.16 &&
      c.vibScore >= primary.vibScore * 0.25 &&
      hueDistance(c.hue, primary.hue) >= 34
  );
  if (distinctCandidates.length) {
    distinctCandidates.sort((a, b) => b.vibScore - a.vibScore);
    accent = distinctCandidates[0];
  }

  return {
    isMonochrome: false,
    primaryHue: Math.round(primary.hue),
    primarySat: clamp(primary.sat, 0.2, 1),
    accentHue: Math.round(accent.hue),
    accentSat: clamp(accent.sat, 0.35, 1),
  };
}

function loadImageElement(url, withCors) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (withCors) img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Image load failed"));
    img.src = url;
  });
}

function readPixelsFromSource(source) {
  const canvas = document.createElement("canvas");
  canvas.width = SAMPLE_SIZE;
  canvas.height = SAMPLE_SIZE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
  return ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data;
}

export async function extractArtworkPalette(imageUrl) {
  if (!imageUrl || typeof imageUrl !== "string") return null;
  if (ART_PALETTE_CACHE.has(imageUrl)) {
    return ART_PALETTE_CACHE.get(imageUrl);
  }

  let pixels = null;

  // 1. Try direct CORS image load into canvas
  try {
    const img = await loadImageElement(imageUrl, true);
    pixels = readPixelsFromSource(img);
  } catch {
    pixels = null;
  }

  // 2. Fallback: fetch as Blob -> createImageBitmap (works if CDN allows fetch without img CORS)
  if (!pixels && typeof fetch === "function" && typeof createImageBitmap === "function") {
    try {
      const res = await fetch(imageUrl, { mode: "cors", credentials: "omit" });
      if (res.ok) {
        const blob = await res.blob();
        const bmp = await createImageBitmap(blob);
        try {
          pixels = readPixelsFromSource(bmp);
        } finally {
          bmp.close?.();
        }
      }
    } catch {
      pixels = null;
    }
  }

  const palette = pixels ? extractPaletteFromPixels(pixels) : null;
  if (ART_PALETTE_CACHE.size >= ART_PALETTE_CACHE_MAX) {
    const oldest = ART_PALETTE_CACHE.keys().next().value;
    if (oldest !== undefined) ART_PALETTE_CACHE.delete(oldest);
  }
  ART_PALETTE_CACHE.set(imageUrl, palette);
  return palette;
}

// Adjust target accent lightness to account for perceptual brightness differences across hues
// (yellows/cyans read brighter; deep blues/violets read darker).
function perceptualAccentLightness(hue, baseLightness, isLightTheme) {
  const isBrightHue = hue >= 42 && hue <= 178;
  const isDeepHue = hue >= 218 && hue <= 286;
  if (isLightTheme) {
    if (isBrightHue) return clamp(baseLightness - 0.06, 0.28, 0.42);
    if (isDeepHue) return clamp(baseLightness + 0.04, 0.36, 0.5);
    return baseLightness;
  }
  if (isBrightHue) return clamp(baseLightness - 0.04, 0.5, 0.64);
  if (isDeepHue) return clamp(baseLightness + 0.09, 0.6, 0.74);
  return baseLightness;
}

export function buildArtThemeTokens(palette, { theme = "dark", mode = "subtle" } = {}) {
  if (!palette || palette.isMonochrome || mode === "off") return null;

  const isLight = theme === "light";
  const isVivid = mode === "vivid";
  const pH = palette.primaryHue;
  const aH = palette.accentHue;
  // Scale surface saturation gently by the artwork's own saturation so muted covers stay tasteful
  const satScale = clamp(0.65 + palette.primarySat * 0.45, 0.7, 1.08);

  let bgRgb;
  let elevatedRgb;
  let surfaceRgb;
  let hoverRgb;
  let activeRgb;
  let textMutedRgb;
  let textFaintRgb;
  let borderCss;
  let borderStrongCss;
  let accentRgb;
  let accentSoftCss;
  let accentBorderCss;
  let sidebarBgCss;
  let ambientInnerCss;
  let ambientMidCss;
  let ambientOuterCss;
  let artGlowCss;

  if (!isLight) {
    // Dark theme: Subtle vs Vivid
    const bgS = clamp((isVivid ? 0.58 : 0.34) * satScale, 0.24, 0.66);
    const surfS = clamp((isVivid ? 0.52 : 0.3) * satScale, 0.22, 0.6);
    const bgL = isVivid ? 0.118 : 0.085;
    const elevL = isVivid ? 0.15 : 0.11;
    const surfL = isVivid ? 0.178 : 0.132;
    const hoverL = isVivid ? 0.225 : 0.168;
    const activeL = isVivid ? 0.275 : 0.208;

    bgRgb = hslToRgb(pH, bgS, bgL);
    elevatedRgb = hslToRgb(pH, surfS, elevL);
    surfaceRgb = hslToRgb(pH, surfS, surfL);
    hoverRgb = hslToRgb(pH, surfS, hoverL);
    activeRgb = hslToRgb(pH, clamp(surfS * 1.05, 0, 0.65), activeL);

    textMutedRgb = hslToRgb(pH, isVivid ? 0.24 : 0.15, 0.72);
    textFaintRgb = hslToRgb(pH, isVivid ? 0.22 : 0.14, 0.52);

    const bRgb = hslToRgb(pH, isVivid ? 0.62 : 0.42, 0.76);
    borderCss = `rgba(${bRgb[0]}, ${bRgb[1]}, ${bRgb[2]}, ${isVivid ? 0.22 : 0.13})`;
    borderStrongCss = `rgba(${bRgb[0]}, ${bRgb[1]}, ${bRgb[2]}, ${isVivid ? 0.36 : 0.22})`;

    const accS = clamp((isVivid ? 0.86 : 0.72) * (0.88 + palette.accentSat * 0.18), 0.58, 0.94);
    const accL = perceptualAccentLightness(aH, isVivid ? 0.63 : 0.6, false);
    accentRgb = hslToRgb(aH, accS, accL);
    accentSoftCss = `rgba(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}, ${isVivid ? 0.26 : 0.16})`;
    accentBorderCss = `rgba(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}, ${isVivid ? 0.56 : 0.4})`;

    sidebarBgCss = `rgba(${elevatedRgb[0]}, ${elevatedRgb[1]}, ${elevatedRgb[2]}, 0.78)`;
    ambientInnerCss = `rgba(${bgRgb[0]}, ${bgRgb[1]}, ${bgRgb[2]}, 0.22)`;
    ambientMidCss = `rgba(${bgRgb[0]}, ${bgRgb[1]}, ${bgRgb[2]}, 0.82)`;
    ambientOuterCss = `rgba(${bgRgb[0]}, ${bgRgb[1]}, ${bgRgb[2]}, 0.97)`;

    const glowRgb = hslToRgb(pH, isVivid ? 0.78 : 0.58, isVivid ? 0.46 : 0.38);
    artGlowCss = `rgba(${glowRgb[0]}, ${glowRgb[1]}, ${glowRgb[2]}, ${isVivid ? 0.36 : 0.18})`;
  } else {
    // Light theme: Subtle vs Vivid
    const bgS = clamp((isVivid ? 0.6 : 0.36) * satScale, 0.25, 0.68);
    const surfS = clamp((isVivid ? 0.52 : 0.3) * satScale, 0.22, 0.6);
    const bgL = isVivid ? 0.882 : 0.935;
    const elevL = isVivid ? 0.948 : 0.976;
    const surfL = isVivid ? 0.935 : 0.968;
    const hoverL = isVivid ? 0.84 : 0.9;
    const activeL = isVivid ? 0.785 : 0.858;

    bgRgb = hslToRgb(pH, bgS, bgL);
    elevatedRgb = hslToRgb(pH, surfS, elevL);
    surfaceRgb = hslToRgb(pH, surfS, surfL);
    hoverRgb = hslToRgb(pH, clamp(surfS * 1.05, 0, 0.65), hoverL);
    activeRgb = hslToRgb(pH, clamp(surfS * 1.1, 0, 0.68), activeL);

    textMutedRgb = hslToRgb(pH, isVivid ? 0.28 : 0.18, 0.34);
    textFaintRgb = hslToRgb(pH, isVivid ? 0.24 : 0.15, 0.48);

    const bRgb = hslToRgb(pH, isVivid ? 0.55 : 0.38, 0.24);
    borderCss = `rgba(${bRgb[0]}, ${bRgb[1]}, ${bRgb[2]}, ${isVivid ? 0.2 : 0.125})`;
    borderStrongCss = `rgba(${bRgb[0]}, ${bRgb[1]}, ${bRgb[2]}, ${isVivid ? 0.34 : 0.21})`;

    const accS = clamp((isVivid ? 0.86 : 0.74) * (0.88 + palette.accentSat * 0.18), 0.58, 0.94);
    const accL = perceptualAccentLightness(aH, isVivid ? 0.38 : 0.4, true);
    accentRgb = hslToRgb(aH, accS, accL);
    accentSoftCss = `rgba(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}, ${isVivid ? 0.22 : 0.14})`;
    accentBorderCss = `rgba(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}, ${isVivid ? 0.52 : 0.38})`;

    sidebarBgCss = `rgba(${elevatedRgb[0]}, ${elevatedRgb[1]}, ${elevatedRgb[2]}, 0.84)`;
    ambientInnerCss = `rgba(${bgRgb[0]}, ${bgRgb[1]}, ${bgRgb[2]}, 0.38)`;
    ambientMidCss = `rgba(${bgRgb[0]}, ${bgRgb[1]}, ${bgRgb[2]}, 0.86)`;
    ambientOuterCss = `rgba(${bgRgb[0]}, ${bgRgb[1]}, ${bgRgb[2]}, 0.97)`;

    const glowRgb = hslToRgb(pH, isVivid ? 0.72 : 0.54, isVivid ? 0.56 : 0.62);
    artGlowCss = `rgba(${glowRgb[0]}, ${glowRgb[1]}, ${glowRgb[2]}, ${isVivid ? 0.32 : 0.16})`;
  }

  const accentLum = relativeLuminance(accentRgb[0], accentRgb[1], accentRgb[2]);
  const accentInk = accentLum > 0.36 ? "#0a0c0e" : "#f7f9fc";

  return {
    accentRgb,
    vars: {
      "--td-bg": rgbToHex(...bgRgb),
      "--td-bg-elevated": rgbToHex(...elevatedRgb),
      "--td-surface": rgbToHex(...surfaceRgb),
      "--td-surface-hover": rgbToHex(...hoverRgb),
      "--td-surface-active": rgbToHex(...activeRgb),
      "--td-text-muted": rgbToHex(...textMutedRgb),
      "--td-text-faint": rgbToHex(...textFaintRgb),
      "--td-border": borderCss,
      "--td-border-strong": borderStrongCss,
      "--td-accent": rgbToHex(...accentRgb),
      "--td-accent-soft": accentSoftCss,
      "--td-accent-border": accentBorderCss,
      "--td-accent-ink": accentInk,
      "--td-player-sidebar-bg": sidebarBgCss,
      "--td-player-ambient-inner": ambientInnerCss,
      "--td-player-ambient-mid": ambientMidCss,
      "--td-player-ambient-outer": ambientOuterCss,
      "--td-art-glow": artGlowCss,
    },
  };
}
