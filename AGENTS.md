# Calorie Tracker APP — Istruzioni per l'agente

## Panoramica progetto
PWA di tracciamento calorico e macronutrienti con parsing vocale/testo via Google Gemini, crittografia zero-knowledge client-side, backend serverless su Google Sheets. UI e commenti in italiano; rispondi all'utente in italiano.

- **Versione corrente**: v1.9.9 (commit `b1173a8`)
- **Repo GitHub** (pubblico): `https://github.com/IntoTheG4ming/calorie_tracker` — branch `main`
- **Live**: `https://intotheg4ming.github.io/calorie_tracker/` (GitHub Pages, deploy automatico da `main`, ~1 min)
- **Stato**: local == origin/main == Pages (verificato il 2026-12-19)

## File principali
| File | Ruolo |
|---|---|
| `app.js` (~1450 righe) | Logica completa: crittografia, profili multi-utente, WebAuthn, chiamate Gemini, sync cloud |
| `index.html` | UI dark theme, landing multi-profilo stile Netflix, modali (profilo, sblocco, AI, chiave mancante, modifica pasto) |
| `sw.js` | Service Worker: network-first per gli asset della app, cache-first per il resto |
| `Codice.gs` | Backend Google Apps Script (doGet/doPost, `initDatabaseSheets`) — da incollare a mano nell'editor Apps Script |
| `manifest.json` | Manifest PWA (icone da CDN esterni: non funzionano offline — limite noto) |
| `README.md` | Documentazione + changelog (contiene lo storico v1.9.9 e precedenti) |

## Architettura critica (da non rompere)
- **Crittografia**: AES-GCM 256 con chiave derivata via PBKDF2. Chiave canonica = **hash SHA-256 singolo** della password (o `""` per profili solo-biometria). Costante `EMPTY_PASSWORD_HASH` identifica i profili biometrici v1.9.8.
- **Migrazione chiavi legacy**: `decryptWithMigration(cipherText, username)` prova più chiavi (canonica, `profile.password`, `legacyCryptoKeys` di sessione, `""`, `bio_protected_<user>`) e ri-cifra con la chiave canonica. **Qualsiasi nuova chiave di crittografia deve diventare un candidato legacy, mai sostituire i candidati esistenti.**
- **Anti-sovrascrittura dati**: se la decifrazione fallisce o il cloud è vuoto, i dati locali NON vengono sovrascritti (vedi `getStoredMeals` e `syncFromGoogleSheets`).
- **Schemi fogli Google**: `Pasti` = 12 colonne (blob cifrato in col. 12 `BlobCifrato`; la col. 9 è Fibre, non leggerla come blob). `Profili` = 9 colonne (col. 9 `ApiKeyCifrata`), con `ensureProfilesHeader` per la migrazione automatica da 8 colonne.
- **Sync cloud**: POST in `no-cors` (fire-and-forget) + GET `?type=meals|profiles&user=...`. `SHEETS_API_URL` hardcoded in riga 2 di `app.js`.
- **Gemini**: modello primario `gemini-3.6-flash`, fallback `gemini-3.1-flash-lite` (configurabili via modale AI, in localStorage). Chiave API in localStorage + copia cifrata nel profilo cloud.
- **Siri/Comandi Rapidi**: avvio con parametro URL `?meal=<testo>`.

## Convenzioni di lavoro
- **Commit**: conventional commits con descrizione in italiano, es. `fix(v1.9.9): ...`, `feat(v2.0.0): ...`.
- **Ogni release** va bumpata in 3 punti: badge in `index.html`, titolo+changelog in `README.md`, `CACHE_NAME` in `sw.js`.
- **Check sintassi prima del commit** (Node non è installato — vedi ambiente).
- Dopo modifiche a `Codice.gs`: **ricorda all'utente** che va ri-incollato nell'editor Apps Script e creata una **nuova versione** del deployment (Deploy → Gestisci implementazioni → modifica → Nuova versione). Non è automatico.
- Prima di toccare logica crypto/sync: leggi il changelog v1.9.9 in `README.md` e le funzioni `decryptWithMigration`, `getUserSessionPassword`, `getStoredMeals`, `syncFromGoogleSheets`, handler `saveProfileBtn` e `confirmUnlockBtn` in `app.js`.
- Lo storico completo è in `git log` (33+ commit, v1.9.2 → v1.9.9).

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
- Workspace su path UNC `\\192.168.1.210\...`: `git config --global safe.directory` già impostato per questo path.
- **Node.js NON installato**. Per il check sintassi usare il runtime Node di VS Code:
  ```powershell
  # copiare i file in una dir locale (UNC non ammesso) e rinominare .gs in .js
  $env:ELECTRON_RUN_AS_NODE=1
  & "$env:LOCALAPPDATA\Programs\Microsoft VS Code\Code.exe" --check file.js
  ```
- Identità git configurata **solo per questo repo** (`emanuelesuarez-netizen` / email del storico commit).
- CLI `gh` non installata; il push funziona via Git Credential Manager (auth browser al primo push).
- Shell: PowerShell. Non concatenate comandi con `echo`/separatori rumorosi.

## Problemi aperti (non fixati volontariamente in v1.9.9 — chiedere prima di intervenire)
1. Endpoint Apps Script **pubblico e senza autenticazione**: chiunque può leggere hash/bioCred dal foglio Profili e inviare POST (dati cifrati, ma integrità/disponibilità esposte).
2. Profilo fallback "Emanuele" in `app.js` con **dati personali reali** (età/peso/altezza) in repo pubblico.
3. Hash password SHA-256 **senza salt**.
4. `verifyBiometric` non verifica che la credential restituita corrisponda a quella registrata (con `allowCredentials` vuota passa qualunque assertion).
5. Icone manifest da CDN esterni (non funzionano offline).

## Regola d'oro
Non introdurre perdite di dati utente: ogni modifica che toca chiavi, blob o sync deve mantenere i percorsi di migrazione e le protezioni anti-sovrascrittura.