// --- INIZIALIZZAZIONE AUTOMATICA SCHEDE E INTESTAZIONI ---
function initDatabaseSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  // 1. Foglio 'Pasti'
  var mealsSheet = ss.getSheetByName("Pasti");
  if (!mealsSheet) {
    var defaultSheet = ss.getSheets()[0];
    if (defaultSheet && defaultSheet.getName() !== "Profili") {
      defaultSheet.setName("Pasti");
      mealsSheet = defaultSheet;
    } else {
      mealsSheet = ss.insertSheet("Pasti");
    }
  }

  // Header corretto per v1.9.8 (12 colonne)
  var header = [
    "Utente", "ID", "Data", "Tipo", "Descrizione",
    "Calorie", "Proteine", "Carboidrati", "Grassi",
    "Fibre", "Grassi Saturi", "BlobCifrato"
  ];

  if (mealsSheet.getLastRow() === 0) {
    mealsSheet.appendRow(header);
  } else {
    // Aggiorna l'header se il foglio è vecchio (meno di 12 colonne)
    var currentHeader = mealsSheet
      .getRange(1, 1, 1, mealsSheet.getLastColumn())
      .getValues()[0];
    if (currentHeader.length < 12) {
      mealsSheet
        .insertColumnsAfter(currentHeader.length, 12 - currentHeader.length);
      mealsSheet.getRange(1, 1, 1, 12).setValues([header]);
    }
  }

  // 2. Foglio 'Profili'
  var profilesSheet = ss.getSheetByName("Profili");
  if (!profilesSheet) {
    profilesSheet = ss.insertSheet("Profili");
  }
  if (profilesSheet.getLastRow() === 0) {
    // Nessuna riga seed: il foglio parte vuoto, i profili si creano dall'app
    profilesSheet.appendRow(getProfilesHeader());
  }

  return { mealsSheet: mealsSheet, profilesSheet: profilesSheet };
}

function getOrInitSheet(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    initDatabaseSheets();
    sheet = ss.getSheetByName(name);
  }
  return sheet;
}

// --- Helper per l'header del foglio Profili (9 colonne dalla v1.9.9) ---
function getProfilesHeader() {
  return ["Nome", "Genere", "Eta", "Altezza", "Peso", "LivelloAttivita", "Password", "BioCred", "ApiKeyCifrata"];
}

// --- Migrazione dell'header del foglio Profili se vecchio (8 colonne) ---
function ensureProfilesHeader(pSheet) {
  if (pSheet.getLastRow() === 0) return;
  var currentHeader = pSheet.getRange(1, 1, 1, pSheet.getLastColumn()).getValues()[0];
  if (currentHeader.length < 9) {
    var header = getProfilesHeader();
    pSheet.insertColumnsAfter(currentHeader.length, 9 - currentHeader.length);
    pSheet.getRange(1, 1, 1, 9).setValues([header]);
  }
}

// --- AUTENTICAZIONE ENDPOINT (token via Script Properties) ---
// Il token si imposta nell'editor Apps Script: Project Settings → Script Properties → chiave SYNC_TOKEN.
// Non va scritto in questo file (il repo è pubblico). Se non è configurato,
// l'endpoint resta retrocompatibile (nessun blocco) per non rompere i deployment esistenti.
function getSyncToken() {
  try {
    return String(PropertiesService.getScriptProperties().getProperty("SYNC_TOKEN") || "").trim();
  } catch (e) {
    return "";
  }
}

function isAuthorized(receivedToken) {
  var expected = getSyncToken();
  if (!expected) return true; // retrocompatibilità: token non configurato
  return String(receivedToken || "") === expected;
}

function errorResponse(message) {
  return ContentService.createTextOutput(
    JSON.stringify({ status: "error", message: message })
  ).setMimeType(ContentService.MimeType.JSON);
}

