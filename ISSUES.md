# Issue List — Calorie Tracker PWA

Audit completo del 2026-12-21 (stato di partenza: v1.9.9, commit `aa66616`).
Obiettivo release: **v2.0.0**.

Legenda: ✅ = corretto in v2.0.0 · ⏳ = posticipato (delicato o richiede lavoro dedicato)

## 🔴 Critici — sicurezza e perdita dati

| ID | Difetto | Soluzione applicata | Stato |
|----|---------|---------------------|-------|
| I1 | Endpoint Apps Script pubblico senza autenticazione; URL di produzione hardcoded in `app.js` (repo pubblico) | Endpoint e token configurabili dalla UI (localStorage, chiavi `cal_sheets_api_url` / `cal_sheets_api_token`); `Codice.gs` verifica il token da Script Properties (`SYNC_TOKEN`, opzionale ma consigliato); GET `type=meals` richiede `user`; rimossa la riga seed "Emanuele" | ✅ |
| I2 | XSS: interpolazione non escapata di nomi/pasti in `innerHTML`; nessuna CSP | Helper `escapeHTML()` su tutti i dati utente/AI; card pasto con `addEventListener` invece di inline `onclick`; CSP meta in `index.html`; registrazione SW spostata in `app.js` (CSP `script-src 'self'`) | ✅ |
| I3 | Profili "solo biometria" sbloccabili con un click ("Sblocca" senza autenticazione) | Pulsante "Sblocca" nascosto per i profili senza password; rete di sicurezza nel handler `confirmUnlockBtn` | ✅ |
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

## Roadmap funzionalità suggerite
- Foto del pasto con Gemini vision
- Statistiche e grafici storici
- Export/import backup JSON/CSV
- Tracking peso con TDEE dinamico
- UI target macronutrienti personalizzati (codice già presente: `getMacroTargets`)
- Pasti preferiti/duplicabili, coda offline, promemoria PWA, idratazione
- Accessibilità (aria-label, focus trap) e i18n