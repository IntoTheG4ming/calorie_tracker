# Calorie Tracker APP — Istruzioni per l'agente

## Panoramica progetto
PWA di tracciamento calorico e macronutrienti con parsing vocale/testo via Google Gemini, crittografia zero-knowledge client-side, backend serverless su Google Sheets. UI e commenti in italiano; rispondi all'utente in italiano.

- **Versione corrente**: v2.0.1 (patch D-NEW-1 profili solo-biometria)
- **Repo GitHub** (pubblico): `https://github.com/IntoTheG4ming/calorie_tracker` — branch `main`
- **Live**: `https://intotheg4ming.github.io/calorie_tracker/` (GitHub Pages, deploy automatico da `main`, ~1 min)
- **Stato**: local == origin/main == v2.0.1 (pushato il 2026-12-21); Pages deploy automatico da `main` (~1 min)

## File principali
| File | Ruolo |
|---|---|
| `app.js` (~1450 righe) | Logica completa: crittografia, profili multi-utente, WebAuthn, chiamate Gemini, sync cloud |
| `index.html` | UI dark theme, landing multi-profilo stile Netflix, modali (profilo, sblocco, AI, chiave mancante, modifica pasto) |
| `sw.js` | Service Worker: network-first per gli asset della app, cache-first per il resto |
| `Codice.gs` | Backend Google Apps Script (doGet/doPost, `initDatabaseSheets`) — da incollare a mano nell'editor Apps Script |
| `manifest.json` | Manifest PWA (icone ancora da CDN esterni: non funzionano offline — limite noto I15) |
| `README.md` | Documentazione + changelog (storico v2.0.1 e precedenti) |
| `ISSUES.md` | Issue list dell'audit: difetti I1–I25 + D-NEW-1, soluzione applicata, stato (✅/⏳) |
| `icon.svg` | Favicon locale (sostituisce il CDN esterno) |

## Architettura critica (da non rompere)
- **Crittografia**: AES-GCM 256 con chiave derivata via PBKDF2. Chiave canonica = **hash SHA-256 singolo** della password (o `""` per profili solo-biometria). Costante `EMPTY_PASSWORD_HASH` identifica i profili biometrici v1.9.8.
- **Migrazione chiavi legacy**: `decryptWithMigration(cipherText, username)` prova più chiavi (canonica, `profile.password`, `legacyCryptoKeys` di sessione, `""`, `bio_protected_<user>`) e ri-cifra con la chiave canonica. **Qualsiasi nuova chiave di crittografia deve diventare un candidato legacy, mai sostituire i candidati esistenti.**
- **Anti-sovrascrittura dati**: se la decifrazione fallisce o il cloud è vuoto, i dati locali NON vengono sovrascritti (vedi `getStoredMeals` e `syncFromGoogleSheets`).
- **Schemi fogli Google**: `Pasti` = 12 colonne (blob cifrato in col. 12 `BlobCifrato`; la col. 9 è Fibre, non leggerla come blob). `Profili` = 9 colonne (col. 9 `ApiKeyCifrata`), con `ensureProfilesHeader` per la migrazione automatica da 8 colonne.
- **Sync cloud**: POST `no-cors` (fire-and-forget) che manda **solo il blob cifrato** + GET `?type=meals|profiles&user=...&token=...`. L'endpoint **non è più hardcoded**: si configura dalla modale 🤖 AI (localStorage `cal_sheets_api_url` / `cal_sheets_api_token`). `Codice.gs` verifica un token opzionale `SYNC_TOKEN` (Script Properties dell'Apps Script); se la proprietà non è impostata le richieste sono accettate (retrocompatibilità). **Mai rimettere l'URL di produzione nel codice** (repo pubblico).
- **Gemini**: modello primario `gemini-3.6-flash`, fallback `gemini-3.1-flash-lite` (configurabili via modale AI, in localStorage). Chiave API in localStorage + copia cifrata nel profilo cloud. Le fetch hanno timeout 30s (`AbortController`).
- **Siri/Comandi Rapidi**: `?meal=<testo>` è **implementato** (coda `pendingMealText`, inviato dopo lo sblocco del profilo in `consumePendingMeal()`, URL pulito con `history.replaceState`). Anche `?key=` viene consumato una sola volta e rimosso dall'URL.
- **CSP**: meta tag in `index.html` con `script-src 'self'` — gli script inline sono bloccati: la registrazione del Service Worker vive in fondo a `app.js` (non spostarla in `index.html`). I dati utente/AI interpolati in `innerHTML` devono passare sempre da `escapeHTML()`.

