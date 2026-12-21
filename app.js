// --- CONFIGURAZIONE ENDPOINT (NESSUN URL DI PRODUZIONE HARDCODED) ---
// L'URL dell'endpoint Apps Script e il token di sincronizzazione si configurano
// dalla modale "Modelli AI" e vengono salvati in localStorage: l'endpoint reale
// non va pubblicato nel repository pubblico.
function getSheetsApiUrl() {
  return (localStorage.getItem('cal_sheets_api_url') || "").trim();
}

function getSheetsApiToken() {
  return (localStorage.getItem('cal_sheets_api_token') || "").trim();
}

function getApiKey() {
  const localKey = localStorage.getItem('cal_gemini_api_key');
  if (localKey && localKey.trim() !== '') return localKey.trim();
  return "";
}

// --- SICUREZZA: ESCAPE HTML (per ogni interpolazione in innerHTML) ---
function escapeHTML(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

// --- PARAMETRI URL ALL'AVVIO (Siri/Comandi Rapidi: ?meal=..., ?key=...) ---
// Letti una sola volta e rimossi dall'URL con history.replaceState:
// niente chiavi o testi in cronologia o nella barra degli indirizzi.
let pendingMealText = "";
(function consumeUrlParams() {
  const params = new URLSearchParams(window.location.search);
  let dirty = false;

  const urlKey = (params.get('key') || "").trim();
  if (urlKey) {
    localStorage.setItem('cal_gemini_api_key', urlKey);
    params.delete('key');
    dirty = true;
  }

  const mealParam = (params.get('meal') || "").trim();
  if (mealParam) {
    pendingMealText = mealParam;
    params.delete('meal');
    dirty = true;
  }

  if (dirty) {
    const query = params.toString();
    history.replaceState({}, "", window.location.pathname + (query ? "?" + query : ""));
  }
})();

// --- HASH PASSWORD SHA-256 (async) ---
async function hashPassword(raw) {
  const enc = new TextEncoder();
  const hashBuffer = await crypto.subtle.digest('SHA-256', enc.encode(raw));
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  return hashHex;
}

// --- MAPPA LIVELLI ATTIVITÀ FISICA ---
const ACTIVITY_MULTIPLIERS = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725
};

const AVATAR_COLORS = [
  'linear-gradient(135deg, #6366f1, #a855f7)',
  'linear-gradient(135deg, #10b981, #059669)',
  'linear-gradient(135deg, #f59e0b, #d97706)',
  'linear-gradient(135deg, #ec4899, #be185d)',
  'linear-gradient(135deg, #3b82f6, #1d4ed8)',
  'linear-gradient(135deg, #8b5cf6, #6d28d9)'
];

// --- GESTIONE PROFILI ---
// Nessun profilo di fallback nel codice: i dati personali reali non vanno
// pubblicati nel repository. La landing parte vuota e i profili si creano
// dall'UI o si sincronizzano dal cloud.
function getProfiles() {
  const stored = localStorage.getItem('cal_profiles_cloud');
  return stored ? JSON.parse(stored) : {};
}

function saveProfilesLocally(profiles) {
  localStorage.setItem('cal_profiles_cloud', JSON.stringify(profiles));
}

let activeUser = localStorage.getItem('cal_active_user') || "";
let pendingUserSwitch = null;

// --- VERIFICA SE PROFILO È PROTETTO ED È SBLOCCATO ---
function isUserProtected(username) {
  const profiles = getProfiles();
  const profile = profiles[username];
  if (!profile) return false;
  const hasPass = !!profile.password;
  const hasBio = !!localStorage.getItem(`bio_cred_${username.trim().toLowerCase()}`) || !!profile.bioCred;
  return hasPass || hasBio;
}

function isUserUnlocked(username) {
  if (!isUserProtected(username)) return true;
  return sessionStorage.getItem(`unlocked_${username}`) === "true";
}

// --- CHIAVE CRITTOGRAFICA CANONICA E MIGRAZIONE DA FORMATI LEGACY ---
// La password canonica per la crittografia è l'hash SHA-256 (o "" per profili solo-biometria).
// I dati salvati dalle versioni precedenti possono essere cifrati con la password in chiaro
// o con chiavi legacy: si provano tutte le chiavi note e, se la decifrazione riesce,
// i dati vengono di nuovo cifrati con la chiave canonica.
const HASH_REGEX = /^[a-f0-9]{64}$/i;
// SHA-256 della stringa vuota: identifica i profili "solo biometria" creati dalla v1.9.8
const EMPTY_PASSWORD_HASH = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
function looksLikeHash(value) {
  return HASH_REGEX.test(String(value || '').trim());
}

// Chiavi legacy disponibili nella sessione (es. la password in chiaro inserita allo sblocco)
let legacyCryptoKeys = [];

function getUserSessionPassword(username) {
  const sessPass = sessionStorage.getItem(`pass_${username}`);
  if (sessPass !== null) return sessPass;
  const profiles = getProfiles();
  const profile = profiles[username];
  if (profile && looksLikeHash(profile.password)) return String(profile.password).trim();
  return `bio_protected_${username.trim().toLowerCase()}`;
}

// Tenta la decifrazione con più chiavi (canonica + legacy). Restituisce { data, key } o null.
async function decryptWithMigration(cipherText, username) {
  if (!cipherText) return null;
  const profiles = getProfiles();
  const profile = profiles[username];
  const candidates = [];
  const push = (k) => {
    // La chiave vuota "" è legittima per i profili "solo biometria" delle versioni precedenti
    if (k === null || k === undefined) return;
    if (!candidates.includes(k)) candidates.push(k);
  };
  push(getUserSessionPassword(username));
  if (profile) push(String(profile.password || '').trim());
  legacyCryptoKeys.forEach(push);
  // I profili "solo biometria" della v1.9.8 hanno come password l'hash della stringa vuota,
  // ma i dati precedenti potevano essere cifrati con la chiave vuota ""
  if (profile && profile.password === EMPTY_PASSWORD_HASH) push("");
  push(`bio_protected_${username.trim().toLowerCase()}`);

  for (const key of candidates) {
    const dec = await decryptData(cipherText, key, username);
    if (dec !== null) return { data: dec, key: key };
  }
  return null;
}

// --- CRITTOGRAFIA ZERO-KNOWLEDGE (WEB CRYPTO API AES-GCM) ---
function bufferToBase64(buffer) {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}

function base64ToBuffer(base64) {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

// Cache in memoria della chiave derivata: PBKDF2 (100k iterazioni) è costoso
// e veniva ricalcolato a ogni encrypt/decrypt. La cache vive solo nella sessione.
const cryptoKeyCache = new Map();

async function deriveCryptoKey(password, username) {
  const cacheKey = `${String(username).toLowerCase()}|${password || "default_unlocked_pass"}`;
  if (cryptoKeyCache.has(cacheKey)) return cryptoKeyCache.get(cacheKey);

  const enc = new TextEncoder();
  const salt = enc.encode(`cal_tracker_salt_${username.toLowerCase()}`);
  const keyMaterial = await window.crypto.subtle.importKey(
    "raw",
    enc.encode(password || "default_unlocked_pass"),
    { name: "PBKDF2" },
    false,
    ["deriveKey"]
  );
  const key = await window.crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: salt,
      iterations: 100000,
      hash: "SHA-256"
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
  cryptoKeyCache.set(cacheKey, key);
  return key;
}

async function encryptData(dataObj, password, username) {
  try {
    const key = await deriveCryptoKey(password, username);
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const enc = new TextEncoder();
    const encrypted = await window.crypto.subtle.encrypt(
      { name: "AES-GCM", iv: iv },
      key,
      enc.encode(JSON.stringify(dataObj))
    );
    return JSON.stringify({
      cipher: bufferToBase64(encrypted),
      iv: bufferToBase64(iv)
    });
  } catch (err) {
    // Mai fallire "open": restituire i dati in chiaro violerebbe la garanzia
    // zero-knowledge. Meglio un errore esplicito.
    console.error("Errore crittografia:", err);
    throw new Error("Critturazione non riuscita: " + err.message);
  }
}

async function decryptData(cipherText, password, username) {
  if (!cipherText) return null;
  try {
    let parsed;
    if (typeof cipherText === 'string') {
      try {
        parsed = JSON.parse(cipherText);
      } catch (e) {
        return null;
      }
    } else {
      parsed = cipherText;
    }

    if (Array.isArray(parsed)) return parsed;
    if (!parsed || !parsed.cipher || !parsed.iv) return parsed || null;

    const key = await deriveCryptoKey(password, username);
    const decrypted = await window.crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBuffer(parsed.iv) },
      key,
      base64ToBuffer(parsed.cipher)
    );
    const dec = new TextDecoder();
    return JSON.parse(dec.decode(decrypted));
  } catch (err) {
    console.warn("Impossibile decifrare i dati:", err);
    return null;
  }
}

