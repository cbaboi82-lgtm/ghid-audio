# Ghid Audio

Mini-podcasturi de 2–5 minute, în română, despre clădirea sau zona în care te afli:
arhitectură și structură, istorie, personalități, întâmplări și sfaturi de fotografie
calculate după poziția reală a soarelui.

## Cum funcționează

1. GPS + busolă → obiectivele din jur (OpenStreetMap + Wikipedia), le alegi cu un tap.
2. Fapte din Wikipedia (română, engleză, limba locală), Wikidata și OpenStreetMap.
3. Lumina: poziția soarelui, ora de aur/albastră, ce fațadă e luminată și când (din conturul clădirii).
4. Claude scrie textul (opțional cu căutare pe web), vocea Android îl citește pe măsură ce se generează.

## Instalare pe Android

1. Deschide linkul aplicației în Chrome.
2. Meniul ⋮ → „Adaugă pe ecranul de pornire” / „Instalează aplicația”.
3. În ⚙️ Setări pune cheia API Anthropic și apasă „Verifică cheia”.
4. Dacă nu există voce românească: Setări Android → Sistem → Limbi → Ieșire text-în-vorbire → Google → instalează „Română”.

Cheia API, setările și istoricul rămân doar pe telefon (localStorage).

## Fișiere

- `app.js` – interfața și fluxul
- `lib/data.js` – OpenStreetMap, Wikipedia, Wikidata
- `lib/sun.js` – poziția soarelui și analiza fațadelor
- `lib/claude.js` – generarea textului (Claude API, streaming)
- `lib/tts.js` – citirea cu voce (telefon sau Gemini, cu rezervă automată)
- `lib/gemini-tts.js` – vocea naturală Gemini TTS
- `lib/google-genai.js` – biblioteca oficială Google (v3.4.0) împachetată pentru browser
- `lib/anthropic-sdk.js` – SDK-ul oficial Anthropic (v1.10.0) împachetat pentru browser