## Convenzioni di lavoro
- **Commit**: conventional commits con descrizione in italiano, es. `fix(v1.9.9): ...`, `feat(v2.0.0): ...`.
- **Ogni release** va bumpata in 3 punti: badge in `index.html`, titolo+changelog in `README.md`, `CACHE_NAME` in `sw.js`.
- **Check sintassi prima del commit** (Node non è installato — vedi ambiente).
- **Auto-controllo prima del push** (richiesta utente, 2026-12-21): prima di ogni `git push` verificare che tutto funzioni come deve — check sintassi dei file JS modificati e, se disponibile, suite E2E (`%TEMP%\caltracker_e2e`). Non pushare mai senza questo controllo.
- Dopo modifiche a `Codice.gs`: **ricorda all'utente** che va ri-incollato nell'editor Apps Script e creata una **nuova versione** del deployment (Deploy → Gestisci implementazioni → modifica → Nuova versione). Non è automatico.
- Prima di toccare logica crypto/sync: leggi i changelog v1.9.9, v2.0.0 e v2.0.1 in `README.md`, `ISSUES.md` e le funzioni `decryptWithMigration`, `getUserSessionPassword`, `getStoredMeals`, `syncFromGoogleSheets`, handler `saveProfileBtn` e `confirmUnlockBtn` in `app.js`.
- **`ISSUES.md` va aggiornato** a ogni fix: cambia lo stato del difetto (⏳ → ✅) e la soluzione applicata.
- Lo storico completo è in `git log` (35+ commit, v1.9.2 → v2.0.1).

## Aggiornamento automatico di AGENTS.md (OBBLIGATORIO)
- **Ogni sessione che modifica il progetto DEVE aggiornare questo file automaticamente**, nello stesso turno di lavoro e con lo stesso commit (o subito dopo, mai lasciarlo obsolete).
- Da aggiornare a ogni modifica:
  - **Versione corrente** e stato di sincronizzazione (local / origin / Pages)
  - File aggiunti, rimossi o con ruolo cambiato (sezione "File principali")
  - Modifiche all'architettura: chiavi di crittografia, schemi dei fogli Google, flussi di sync, modelli AI
  - **Problemi aperti**: rimuovere quelli risolti, aggiungere quelli nuovi scoperti
  - Nuove convenzioni di lavoro o trappole dell'ambiente scoperte durante il task
- Mantenere il file sintetico: **sostituire** le informazioni obsolete invece di accumularle (lo storico vive in `git log` e nel changelog del `README.md`).
- Se un cambiamento rende errata una sezione di questo file, correggerla subito: istruzioni obsolete sono peggio di assenti.

## Ambiente (Windows + NextCloud UNC)
- Workspace su path UNC `\\192.168.1.210\...`: git dà "dubious ownership" — usare sempre `git -c safe.directory=* -C "<UNC path>" <cmd>`.
- **TRAPPOLA**: i tool di scrittura file (`write_file`/`edit`) falliscono su UNC ("Internal error"). Workaround: `robocopy` dei file in una dir locale (es. `%TEMP%\caltracker_fix`), editare lì, e `robocopy` in senso inverso per riportarli su UNC. (robocopy exit code 1 = successo.)
- **Node.js NON installato**. Per il check sintassi usare il runtime Node di VS Code:
  ```powershell
  # copiare i file in una dir locale (UNC non ammesso) e rinominare .gs in .js
  $env:ELECTRON_RUN_AS_NODE=1
  & "$env:LOCALAPPDATA\Programs\Microsoft VS Code\Code.exe" --check file.js
  ```
- **Suite E2E** (`%TEMP%\caltracker_e2e`, creata il 2026-12-21): prove end-to-end della PWA in Chrome headless — `server.js` (statico su 127.0.0.1:8123 + mock Apps Script `/exec` con token `tok-test-123` + API di controllo `/__control`), `cdp.js` (driver CDP via WebSocket; gestisce il preflight CORS OPTIONS delle fetch Gemini), `tests.js` (98 controlli, scenari S1–S13, exit 0 = tutto verde). Avvio: Chrome headless con `--remote-debugging-port=9222 --user-data-dir=<harness>\chrome-profile`; Node via runtime VS Code (`ELECTRON_RUN_AS_NODE=1`, v24.22.3). La copia di lavoro dei file app usata dalla suite è in `<harness>\app\`: se modifichi `app.js`/`index.html`/`sw.js` nel repo, replica la copia prima di rilanciare i test. Se `%TEMP` viene pulita, la suite va ricostruita da zero.
- Identità git configurata **solo per questo repo** (`emanuelesuarez-netizen` / email del storico commit).
- CLI `gh` non installata; il push funziona via Git Credential Manager (auth browser al primo push).
- Shell della sessione: cmd.exe (non PowerShell). Non concatenate comandi con `echo`/separatori rumorosi; per i comandi concatenati usare `&&`.

## Problemi aperti (chiedere prima di intervenire)
1. Hash password SHA-256 **senza salt** (I5): passare a PBKDF2 con salt romperebbe la derivazione chiave esistente — modifica crittografica delicata, rinviata.
2. Blob cifrato in **un'unica cella** (I8): sopra ~50k caratteri il POST fallisce; servirebbe chunking in colonna dedicata.
3. Sync multi-device: race condition (I10) e biometria non riutilizzabile su altri device (I11).
4. Icone e screenshot del manifest ancora da CDN esterni (I15): non funzionano offline (la favicon è già locale con `icon.svg`).
5. Endpoint Apps Script **ancora pubblico se `SYNC_TOKEN` non è impostato** nelle Script Properties: mitigazione applicata in v2.0.0 (token opzionale + parametro `user` obbligatorio), ma resta esposto integrità/disponibilità finché il deploy non ha il token.

## Regola d'oro
Non introdurre perdite di dati utente: ogni modifica che toca chiavi, blob o sync deve mantenere i percorsi di migrazione e le protezioni anti-sovrascrittura.