function calculateMetricsFor(profile) {
  if (!profile) return { bmr: 1700, tdee: 2040 };
  let bmr = (10 * profile.weightKg) + (6.25 * profile.heightCm) - (5 * profile.age);
  bmr = (profile.gender === "male") ? bmr + 5 : bmr - 161;
  const multiplier = ACTIVITY_MULTIPLIERS[profile.activityLevel] || 1.2;
  const tdee = Math.round(bmr * multiplier);
  return { bmr: Math.round(bmr), tdee };
}

// --- CALCOLO TARGET MACRONUTRIENTI ADATTATI AL PROFILO UTENTE ---
// Formule basate su linee guida WHO/EFSA, adattate a età/peso/sesso/altezza/attività.
function calculateMacroTargets(profile) {
  if (!profile) return { protein: 100, carbs: 250, fat: 70, fiber: 25, saturatedFat: 15 };
  const { tdee } = calculateMetricsFor(profile);
  const weight = profile.weightKg || 70;

  // Proteine: 1.8 g/kg peso (range 1.6-2.2 g/kg)
  const proteinTarget = Math.round(weight * 1.8);

  // Carboidrati: 50% del TDEE (4 kcal/g)
  const carbsTarget = Math.round((tdee * 0.50) / 4);

  // Grassi: 30% del TDEE (9 kcal/g)
  const fatTarget = Math.round((tdee * 0.30) / 9);

  // Fibre: 14g per 1000 kcal di TDEE (linea guida WHO)
  const fiberTarget = Math.round((tdee / 1000) * 14);

  // Grassi saturi: < 10% del TDEE da grassi saturi (9 kcal/g)
  const saturatedFatTarget = Math.round((tdee * 0.10) / 9);

  return {
    protein: proteinTarget,
    carbs: carbsTarget,
    fat: fatTarget,
    fiber: fiberTarget,
    saturatedFat: saturatedFatTarget
  };
}

// Restituisce i target effettivi: se il profilo ha valori personalizzati, usali, altrimenti calcolati
function getMacroTargets(profile) {
  if (!profile) return calculateMacroTargets(null);
  const calc = calculateMacroTargets(profile);
  return {
    protein: profile.proteinTarget != null ? Number(profile.proteinTarget) : calc.protein,
    carbs: profile.carbsTarget != null ? Number(profile.carbsTarget) : calc.carbs,
    fat: profile.fatTarget != null ? Number(profile.fatTarget) : calc.fat,
    fiber: profile.fiberTarget != null ? Number(profile.fiberTarget) : calc.fiber,
    saturatedFat: profile.saturatedFatTarget != null ? Number(profile.saturatedFatTarget) : calc.saturatedFat
  };
}

// --- SUPPORTO ED ESECUZIONE WEBAUTHN ---
async function isBiometricSupported() {
  return window.PublicKeyCredential &&
         typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function' &&
         await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
}

async function registerBiometric(username) {
  if (!await isBiometricSupported()) {
    alert("La biometria non è supportata su questo dispositivo o browser.");
    return false;
  }
  try {
    const challenge = new Uint8Array(32);
    window.crypto.getRandomValues(challenge);
    const userId = new TextEncoder().encode(username.toLowerCase());

    const credential = await navigator.credentials.create({
      publicKey: {
        challenge: challenge,
        rp: { name: "Calorie Tracker PWA" },
        user: {
          id: userId,
          name: username,
          displayName: username
        },
        pubKeyCredParams: [
          { alg: -7, type: "public-key" },
          { alg: -257, type: "public-key" }
        ],
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          userVerification: "required"
        },
        timeout: 60000
      }
    });

    if (credential) {
      const credIdBase64 = bufferToBase64(credential.rawId);
      localStorage.setItem(`bio_cred_${username.trim().toLowerCase()}`, credIdBase64);
      
      const profiles = getProfiles();
      if (profiles[username]) {
        profiles[username].bioCred = credIdBase64;
        saveProfilesLocally(profiles);
        saveProfilesToCloud(profiles);
      }
      return true;
    }
  } catch (err) {
    console.warn("Registrazione biometrica non riuscita:", err);
  }
  return false;
}

async function verifyBiometric(username) {
  if (!await isBiometricSupported()) return false;
  const rawIdBase64 = localStorage.getItem(`bio_cred_${username.trim().toLowerCase()}`);
  
  try {
    const challenge = new Uint8Array(32);
    window.crypto.getRandomValues(challenge);

    const allowCredentials = [];
    if (rawIdBase64) {
      const rawIdBuffer = base64ToBuffer(rawIdBase64);
      allowCredentials.push({
        id: rawIdBuffer,
        type: "public-key"
      });
    }

    const options = {
      publicKey: {
        challenge: challenge,
        userVerification: "required",
        timeout: 60000
      }
    };
    if (allowCredentials.length > 0) {
      options.publicKey.allowCredentials = allowCredentials;
    }

    const assertion = await navigator.credentials.get(options);
    if (!assertion) return false;
    // Verifica che la credential restituita corrisponda a quella registrata:
    // senza allowCredentials il browser potrebbe accettare un'altra credential
    if (rawIdBase64 && bufferToBase64(assertion.rawId) !== rawIdBase64) {
      console.warn("Credential biometrica non corrispondente a quella registrata.");
      return false;
    }
    return true;
  } catch (err) {
    console.warn("Verifica biometrica annullata o fallita:", err);
    return false;
  }
}

// --- GESTIONE STATO PASTI CON CRITTOGRAFIA E AGGIORNAMENTO AUTOMATICO DATA ---
function getTodayDateString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

let currentDate = getTodayDateString();

function checkAndRefreshDate() {
  const today = getTodayDateString();
  if (today !== currentDate) {
    currentDate = today;
    const datePicker = document.getElementById('datePicker');
    if (datePicker) datePicker.value = currentDate;
    if (isUserUnlocked(activeUser)) {
      renderDashboard();
    }
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    checkAndRefreshDate();
  }
});
window.addEventListener('focus', checkAndRefreshDate);

function getStoredMealsKey() {
  return `calorie_tracker_meals_${activeUser.trim().toLowerCase()}`;
}

async function getStoredMeals() {
  const rawData = localStorage.getItem(getStoredMealsKey());
  if (!rawData) return [];
  const res = await decryptWithMigration(rawData, activeUser);
  if (!res) return []; // Decifrazione fallita: NON sovrascrivere i dati locali con una lista vuota
  const canonical = getUserSessionPassword(activeUser);
  if (res.key !== canonical) {
    // Dati legacy decifrati con una chiave precedente: migrazione automatica alla chiave canonica
    await saveMeals(res.data);
    syncToGoogleSheets("syncAll", { meals: res.data });
  }
  return Array.isArray(res.data) ? res.data : [];
}

async function saveMeals(meals) {
  const pass = getUserSessionPassword(activeUser);
  const encryptedPayload = await encryptData(meals, pass, activeUser);
  localStorage.setItem(getStoredMealsKey(), encryptedPayload);
}

