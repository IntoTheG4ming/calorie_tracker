# 🥗 Voice Calorie Tracker PWA - v2.0.1

![PWA Ready](https://img.shields.io/badge/PWA-Ready-10b981?style=flat-square&logo=pwa)
![Gemini AI](https://img.shields.io/badge/AI-Gemini%20Flash-8e44ad?style=flat-square&logo=google)
![Zero-Knowledge Encryption](https://img.shields.io/badge/Security-AES--GCM%20256-blue?style=flat-square)
![Database](https://img.shields.io/badge/Database-Google%20Sheets-34a853?style=flat-square&logo=googlesheets)
![License](https://img.shields.io/badge/License-MIT-blue?style=flat-square)

**Voice Calorie Tracker PWA** è un'applicazione web progressiva moderna, open-source e totalmente gratuita per il tracciamento quotidiano di calorie e macronutrienti. Combina la potenza dell'Intelligenza Artificiale di **Google Gemini** con la riservatezza della crittografia **Zero-Knowledge (AES-GCM 256)** e la versatilità di **Google Sheets** come database cloud personale serverless.

---

## 🎯 Scopo del Progetto e Architettura

L'obiettivo principale dell'applicazione è offrire un'esperienza di tracciamento alimentare rapida, priva di tracciamenti di terze parti e completamente gratuita, eliminando la complessità dell'inserimento manuale dei singoli ingredienti.

### 🌟 Caratteristiche Chiave

* 🧠 **Parsing Nutrizionale guidato da IA**: Trascrivi o descrivi a voce cosa hai mangiato in italiano colloquiale (es. *"100g di riso con tonno e un cucchiaio d'olio d'oliva"*). L'IA estrae ed elabora istantaneamente calorie, proteine, carboidrati e grassi.
* 🔐 **Gestione Sicura e Riservata della Chiave API**: Nessuna chiave API viene mai inserita nel codice sorgente pubblico. La tua chiave API Gemini personale viene memorizzata privatamente nel browser e sincronizzata sul cloud in forma **completamente cifrata** col tuo profilo, resistendo alla cancellazione dei dati locali.
* ⚡ **Resilienza e Fallback AI Automatico**: Utilizzo del modello primario (`gemini-3.6-flash`) con commutazione automatica su un modello secondario di backup (`gemini-3.1-flash-lite`) in caso di picchi di traffico o saturazione della quota API gratuita.
* 🔒 **Crittografia Zero-Knowledge Client-Side (AES-GCM 256)**: Tutti i dati nutrizionali, le informazioni del profilo e le chiavi API vengono cifrati direttamente all'interno del browser con una chiave derivata via **PBKDF2**. I dati salvati localmente o inviati a Google Sheets sono del tutto illeggibili a terzi.
* 🎬 **Landing Screen Multi-Profilo "Stile Netflix"**: Selezione visiva e intuitive del profilo utente all'avvio dell'applicazione con avatar cromatici e indicatori dello stato di protezione.
* 👆 **Autenticazione Biometrica Hardware (`WebAuthn`) & Password**: Protezione di ciascun profilo tramite password e/o sblocco biometrico locale con impronta digitale, Face ID, Touch ID o Windows Hello.
* 📊 **Database Cloud Serverless su Google Sheets**: Archiviazione dati isolata per utente su fogli di calcolo personali tramite Google Apps Script con protezione anti-sovrascrittura automatica.
* 📅 **Gestione Intelligente della Data**: Rilevamento automatico del cambio di data a mezzanotte e al ripristino dell'app da background.
* 📲 **Integrazione iOS / iPadOS**: Avvio diretto del tracciamento vocale da Comandi Rapidi o Siri tramite parametri URL integrati.
* 💻 **Esperienza Cross-Platform & PWA Installabile**: Installabile come app nativa su Windows, macOS, Linux, Android, iOS e iPadOS con gestione automatica degli aggiornamenti via Service Worker.

---

## 🛠️ Stack Tecnologico

| Componente | Tecnologia | Descrizione |
| :--- | :--- | :--- |
| **Frontend** | HTML5, CSS3, JavaScript (ES6+) | Interfaccia responsive dark mode ad alte prestazioni senza framework pesanti. |
| **Security Layer** | Web Crypto API (`AES-GCM 256` + `PBKDF2`) | Crittografia client-side a zero conoscenza per dati nutrizionali e credenziali. |
| **Biometria** | WebAuthn API | Autenticazione hardware locale (Face ID, Touch ID, impronte, Windows Hello). |
| **AI Engine** | Google Gemini API (`v1beta`) | Modello LLM per la conversione del linguaggio naturale in JSON nutrizionale. |
| **Backend / DB** | Google Apps Script + Google Sheets | REST API serverless personalizzata per la persistenza e la sincronizzazione cloud. |
| **PWA Layer** | Service Worker & Web Manifest | Caching offline, installabilità nativa e aggiornamento automatico background. |

---

## 🚀 Guida all'Installazione e Configurazione Dettagliata

Sia che tu voglia eseguire l'applicazione in locale sul tuo computer, sia che tu voglia pubblicarla gratuitamente online per la sincronizzazione multi-dispositivo, segui questa guida passo-passo.

---

### PASSO 1: Configurazione del Backend Cloud (Google Sheets & Apps Script)

Questa procedura va eseguita una sola volta e permette di creare il tuo database cloud gratuito su Google Drive.

1. Apri il tuo browser e accedi a [Google Sheets](https://sheets.google.com).
2. Crea un **nuovo foglio di calcolo vuoto** e assegna un nome a tua scelta (es. `Calorie Tracker DB`).
3. Nel menu in alto, clicca su **Estensioni** ➔ **Apps Script**.
4. Cancella qualsiasi codice presente nell'editor di Apps Script e incolla integralmente il codice contenuto nel file `Codice.gs` del progetto.
5. In alto nell'interfaccia, seleziona la funzione `initDatabaseSheets` dal menu a tendina delle funzioni e clicca su **Esegui**.
   * *Nota*: Se Google richiede l'autorizzazione all'accesso, clicca su *Rivedi autorizzazioni*, seleziona il tuo account Google, clicca su *Avanzate* e infine su *Apri (nome progetto) (non sicura)*.
6. Clicca sul pulsante blu **Esegui deployment** (in alto a destra) ➔ **Nuovo deployment**.
7. Clicca sull'icona a ingranaggio ⚙️ accanto a "Seleziona tipo" e scegli **Applicazione Web**.
8. Configura i campi come segue:
   * **Descrizione**: `Backend Calorie Tracker`
   * **Esegui come**: `Utente corrente (me@gmail.com)`
   * **Chi può accedere**: `Chiunque`
9. Clicca su **Esegui deployment**, autorizza nuovamente se richiesto, e **copia l'URL dell'applicazione web** fornito (avrà una struttura del tipo `https://script.google.com/macros/s/.../exec`).
10. *(Consigliato)* Proteggi l'endpoint con un token: nell'editor Apps Script vai su **Project Settings → Script Properties** e aggiungi la proprietà `SYNC_TOKEN` con un valore segreto casuale. Lo stesso valore va inserito nel campo **Token di sincronizzazione** della modale **🤖 Modelli AI** dell'app. Senza `SYNC_TOKEN` l'endpoint resta accessibile a chiunque conosca l'URL (i dati restano cifrati, ma integrità e disponibilità sono esposte).

---

### PASSO 2A: Esecuzione ed Hosting in Locale su PC

Se desideri utilizzare l'app esclusivamente sul tuo computer senza pubblicarla su internet:

#### 1. Clona o Scarica il Repository
Apri il terminale del tuo sistema operativo o Git Bash ed esegui:
```bash
git clone [https://github.com/IntoTheG4ming/calorie_tracker.git](https://github.com/IntoTheG4ming/calorie_tracker.git)
cd calorie_tracker

```

*(In alternativa, scarica lo ZIP del repository da GitHub ed estrailo in una cartella).*

#### 2. Configura l'endpoint cloud nell'app

L'URL dell'endpoint **non va scritto nel codice** (il repository è pubblico): si configura dall'interfaccia, su ogni dispositivo.

Avvia l'app (vedi il passo successivo), clicca su **🤖 Modelli AI** e incolla l'URL di Google Apps Script del PASSO 1 nel campo **Endpoint Cloud (Google Apps Script)**, insieme al token se ne hai impostato uno. Clicca su **Salva e Chiudi**.

> 💡 La configurazione vive in `localStorage` del browser: va ripetuta su ogni dispositivo che vuoi sincronizzare. Lascia vuoto l'URL per usare l'app in locale senza cloud.

#### 3. Avvia un Server Web Locale

Poiché l'applicazione fa uso di Service Worker e WebAuthn (biometria), deve essere servita tramite protocollo `http://localhost`.

Scegli una delle seguenti opzioni:

* **Opzione 1 (VS Code con Live Server - Consigliata)**:
1. Installa l'estensione **Live Server** in VS Code.
2. Clicca con il tasto destro sul file `index.html`.
3. Seleziona **Open with Live Server**.


* **Opzione 2 (Python)**:
Apri il terminale all'interno della cartella di progetto ed esegui:
```bash
python -m http.server 8000

```


Apri il browser all'indirizzo `http://localhost:8000`.
* **Opzione 3 (Node.js / npx)**:
Apri il terminale ed esegui:
```bash
npx serve .

```



---

### PASSO 2B: Deploy Pubblico su GitHub Pages (Sincronizzazione Multi-Dispositivo)

Per accedere all'app da qualsiasi dispositivo ovunque ti trovi:

1. Assicurati di aver configurato l'endpoint cloud nella modale **🤖 Modelli AI** (la configurazione vale per ogni dispositivo, va ripetuta).
2. Carica ed effettua il push dei file del progetto sul tuo repository GitHub:
```bash
git add .
git commit -m "deploy: configurazione iniziale"
git push origin main

```


3. Vai sulla pagina del tuo repository su **GitHub.com**.
4. Clicca su **Settings** (Impostazioni) ➔ nel menu laterale seleziona **Pages**.
5. Nella sezione **Build and deployment**:
* **Source**: seleziona `Deploy from a branch`.
* **Branch**: seleziona `main` e cartella `/ (root)`.


6. Clicca su **Save**. Dopo 1-2 minuti, GitHub fornirà l'URL pubblico del tuo sito (es. `https://intotheg4ming.github.io/calorie_tracker/`).

---

### PASSO 3: Configurazione della Chiave API Google Gemini

Per motivi di sicurezza e conformità con i termini di Google, la chiave API non è inclusa nel codice sorgente e deve essere configurata dall'utente nell'interfaccia dell'app.

1. Apri l'applicazione nel browser o PWA.
2. Clicca sul pulsante **🤖 Modelli AI** nella barra superiore.
3. Se non possiedi ancora una chiave API, clicca sul link **🔑 Ottieni Chiave API GRATIS su Google AI Studio ➔** che ti reindirizzerà direttamente alla console ufficiale di Google.
4. Genera una nuova API Key (gratuita) e copiala.
5. Incolla la chiave nel campo **Chiave API Google Gemini** e clicca su **Salva e Chiudi**.

> 💡 **Nota sulla Persistenza**: La tua chiave API verrà cifrata con la password del tuo profilo e salvata sia localmente sia sul tuo Google Sheets. Rimarrà attiva anche in caso di aggiornamenti dell'app o pulizia della memoria del browser.

---

## 📱 Installazione PWA e Integrazione iOS / iPadOS

### Installazione come App (Android / iOS / Desktop)

* **iPhone / iPad (Safari)**: Apri l'URL della tua PWA in Safari, tocca il pulsante **Condividi** (quadrato con freccia ⬆️), scorri in basso e seleziona **Aggiungi alla schermata Home**.
* **Android (Chrome)**: Apri l'URL della tua PWA, tocca il menu con i tre puntini (`⋮`) in alto a destra e seleziona **Aggiungi a schermata Home** o **Installa app**.
* **PC / Mac (Chrome / Edge)**: Clicca sull'icona di installazione nella barra degli indirizzi o nel menu del browser.

### Integrazione Comandi Rapidi (Siri su iOS / iPadOS)

Puoi registrare un pasto a voce tramite Siri o widget creando un Comando Rapido personalizzato:

1. Apri l'app **Comandi Rapidi** su iOS/iPadOS.
2. Clicca sul tasto **+** per creare un nuovo comando rapido.
3. Aggiungi le seguenti azioni in ordine:
* **Dettatura testo**: Imposta la lingua su *Italiano*.
* **Codifica URL**: Imposta come input il *Testo Dettato*.
* **Apri URL**: Inserisci l'URL della tua PWA (sostituendo l'indirizzo di esempio con quello del tuo hosting) seguito dal parametro `?meal=`:
```text
[https://tuo-username.github.io/calorie_tracker/?meal=](https://tuo-username.github.io/calorie_tracker/?meal=)[URL Codificato]

```


*(Esempio: `https://intotheg4ming.github.io/calorie_tracker/?meal=[URL Codificato]`)*


4. Assegna un nome al Comando Rapido (es. *"Registra Pasto"*).
5. Pronuncia *"Ehi Siri, Registra Pasto"* per avviare la dettatura automatica.

---

## 📝 Changelog

### v2.0.1 — Patch di sicurezza profili solo-biometria (D-NEW-1) + suite di test E2E
* 🔐 **D-NEW-1 (fix critico)**: i profili "solo biometria" memorizzati con `EMPTY_PASSWORD_HASH` (formato v1.9.8) potevano essere sbloccati lasciando vuota la password: `hashPassword('')` combaciava con il valore salvato. Ora il handler `confirmUnlockBtn` accetta una password solo se il profilo ne ha una **reale** (`hasRealPassword`: valorizzata e diversa da `EMPTY_PASSWORD_HASH`); i profili solo-biometria cadono nella rete di sicurezza ("Questo profilo si sblocca solo con la biometria.").
* 🧪 **Suite di test E2E completa (98/98 controlli superati)**: prove end-to-end in Chrome headless (CDP) con mock dell'endpoint Apps Script — CSP applicata, Service Worker v2.0.1, CRUD profili, sblocco password/biometria (confronto `rawId`), migrazione blob legacy e ri-cifratura, parametri `?meal=`/`?key=`, anti doppio invio pasto, escaping XSS (griglia profili e nomi pasti), token cloud (403 gestito), `encryptData` senza fail-open, protezione anti-sovrascrittura e payload sync (solo blob cifrato).
* Badge e cache SW (`CACHE_NAME`) bumpati a `v2.0.1`; nessuna modifica a `Codice.gs` (nessun intervento manuale richiesto su Apps Script).

### v2.0.0 — Sicurezza, biometria e Comandi Rapidi (issue list completa)
Elenco completo dei difetti e dei relativi stati in `ISSUES.md`. Correzioni principali:

* 🔐 **Endpoint cloud configurabile**: rimosso l'URL di produzione hardcoded da `app.js`; si imposta dalla modale **🤖 Modelli AI** (localStorage). `Codice.gs` verifica un token opzionale (`SYNC_TOKEN` in Script Properties) e la lettura dei pasti richiede sempre il parametro `user`.
* 🛡️ **XSS e CSP**: tutti i dati utente/AI interpolati in `innerHTML` passano da `escapeHTML()`; i pulsanti dei pasti usano `addEventListener` (niente inline `onclick`); CSP meta in `index.html`; registrazione del Service Worker spostata in `app.js` (`script-src 'self'`).
* 👆 **Biometria**: i profili "solo biometria" non si sbloccano più con un click (pulsante "Sblocca" nascosto senza password); `verifyBiometric` confronta la credential restituita con quella registrata.
* 🗣️ **Comandi Rapidi `?meal=` implementati**: il testo dettato da Siri viene messo in coda e inviato dopo lo sblocco del profilo; l'URL viene pulito con `history.replaceState`. Anche il parametro `?key=` viene consumato una sola volta e rimosso dall'URL.
* 🔒 **Crittografia senza fail-open**: `encryptData` non restituisce più i dati in chiaro se la cifratura fallisce (solleva un errore esplicito); cache in memoria della chiave PBKDF2 (niente ricalcoli a ogni encrypt/decrypt).
* 🧹 **Nessun dato personale nel repo**: rimosso il profilo fallback "Emanuele" da `app.js` e la riga seed dal foglio Profili in `Codice.gs`.
* 📡 **Sync e robustezza**: il POST di sync invia solo il blob cifrato (niente array di pasti in chiaro); fetch Gemini con timeout 30s (`AbortController`); anti doppio invio pasto con id univoco; validazione numerica di età/altezza/peso; favicon locale `icon.svg`; cache SW bumped a `v2.0.0`.

### v1.9.9 — Fix critici hashing password e aggiornamenti PWA
* 🔐 **Rimesso il doppio hashing delle password**: il client invia già l'hash SHA-256, quindi `Codice.gs` non lo ricalcola più (il doppio hash rendeva lo sblocco impossibile dopo la sincronizzazione cloud).
* 🔑 **Chiave di crittografia canonica unificata**: hash SHA-256 singolo per tutti i profili, con **migrazione automatica** dei dati legacy (password in chiaro pre v1.9.8, hash doppio, chiavi biometriche) e ri-cifratura al primo sblocco.
* 🛡️ **Protezione anti-perdita dati**: se la decifrazione di un blob cloud fallisce o il cloud è vuoto, i dati locali **non** vengono sovrascritti; il blob viene invece ripopolato sul cloud.
* ☁️ **Chiave API Gemini preservata nel cloud**: nuova colonna `ApiKeyCifrata` nel foglio `Profili` con migrazione automatica dell'header (la chiave non si perde più a ogni sync).
* ⚙️ **Service Worker network-first** per gli asset della app: chi ha la PWA installata riceve gli aggiornamenti senza dover reinstallare; cache bumped a `v1.9.9`.
* 🧹 Modifica profilo: il campo password non mostra più l'hash salvato (vuoto = mantieni la password attuale) e i pasti non si ereditano più creare un nuovo profilo.

### v1.9.8 e precedenti
Cronologia completa nei commit del repository (`git log`).

---

## ⚠️ Disclaimer sull'utilizzo e lo Sviluppo con IA

> **Sviluppo assistito da IA**: Questa applicazione e l'intera architettura software (Frontend, PWA Service Worker, crittografia client-side AES-GCM, integrazione WebAuthn e backend Google Apps Script) sono state interamente concepite, progettate e sviluppate in collaborazione con modelli di intelligenza artificiale generativa (Google Gemini).

> **Disclaimer Nutrizionale e Medico**:
> * **Stime Approssimative**: I dati nutrizionali e le stime di calorie, proteine, carboidrati e grassi restituiti dall'IA sono calcolati sulla base di modelli probabilistici e descrizioni testuali colloquiali. Non garantiscono precisione assoluta e possono differire dai valori reali o dalle tabelle nutrizionali ufficiali.
> * **Nessun Valore Medico**: L'applicazione **non fornisce consulenza medica, nutrizionale o dietetica professionale**. I calcoli relativi al BMR (Metabolismo Basale), TDEE (Fabbisogno Energetico) e al bilancio calorico hanno scopo puramente informativo e di tracciamento personale.
> * **Consulta uno Specialista**: Per la stesura di piani alimentari, diete per la gestione del peso o per qualsiasi patologia, fai sempre riferimento a un medico, nutrizionista o dietista qualificato.
> 
> 

---

## 📄 Licenza

Questo progetto è distribuito sotto licenza **MIT**. Libero per uso personale e modifiche.

