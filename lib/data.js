// Surse de date deschise: OpenStreetMap (Overpass + Nominatim), Wikipedia, Wikidata.
import { bearingDistance, angleDiff } from './sun.js';

const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

/** Rezultatul promisiunii sau `fallback` dacă durează mai mult de `ms`. */
export const withTimeout = (p, ms, fallback = null) =>
  Promise.race([p.catch(() => fallback), new Promise((r) => setTimeout(() => r(fallback), ms))]);

// Limba Wikipedia locală după țară (completează după vacanțe).
const COUNTRY_LANG = {
  jp: 'ja', ro: 'ro', md: 'ro', am: 'hy', ge: 'ka', ru: 'ru', ua: 'uk', rs: 'sr', si: 'sl', sk: 'sk', dk: 'da', se: 'sv', no: 'no', fi: 'fi', il: 'he', eg: 'ar', ma: 'ar', in: 'hi', id: 'id', my: 'ms', tw: 'zh', hk: 'zh', it: 'it', fr: 'fr', es: 'es', de: 'de', at: 'de', ch: 'de', pt: 'pt', gr: 'el',
  hu: 'hu', cz: 'cs', pl: 'pl', nl: 'nl', tr: 'tr', hr: 'hr', bg: 'bg', cn: 'zh', kr: 'ko', th: 'th', vn: 'vi',
};