// --- RIPRISTINO CHIAVE API DA PROFILE CLOUD CIFRATO (con migrazione chiavi legacy) ---
async function tryRestoreApiKeyFromProfile(username) {
  try {
    const profiles = getProfiles();
    const p = profiles[username];
    if (!p || !p.apiKeyEncrypted) return;
    const res = await decryptWithMigration(p.apiKeyEncrypted, username);
    if (res && typeof res.data === 'string' && res.data.trim() !== '') {
      const key = res.data.trim();
      localStorage.setItem('cal_gemini_api_key', key);
      if (res.key !== getUserSessionPassword(username)) {
        // Ri-cifra la chiave con quella canonica e aggiorna il cloud
        p.apiKeyEncrypted = await encryptData(key, getUserSessionPassword(username), username);
        saveProfilesLocally(profiles);
        await saveProfilesToCloud(profiles);
      }
    }
  } catch (err) {
    console.warn("Ripristino chiave API dal cloud non riuscito:", err);
  }
}

// --- SINCRONIZZAZIONE PROFILI E BIOMETRIA (CLOUD) ---
async function syncProfilesFromCloud() {
  const apiUrl = getSheetsApiUrl();
  if (!apiUrl) return;
  try {
    const res = await fetch(`${apiUrl}?type=profiles&token=${encodeURIComponent(getSheetsApiToken())}&t=${Date.now()}`, {
      method: "GET",
      redirect: "follow"
    });
    if (!res.ok) return;
    const result = await res.json();
    if (result.status === "success" && result.data && Object.keys(result.data).length > 0) {
      saveProfilesLocally(result.data);
      
      Object.keys(result.data).forEach(uName => {
        const p = result.data[uName];
        if (p && p.bioCred) {
          localStorage.setItem(`bio_cred_${uName.trim().toLowerCase()}`, p.bioCred);
        }
      });

      populateUserSelect();
      renderProfilesGrid();
    }
  } catch (err) {
    console.warn("Impossibile caricare i profili dal cloud:", err);
  }
}

async function saveProfilesToCloud(profiles) {
  const apiUrl = getSheetsApiUrl();
  if (!apiUrl) return;
  try {
    await fetch(apiUrl, {
      method: "POST",
      mode: "no-cors",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target: "profiles", token: getSheetsApiToken(), profiles: profiles })
    });
  } catch (err) {
    console.warn("Invio profili al cloud fallito:", err);
  }
}

// --- SINCRONIZZAZIONE PASTI (CLOUD) ---
async function syncFromGoogleSheets() {
  const apiUrl = getSheetsApiUrl();
  if (!apiUrl || !isUserUnlocked(activeUser)) return;
  const statusEl = document.getElementById('syncStatus');
  if (statusEl) statusEl.innerText = `Sincronizzazione (${activeUser})...`;

  try {
    const fetchUrl = `${apiUrl}?type=meals&user=${encodeURIComponent(activeUser)}&token=${encodeURIComponent(getSheetsApiToken())}&t=${Date.now()}`;
    const res = await fetch(fetchUrl, {
      method: "GET",
      redirect: "follow"
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const result = await res.json();
    if (result.status === "success" && Array.isArray(result.data)) {
      let mealsToSave = [];

      if (result.data.length > 0 && result.data[0].encryptedBlob) {
        const res2 = await decryptWithMigration(result.data[0].encryptedBlob, activeUser);
        if (!res2) {
          // Decifrazione fallita: NON sovrascrivere i dati locali con una lista vuota
          if (statusEl) statusEl.innerText = "Sync sospesa: dati non decifrabili";
          return;
        }
        mealsToSave = Array.isArray(res2.data) ? res2.data : [];
        if (res2.key !== getUserSessionPassword(activeUser)) {
          // Migrazione alla chiave canonica anche sul cloud
          await saveMeals(mealsToSave);
          syncToGoogleSheets("syncAll", { meals: mealsToSave });
        }
      } else if (Array.isArray(result.data)) {
        mealsToSave = result.data;
      }

      // Anti-sovrascrittura: se il cloud è vuoto ma localmente esiste un blob,
      // non sovrascriverlo con una lista vuota; ripopola il cloud se i dati sono leggibili
      if (mealsToSave.length === 0 && localStorage.getItem(getStoredMealsKey())) {
        const localMeals = await getStoredMeals();
        if (localMeals.length > 0) {
          syncToGoogleSheets("syncAll", { meals: localMeals });
        }
        await renderDashboard();
        if (statusEl) statusEl.innerText = `Sincronizzato: ${activeUser}`;
        return;
      }

      await saveMeals(mealsToSave);
      await renderDashboard();
      if (statusEl) statusEl.innerText = `Sincronizzato: ${activeUser}`;
    }
  } catch (err) {
    console.warn("Sincronizzazione pasti non riuscita:", err);
    if (statusEl) statusEl.innerText = "Offline";
  }
}

async function syncToGoogleSheets(action, payload) {
  const apiUrl = getSheetsApiUrl();
  if (!apiUrl || !isUserUnlocked(activeUser)) return;
  try {
    const pass = getUserSessionPassword(activeUser);
    const meals = payload.meals || (payload.meal ? [payload.meal] : []);
    const encryptedBlob = await encryptData(meals, pass, activeUser);

    // Nel body va SOLO il blob cifrato: niente array di pasti in chiaro sul wire
    await fetch(apiUrl, {
      method: "POST",
      mode: "no-cors",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        target: "meals",
        action: action,
        user: activeUser,
        token: getSheetsApiToken(),
        encryptedBlob: encryptedBlob
      })
    });
  } catch (err) {
    console.warn("Invio dati pasti a Google Sheets fallito:", err);
  }
}

// --- SPUNTINI PROGRESSIVI ---
async function getNextSnackName(date) {
  const meals = (await getStoredMeals()).filter(m => m.date === date);
  const snackCount = meals.filter(m => m.type && m.type.startsWith("Spuntino")).length;
  return `Spuntino ${snackCount + 1}`;
}

