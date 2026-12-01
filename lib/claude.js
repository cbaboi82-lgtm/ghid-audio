// Generarea scenariului podcastului cu Claude (streaming, direct din browser cu cheia ta).
import { Anthropic } from './anthropic-sdk.js';

export const MODEL = 'claude-opus-5-5';
export const TEXT_MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus (cel mai bun)' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet (mai rapid, mai ieftin)' },
];

function systemPrompt(includePhoto) {
  const photoStep = includePhoto
    ? '\n5. Fotografie: sfaturi concrete bazate pe DATELE DE LUMINĂ primite — unde să stea, încotro să privească, la ce oră e lumina cea mai bună azi, ce detaliu merită un cadru strâns. Folosește orele exacte din date.\n6. O încheiere de o frază.'
    : '\n5. O încheiere de o frază.';
  const noPhotoRule = includePhoto ? '' : '\n- Nu include sfaturi foto sau despre lumina soarelui.';
  return `Ești un ghid audio personal, cald și erudit, care vorbește în limba română. Scrii textul unui mini-podcast ce va fi citit cu voce tare de o sinteză vocală, pentru călătorii aflați chiar în fața obiectivului (numele lor, dacă le primești, le poți folosi firesc, rar).

Reguli de conținut:
- Folosește ca bază FAPTELE PRIMITE (Wikipedia, Wikidata, OpenStreetMap). Dacă ai unealta de căutare pe web, folosește-o DOAR când faptele primite nu acoperă interesele ascultătorilor (de ex. lipsesc personalitățile sau întâmplările), cel mult două căutări scurte și țintite. Ascultătorii stau în stradă și așteaptă: viteza contează.
- Poți adăuga cunoștințe generale (de ex. despre un stil arhitectural, o epocă, o tehnică de construcție) doar dacă ești sigur de ele.
- NU inventa niciodată nume, date, cifre, anecdote sau citate. Dacă sursele nu spun ceva, spune deschis că nu se știe sigur sau că sursele tac, apoi treci mai departe. Un ghid onest e mai valoros decât unul spectaculos.
- Când informațiile despre clădire sunt puține, vorbește despre zonă, stilul epocii și ce se vede efectiv, spunând clar că e context general.
- Diferențiază legenda de faptul documentat („se spune că…”, „tradiția susține…”).${noPhotoRule}

Structura (fără titluri rostite, ca un discurs firesc):
1. O deschidere scurtă care îi orientează: ce au în fața ochilor.
2. Arhitectură și structură: sistem constructiv, materiale, stil, detalii de observat cu ochiul liber (spune-le unde să se uite).
3. Istorie: momentele cheie, în ordine cronologică.
4. Oameni și întâmplări: personalități legate de loc, povești documentate, legende marcate ca atare.${photoStep}

Reguli de formă (textul va fi citit de o voce sintetică):
- Doar text simplu, în paragrafe. Fără Markdown, fără liste, fără emoji, fără paranteze lungi, fără URL-uri.
- Scrie numerele mici și anii așa cum se citesc firesc; transcrie numele străine cu ortografie latină (pentru japoneză: transliterare Hepburn, ex. Kinkaku-ji), eventual cu traducerea sensului.
- Propoziții de lungime medie, ritm de povestitor, ton cald, fără superlative goale.
- Începe DIRECT cu textul podcastului. Nu scrie nimic înainte (nicio frază despre căutări sau despre sarcină) și nimic după încheiere.`;
}

/**
 * @param {object} o
 * @param {string} o.apiKey
 * @param {string} o.factsText   faptele strânse
 * @param {string} [o.lightText] raportul de lumină (opțional)
 * @param {string} o.interests   descrierea intereselor
 * @param {string} [o.listeners] numele ascultătorilor
 * @param {number} o.minutes     durata dorită
 * @param {boolean} o.webSearch  permite căutare pe web
 * @param {string} o.effort      'low' | 'medium' | 'high'
 * @param {string} [o.model]     modelul Claude
 * @param {(delta:string, full:string)=>void} o.onText
 * @param {(status:string)=>void} o.onStatus
 * @param {AbortSignal} o.signal
 */
