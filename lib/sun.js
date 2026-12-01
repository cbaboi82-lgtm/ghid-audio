// Poziția soarelui și analiza luminii pe fațade.
// Formulele sunt cele clasice (aceleași ca în biblioteca SunCalc, după Astronomical Algorithms).

const rad = Math.PI / 180;
const dayMs = 86400000;
const J1970 = 2440588;
const J2000 = 2451545;
const e = rad * 23.4397; // oblicitatea eclipticii

const toDays = (date) => date.valueOf() / dayMs - 0.5 + J1970 - J2000;

function sunCoords(d) {
  const M = rad * (357.5291 + 0.98560028 * d);
  const C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + rad * 102.9372 + Math.PI;
  return {
    dec: Math.asin(Math.sin(0) * Math.cos(e) + Math.cos(0) * Math.sin(e) * Math.sin(L)),
    ra: Math.atan2(Math.sin(L) * Math.cos(e), Math.cos(L)),
  };
}

/** Azimut (grade, de la nord, în sensul acelor de ceas) și altitudine (grade) ale soarelui. */
export function sunPosition(date, lat, lon) {
  const lw = rad * -lon;
  const phi = rad * lat;
  const d = toDays(date);
  const c = sunCoords(d);
  const H = rad * (280.16 + 360.9856235 * d) - lw - c.ra;
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(c.dec) * Math.cos(phi));
  const alt = Math.asin(Math.sin(phi) * Math.sin(c.dec) + Math.cos(phi) * Math.cos(c.dec) * Math.cos(H));
  return { azimuth: norm360(az / rad + 180), altitude: alt / rad };
}

export const norm360 = (a) => ((a % 360) + 360) % 360;
export const angleDiff = (a, b) => {
  const d = Math.abs(norm360(a) - norm360(b));
  return d > 180 ? 360 - d : d;
};

const DIRS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSV', 'SV', 'VSV', 'V', 'VNV', 'NV', 'NNV'];
export const compass = (deg) => DIRS[Math.round(norm360(deg) / 22.5) % 16];

export const hhmm = (d) => d.toTimeString().slice(0, 5);

/** Eșantionează ziua (ora locală a telefonului) din 2 în 2 minute. */
function sampleDay(now, lat, lon, stepMin = 2) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const out = [];
  for (let m = 0; m <= 1440; m += stepMin) {
    const t = new Date(start.getTime() + m * 60000);
    out.push({ t, ...sunPosition(t, lat, lon) });
  }
  return out;
}

/** Intervale în care predicatul e adevărat, ca listă [{from,to}]. */
function intervals(samples, pred) {
  const res = [];
  let cur = null;
  for (const s of samples) {
    if (pred(s)) {
      if (!cur) cur = { from: s.t, to: s.t };
      else cur.to = s.t;
    } else if (cur) {
      res.push(cur);
      cur = null;
    }
  }
  if (cur) res.push(cur);
  return res.filter((i) => i.to - i.from >= 4 * 60000);
}

const fmtIntervals = (list) => (list.length ? list.map((i) => `${hhmm(i.from)}–${hhmm(i.to)}`).join(', ') : 'deloc azi');

/** Distanța aproximativă (m) și direcția (grade) între două puncte. */
export function bearingDistance(lat1, lon1, lat2, lon2) {
  const φ1 = lat1 * rad, φ2 = lat2 * rad, Δλ = (lon2 - lon1) * rad;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  const bearing = norm360(Math.atan2(y, x) / rad);
  const dφ = (lat2 - lat1) * rad;
  const a = Math.sin(dφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
  const distance = 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return { bearing, distance };
}

/**
 * Din conturul clădirii (listă de {lat, lon}) scoate fațadele principale:
 * direcția în care „privește” fiecare (normala exterioară) și lungimea totală.
 */
export function facadesFromPolygon(poly) {
  if (!poly || poly.length < 4) return [];
  const lat0 = poly.reduce((s, p) => s + p.lat, 0) / poly.length;
  const kx = Math.cos(lat0 * rad) * 111320, ky = 110540;
  const pts = poly.map((p) => ({ x: p.lon * kx, y: p.lat * ky }));
  // orientarea poligonului (aria cu semn): >0 = invers acelor de ceas
  let area = 0;
  for (let i = 0; i < pts.length - 1; i++) area += pts[i].x * pts[i + 1].y - pts[i + 1].x * pts[i].y;
  const ccw = area > 0;
  const buckets = new Map(); // sector de 45° -> lungime și sumă vectorială
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1].x - pts[i].x, dy = pts[i + 1].y - pts[i].y;
    const len = Math.hypot(dx, dy);
    if (len < 2) continue;
    // normala exterioară: pentru poligon CCW e (dy, -dx)
    const nx = ccw ? dy : -dy, ny = ccw ? -dx : dx;
    const az = norm360(Math.atan2(nx, ny) / rad);
    const key = Math.round(az / 45) % 8;
    const b = buckets.get(key) || { len: 0, sx: 0, sy: 0 };
    b.len += len; b.sx += (nx / len) * len; b.sy += (ny / len) * len;
    buckets.set(key, b);
  }
  return [...buckets.values()]
    .map((b) => ({ facing: norm360(Math.atan2(b.sx, b.sy) / rad), length: Math.round(b.len) }))
    .sort((a, b) => b.length - a.length)
    .slice(0, 4);
}