// --- RENDERING DASHBOARD ---
async function renderDashboard() {
  if (!isUserUnlocked(activeUser)) {
    maskDashboardForLock();
    return;
  }

  const profiles = getProfiles();
  const profile = profiles[activeUser] || null;
  const { bmr, tdee } = calculateMetricsFor(profile);

  const allMeals = await getStoredMeals();
  const dayMeals = allMeals.filter(m => m.date === currentDate);

  let totalCal = 0, totalP = 0, totalC = 0, totalF = 0, totalFi = 0, totalSF = 0;
  dayMeals.forEach(m => {
    totalCal += m.calories || 0;
    totalP += m.protein || 0;
    totalC += m.carbs || 0;
    totalF += m.fat || 0;
    totalFi += m.fiber || 0;
    totalSF += m.saturatedFat || 0;
  });

  document.getElementById('totalCalories').innerText = totalCal;
  document.getElementById('totalProtein').innerText = totalP + "g";
  document.getElementById('totalCarbs').innerText = totalC + "g";
  document.getElementById('totalFat').innerText = totalF + "g";

  document.getElementById('targetTdee').innerText = tdee;
  document.getElementById('userBmrVal').innerText = bmr;

  const pctTdee = Math.min(Math.round((totalCal / tdee) * 100), 100);
  const pctBmr = Math.min(Math.round((bmr / tdee) * 100), 100);

  const progressBar = document.getElementById('calorieProgressBar');
  if (progressBar) {
    progressBar.style.width = pctTdee + "%";
    progressBar.style.backgroundColor = (totalCal > tdee) ? "var(--danger)" : "var(--accent)";
  }

  const bmrMarker = document.getElementById('bmrMarker');
  if (bmrMarker) {
    bmrMarker.style.left = pctBmr + "%";
  }

  // --- CIRCLE PROGRESS PER MACRONUTRIENTI ---
  const macroTargets = getMacroTargets(profile);
  const macroConsumed = {
    protein: totalP,
    carbs: totalC,
    fat: totalF,
    fiber: totalFi,
    saturatedFat: totalSF
  };
  renderMacroProgress(macroTargets, macroConsumed);

  const listContainer = document.getElementById('mealsList');
  listContainer.innerHTML = '';

  if (dayMeals.length === 0) {
    listContainer.innerHTML = '<div style="text-align:center; color: var(--text-muted); padding: 2rem;">Nessun pasto registrato per questa data.</div>';
    return;
  }

  dayMeals.forEach(meal => {
    const mealCard = document.createElement('div');
    mealCard.className = 'meal-card';
    const mealPct = ((meal.calories / tdee) * 100).toFixed(1);
    const gramsDisplay = meal.grams != null && meal.grams > 0 ? ` • ${meal.grams}g` : '';
    const macrosDisplay = `P: ${meal.protein}g | C: ${meal.carbs}g | G: ${meal.fat}g | Fibre: ${meal.fiber || 0}g | Gr.Sat: ${meal.saturatedFat || 0}g`;

    mealCard.innerHTML = `
      <div class="meal-info">
        <span class="meal-type">${escapeHTML(meal.type || 'Pasto')} • ${mealPct}% TDEE</span>
        <span class="meal-name">${escapeHTML(meal.name)}${escapeHTML(gramsDisplay)}</span>
        <span class="meal-macros">${escapeHTML(macrosDisplay)}</span>
      </div>
      <div style="display:flex; align-items:center; gap: 8px;">
        <span class="meal-calories">${escapeHTML(meal.calories)} kcal</span>
        <button class="edit-btn" title="Modifica pasto" style="background:none;border:none;color:var(--text-muted);cursor:pointer;font-size:1rem;">✎</button>
        <button class="delete-btn" title="Elimina pasto">✕</button>
      </div>
    `;
    // Listener via addEventListener: niente inline onclick con dati interpolati
    mealCard.querySelector('.edit-btn').addEventListener('click', () => editMeal(meal.id));
    mealCard.querySelector('.delete-btn').addEventListener('click', () => deleteMeal(meal.id));
    listContainer.appendChild(mealCard);
  });
}

// --- CIRCLE PROGRESS PER MACRONUTRIENTI ---
function renderMacroProgress(targets, consumed) {
  const container = document.getElementById('macroProgressContainer');
  if (!container) return;

  const macros = [
    { key: 'protein', label: 'Proteine', color: '#60a5fa', consumed: consumed.protein, target: targets.protein },
    { key: 'carbs', label: 'Carboidrati', color: '#facc15', consumed: consumed.carbs, target: targets.carbs },
    { key: 'fat', label: 'Grassi', color: '#f87171', consumed: consumed.fat, target: targets.fat },
    { key: 'fiber', label: 'Fibre', color: '#fb923c', consumed: consumed.fiber, target: targets.fiber },
    { key: 'saturatedFat', label: 'Grassi Sat.', color: '#c084fc', consumed: consumed.saturatedFat, target: targets.saturatedFat }
  ];

  container.innerHTML = '';

  macros.forEach(macro => {
    const pct = macro.target > 0 ? Math.min(Math.round((macro.consumed / macro.target) * 100), 100) : 0;
    const circle = document.createElement('div');
    circle.className = 'macro-circle';
    circle.style.display = 'flex';
    circle.style.flexDirection = 'column';
    circle.style.alignItems = 'center';
    circle.style.gap = '4px';

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '56');
    svg.setAttribute('height', '56');
    svg.setAttribute('viewBox', '0 0 56 56');

    const circumference = 2 * Math.PI * 26;
    const offset = circumference - (pct / 100) * circumference;

    const bgCircle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    bgCircle.setAttribute('cx', '28');
    bgCircle.setAttribute('cy', '28');
    bgCircle.setAttribute('r', '26');
    bgCircle.setAttribute('fill', 'none');
    bgCircle.setAttribute('stroke', '#334155');
    bgCircle.setAttribute('stroke-width', '6');

    const progressCircle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    progressCircle.setAttribute('cx', '28');
    progressCircle.setAttribute('cy', '28');
    progressCircle.setAttribute('r', '26');
    progressCircle.setAttribute('fill', 'none');
    progressCircle.setAttribute('stroke', macro.color);
    progressCircle.setAttribute('stroke-width', '6');
    progressCircle.setAttribute('stroke-linecap', 'round');
    progressCircle.setAttribute('transform', 'rotate(-90 28 28)');
    progressCircle.setAttribute('stroke-dasharray', circumference);
    progressCircle.setAttribute('stroke-dashoffset', offset);
    progressCircle.style.transition = 'stroke-dashoffset 0.5s ease';

    svg.appendChild(bgCircle);
    svg.appendChild(progressCircle);

    const label = document.createElement('span');
    label.style.fontSize = '0.7rem';
    label.style.color = 'var(--text-muted)';
    label.textContent = macro.label;

    const value = document.createElement('span');
    value.style.fontSize = '0.75rem';
    value.style.fontWeight = '600';
    value.style.color = macro.color;
    value.textContent = pct + '%';

    circle.appendChild(svg);
    circle.appendChild(label);
    circle.appendChild(value);
    container.appendChild(circle);
  });
}

// --- MIGRAZIONE PASTI VECCHI (fibre e grassi saturi) ---
async function migrateTodayMeals() {
  const meals = await getStoredMeals();
  let changed = false;
  for (const m of meals) {
    if (m.fiber === undefined) {
      m.fiber = 0;
      changed = true;
    }
    if (m.saturatedFat === undefined) {
      m.saturatedFat = 0;
      changed = true;
    }
  }
  if (changed) {
    await saveMeals(meals);
    syncToGoogleSheets("syncAll", { meals: meals });
  }
}

async function deleteMeal(id) {
  if (!isUserUnlocked(activeUser)) return;
  let meals = await getStoredMeals();
  meals = meals.filter(m => m.id !== id);
  await saveMeals(meals);
  await renderDashboard();
  syncToGoogleSheets("syncAll", { meals: meals });
}

// --- MODIFICA PASTO (Opzione 1: ritocco testo + ricalcolo Gemini) ---
let editingMealId = null;

function openEditMealModal(meal) {
  editingMealId = meal.id;
  document.getElementById('editMealModalTitle').innerText = `Modifica Pasto: ${meal.type || 'Pasto'}`;
  document.getElementById('editMealTextInput').value = meal.name || '';
  document.getElementById('editMealStatus').innerText = '';
  document.getElementById('editMealModal').style.display = 'flex';
}

async function editMeal(id) {
  if (!isUserUnlocked(activeUser)) return;
  const meals = await getStoredMeals();
  const meal = meals.find(m => m.id === id);
  if (!meal) return;
  openEditMealModal(meal);
}

async function confirmEditMeal() {
  if (!editingMealId) return;
  const newText = document.getElementById('editMealTextInput').value.trim();
  if (!newText) {
    document.getElementById('editMealStatus').innerText = "Inserisci una descrizione del pasto.";
    document.getElementById('editMealStatus').style.color = "var(--danger)";
    return;
  }

  const apiKey = getApiKey();
  if (!apiKey) {
    showMissingKeyWarning();
    return;
  }

  const statusEl = document.getElementById('editMealStatus');
  statusEl.innerText = "Ricalcolo nutrizionale in corso...";
  statusEl.style.color = "var(--accent)";

  try {
    const result = await analyzeMealWithGemini(newText);
    const meals = await getStoredMeals();
    const idx = meals.findIndex(m => m.id === editingMealId);
    if (idx === -1) return;

    meals[idx] = {
      ...meals[idx],
      type: result.mealType || meals[idx].type,
      name: result.mealDescription || newText,
      calories: Math.round(result.calories) || 0,
      protein: Math.round(result.protein) || 0,
      carbs: Math.round(result.carbs) || 0,
      fat: Math.round(result.fat) || 0,
      fiber: Math.round(result.fiber) || 0,
      saturatedFat: Math.round(result.saturatedFat) || 0,
      grams: result.grams != null ? Math.round(result.grams) : null
    };

    await saveMeals(meals);
    await renderDashboard();
    syncToGoogleSheets("syncAll", { meals: meals });

    statusEl.innerText = "Pasto modificato con successo!";
    statusEl.style.color = "var(--accent)";
    document.getElementById('editMealModal').style.display = 'none';
    editingMealId = null;
    setTimeout(() => { statusEl.innerText = ""; }, 3000);
  } catch (err) {
    if (err.message === "MISSING_API_KEY") {
      showMissingKeyWarning();
      return;
    }
    console.error(err);
    statusEl.innerText = "Errore: " + err.message;
    statusEl.style.color = "var(--danger)";
  }
}

