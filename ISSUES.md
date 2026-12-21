# Issue List — Calorie Tracker PWA

Audit completo del 2026-12-21 (stato di partenza: v1.9.9, commit `aa66616`).
Release: **v2.0.0** (commit `8e18e6b` + docs `a8815da`) · patch **v2.0.1**: fix D-NEW-1 scoperto dalla suite E2E.

Legenda: ✅ = corretto · ⏳ = posticipato (delicato o richiede lavoro dedicato)

## 🔴 Critici — sicurezza e perdita dati

| ID | Difetto | Soluzione applicata | Stato |
|----|---------|---------------------|-------|
| I1 | Endpoint Apps Script pubblico senza autenticazione; URL di produzione hardcoded in `app.js` (repo pubblico) | Endpoint e token configurabili dalla UI (localStorage, chiavi `cal_sheets_api_url` / `cal_sheets_api_token`); `Codice.gs` verifica il token da Script Properties (`SYNC_TOKEN`, opzionale ma consigliato); GET `type=meals` richiede `user`; rimossa la riga seed "Emanuele" | ✅ |
| I2 | XSS: interpolazione non escapata di nomi/pasti in `innerHTML`; nessuna CSP | Helper `escapeHTML()` su tutti i dati utente/AI; card pasto con `addEventListener` invece di inline `onclick`; CSP meta in `index.html`; registrazione SW spostata in `app.js` (CSP `script-src 'self'`) | ✅ |
| I3 | Profili "solo biometria" sbloccabili con un click ("Sblocca" senza autenticazione) | Pulsante "Sblocca" nascosto per i profili senza password; rete di sicurezza nel handler `confirmUnlockBtn` | ✅ |
| D-NEW-1 | **Segue I3, scoperto dalla suite E2E (v2.0.1)**: i profili solo-biometria salvati con `EMPTY_PASSWORD_HASH` (formato v1.9.8) si sbloccavano con password vuota: `hashPassword('')` combaciava con il valore memorizzato | Handler `confirmUnlockBtn`: check `hasRealPassword` (password valorizzata e ≠ `EMPTY_PASSWORD_HASH`) prima di accettare qualsiasi input; i profili solo-biometria cadono nella rete di sicurezza | ✅ (v2.0.1) |
| I4 | `verifyBiometric` non confronta la credential restituita con quella registrata | Confronto `assertion.rawId` (base64) con `bio_cred_<user>`; se non corrisponde → rifiuto | ✅ |
| I5 | Hash password SHA-256 senza salt (le hash sono anche salvate/sincronizzate) | Richiederebbe PBKDF2 per il vault + migrazione chiavi: delicato sulla crittografia | ⏳ |
| I6 | Profilo fallback "Emanuele" con dati personali reali in repo pubblico | Rimosso `FALLBACK_PROFILES` (`getProfiles` → `{}`) e rimossa la riga seed dal foglio Profili in `Codice.gs` | ✅ |
| I7 | `encryptData` falliva "open" restituendo i dati in chiaro | Ora solleva un errore esplicito (mai plaintext); i punti chiamati più delicati hanno try/catch | ✅ |
| I8 | Blob cifrato in un'unica cella: limite 50.000 caratteri di Google Sheets | Richiede chunking multi-riga + LockService per la race condition: lavoro dedicato | ⏳ |

## 🟠 Medi