// --- GESTIONE LETTURA (GET) ---
function doGet(e) {
  initDatabaseSheets();

  if (!isAuthorized(e && e.parameter && e.parameter.token)) {
    return errorResponse("Unauthorized: token non valido");
  }

  var target = (e && e.parameter && e.parameter.type) ? e.parameter.type : "meals";
  var targetUser = (e && e.parameter && e.parameter.user) ? e.parameter.user.trim().toLowerCase() : "";

  // La lettura dei pasti richiede sempre l'utente: niente dump completo del foglio
  if (target !== "profiles" && !targetUser) {
    return errorResponse("Parametro 'user' obbligatorio per la lettura dei pasti");
  }

  // 1. Lettura Profili
  if (target === "profiles") {
    var pSheet = getOrInitSheet("Profili");
    ensureProfilesHeader(pSheet);
    var pData = pSheet.getDataRange().getDisplayValues();
    var profiles = {};
    for (var i = 1; i < pData.length; i++) {
      var name = String(pData[i][0]).trim();
      if (name) {
        profiles[name] = {
          gender: String(pData[i][1]).trim() || "male",
          age: Number(pData[i][2]) || 20,
          heightCm: Number(pData[i][3]) || 170,
          weightKg: Number(pData[i][4]) || 70,
          activityLevel: String(pData[i][5]).trim() || "sedentary",
          password: String(pData[i][6] || "").trim(),
          bioCred: String(pData[i][7] || "").trim(),
          apiKeyEncrypted: String(pData[i][8] || "").trim(),
        };
      }
    }
    return ContentService.createTextOutput(JSON.stringify({ status: "success", data: profiles }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  // 2. Lettura Pasti
  var mSheet = getOrInitSheet("Pasti");
  var mData = mSheet.getDataRange().getDisplayValues();
  var meals = [];

  for (var j = 1; j < mData.length; j++) {
    var rowUser = String(mData[j][0]).trim().toLowerCase();
    if (rowUser === targetUser) {
      // Blob cifrato solo alla nuova posizione (colonna 11). La vecchia colonna 9 ora
      // contiene le Fibre: leggerla come blob causerebbe falsi positivi e perdita dati.
      var blobValue = mData[j][11];
      if (blobValue) {
        meals.push({
          user: String(mData[j][0]).trim(),
          encryptedBlob: String(blobValue).trim(),
        });
      } else if (mData[j][1]) {
        meals.push({
          user: String(mData[j][0]).trim(),
          id: String(mData[j][1]).trim(),
          date: String(mData[j][2]).trim(),
          type: String(mData[j][3]).trim(),
          name: String(mData[j][4]).trim(),
          calories: Number(mData[j][5]) || 0,
          protein: Number(mData[j][6]) || 0,
          carbs: Number(mData[j][7]) || 0,
          fat: Number(mData[j][8]) || 0,
          fiber: Number(mData[j][9]) || 0,
          saturatedFat: Number(mData[j][10]) || 0,
        });
      }
    }
  }

  return ContentService.createTextOutput(JSON.stringify({ status: "success", data: meals }))
    .setMimeType(ContentService.MimeType.JSON);
}

// --- GESTIONE SCRITTURA ED ELIMINAZIONE (POST) ---
function doPost(e) {
  initDatabaseSheets();

  try {
    var contents = JSON.parse(e.postData.contents);

    if (!isAuthorized(contents.token)) {
      return errorResponse("Unauthorized: token non valido");
    }

    var target = contents.target || "meals";
    var action = contents.action;
    var user = (contents.user || "").trim();

    // 1. Salvataggio ed Eliminazione Profili
    if (target === "profiles") {
      var pSheet = getOrInitSheet("Profili");

      if (action === "deleteProfile" && user) {
        var pData = pSheet.getDataRange().getDisplayValues();
        var newPData = [];
        if (pData.length > 0) newPData.push(pData[0]);
        for (var i = 1; i < pData.length; i++) {
          if (String(pData[i][0]).trim().toLowerCase() !== user.toLowerCase()) {
            newPData.push(pData[i]);
          }
        }
        // Le righe vecchie potrebbero avere 8 colonne: completale a 9 per il setValues
        newPData = newPData.map(function (row) {
          while (row.length < 9) row.push("");
          return row;
        });
        pSheet.clearContents();
        if (newPData.length > 0) {
          pSheet.getRange(1, 1, newPData.length, 9).setValues(newPData);
        }

        var mSheet = getOrInitSheet("Pasti");
        var mData = mSheet.getDataRange().getDisplayValues();
        var newMData = [];
        if (mData.length > 0) newMData.push(mData[0]);
        for (var j = 1; j < mData.length; j++) {
          if (String(mData[j][0]).trim().toLowerCase() !== user.toLowerCase()) {
            newMData.push(mData[j]);
          }
        }
        mSheet.clearContents();
        if (newMData.length > 0) {
          mSheet.getRange(1, 1, newMData.length, 12).setValues(newMData);
        }

        return ContentService.createTextOutput(JSON.stringify({ status: "success" }))
          .setMimeType(ContentService.MimeType.JSON);
      }

      var profilesObj = contents.profiles || {};
      var rows = [
        getProfilesHeader(),
      ];

      Object.keys(profilesObj).forEach(function (uName) {
        var p = profilesObj[uName];
        // Il client invia già l'hash SHA-256 della password: qui va salvato COSI' COM'è,
        // senza ricalcolare l'hash (il doppio hash rendeva la password.unlock impossibile).
        rows.push([
          uName,
          p.gender,
          p.age,
          p.heightCm,
          p.weightKg,
          p.activityLevel,
          p.password || "",
          p.bioCred || "",
          p.apiKeyEncrypted || "",
        ]);
      });

      pSheet.clearContents();
      pSheet.getRange(1, 1, rows.length, 9).setValues(rows);

      return ContentService.createTextOutput(JSON.stringify({ status: "success" }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    // 2. Gestione Pasti
    if (!user) throw new Error("Utente non specificato");
    var mSheet = getOrInitSheet("Pasti");

    if (action === "syncAll") {
      var data = mSheet.getDataRange().getDisplayValues();
      var rowsToKeep = [];
      if (data.length > 0) rowsToKeep.push(data[0]);

      for (var k = 1; k < data.length; k++) {
        if (String(data[k][0]).trim().toLowerCase() !== user.toLowerCase()) {
          rowsToKeep.push(data[k]);
        }
      }

      // Protezione anti-sovrascrittura: un blob vuoto non deve cancellare i dati cloud.
      if (contents.encryptedBlob && String(contents.encryptedBlob).trim() !== "") {
        rowsToKeep.push([
          user,
          "blob",
          "",
          "",
          "",
          0,
          0,
          0,
          0,
          0,
          0,
          contents.encryptedBlob,
        ]);
      } else {
        var userMeals = contents.meals || [];
        userMeals.forEach(function (m) {
          rowsToKeep.push([
            user,
            m.id,
            m.date,
            m.type,
            m.name,
            m.calories,
            m.protein,
            m.carbs,
            m.fat,
            m.fiber || 0,
            m.saturatedFat || 0,
            "",
          ]);
        });
      }

      mSheet.clearContents();
      if (rowsToKeep.length > 0) {
        mSheet.getRange(1, 1, rowsToKeep.length, 12).setValues(rowsToKeep);
      }

      return ContentService.createTextOutput(JSON.stringify({ status: "success" }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    if (action === "add") {
      // Protezione anti-sovrascrittura: un blob vuoto non deve cancellare i dati cloud.
      if (contents.encryptedBlob && String(contents.encryptedBlob).trim() !== "") {
        var allData = mSheet.getDataRange().getDisplayValues();
        var updatedRows = [];
        if (allData.length > 0) updatedRows.push(allData[0]);

        for (var x = 1; x < allData.length; x++) {
          if (String(allData[x][0]).trim().toLowerCase() !== user.toLowerCase()) {
            updatedRows.push(allData[x]);
          }
        }
        updatedRows.push([
          user,
          "blob",
          "",
          "",
          "",
          0,
          0,
          0,
          0,
          0,
          0,
          contents.encryptedBlob,
        ]);

        mSheet.clearContents();
        mSheet.getRange(1, 1, updatedRows.length, 12).setValues(updatedRows);
      } else {
        var m = contents.meal;
        mSheet.appendRow([
          user,
          m.id,
          m.date,
          m.type,
          m.name,
          m.calories,
          m.protein,
          m.carbs,
          m.fat,
          m.fiber || 0,
          m.saturatedFat || 0,
          "",
        ]);
      }
      return ContentService.createTextOutput(JSON.stringify({ status: "success" }))
        .setMimeType(ContentService.MimeType.JSON);
    }
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ status: "error", message: err.toString() })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}