function closeEditMealModal() {
  document.getElementById('editMealModal').style.display = 'none';
  editingMealId = null;
}

// --- MASCHERAMENTO DASHBOARD IN CASO DI BLOCCO ---
function maskDashboardForLock() {
  document.getElementById('totalCalories').innerText = "---";
  document.getElementById('totalProtein').innerText = "-";
  document.getElementById('totalCarbs').innerText = "-";
  document.getElementById('totalFat').innerText = "-";
  document.getElementById('targetTdee').innerText = "---";
  document.getElementById('userBmrVal').innerText = "---";
  const progressBar = document.getElementById('calorieProgressBar');
  if (progressBar) progressBar.style.width = "0%";
  document.getElementById('mealsList').innerHTML = '<div style="text-align:center; color: var(--text-muted); padding: 2rem;">🔒 Profilo bloccato. Autenticati per accedere ai dati.</div>';
}

// --- ELIMINAZIONE PROFILO ---
async function deleteProfile(targetUser) {
  if (!confirm(`Sei sicuro di voler eliminare definitivamente il profilo "${targetUser}" e tutti i suoi pasti? L'azione è irreversibile.`)) {
    return;
  }

  const profiles = getProfiles();
  delete profiles[targetUser];
  saveProfilesLocally(profiles);

  localStorage.removeItem(`calorie_tracker_meals_${targetUser.trim().toLowerCase()}`);
  localStorage.removeItem(`bio_cred_${targetUser.trim().toLowerCase()}`);
  sessionStorage.removeItem(`unlocked_${targetUser}`);
  sessionStorage.removeItem(`pass_${targetUser}`);

  const apiUrl = getSheetsApiUrl();
  if (apiUrl) {
    try {
      await fetch(apiUrl, {
        method: "POST",
        mode: "no-cors",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: "profiles", action: "deleteProfile", user: targetUser, token: getSheetsApiToken(), profiles: profiles })
      });
    } catch (err) {
      console.warn("Richiesta eliminazione profilo al cloud fallita:", err);
    }
  }

  const remainingUsers = Object.keys(profiles);
  if (remainingUsers.length > 0) {
    activeUser = remainingUsers[0];
    localStorage.setItem('cal_active_user', activeUser);
  }

  document.getElementById('userModal').style.display = 'none';
  populateUserSelect();
  renderProfilesGrid();
  maskDashboardForLock();
  document.getElementById('landingScreen').style.display = 'flex';
}

// --- RENDERING GRID LANDING SCREEN (STILE NETFLIX) ---
function renderProfilesGrid() {
  const profiles = getProfiles();
  const grid = document.getElementById('profilesGrid');
  if (!grid) return;

  grid.innerHTML = '';
  const userNames = Object.keys(profiles);

  userNames.forEach((name, idx) => {
    const card = document.createElement('div');
    card.className = 'profile-card';

    const bgGradient = AVATAR_COLORS[idx % AVATAR_COLORS.length];
    const firstLetter = name.charAt(0).toUpperCase();
    const isProtected = isUserProtected(name);

    card.innerHTML = `
      <div class="profile-avatar" style="background: ${bgGradient};">
        ${escapeHTML(firstLetter)}
        ${isProtected ? '<div class="profile-badge-lock">🔒</div>' : ''}
      </div>
      <span class="profile-name">${escapeHTML(name)}</span>
    `;

    card.addEventListener('click', () => {
      selectProfileFromLanding(name);
    });

    grid.appendChild(card);
  });
}

async function selectProfileFromLanding(targetUser) {
  activeUser = targetUser;
  localStorage.setItem('cal_active_user', activeUser);
  populateUserSelect();

  const unlocked = await requestUserSwitch(targetUser);
  if (unlocked) {
    await onAuthenticationSuccess();
  }
}

async function onAuthenticationSuccess() {
  document.getElementById('landingScreen').style.display = 'none';
  await tryRestoreApiKeyFromProfile(activeUser);
  await renderDashboard();
  syncFromGoogleSheets();
  consumePendingMeal();
}

// --- COMANDO RAPIDO ?meal=... (Siri / Comandi Rapidi iOS) ---
// Il testo messo in coda all'avvio viene inviato dopo lo sblocco del profilo
function consumePendingMeal() {
  if (!pendingMealText) return;
  const text = pendingMealText;
  pendingMealText = "";
  const input = document.getElementById('mealTextInput');
  if (input) input.value = text;
  handleMealSubmission(text);
}

// --- ESECUZIONE API GEMINI CON FALLBACK AUTOMATICO ---
async function callGeminiSingleModel(modelName, inputText, nextSnackLabel) {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error("MISSING_API_KEY");
  }

  const systemInstruction = `Sei un nutrizionista esperto. Analizza la descrizione del pasto fornita in italiano e restituisci ESCLUSIVAMENTE un JSON strutturato con le stime nutrizionali.
Se il pasto descritto è un generico snack/merenda/spuntino, imposta "mealType" con il valore "${nextSnackLabel}".
Se è Colazione, Pranzo o Cena, usa rispettivamente "Colazione", "Pranzo", "Cena".
Schema JSON richiesto:
{
  "mealType": "string",
  "mealDescription": "string",
  "calories": number,
  "protein": number,
  "carbs": number,
  "fat": number,
  "fiber": number,
  "saturatedFat": number,
  "grams": number
}`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;

  // Timeout 30s: senza AbortController una richiesta bloccata lascia la UI appesa
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 30000);

  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: inputText }] }],
        systemInstruction: { parts: [{ text: systemInstruction }] },
        generationConfig: { responseMimeType: "application/json" }
      })
    });
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error(`Timeout: il modello ${modelName} non ha risposto entro 30 secondi`);
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.error?.message || `HTTP ${response.status}`);
  }

  const data = await response.json();
  return JSON.parse(data.candidates?.[0]?.content?.parts?.[0]?.text);
}

async function analyzeMealWithGemini(inputText) {
  const nextSnackLabel = await getNextSnackName(currentDate);
  const primaryModel = localStorage.getItem('cal_primary_model') || "gemini-3.6-flash";
  const fallbackModel = localStorage.getItem('cal_fallback_model') || "gemini-3.1-flash-lite";

  try {
    return await callGeminiSingleModel(primaryModel, inputText, nextSnackLabel);
  } catch (primaryErr) {
    if (primaryErr.message === "MISSING_API_KEY") throw primaryErr;

    console.warn(`Modello primario (${primaryModel}) fallito:`, primaryErr);
    
    const statusEl = document.getElementById('inputStatus');
    if (statusEl) {
      statusEl.innerText = `Modello ${primaryModel} occupato. Passaggio a fallback (${fallbackModel})...`;
      statusEl.style.color = "#f59e0b";
    }

    try {
      return await callGeminiSingleModel(fallbackModel, inputText, nextSnackLabel);
    } catch (fallbackErr) {
      if (fallbackErr.message === "MISSING_API_KEY") throw fallbackErr;
      throw new Error(`Entrambi i modelli (${primaryModel} e ${fallbackModel}) non hanno risposto: ${fallbackErr.message}`);
    }
  }
}

function showMissingKeyWarning() {
  document.getElementById('missingKeyModal').style.display = 'flex';
}