| ID | Difetto | Soluzione applicata | Stato |
|----|---------|---------------------|-------|
| I9 | `?meal=` (Siri/Comandi Rapidi) documentato ma mai implementato | Letto all'avvio, messo in coda e inviato dopo lo sblocco (`consumePendingMeal`); URL pulito con `history.replaceState` | ✅ |
| I10 | Race condition sync multi-dispositivo (last-write-wins) | Richiede merging/lock sul backend: lavoro dedicato | ⏳ |
| I11 | `bioCred` sincronizzata cross-device (credential WebAuthn legate al dispositivo) | Richiede redesign del flow di registrazione: lavoro dedicato | ⏳ |
| I12 | Chiave API Gemini esposta via `?key=` nell'URL | Letta una sola volta all'avvio, salvata in localStorage e rimossa dall'URL | ✅ |
| I13 | Array pasti in chiaro nel body del POST di sync | Il body contiene solo `encryptedBlob` (+ token); niente spread del payload | ✅ |
| I14 | PBKDF2 (100k iterazioni) ricalcolato a ogni encrypt/decrypt | Cache in memoria della chiave derivata per la sessione (`cryptoKeyCache`) | ✅ |
| I15 | Icone/favicon/screenshots da CDN esterni (non funzionano offline) | Favicon locale `icon.svg`; icone manifest e screenshot restano da sistemare | ⏳ |
| I16 | L'auto-reload del SW perde lo stato in corso | Necessario prompt "aggiornamento disponibile" invece di reload automatico | ⏳ |

## 🟡 Minori

| ID | Difetto | Soluzione applicata | Stato |
|----|---------|---------------------|-------|
| I17 | Doppio invio pasto (doppio tap/Enter) e collisione `Date.now()` | Guard `mealSubmitInFlight` + id con suffisso random | ✅ |
| I18 | Markdown letterale `**...**` nel missingKeyModal | Sostituito con `<strong>` | ✅ |
| I19 | Fetch Gemini senza timeout | `AbortController` 30s con messaggio d'errore chiaro | ✅ |
| I20 | Numeri di profilo non validati (età/altezza/peso) | Clamp 10–120 / 100–250 / 30–400 con fallback | ✅ |
| I21 | `deleteMeal` senza conferma | Conferma da aggiungere (piccolo UX) | ⏳ |
| I22 | `.gitignore` non ignorava `.qwen-session` | Aggiornato (`.qwen-session`, `.qwen/`) | ✅ |
| I23 | `migrateTodayMeals` è un misnomer (migrata tutti i pasti, non solo oggi) | Rinominare in `migrateMealMacronutrients` | ⏳ |
| I24 | Nessun test/lint/CI | Ambiente senza Node: richiede setup dedicato | ⏳ |
| I25 | Il selettore data accetta date future | Validazione da aggiungere | ⏳ |

## Test E2E (2026-12-21)

Suite di prove end-to-end eseguita in Chrome headless (CDP) con mock dell'endpoint Apps Script: **98 controlli / 98 OK / 0 FAIL / 0 eccezioni JS**. Scenari coperti (S1–S13):

- CSP applicata (`script-src 'self'`, script inline bloccati);
- registrazione Service Worker e cache `cal-tracker-v2.0.1`;
- CRUD profili multi-utente (creazione, modifica, eliminazione, landing grid);
- sblocco con password errata/correcta e sessione; migrazione blob legacy + ri-cifratura con chiave canonica;
- profili solo-biometria: rete di sicurezza e confronto `assertion.rawId` con `bio_cred_<user>` (I4);
- parametri URL `?meal=` (coda + invio post-sblocco + cleanup URL) e `?key=` (consumo singolo);
- anti doppio invio pasto (`mealSubmitInFlight`);
- escaping XSS nella griglia profili e nei nomi dei pasti (`&lt;script&gt;` renderizzato, nessuno script iniettato);
- token cloud: 403 gestito senza crash, sync con token valido;
- `encryptData` senza fail-open (errore esplicito, mai plaintext);
- protezione anti-sovrascrittura (blob cloud vuoto → ri-push dei dati locali);
- wire shape del sync: POST contiene solo `encryptedBlob`, nessun dato in chiaro.

Harness in `%TEMP%\caltracker_e2e` (`server.js` mock `/exec` + `/__control`, `cdp.js` driver CDP, `tests.js` suite).

## Roadmap funzionalità suggerite
- Foto del pasto con Gemini vision
- Statistiche e grafici storici
- Export/import backup JSON/CSV
- Tracking peso con TDEE dinamico
- UI target macronutrienti personalizzati (codice già presente: `getMacroTargets`)
- Pasti preferiti/duplicabili, coda offline, promemoria PWA, idratazione
- Accessibilità (aria-label, focus trap) e i18n