async function getJSON(url, opts = {}, timeoutMs = 10000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { ...opts, signal: ctl.signal });
    if (!r.ok) throw new Error(`${new URL(url).host}: HTTP ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

// Întreabă toate serverele deodată; primul răspuns bun câștigă.
async function overpass(query, timeoutMs = 12000) {
  const body = 'data=' + encodeURIComponent(query);
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
  return Promise.any(OVERPASS.map((ep) => getJSON(ep, { method: 'POST', body, headers }, timeoutMs)));
}

const wikiApi = (lang, params) =>
  getJSON(`https://${lang}.wikipedia.org/w/api.php?` + new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...params }));

/** Adresa și cartierul (Nominatim). */
export async function reverseGeocode(lat, lon) {
  try {
    const j = await getJSON(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&accept-language=ro,en&lat=${lat}&lon=${lon}`);
    const a = j.address || {};
    return {
      countryCode: (a.country_code || '').toLowerCase(),
      country: a.country || '',
      city: a.city || a.town || a.village || a.municipality || '',
      district: a.city_district || a.district || a.borough || '',
      quarter: a.quarter || a.suburb || a.neighbourhood || '',
      road: a.road || '',
      display: j.display_name || '',
    };
  } catch {
    return { countryCode: '', country: '', city: '', district: '', quarter: '', road: '', display: '' };
  }
}

export const localLang = (cc) => COUNTRY_LANG[cc] || null;

/** Limbile Wikipedia de interogat: româna, engleza și limba locului. */
export function wikiLangs(cc) {
  const l = localLang(cc);
  return [...new Set(['ro', 'en', l].filter(Boolean))];
}

async function wikiGeosearch(lang, lat, lon, radius = 400) {
  try {
    const j = await wikiApi(lang, { action: 'query', list: 'geosearch', gscoord: `${lat}|${lon}`, gsradius: radius, gslimit: 25 });
    return (j.query?.geosearch || []).map((g) => ({ lang, title: g.title, pageid: g.pageid, lat: g.lat, lon: g.lon }));
  } catch {
    return [];
  }
}

/** Legătura Wikidata pentru o listă de pagini. */
async function wikiPageProps(lang, titles) {
  if (!titles.length) return {};
  try {
    const j = await wikiApi(lang, { action: 'query', prop: 'pageprops', ppprop: 'wikibase_item', titles: titles.slice(0, 50).join('|') });
    const map = {};
    for (const p of j.query?.pages || []) if (p.pageprops?.wikibase_item) map[p.title] = p.pageprops.wikibase_item;
    return map;
  } catch {
    return {};
  }
}

const INTERESTING = '["name"]';
function overpassNearbyQuery(lat, lon, r) {
  const a = `(around:${r},${lat},${lon})`;
  return `[out:json][timeout:20];(
    nwr${a}${INTERESTING}["historic"];
    nwr${a}${INTERESTING}["tourism"~"attraction|museum|artwork|viewpoint|gallery"];
    nwr${a}${INTERESTING}["amenity"~"place_of_worship|theatre|townhall|library|university|arts_centre"];
    nwr${a}${INTERESTING}["building"];
    nwr${a}${INTERESTING}["man_made"~"tower|bridge|lighthouse"];
    nwr${a}${INTERESTING}["bridge"];
    nwr${a}${INTERESTING}["leisure"~"park|garden"];
    nwr${a}["wikidata"]["building"];
  );out center tags 60;`;
}

const pickName = (tags) => tags['name:ro'] || tags['name:en'] || tags.name;

/**
 * Candidați din jur, sortați după distanță și (dacă avem busolă) după direcția privirii.
 */
export async function findCandidates(lat, lon, heading, place) {
  const langs = wikiLangs(place.countryCode);
  const [osm, ...wikiLists] = await Promise.all([
    withTimeout(overpass(overpassNearbyQuery(lat, lon, 180)), 14000, { elements: [] }),
    ...langs.map((l) => wikiGeosearch(l, lat, lon)),
  ]);

  const items = [];
  for (const el of osm.elements || []) {
    const c = el.center || el;
    if (c.lat == null) continue;
    const t = el.tags || {};
    if (!t.name && !t.wikidata) continue;
    items.push({
      source: 'osm',
      name: pickName(t) || t.wikidata,
      originalName: t.name || '',
      lat: c.lat,
      lon: c.lon,
      osm: { type: el.type, id: el.id, tags: t },
      qid: t.wikidata || null,
      wiki: t.wikipedia ? { lang: t.wikipedia.split(':')[0], title: t.wikipedia.split(':').slice(1).join(':') } : null,
    });
  }

  // Wikipedia: aflăm Q-ul fiecărui articol pentru deduplicare.
  for (let i = 0; i < langs.length; i++) {
    const list = wikiLists[i];
    const qmap = (await withTimeout(wikiPageProps(langs[i], list.map((x) => x.title)), 8000)) || {};
    for (const w of list) {
      const qid = qmap[w.title] || null;
      const existing = qid && items.find((x) => x.qid === qid);
      if (existing) {
        existing.wikiTitles = { ...(existing.wikiTitles || {}), [w.lang]: w.title };
        continue;
      }
      items.push({ source: 'wiki', name: w.title, lat: w.lat, lon: w.lon, qid, wikiTitles: { [w.lang]: w.title } });
    }
  }

  // Scor: distanța, penalizată dacă obiectivul nu e în direcția privirii; bonus pentru cele cu Wikipedia/Wikidata.
  for (const it of items) {
    const { bearing, distance } = bearingDistance(lat, lon, it.lat, it.lon);
    it.distance = distance;
    it.bearing = bearing;
    let score = distance;
    if (heading != null && distance > 15) score *= 1 + angleDiff(heading, bearing) / 90;
    if (it.qid || it.wikiTitles || it.wiki) score *= 0.6;
    if (it.osm?.tags?.historic || it.osm?.tags?.heritage) score *= 0.7;
    it.score = score;
  }
  items.sort((a, b) => a.score - b.score);

  // Deduplicare după nume.
  const seen = new Set();
  return items.filter((it) => {
    const k = (it.qid || it.name).toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, 12);
}

/** Căutare manuală după nume (când GPS-ul nu ajută). */
export async function searchByName(query, langs = ['ro', 'en']) {
  const out = [];
  for (const lang of langs) {
    try {
      const j = await wikiApi(lang, { action: 'query', generator: 'search', gsrsearch: query, gsrlimit: 6, prop: 'coordinates|pageprops', ppprop: 'wikibase_item' });
      for (const p of j.query?.pages || []) {
        const c = p.coordinates?.[0];
        out.push({ source: 'wiki', name: p.title, lat: c?.lat ?? null, lon: c?.lon ?? null, qid: p.pageprops?.wikibase_item || null, wikiTitles: { [lang]: p.title }, index: p.index });
      }
    } catch { /* ignorăm limba care nu răspunde */ }
    if (out.length) break;
  }
  // Întâi cele cu coordonate (clădiri, locuri), apoi după relevanță; maximum 5.
  return out
    .sort((a, b) => (a.lat == null) - (b.lat == null) || (a.index ?? 0) - (b.index ?? 0))
    .slice(0, 5);
}

// Proprietăți Wikidata utile pentru arhitectură și istorie.
const WD_PROPS = {
  P31: 'tip', P84: 'arhitect', P149: 'stil arhitectural', P571: 'data începerii/fondării', P580: 'început',
  P1619: 'data inaugurării', P576: 'demolat/desființat', P2048: 'înălțime', P1101: 'număr de etaje',
  P186: 'material', P1435: 'statut de patrimoniu', P138: 'numit după', P112: 'fondator', P88: 'comanditar',
  P127: 'proprietar', P466: 'ocupant', P793: 'evenimente importante', P140: 'religie', P2046: 'suprafață',
  P631: 'inginer structurist', P193: 'antreprenor', P1083: 'capacitate', P708: 'dieceză', P361: 'parte din',
  P527: 'alcătuit din', P1343: 'descris în',
};

async function wikidataFacts(qid, langs) {
  const ent = (await getJSON(`https://www.wikidata.org/w/api.php?` + new URLSearchParams({
    action: 'wbgetentities', ids: qid, props: 'labels|descriptions|claims|sitelinks', languages: langs.join('|'), format: 'json', origin: '*',
  }))).entities?.[qid];
  if (!ent) return null;
  const ids = new Set();
  const raw = [];
  for (const [p, label] of Object.entries(WD_PROPS)) {
    for (const c of ent.claims?.[p] || []) {
      const v = c.mainsnak?.datavalue?.value;
      if (v == null) continue;
      if (v.id) { ids.add(v.id); raw.push([label, { id: v.id }]); }
      else if (v.time) raw.push([label, v.time.replace(/^\+/, '').replace(/T.*$/, '').replace(/-00/g, '')]);
      else if (v.amount) raw.push([label, `${Number(v.amount)}${v.unit?.endsWith('Q11573') ? ' m' : v.unit?.endsWith('Q25343') ? ' m²' : ''}`]);
      else if (typeof v === 'string') raw.push([label, v]);
    }
  }
  const labels = {};
  const idList = [...ids].slice(0, 50);
  if (idList.length) {
    const lj = await getJSON(`https://www.wikidata.org/w/api.php?` + new URLSearchParams({
      action: 'wbgetentities', ids: idList.join('|'), props: 'labels', languages: 'ro|en|' + langs.join('|'), format: 'json', origin: '*',
    }));
    for (const [id, e] of Object.entries(lj.entities || {})) {
      labels[id] = e.labels?.ro?.value || e.labels?.en?.value || Object.values(e.labels || {})[0]?.value || id;
    }
  }
  const lab = (o) => (o && o.id ? labels[o.id] || o.id : o);
  const facts = {};
  for (const [k, v] of raw) (facts[k] ||= []).push(lab(v));
  const sitelinks = {};
  for (const [k, v] of Object.entries(ent.sitelinks || {})) {
    const m = k.match(/^([a-z]{2,3})wiki$/);
    if (m) sitelinks[m[1]] = v.title;
  }
  const name = ent.labels?.ro?.value || ent.labels?.en?.value || Object.values(ent.labels || {})[0]?.value || qid;
  const description = ent.descriptions?.ro?.value || ent.descriptions?.en?.value || '';
  return { name, description, facts, sitelinks };
}