// --- AGGIUNTA PASTO ---
let mealSubmitInFlight = false;

async function handleMealSubmission(text) {
  // Anti doppio invio (doppio tap/Enter): una sola analisi in volo alla volta
  if (mealSubmitInFlight) return;
  if (!isUserUnlocked(activeUser)) {
    alert("Devi prima sbloccare il profilo per aggiungere un pasto.");
    requestUserSwitch(activeUser);
    return;
  }
  if (!text || text.trim() === '') return;

  const apiKey = getApiKey();
  if (!apiKey) {
    showMissingKeyWarning();
    return;
  }

  const statusEl = document.getElementById('inputStatus');
  statusEl.innerText = `Analisi per ${activeUser}...`;
  statusEl.style.color = "var(--accent)";

  mealSubmitInFlight = true;
  try {
    const result = await analyzeMealWithGemini(text);

    const newMeal = {
      id: "meal_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8),
      date: currentDate,
      type: result.mealType || "Pasto",
      name: result.mealDescription || text,
      calories: Math.round(result.calories) || 0,
      protein: Math.round(result.protein) || 0,
      carbs: Math.round(result.carbs) || 0,
      fat: Math.round(result.fat) || 0,
      fiber: Math.round(result.fiber) || 0,
      saturatedFat: Math.round(result.saturatedFat) || 0,
      grams: result.grams != null ? Math.round(result.grams) : null
    };

    const meals = await getStoredMeals();
    meals.push(newMeal);
    await saveMeals(meals);
    await renderDashboard();
    syncToGoogleSheets("add", { meal: newMeal, meals: meals });

    statusEl.innerText = "Pasto aggiunto con successo!";
    statusEl.style.color = "var(--accent)";
    document.getElementById('mealTextInput').value = '';
    setTimeout(() => { statusEl.innerText = ""; }, 3000);
  } catch (err) {
    if (err.message === "MISSING_API_KEY") {
      statusEl.innerText = "";
      showMissingKeyWarning();
      return;
    }
    console.error(err);
    statusEl.innerText = "Errore: " + err.message;
    statusEl.style.color = "var(--danger)";
  } finally {
    mealSubmitInFlight = false;
  }
}

// --- GESTIONE SELETTORE, SBLOCCO E MODALI ---
function populateUserSelect() {
  const userSelect = document.getElementById('userSelect');
  const profiles = getProfiles();
  userSelect.innerHTML = '';

  Object.keys(profiles).forEach(user => {
    const opt = document.createElement('option');
    opt.value = user;
    const isProt = isUserProtected(user);
    const hasBio = !!localStorage.getItem(`bio_cred_${user.trim().toLowerCase()}`);
    opt.textContent = user + (isProt ? (hasBio ? " 🔒👆" : " 🔒") : "");
    if (user.toLowerCase() === activeUser.toLowerCase()) opt.selected = true;
    userSelect.appendChild(opt);
  });
}

function switchUser(targetUser) {
  activeUser = targetUser;
  localStorage.setItem('cal_active_user', activeUser);
  populateUserSelect();
}

async function requestUserSwitch(targetUser) {
  const profiles = getProfiles();
  const profile = profiles[targetUser];

  if (!profile) return false;

  if (!isUserProtected(targetUser) || sessionStorage.getItem(`unlocked_${targetUser}`) === "true") {
    switchUser(targetUser);
    return true;
  }

  maskDashboardForLock();

  pendingUserSwitch = targetUser;
  document.getElementById('unlockModalText').innerText = `Autenticati per accedere al profilo "${targetUser}".`;
  document.getElementById('unlockPasswordInput').value = "";
  document.getElementById('unlockError').innerText = "";

  // Un profilo "solo biometria" della v1.9.8 ha come password l'hash della stringa vuota:
  // equivale a nessuna password, quindi non mostrare il campo di sblocco
  const hasPass = !!profile.password && profile.password !== EMPTY_PASSWORD_HASH;
  const passGroup = document.getElementById('unlockPasswordGroup');
  if (hasPass) {
    passGroup.style.display = "flex";
  } else {
    passGroup.style.display = "none";
  }

  const hasBio = !!localStorage.getItem(`bio_cred_${targetUser.trim().toLowerCase()}`) || !!profile.bioCred;
  const tryBioBtn = document.getElementById('tryBioBtn');
  if (hasBio && await isBiometricSupported()) {
    tryBioBtn.style.display = "block";
  } else {
    tryBioBtn.style.display = "none";
  }

  // Profilo "solo biometria": nascondi il pulsante "Sblocca" a password,
  // altrimenti il profilo si aprirebbe con un solo click senza autenticazione
  const confirmBtn = document.getElementById('confirmUnlockBtn');
  confirmBtn.style.display = hasPass ? "" : "none";

  document.getElementById('unlockModal').style.display = "flex";
  return false;
}

function openProfileModal(isNew = false) {
  if (!isNew && !isUserUnlocked(activeUser)) {
    requestUserSwitch(activeUser);
    return;
  }

  const modal = document.getElementById('userModal');
  const profiles = getProfiles();
  const nameGroup = document.getElementById('userNameGroup');
  const modalTitle = document.getElementById('modalTitle');
  const bioStatusText = document.getElementById('bioStatusText');
  const deleteBtn = document.getElementById('deleteProfileBtn');

  if (isNew) {
    modalTitle.innerText = "Nuovo Profilo Utente";
    nameGroup.style.display = "flex";
    deleteBtn.style.display = "none";
    document.getElementById('profName').value = "";
    document.getElementById('profAge').value = "25";
    document.getElementById('profHeight').value = "175";
    document.getElementById('profWeight').value = "70";
    document.getElementById('profGender').value = "male";
    document.getElementById('profActivityLevel').value = "sedentary";
    document.getElementById('profPassword').value = "";
    document.getElementById('profPassword').placeholder = "Inserisci una password";
    bioStatusText.innerText = "";
  } else {
    modalTitle.innerText = `Modifica Profilo: ${activeUser}`;
    nameGroup.style.display = "none";
    deleteBtn.style.display = "block";
    const p = profiles[activeUser] || {};
    document.getElementById('profGender').value = p.gender || "male";
    document.getElementById('profAge').value = p.age || 20;
    document.getElementById('profHeight').value = p.heightCm || 173;
    document.getElementById('profWeight').value = p.weightKg || 71;
    document.getElementById('profActivityLevel').value = p.activityLevel || "sedentary";
    // Non mostrare mai l'hash salvato: in modifica il campo password resta vuoto
    document.getElementById('profPassword').value = "";
    document.getElementById('profPassword').placeholder = "Lascia vuoto per mantenere la password attuale";
    
    const hasBio = !!localStorage.getItem(`bio_cred_${activeUser.trim().toLowerCase()}`);
    bioStatusText.innerText = hasBio ? "Biometria registrata su questo dispositivo" : "Biometria non ancora configurata";
  }
  modal.style.display = "flex";
}