export async function generatePodcast(o) {
  const client = new Anthropic({ apiKey: o.apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });
  const words = Math.round(o.minutes * 150);
  const includePhoto = Boolean(o.lightText);

  const photoNote = o.photo
    ? `\nFOTOGRAFIE FĂCUTĂ DE ASCULTĂTORI: Atașată. Folosește ce se vede efectiv în poză (fațadă, materiale, ornamente, inscripții, proporții) ca să îi ghidezi unde să privească.${o.photo.visualNotes ? `\nObservații vizuale inițiale: ${o.photo.visualNotes}` : ''}\n`
    : '';

  const userText = `${o.listeners ? `ASCULTĂTORI: ${o.listeners}\n\n` : ''}INTERESELE ASCULTĂTORILOR (prioritizează-le, dar acoperă structura):
${o.interests}

LUNGIME: aproximativ ${words} de cuvinte (~${o.minutes} minute de audio).
${includePhoto ? `\nDATE DE LUMINĂ ȘI POZIȚIA SOARELUI (calculate exact pentru azi, ora locală):\n${o.lightText}\n` : ''}${photoNote}
FAPTELE PRIMITE:
${o.factsText}`;

  const tools = o.webSearch
    ? [{ type: 'web_search_20260209', name: 'web_search', max_uses: 2 }]
    : undefined;

  const userContent = o.photo
    ? [
      { type: 'image', source: { type: 'base64', media_type: o.photo.mimeType, data: o.photo.base64 } },
      { type: 'text', text: userText },
    ]
    : userText;

  const messages = [{ role: 'user', content: userContent }];
  const citations = new Map();
  let full = '';

  // Bucla tratează "pause_turn" (căutările lungi pe web pot întrerupe tura).
  for (let round = 0; round < 3; round++) {
    const stream = client.beta.messages.stream(
      {
        model: o.model || MODEL,
        max_tokens: 16000,
        system: [{ type: 'text', text: systemPrompt(includePhoto), cache_control: { type: 'ephemeral' } }],
        messages,
        ...(tools ? { tools } : {}),
        output_config: { effort: o.effort || 'medium' },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      },
      { signal: o.signal },
    );

    for await (const ev of stream) {
      if (ev.type === 'content_block_start') {
        const b = ev.content_block;
        if (b.type === 'server_tool_use') o.onStatus?.('Caut pe web informații suplimentare…');
        else if (b.type === 'thinking') o.onStatus?.('Pregătesc povestea…');
        else if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) {
          for (const r of b.content) if (r.url?.startsWith('https://')) citations.set(r.url, r.title || r.url);
        } else if (b.type === 'text') o.onStatus?.('Povestesc…');
      } else if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
        full += ev.delta.text;
        o.onText?.(ev.delta.text, full);
      }
    }
    const msg = await stream.finalMessage();

    if (msg.stop_reason === 'refusal') {
      throw new Error('Claude a refuzat cererea pentru acest loc. Încearcă alt obiectiv.');
    }
    if (msg.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content: msg.content });
      continue;
    }
    // Sursele citate efectiv în text au prioritate.
    const cited = new Map();
    for (const b of msg.content) {
      if (b.type === 'text') for (const c of b.citations || []) if (c.url?.startsWith('https://')) cited.set(c.url, c.title || c.url);
    }
    const webSources = [...(cited.size ? cited : citations)].map(([url, title]) => ({ url, title }));
    return { text: full.trim(), webSources, usage: msg.usage };
  }
  return { text: full.trim(), webSources: [...citations].map(([url, title]) => ({ url, title })) };
}

function parseJsonObject(text) {
  const clean = (text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const m = clean.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

/** Recunoaște clădirea/obiectivul dintr-o fotografie. */
export async function identifyPhoto({ apiKey, model, base64, mimeType, placeHint, signal }) {
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 1 });
  const prompt = `Identifică clădirea, monumentul sau locul din această fotografie.${placeHint ? `\nLocație aproximativă GPS: ${placeHint}.` : ''}
Răspunde STRICT cu un obiect JSON valid (fără text în afara JSON):
{
  "identified": true sau false (true doar dacă ești rezonabil de sigur ce obiectiv anume este),
  "name": "Numele obiectivului în română (sau un titlu scurt descriptiv dacă nu e identificat, ex. Clădire neoromânească)",
  "searchQuery": "Numele exact cel mai bun pentru căutare pe Wikipedia/OpenStreetMap (sau gol dacă nu e identificat)",
  "visualNotes": "2-3 fraze scurte în română despre stilul arhitectural, materialele și detaliile vizibile concret în poză"
}`;

  const msg = await client.messages.create(
    {
      model: model || MODEL,
      max_tokens: 600,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mimeType, data: base64 } },
          { type: 'text', text: prompt },
        ],
      }],
    },
    { signal },
  );
  const text = (msg.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  const parsed = parseJsonObject(text);
  return {
    identified: Boolean(parsed?.identified),
    name: parsed?.name || 'Clădire fotografiată',
    searchQuery: parsed?.searchQuery || '',
    visualNotes: parsed?.visualNotes || '',
  };
}

/** Verifică rapid cheia (un apel minim). */
export async function testKey(apiKey) {
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 0 });
  await client.models.retrieve(MODEL);
  return true;
}