async function wikiExtract(lang, title, maxChars) {
  if (!title) return null;
  try {
    const j = await wikiApi(lang, { action: 'query', prop: 'extracts|info', inprop: 'url', explaintext: '1', exsectionformat: 'plain', redirects: '1', titles: title });
    const p = j.query?.pages?.[0];
    if (!p?.extract) return null;
    let text = p.extract.replace(/\n{3,}/g, '\n\n');
    if (text.length > maxChars) text = text.slice(0, maxChars) + ' […]';
    return { lang, title: p.title, url: p.fullurl || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(p.title)}`, text };
  } catch {
    return null;
  }
}

/** Conturul clădirii (din OSM) cel mai apropiat de punct. */
export async function buildingPolygon(cand) {
  try {
    let q;
    if (cand.osm && cand.osm.type === 'way' && cand.osm.tags.building) q = `[out:json][timeout:15];way(${cand.osm.id});out geom;`;
    else q = `[out:json][timeout:15];way(around:35,${cand.lat},${cand.lon})["building"];out geom 10;`;
    const j = await overpass(q);
    let best = null, bestD = Infinity;
    for (const w of j.elements || []) {
      if (!w.geometry?.length) continue;
      const inside = pointInPolygon(cand.lat, cand.lon, w.geometry);
      const c = w.geometry.reduce((s, p) => ({ lat: s.lat + p.lat / w.geometry.length, lon: s.lon + p.lon / w.geometry.length }), { lat: 0, lon: 0 });
      const d = inside ? -1 : bearingDistance(cand.lat, cand.lon, c.lat, c.lon).distance;
      if (d < bestD) { bestD = d; best = { geometry: w.geometry, tags: w.tags || {} }; }
    }
    return best;
  } catch {
    return null;
  }
}

function pointInPolygon(lat, lon, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.lat > lat) !== (b.lat > lat) && lon < ((b.lon - a.lon) * (lat - a.lat)) / (b.lat - a.lat) + a.lon) inside = !inside;
  }
  return inside;
}

const OSM_TAG_LABELS = {
  'building': 'tip clădire', 'building:levels': 'niveluri', 'height': 'înălțime', 'start_date': 'data construcției',
  'architect': 'arhitect', 'building:architecture': 'stil', 'building:material': 'material', 'roof:shape': 'forma acoperișului',
  'roof:material': 'material acoperiș', 'historic': 'categorie istorică', 'heritage': 'nivel patrimoniu', 'denomination': 'confesiune',
  'religion': 'religie', 'description': 'descriere', 'inscription': 'inscripție', 'artist_name': 'artist', 'artwork_type': 'tip operă',
  'operator': 'administrator', 'opening_hours': 'program', 'architect:wikidata': 'arhitect (wikidata)', 'material': 'material',
  'year_of_construction': 'anul construcției', 'name': 'nume local', 'name:en': 'nume în engleză', 'name:ja': 'nume în japoneză',
  'alt_name': 'alt nume', 'old_name': 'nume vechi', 'tourism': 'turism', 'amenity': 'funcție',
};

/**
 * Strânge tot ce se știe despre candidatul ales.
 * @returns {Promise<{title:string, factsText:string, sources:Array, polygon:Array|null}>}
 */
export async function gatherFacts(cand, place, { maxCharsPerArticle = 9000, onProgress } = {}) {
  const langs = wikiLangs(place.countryCode);
  const sources = [];
  const parts = [];

  // Wikidata și conturul clădirii, în paralel și cu limită de timp: nimic nu are voie să blocheze.
  onProgress?.('Caut în Wikidata și OpenStreetMap…');
  const [wd, poly] = await Promise.all([
    cand.qid ? withTimeout(wikidataFacts(cand.qid, langs), 9000) : null,
    cand.lat != null ? withTimeout(buildingPolygon(cand), 8000) : null,
  ]);

  // Titlurile Wikipedia de citit: română, engleză, limba locală.
  const titles = { ...(cand.wikiTitles || {}) };
  if (cand.wiki) titles[cand.wiki.lang] ||= cand.wiki.title;
  if (wd) for (const l of langs) if (wd.sitelinks[l]) titles[l] ||= wd.sitelinks[l];

  onProgress?.('Citesc articolele din Wikipedia…');
  const extracts = await Promise.all(
    Object.entries(titles).map(([l, t]) => withTimeout(wikiExtract(l, t, l === 'ro' ? maxCharsPerArticle * 0.6 : maxCharsPerArticle), 10000)),
  );

  const title = wd?.name || cand.name;
  parts.push(`OBIECTIV: ${title}${cand.originalName && cand.originalName !== title ? ` (nume local: ${cand.originalName})` : ''}`);
  if (wd?.description) parts.push(`Descriere scurtă (Wikidata): ${wd.description}`);
  if (cand.distance != null) parts.push(`Distanța de la vizitator: ~${Math.round(cand.distance)} m.`);

  const tags = { ...(poly?.tags || {}), ...(cand.osm?.tags || {}) };
  const tagLines = Object.entries(tags).filter(([k]) => OSM_TAG_LABELS[k]).map(([k, v]) => `- ${OSM_TAG_LABELS[k]}: ${v}`);
  if (tagLines.length) {
    parts.push('DATE OPENSTREETMAP:\n' + tagLines.join('\n'));
    if (cand.osm) sources.push({ title: 'OpenStreetMap', url: `https://www.openstreetmap.org/${cand.osm.type}/${cand.osm.id}` });
  }

  if (wd && Object.keys(wd.facts).length) {
    parts.push('DATE WIKIDATA:\n' + Object.entries(wd.facts).map(([k, v]) => `- ${k}: ${[...new Set(v)].join('; ')}`).join('\n'));
    sources.push({ title: `Wikidata ${cand.qid}`, url: `https://www.wikidata.org/wiki/${cand.qid}` });
  }

  for (const ex of extracts.filter(Boolean)) {
    parts.push(`ARTICOL WIKIPEDIA (${ex.lang}) „${ex.title}”:\n${ex.text}`);
    sources.push({ title: `Wikipedia (${ex.lang}): ${ex.title}`, url: ex.url });
  }

  const addr = [place.road, place.quarter, place.district, place.city, place.country].filter(Boolean).join(', ');
  if (addr) parts.push(`LOCALIZARE: ${addr}`);

  return { title, factsText: parts.join('\n\n'), sources, polygon: poly?.geometry || null, hasArticles: extracts.some(Boolean) };
}