// --- INIZIALIZZAZIONE BLOCCANTE E CARICAMENTO DIFFERITO ---
document.addEventListener('DOMContentLoaded', async () => {
  checkAndRefreshDate();
  maskDashboardForLock();

  if (!getSheetsApiUrl()) {
    const statusEl = document.getElementById('syncStatus');
    if (statusEl) statusEl.innerText = "Cloud non configurato";
  }

  populateUserSelect();
  renderProfilesGrid();

  document.getElementById('landingScreen').style.display = 'flex';

  document.getElementById('landingAddUserBtn').addEventListener('click', () => {
    openProfileModal(true);
  });

  document.getElementById('deleteProfileBtn').addEventListener('click', () => {
    deleteProfile(activeUser);
  });

  document.getElementById('lockAppBtn').addEventListener('click', () => {
    sessionStorage.clear();
    legacyCryptoKeys = [];
    maskDashboardForLock();
    renderProfilesGrid();
    document.getElementById('landingScreen').style.display = 'flex';
  });

  const userSelect = document.getElementById('userSelect');
  userSelect.addEventListener('change', async (e) => {
    const targetUser = e.target.value;
    userSelect.value = activeUser;
    const unlocked = await requestUserSwitch(targetUser);
    if (unlocked) {
      await onAuthenticationSuccess();
    }
  });

  document.getElementById('cancelUnlockBtn').addEventListener('click', () => {
    document.getElementById('unlockModal').style.display = 'none';
    pendingUserSwitch = null;
    populateUserSelect();
  });

  // AVVIO DIRETTO DELLA BIOMETRIA SU CLICK DELL'UTENTE
  document.getElementById('tryBioBtn').addEventListener('click', async () => {
    if (!pendingUserSwitch) return;
    const errorEl = document.getElementById('unlockError');
    errorEl.innerText = "Avvio della biometria in corso...";
    errorEl.style.color = "#38bdf8";

    const bioOk = await verifyBiometric(pendingUserSwitch);
    if (bioOk) {
      const profiles = getProfiles();
      const profile = profiles[pendingUserSwitch];
      let cryptoPass = profile && profile.password ? String(profile.password).trim() : "";
      legacyCryptoKeys = [];

      // Normalizzazione: se la password è ancora in chiaro (legacy) la si converte
      // in hash SHA-256, conservando la vecchia chiave per migrare i dati cifrati.
      if (cryptoPass && !looksLikeHash(cryptoPass)) {
        legacyCryptoKeys = [cryptoPass];
        cryptoPass = await hashPassword(cryptoPass);
        if (profile) {
          profile.password = cryptoPass;
          saveProfilesLocally(profiles);
          saveProfilesToCloud(profiles);
        }
      }

      sessionStorage.setItem(`unlocked_${pendingUserSwitch}`, "true");
      sessionStorage.setItem(`pass_${pendingUserSwitch}`, cryptoPass);
      document.getElementById('unlockModal').style.display = 'none';
      switchUser(pendingUserSwitch);
      pendingUserSwitch = null;
      await onAuthenticationSuccess();
    } else {
      errorEl.innerText = "Riconoscimento biometrico annullato o fallito.";
      errorEl.style.color = "var(--danger)";
    }
  });

  document.getElementById('confirmUnlockBtn').addEventListener('click', async () => {
    if (!pendingUserSwitch) return;
    const profiles = getProfiles();
    const profile = profiles[pendingUserSwitch];
    const enteredPass = document.getElementById('unlockPasswordInput').value.trim();
    const stored = profile ? String(profile.password || '').trim() : '';
    // I profili "solo biometria" (password vuota o, v1.9.8, hash della stringa vuota)
    // non hanno una password reale: con EMPTY_PASSWORD_HASH, hashPassword('') combacia
    // con il valore memorizzato e lo sblocco a input vuoto dovrebbe restare impossibile.
    const hasRealPassword = !!stored && stored !== EMPTY_PASSWORD_HASH;

    if (profile && hasRealPassword) {
      const inputHash = await hashPassword(enteredPass);
      const doubleHash = await hashPassword(inputHash);

      // Compatibilità con le password salvate dalle versioni precedenti:
      // - in chiaro (pre v1.9.8)
      // - hash singolo SHA-256 (v1.9.8)
      // - hash doppio SHA-256 (bug v1.9.8: client e Apps Script have ricalcolato l'hash due volte)
      const isMatch = stored === inputHash || stored === enteredPass || stored === doubleHash;

      if (isMatch) {
        // Migrazione automatica verso la forma canonica (hash singolo)
        if (stored !== inputHash) {
          profile.password = inputHash;
          saveProfilesLocally(profiles);
          saveProfilesToCloud(profiles);
        }
        sessionStorage.setItem(`unlocked_${pendingUserSwitch}`, "true");
        sessionStorage.setItem(`pass_${pendingUserSwitch}`, inputHash);
        legacyCryptoKeys = [enteredPass]; // per decifrare i dati legacy cifrati con la password in chiaro
        document.getElementById('unlockModal').style.display = 'none';
        switchUser(pendingUserSwitch);
        pendingUserSwitch = null;
        await onAuthenticationSuccess();
      } else {
        document.getElementById('unlockError').innerText = "Password errata. Riprova.";
        document.getElementById('unlockError').style.color = "var(--danger)";
      }
    } else {
      // Profilo senza password: lo sblocco avviene SOLO tramite biometria.
      // Il pulsante "Sblocca" è nascosto in requestUserSwitch; qui è una rete di sicurezza.
      document.getElementById('unlockError').innerText = "Questo profilo si sblocca solo con la biometria.";
      document.getElementById('unlockError').style.color = "var(--danger)";
    }
  });

  document.getElementById('enrollBioBtn').addEventListener('click', async () => {
    const isNew = document.getElementById('userNameGroup').style.display !== "none";
    const targetName = isNew ? document.getElementById('profName').value.trim() : activeUser;

    if (!targetName) {
      alert("Inserisci prima un nome utente.");
      return;
    }

    const ok = await registerBiometric(targetName);
    const bioStatusText = document.getElementById('bioStatusText');
    if (ok) {
      bioStatusText.innerText = "Biometria registrata con successo su questo dispositivo!";
      bioStatusText.style.color = "var(--accent)";
      populateUserSelect();
      renderProfilesGrid();
    } else {
      bioStatusText.innerText = "Registrazione biometrica fallita o annullata.";
      bioStatusText.style.color = "var(--danger)";
    }
  });

  document.getElementById('editUserBtn').addEventListener('click', () => openProfileModal(false));
  document.getElementById('addUserBtn').addEventListener('click', () => openProfileModal(true));
  document.getElementById('cancelModalBtn').addEventListener('click', () => {
    document.getElementById('userModal').style.display = 'none';
  });

  // SALVATAGGIO PROFILO
  document.getElementById('saveProfileBtn').addEventListener('click', async () => {
    const profiles = getProfiles();
    const isNew = document.getElementById('userNameGroup').style.display !== "none";
    let targetName = activeUser;

    if (isNew) {
      const enteredName = document.getElementById('profName').value.trim();
      if (!enteredName) return alert("Inserisci un nome utente valido.");
      targetName = enteredName;
    }

    const enteredPass = document.getElementById('profPassword').value.trim();
    const hasBio = !!localStorage.getItem(`bio_cred_${targetName.trim().toLowerCase()}`);
    const rawExistingPw = profiles[targetName]?.password || "";
    let existingPw = rawExistingPw;

    // In modifica: password vuota = mantieni quella attuale.
    // In creazione: obbligatorio almeno un metodo di autenticazione.
    if (isNew && !enteredPass && !hasBio && !rawExistingPw) {
      alert("⚠️ Per salvare il profilo è OBBLIGATORIO impostare almeno un metodo di autenticazione:\n\n1. Inserisci una Password\nOPPUR\n2. Registra la Biometria con il pulsante dedicato.");
      return;
    }

    if (isNew) {
      activeUser = targetName;
      localStorage.setItem('cal_active_user', activeUser);
    }

    // Normalizzazione: la password canonica è l'hash SHA-256. Se la password esistente
    // è legacy (in chiaro, pre v1.9.8) la si converte e si tiene la vecchia chiave
    // come chiave legacy per migrare i dati già cifrati.
    if (existingPw && !looksLikeHash(existingPw)) {
      legacyCryptoKeys = [existingPw];
      existingPw = await hashPassword(existingPw);
    }

    // Password canonica: hash SHA-256 se inserita, altrimenti si mantiene l'attuale
    const passwordHash = enteredPass ? await hashPassword(enteredPass) : existingPw;

    // Se la chiave di crittografia cambia (nuova password o migrazione da legacy),
    // la vecchia chiave viene tenuta come chiave legacy: serve a decifrare e migrare i dati esistenti
    const oldSessionKey = sessionStorage.getItem(`pass_${targetName}`);
    if (oldSessionKey !== null && oldSessionKey !== passwordHash && !legacyCryptoKeys.includes(oldSessionKey)) {
      legacyCryptoKeys.push(oldSessionKey);
    }
    if (rawExistingPw && rawExistingPw !== passwordHash && !legacyCryptoKeys.includes(rawExistingPw)) {
      legacyCryptoKeys.push(rawExistingPw);
    }

    // Chiave di sessione aggiornata prima della lettura dei pasti:
    // getStoredMeals userà la chiave canonica e migrerà i dati legacy
    sessionStorage.setItem(`unlocked_${targetName}`, "true");
    sessionStorage.setItem(`pass_${targetName}`, passwordHash);

    // Per un nuovo profilo non si ereditano i pasti del profilo precedente
    const currentMeals = isNew ? [] : await getStoredMeals();
    const cryptoKeyForApiKey = passwordHash || `bio_protected_${targetName.trim().toLowerCase()}`;

    const localApiKey = getApiKey();
    let encryptedKey = profiles[targetName]?.apiKeyEncrypted || "";
    if (localApiKey) {
      try {
        encryptedKey = await encryptData(localApiKey, cryptoKeyForApiKey, targetName);
      } catch (err) {
        console.error("Crittografia chiave API fallita:", err);
      }
    }

    // Validazione numerica con clamp: evita valori assurdi (0, negativi, testi)
    const clampNum = (val, min, max, fallback) => {
      const n = Number(val);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
    };

    profiles[targetName] = {
      gender: document.getElementById('profGender').value,
      age: clampNum(document.getElementById('profAge').value, 10, 120, 20),
      heightCm: clampNum(document.getElementById('profHeight').value, 100, 250, 170),
      weightKg: clampNum(document.getElementById('profWeight').value, 30, 400, 70),
      activityLevel: document.getElementById('profActivityLevel').value,
      password: passwordHash,
      bioCred: localStorage.getItem(`bio_cred_${targetName.trim().toLowerCase()}`) || profiles[targetName]?.bioCred || "",
      apiKeyEncrypted: encryptedKey
    };

    saveProfilesLocally(profiles);
    await saveProfilesToCloud(profiles);

    if (currentMeals && Array.isArray(currentMeals) && currentMeals.length > 0) {
      await saveMeals(currentMeals);
      await syncToGoogleSheets("syncAll", { meals: currentMeals });
    }

    populateUserSelect();
    renderProfilesGrid();
    document.getElementById('userModal').style.display = 'none';

    await onAuthenticationSuccess();
  });

  // GESTIONE MODAL AI & CHIAVE API
  document.getElementById('openAiModalBtn').addEventListener('click', () => {
    document.getElementById('apiKeyInput').value = getApiKey();
    document.getElementById('primaryModelSelect').value = localStorage.getItem('cal_primary_model') || "gemini-3.6-flash";
    document.getElementById('fallbackModelSelect').value = localStorage.getItem('cal_fallback_model') || "gemini-3.1-flash-lite";
    document.getElementById('sheetsApiUrlInput').value = getSheetsApiUrl();
    document.getElementById('sheetsApiTokenInput').value = getSheetsApiToken();
    document.getElementById('aiModal').style.display = "flex";
  });

  document.getElementById('closeAiModalBtn').addEventListener('click', async () => {
    // Endpoint cloud configurabile: l'URL di produzione non vive nel repository
    const apiUrl = document.getElementById('sheetsApiUrlInput').value.trim();
    if (apiUrl) {
      localStorage.setItem('cal_sheets_api_url', apiUrl);
    } else {
      localStorage.removeItem('cal_sheets_api_url');
    }
    const apiToken = document.getElementById('sheetsApiTokenInput').value.trim();
    if (apiToken) {
      localStorage.setItem('cal_sheets_api_token', apiToken);
    } else {
      localStorage.removeItem('cal_sheets_api_token');
    }

    const keyVal = document.getElementById('apiKeyInput').value.trim();
    if (keyVal) {
      localStorage.setItem('cal_gemini_api_key', keyVal);

      try {
        const profiles = getProfiles();
        if (profiles[activeUser]) {
          const pass = getUserSessionPassword(activeUser);
          profiles[activeUser].apiKeyEncrypted = await encryptData(keyVal, pass, activeUser);
          saveProfilesLocally(profiles);
          await saveProfilesToCloud(profiles);
        }
      } catch (err) {
        console.error("Crittografia chiave API fallita:", err);
      }
    } else {
      localStorage.removeItem('cal_gemini_api_key');
    }

    const primary = document.getElementById('primaryModelSelect').value;
    const fallback = document.getElementById('fallbackModelSelect').value;
    localStorage.setItem('cal_primary_model', primary);
    localStorage.setItem('cal_fallback_model', fallback);

    const syncStatus = document.getElementById('syncStatus');
    if (syncStatus) syncStatus.innerText = apiUrl ? "Cloud attivo" : "Cloud non configurato";

    document.getElementById('aiModal').style.display = "none";
  });

  document.getElementById('openAiConfigFromWarningBtn').addEventListener('click', () => {
    document.getElementById('missingKeyModal').style.display = 'none';
    document.getElementById('openAiModalBtn').click();
  });

  const datePicker = document.getElementById('datePicker');
  if (datePicker) {
    datePicker.value = currentDate;
    datePicker.addEventListener('change', (e) => {
      currentDate = e.target.value;
      if (isUserUnlocked(activeUser)) {
        renderDashboard();
      }
    });
  }

  document.getElementById('submitTextBtn').addEventListener('click', () => {
    const text = document.getElementById('mealTextInput').value;
    handleMealSubmission(text);
  });

  document.getElementById('mealTextInput').addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      const text = document.getElementById('mealTextInput').value;
      handleMealSubmission(text);
    }
  });

  const voiceBtn = document.getElementById('voiceBtn');
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  if (SpeechRecognition) {
    const recognition = new SpeechRecognition();
    recognition.lang = 'it-IT';
    recognition.continuous = false;
    recognition.interimResults = false;

    const startRecording = () => {
      if (!isUserUnlocked(activeUser)) {
        alert("Devi prima sbloccare il profilo!");
        requestUserSwitch(activeUser);
        return;
      }
      if (!getApiKey()) {
        showMissingKeyWarning();
        return;
      }
      try {
        recognition.start();
        voiceBtn.classList.add('recording');
        document.getElementById('inputStatus').innerText = "In ascolto... Parla ora.";
        document.getElementById('inputStatus').style.color = "var(--accent)";
      } catch (err) {
        console.warn("Avvio vocale:", err);
      }
    };

    voiceBtn.addEventListener('click', startRecording);

    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      document.getElementById('mealTextInput').value = transcript;
      handleMealSubmission(transcript);
    };

    recognition.onspeechend = () => {
      recognition.stop();
      voiceBtn.classList.remove('recording');
    };

    recognition.onerror = (event) => {
      voiceBtn.classList.remove('recording');
      document.getElementById('inputStatus').innerText = "Errore microfono: " + event.error;
      document.getElementById('inputStatus').style.color = "var(--danger)";
    };
  } else {
    voiceBtn.style.display = 'none';
  }

  // EVENT LISTENER MODAL MODIFICA PASTO
  document.getElementById('confirmEditMealBtn').addEventListener('click', confirmEditMeal);
  document.getElementById('cancelEditMealBtn').addEventListener('click', closeEditMealModal);

  await syncProfilesFromCloud();
  await migrateTodayMeals();
});

// --- REGISTRAZIONE SERVICE WORKER ---
// Registrata qui e non in index.html: la CSP con script-src 'self' blocca gli script inline
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then((registration) => {
      registration.update();

      registration.addEventListener('updatefound', () => {
        const newWorker = registration.installing;
        if (newWorker) {
          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              console.log('Nuova versione SW rilevata. Attivazione...');
              newWorker.postMessage({ type: 'SKIP_WAITING' });
            }
          });
        }
      });
    }).catch(console.error);

    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!refreshing) {
        refreshing = true;
        window.location.reload();
      }
    });
  });
}