export interface HslColor {
  h: number;
  s: number;
  l: number;
}

function rgbToHsl(r: number, g: number, b: number): HslColor {
  const rn = Math.max(0, Math.min(255, r)) / 255;
  const gn = Math.max(0, Math.min(255, g)) / 255;
  const bn = Math.max(0, Math.min(255, b)) / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
        break;
      case gn:
        h = ((bn - rn) / d + 2) / 6;
        break;
      case bn:
        h = ((rn - gn) / d + 4) / 6;
        break;
    }
  }

  return { h: h * 360, s: s * 100, l: l * 100 };
}

/**
 * Parse `#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA`, `rgb(...)`, `rgba(...)`,
 * `hsl(...)`, or `hsla(...)` into HSL. Returns null on unrecognized input
 * instead of silently producing NaN.
 */
export function parseCssColorToHsl(raw: string): HslColor | null {
  const value = raw.trim();
  if (!value) return null;

  if (value.startsWith("#")) {
    const hex = value.slice(1);
    if (!/^[0-9a-fA-F]+$/.test(hex)) return null;
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      return rgbToHsl(r, g, b);
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return rgbToHsl(r, g, b);
    }
    return null;
  }

  const rgbMatch = value.match(
    /^rgba?\(\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)/i
  );
  if (rgbMatch) {
    return rgbToHsl(
      Number(rgbMatch[1]),
      Number(rgbMatch[2]),
      Number(rgbMatch[3])
    );
  }

  const hslMatch = value.match(
    /^hsla?\(\s*(-?\d+(?:\.\d+)?)(?:deg)?\s*[,\s]\s*(\d+(?:\.\d+)?)%\s*[,\s]\s*(\d+(?:\.\d+)?)%/i
  );
  if (hslMatch) {
    return {
      h: ((Number(hslMatch[1]) % 360) + 360) % 360,
      s: Math.max(0, Math.min(100, Number(hslMatch[2]))),
      l: Math.max(0, Math.min(100, Number(hslMatch[3]))),
    };
  }

  return null;
}

export function randomAccentVariant(accent: string, hueSpread = 40): string {
  const hsl = parseCssColorToHsl(accent);
  if (!hsl) return accent;
  const shiftedHue = ((hsl.h + (Math.random() - 0.5) * hueSpread) % 360 + 360) % 360;
  const s = Math.min(100, Math.round(hsl.s + 10));
  const l = Math.min(85, Math.max(25, Math.round(hsl.l + 15)));
  return `hsl(${Math.round(shiftedHue)}, ${s}%, ${l}%)`;
}
