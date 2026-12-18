// Vector charts as SVG strings. The same markup is used on screen and, through
// svg2pdf.js, in the PDF, so both stay crisp and identical.

export const COLORS = {
  deep: '#1F3310', brand: '#3A5A0E', text: '#4A7212', lime: '#8DB42A',
  soft: '#EEF4E0', bg: '#F4F6EF', body: '#2B3440', muted: '#5B6675', rule: '#D9DEE5', white: '#FFFFFF',
};

// Darkest = Advanced.
export const BAND_COLORS = {
  Foundational: '#8DB42A',
  Developing: '#4A7212',
  Established: '#3A5A0E',
  Advanced: '#1F3310',
};

// font-family lists start with the jsPDF font name, then the web font.
export const FONT_HEAD = "SpaceGrotesk, 'Space Grotesk', system-ui, sans-serif";
export const FONT_BODY = "Inter, system-ui, sans-serif";

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f = (n) => Math.round(n * 100) / 100;

// Axis order around the radar: top, right, bottom, left.
export const RADAR_AXES = [
  { key: 'strategy',   angle: -90, lines: ['Strategy & Offer'] },
  { key: 'revenue',    angle: 0,   lines: ['Revenue &', 'Customer', 'Journey'] },
  { key: 'systems',    angle: 90,  lines: ['Systems, Data', '& Integration'] },
  { key: 'operations', angle: 180, lines: ['Operations', '& Scale'] },
];

export const RADAR_RINGS = [40, 60, 80];