/** Context pentru cartier: articolele Wikipedia cele mai apropiate (intro). */
export async function neighbourhoodFacts(lat, lon, place) {
  const langs = wikiLangs(place.countryCode);
  const parts = [];
  const sources = [];
  const area = place.quarter || place.district || place.city;
  const titleLang = langs.includes('en') ? 'en' : langs[0];

  // Articolul despre cartier, dacă există.
  for (const l of ['ro', 'en']) {
    if (!area) break;
    const ex = await withTimeout(wikiExtract(l, area, 7000), 9000);
    if (ex) { parts.push(`ARTICOL WIKIPEDIA (${l}) despre zonă „${ex.title}”:\n${ex.text}`); sources.push({ title: `Wikipedia (${l}): ${ex.title}`, url: ex.url }); break; }
  }

  const near = ((await withTimeout(wikiGeosearch(titleLang, lat, lon, 800), 9000)) || []).slice(0, 6);
  const intros = await Promise.all(near.map((n) => withTimeout(wikiExtract(n.lang, n.title, 1500), 9000)));
  for (const ex of intros.filter(Boolean)) {
    parts.push(`Obiectiv din apropiere — „${ex.title}”:\n${ex.text}`);
    sources.push({ title: `Wikipedia (${ex.lang}): ${ex.title}`, url: ex.url });
  }
  const addr = [place.quarter, place.district, place.city, place.country].filter(Boolean).join(', ');
  return { title: area ? `Zona ${area}` : 'Zona în care te afli', factsText: `ZONA: ${addr}\n\n` + parts.join('\n\n'), sources, polygon: null, hasArticles: parts.length > 0 };
}