/**
 * Raport text despre lumină, pentru scenariul podcastului.
 * @param {object} p {lat, lon, now, user:{lat,lon}, target:{lat,lon}, polygon}
 */
export function lightReport({ lat, lon, now = new Date(), user, polygon }) {
  const samples = sampleDay(now, lat, lon);
  const cur = sunPosition(now, lat, lon);
  const lines = [];
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  lines.push(`Ora locală acum: ${hhmm(now)} (fus orar telefon: ${tz}).`);
  lines.push(`Soarele acum: azimut ${Math.round(cur.azimuth)}° (${compass(cur.azimuth)}), altitudine ${Math.round(cur.altitude)}°${cur.altitude < 0 ? ' — sub orizont' : ''}.`);

  const up = intervals(samples, (s) => s.altitude > -0.833);
  if (up.length) lines.push(`Răsărit ~${hhmm(up[0].from)}, apus ~${hhmm(up[up.length - 1].to)}.`);
  lines.push(`Ora de aur (soare între -4° și 6°): ${fmtIntervals(intervals(samples, (s) => s.altitude > -4 && s.altitude < 6))}.`);
  lines.push(`Ora albastră (soare între -6° și -4°): ${fmtIntervals(intervals(samples, (s) => s.altitude >= -6 && s.altitude <= -4))}.`);

  let viewFacing = null;
  if (user) {
    const bd = bearingDistance(user.lat, user.lon, lat, lon);
    viewFacing = norm360(bd.bearing + 180);
    lines.push(`Vizitatorul e la ~${Math.round(bd.distance)} m de obiectiv și privește spre ${compass(bd.bearing)} (${Math.round(bd.bearing)}°).`);
    if (cur.altitude > 0) {
      const d = angleDiff(cur.azimuth, bd.bearing);
      lines.push(d < 60
        ? 'Acum soarele e în fața vizitatorului, deci obiectivul e în contre-jour (siluetă) din poziția actuală.'
        : d > 120
          ? 'Acum soarele e în spatele vizitatorului: lumină frontală pe partea văzută.'
          : 'Acum soarele vine din lateral față de direcția de privire: lumină laterală, bună pentru relief.');
    }
  }

  const facades = facadesFromPolygon(polygon);
  if (facades.length) {
    lines.push('Fațadele principale (din conturul OpenStreetMap):');
    for (const f of facades) {
      const lit = intervals(samples, (s) => s.altitude > 0 && angleDiff(s.azimuth, f.facing) < 90);
      const raking = intervals(samples, (s) => s.altitude > 0 && s.altitude < 35 && angleDiff(s.azimuth, f.facing) >= 55 && angleDiff(s.azimuth, f.facing) < 85);
      const front = intervals(samples, (s) => s.altitude > 0 && angleDiff(s.azimuth, f.facing) < 30);
      const seen = viewFacing != null && angleDiff(viewFacing, f.facing) < 45 ? ' [aceasta e fațada spre vizitator]' : '';
      lines.push(`- Fațada orientată spre ${compass(f.facing)} (${Math.round(f.facing)}°, ~${f.length} m)${seen}: luminată direct ${fmtIntervals(lit)}; lumină razantă (scoate relieful) ${fmtIntervals(raking)}; lumină frontală ${fmtIntervals(front)}.`);
    }
  } else {
    lines.push('Nu am conturul clădirii, deci orientarea exactă a fațadelor e necunoscută.');
  }
  return lines.join('\n');
}