/** Polar → cartesian for a value (0–100) on an axis. */
export function radarPoint(cx, cy, R, angleDeg, value) {
  const a = (angleDeg * Math.PI) / 180;
  const r = (R * value) / 100;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

/**
 * Radar chart.
 * @param {Record<string, number>} scores pillar scores 0–100
 * @param {{labels?: boolean, size?: number, R?: number, title?: string}} opts
 *   labels=false draws only the chart (the PDF draws labels itself at print sizes).
 */
export function radarSvg(scores, { labels = true, size = 400, R = 120, title = '' } = {}) {
  const c = size / 2;
  const diamond = (v) => RADAR_AXES.map((ax) => radarPoint(c, c, R, ax.angle, v).map(f).join(',')).join(' ');
  const parts = [];

  // Outer frame (100) and maturity band rings (40, 60, 80).
  parts.push(`<polygon points="${diamond(100)}" fill="${COLORS.white}" stroke="${COLORS.rule}" stroke-width="1.5"/>`);
  for (const v of RADAR_RINGS) {
    parts.push(`<polygon points="${diamond(v)}" fill="none" stroke="${COLORS.rule}" stroke-width="1" stroke-dasharray="3 3"/>`);
  }
  // Axes.
  for (const ax of RADAR_AXES) {
    const [x, y] = radarPoint(c, c, R, ax.angle, 100);
    parts.push(`<line x1="${c}" y1="${c}" x2="${f(x)}" y2="${f(y)}" stroke="${COLORS.rule}" stroke-width="1"/>`);
  }
  // Ring values beside the top axis (the PDF draws its own at print size).
  for (const v of labels ? RADAR_RINGS : []) {
    const [, y] = radarPoint(c, c, R, -90, v);
    parts.push(`<text x="${f(c + 5)}" y="${f(y + 3.5)}" font-family="${FONT_BODY}" font-size="12" fill="${COLORS.muted}">${v}</text>`);
  }
  // Score shape.
  const pts = RADAR_AXES.map((ax) => radarPoint(c, c, R, ax.angle, Math.max(scores[ax.key], 0)));
  parts.push(`<polygon points="${pts.map((p) => p.map(f).join(',')).join(' ')}" fill="${COLORS.lime}" fill-opacity="0.28" stroke="${COLORS.brand}" stroke-width="2.5" stroke-linejoin="round"/>`);
  for (const [x, y] of pts) {
    parts.push(`<circle cx="${f(x)}" cy="${f(y)}" r="4.5" fill="${COLORS.brand}" stroke="${COLORS.white}" stroke-width="1.5"/>`);
  }

  if (labels) {
    const gap = 14, lh = 19;
    for (const ax of RADAR_AXES) {
      const [x, y] = radarPoint(c, c, R, ax.angle, 100);
      const lx = ax.angle === 0 ? x + gap : ax.angle === 180 ? x - gap : x;
      const anchor = ax.angle === 0 ? 'start' : ax.angle === 180 ? 'end' : 'middle';
      const lines = ax.lines.map((l) => `<tspan x="${f(lx)}" dy="${lh}">${esc(l)}</tspan>`);
      const n = ax.lines.length + 1; // name lines + score line
      let top; // baseline before the first line
      if (ax.angle === -90) top = y - gap - n * lh;
      else if (ax.angle === 90) top = y + gap - 4;
      else top = y - (n * lh) / 2 - 4;
      parts.push(`<text text-anchor="${anchor}" font-family="${FONT_BODY}" font-size="16" fill="${COLORS.body}" y="${f(top)}">${lines.join('')}`
        + `<tspan x="${f(lx)}" dy="${lh + 3}" font-family="${FONT_HEAD}" font-weight="bold" font-size="19" fill="${COLORS.deep}">${scores[ax.key]}</tspan></text>`);
    }
  }

  // With labels: room for the side labels (~105) and the top/bottom label stacks.
  const vb = labels
    ? `${f(c - R - 110)} ${f(c - R - 68)} ${f(2 * R + 220)} ${f(2 * R + 68 + 76)}`
    : `0 0 ${size} ${size}`;
  const label = title || `Radar chart of pillar scores: ${RADAR_AXES.map((a) => `${a.lines.join(' ')} ${scores[a.key]}`).join(', ')}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" role="img" aria-label="${esc(label)}">${parts.join('')}</svg>`;
}

function arcPath(cx, cy, r, fromDeg, toDeg) {
  const p = (d) => [cx + r * Math.cos((d * Math.PI) / 180), cy + r * Math.sin((d * Math.PI) / 180)];
  const [x1, y1] = p(fromDeg), [x2, y2] = p(toDeg);
  const large = toDeg - fromDeg > 180 ? 1 : 0;
  return `M ${f(x1)} ${f(y1)} A ${r} ${r} 0 ${large} 1 ${f(x2)} ${f(y2)}`;
}

/** Overall score ring: number /100 inside, arc length = score, arc color = maturity band. */
export function gaugeSvg(score, maturity, { size = 200, stroke = 16, number = true } = {}) {
  const c = size / 2, r = c - stroke / 2 - 1;
  const color = BAND_COLORS[maturity] || COLORS.brand;
  const parts = [`<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${COLORS.soft}" stroke-width="${stroke}"/>`];
  if (score >= 100) {
    parts.push(`<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}"/>`);
  } else if (score > 0) {
    // Two halves when > 50% so large arcs render reliably everywhere.
    const end = -90 + (360 * score) / 100;
    const d = score > 50 ? `${arcPath(c, c, r, -90, 90)} ${arcPath(c, c, r, 90, end).replace(/^M [^A]+/, '')}` : arcPath(c, c, r, -90, end);
    parts.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round"/>`);
  }
  if (number) {
    parts.push(`<text x="${c}" y="${f(c + size * 0.09)}" text-anchor="middle" font-family="${FONT_HEAD}" font-weight="bold" font-size="${f(size * 0.3)}" fill="${COLORS.deep}">${score}</text>`);
    parts.push(`<text x="${c}" y="${f(c + size * 0.23)}" text-anchor="middle" font-family="${FONT_BODY}" font-size="${f(size * 0.075)}" fill="${COLORS.muted}">out of 100</text>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="Overall score ${score} out of 100, ${esc(maturity)}">${parts.join('')}</svg>`;
}
