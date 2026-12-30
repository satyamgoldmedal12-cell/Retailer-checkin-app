/**
 * Google Apps Script Backend for Retailer Check-In / Check-Out Tracker
 * With User Registration, Login (Email or Mobile), Sessions, and Per-User Check-Ins
 *
 * Sheet Tabs (auto-created):
 *  - Visits   : All retailer check-ins/outs linked to the logged-in user
 *  - Users    : Registered users (salted SHA-256 password hashes)
 *  - Sessions : Active login session tokens
 *
 * Setup:
 * 1. Open your Google Sheet -> Extensions -> Apps Script.
 * 2. Delete default code and paste this entire file.
 * 3. Click Save (Ctrl+S).
 * 4. Click Deploy -> New deployment (or Manage deployments -> Edit -> New version).
 * 5. Select type: Web app | Execute as: "Me" | Who has access: "Anyone".
 * 6. Copy the Web App URL (ends with /exec) and paste it in the website Settings.
 */

const VISITS_SHEET_NAME = "Visits";
const USERS_SHEET_NAME = "Users";
const SESSIONS_SHEET_NAME = "Sessions";
const RETAILERS_SHEET_NAME = "Retailers";
const ADMIN_USERNAME = "satyam333";

function isAdminUser(user) {
  return Boolean(user && String(user.userName || "").trim().toLowerCase() === ADMIN_USERNAME);
}

const VISITS_HEADERS = [
  "ID",
  "Date",
  "Retailer Name",
  "Phone Number",
  "Status",
  "Check-In Time",
  "Check-In ISO",
  "Check-In Lat",
  "Check-In Lng",
  "Check-In Accuracy (m)",
  "Check-In Map Link",
  "Check-Out Time",
  "Check-Out ISO",
  "Check-Out Lat",
  "Check-Out Lng",
  "Check-Out Map Link",
  "Duration (min)",
  "User ID",
  "User Name",
  "User Email",
  "User Mobile",
  "Area Name",
  "City Name",
  "Pincode",
  "Full Address",
];

const USERS_HEADERS = [
  "User ID",
  "User Name",
  "Email",
  "Mobile Number",
  "Password Hash",
  "Created At",
];

const SESSIONS_HEADERS = [
  "Token",
  "User ID",
  "Created At",
];

const RETAILERS_HEADERS = [
  "Retailer ID",
  "Retailer Name",
  "Phone Number",
  "Area Name",
  "City Name",
  "Pincode",
  "Added By",
  "Last Visit At",
  "Full Address",
];

// -------------------- Sheet Helpers --------------------

/**
 * Run this function once in the Apps Script editor (click "Run")
 * to create/upgrade the Visits, Users, Sessions, and Retailers sheets safely.
 */
function setupSheets() {
  getVisitsSheet();
  getUsersSheet();
  getSessionsSheet();
  getRetailersSheet();
  Logger.log("Sheets ready: Visits, Users, Sessions, Retailers");
}

function getOrCreateSheet(name, headers) {
  // If someone accidentally clicks "Run" on getOrCreateSheet directly with no args,
  // run setupSheets() instead of throwing an empty appendRow() error.
  if (!name || !Array.isArray(headers) || headers.length === 0) {
    setupSheets();
    return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(VISITS_SHEET_NAME);
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
  } else if (sheet.getLastColumn() < headers.length) {
    // Auto-upgrade existing sheets by appending missing header columns at the end
    const existingCols = sheet.getLastColumn();
    const missingHeaders = headers.slice(existingCols);
    sheet.getRange(1, existingCols + 1, 1, missingHeaders.length).setValues([missingHeaders]);
    sheet.getRange(1, existingCols + 1, 1, missingHeaders.length).setFontWeight("bold");
  }
  return sheet;
}

function getVisitsSheet() {
  return getOrCreateSheet(VISITS_SHEET_NAME, VISITS_HEADERS);
}

function getUsersSheet() {
  return getOrCreateSheet(USERS_SHEET_NAME, USERS_HEADERS);
}

function getSessionsSheet() {
  return getOrCreateSheet(SESSIONS_SHEET_NAME, SESSIONS_HEADERS);
}

function getRetailersSheet() {
  return getOrCreateSheet(RETAILERS_SHEET_NAME, RETAILERS_HEADERS);
}

function makeRetailerKey(name, phone) {
  return String(name || "").trim().toLowerCase() + "|" + normalizeMobile(phone);
}

/**
 * Reverse-geocodes GPS coordinates directly on the Google Apps Script backend
 * using Google's built-in Maps service (no API key needed).
 */
function reverseGeocodeBackend(lat, lng) {
  if (lat === "" || lng === "" || lat === null || lat === undefined || lng === null || lng === undefined) {
    return null;
  }
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (isNaN(numLat) || isNaN(numLng)) {
    return null;
  }

  try {
    const response = Maps.newGeocoder().reverseGeocode(numLat, numLng);
    if (!response || response.status !== "OK" || !response.results || response.results.length === 0) {
      return null;
    }

    const first = response.results[0];
    const comps = first.address_components || [];

    const getComp = (types) => {
      for (let t = 0; t < types.length; t++) {
        for (let i = 0; i < comps.length; i++) {
          const cTypes = comps[i].types || [];
          if (cTypes.indexOf(types[t]) !== -1) {
            return String(comps[i].long_name || "").trim();
          }
        }
      }
      return "";
    };

    const areaName = getComp([
      "sublocality_level_1",
      "sublocality",
      "sublocality_level_2",
      "neighborhood",
      "route",
      "premise",
    ]);
    const cityName = getComp([
      "locality",
      "administrative_area_level_3",
      "administrative_area_level_2",
    ]);
    const pincode = getComp(["postal_code"]);
    const fullAddress = String(first.formatted_address || "").trim();

    return {
      areaName: areaName,
      cityName: cityName,
      pincode: pincode,
      fullAddress: fullAddress,
    };
  } catch (err) {
    Logger.log("Backend reverse geocode error: " + err.message);
    return null;
  }
}

function upsertRetailer(data, userName) {
  const name = String(data.retailerName || "").trim();
  const phoneRaw = String(data.phoneNumber || "").replace(/^'/, "").replace(/[^\d+]/g, "").trim();
  if (!name || !phoneRaw) return;

  const area = String(data.areaName || "").trim();
  const city = String(data.cityName || "").trim();
  const pincode = String(data.pincode || "").replace(/^'/, "").trim();
  const fullAddress = String(data.fullAddress || "").trim();
  const lastVisitAt = String(data.checkInIso || new Date().toISOString());
  const targetKey = makeRetailerKey(name, phoneRaw);

  const sheet = getRetailersSheet();
  const lastRow = sheet.getLastRow();

  if (lastRow > 1) {
    const rows = sheet.getRange(2, 1, lastRow - 1, RETAILERS_HEADERS.length).getValues();
    for (let i = 0; i < rows.length; i++) {
      if (makeRetailerKey(rows[i][1], rows[i][2]) === targetKey) {
        const rowNum = i + 2;
        const updatedArea = area || String(rows[i][3] || "");
        const updatedCity = city || String(rows[i][4] || "");
        const updatedPincode = pincode || String(rows[i][5] || "").replace(/^'/, "");
        const updatedFullAddress = fullAddress || String(rows[i][8] || "");
        sheet.getRange(rowNum, 4, 1, 3).setValues([[
          updatedArea,
          updatedCity,
          updatedPincode ? "'" + updatedPincode : "",
        ]]);
        sheet.getRange(rowNum, 8, 1, 2).setValues([[lastVisitAt, updatedFullAddress]]);
        return;
      }
    }
  }

  const retailerId = "RET-" + Date.now() + "-" + Utilities.getUuid().slice(0, 5).toUpperCase();
  sheet.appendRow([
    retailerId,
    name,
    "'" + phoneRaw,
    area,
    city,
    pincode ? "'" + pincode : "",
    String(userName || ""),
    lastVisitAt,
    fullAddress,
  ]);
}

function getSavedRetailers(visitsValues) {
  const map = new Map();

  // 1. Read explicitly saved / admin-added rows from Retailers tab
  const retSheet = getRetailersSheet();
  const retLastRow = retSheet.getLastRow();
  if (retLastRow > 1) {
    const retRows = retSheet.getRange(2, 1, retLastRow - 1, RETAILERS_HEADERS.length).getValues();
    for (let i = 0; i < retRows.length; i++) {
      const name = String(retRows[i][1] || "").trim();
      const phone = String(retRows[i][2] || "").replace(/^'/, "").trim();
      if (!name) continue;
      const key = makeRetailerKey(name, phone);
      map.set(key, {
        retailerId: String(retRows[i][0] || ""),
        retailerName: name,
        phoneNumber: phone,
        areaName: String(retRows[i][3] || "").trim(),
        cityName: String(retRows[i][4] || "").trim(),
        pincode: String(retRows[i][5] || "").replace(/^'/, "").trim(),
        fullAddress: String(retRows[i][8] || "").trim(),
      });
    }
  }

  // 2. Also include any existing retailers found in past Visits rows
  if (Array.isArray(visitsValues)) {
    for (let i = visitsValues.length - 1; i >= 0; i--) {
      const row = visitsValues[i];
      const name = String(row[2] || "").trim();
      const phone = String(row[3] || "").replace(/^'/, "").trim();
      if (!name) continue;
      const key = makeRetailerKey(name, phone);
      if (!map.has(key)) {
        map.set(key, {
          retailerId: "",
          retailerName: name,
          phoneNumber: phone,
          areaName: String(row[21] || "").trim(),
          cityName: String(row[22] || "").trim(),
          pincode: String(row[23] || "").replace(/^'/, "").trim(),
          fullAddress: String(row[24] || "").trim(),
        });
      }
    }
  }

  return Array.from(map.values()).sort((a, b) =>
    a.retailerName.toLowerCase().localeCompare(b.retailerName.toLowerCase())
  );
}

function safeSheetText(value) {
  const s = String(value || "").trim();
  if (!s) return "";
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// -------------------- Auth & Crypto Helpers --------------------

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function normalizeMobile(raw) {
  // Strip apostrophe prefix added when storing in Sheets, spaces, dashes, etc.
  const digits = String(raw || "").replace(/^'/, "").replace(/\D/g, "");
  // Keep last 10 digits for matching Indian mobile numbers with/without +91 or 0
  if (digits.length > 10) {
    return digits.slice(-10);
  }
  return digits;
}

function sha256Hex(input) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, input, Utilities.Charset.UTF_8);
  return bytes
    .map((b) => {
      const val = b < 0 ? b + 256 : b;
      return val.toString(16).padStart(2, "0");
    })
    .join("");
}

function createPasswordHash(password) {
  const salt = Utilities.getUuid().replace(/-/g, "");
  const hash = sha256Hex(salt + ":" + String(password));
  return salt + ":" + hash;
}

function verifyPassword(password, storedHash) {
  const parts = String(storedHash || "").split(":");
  if (parts.length !== 2) return false;
  const salt = parts[0];
  const expected = parts[1];
  const actual = sha256Hex(salt + ":" + String(password));
  // Constant-time-style comparison
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) {
    diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

function findUserRowById(userId) {
  const sheet = getUsersSheet();
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return null;

  const values = sheet.getRange(2, 1, lastRow - 1, USERS_HEADERS.length).getValues();
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][0]) === String(userId)) {
      return {
        rowNum: i + 2,
        user: {
          userId: String(values[i][0]),
          userName: String(values[i][1] || ""),
          email: normalizeEmail(values[i][2]),
          mobileNumber: String(values[i][3] || "").replace(/^'/, ""),
        },
        passwordHash: String(values[i][4] || ""),
      };
    }
  }
  return null;
}

function findUserByIdentifier(identifier) {
  const sheet = getUsersSheet();
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return null;

  const idEmail = normalizeEmail(identifier);
  const idMobile = normalizeMobile(identifier);
  const isEmail = idEmail.includes("@");

  const values = sheet.getRange(2, 1, lastRow - 1, USERS_HEADERS.length).getValues();
  for (let i = 0; i < values.length; i++) {
    const rowEmail = normalizeEmail(values[i][2]);
    const rowMobile = normalizeMobile(values[i][3]);
    const match = isEmail
      ? rowEmail === idEmail
      : (idMobile.length >= 10 && rowMobile === idMobile);

    if (match) {
      return {
        rowNum: i + 2,
        user: {
          userId: String(values[i][0]),
          userName: String(values[i][1] || ""),
          email: rowEmail,
          mobileNumber: String(values[i][3] || "").replace(/^'/, ""),
        },
        passwordHash: String(values[i][4] || ""),
      };
    }
  }
  return null;
}

function createSession(userId) {
  const token = Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, "");
  const sheet = getSessionsSheet();
  sheet.appendRow([token, userId, new Date().toISOString()]);
  return token;
}

function getSessionUser(token) {
  const cleanToken = String(token || "").trim();
  if (!cleanToken) return null;

  const sheet = getSessionsSheet();
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return null;

  const values = sheet.getRange(2, 1, lastRow - 1, 2).getValues();
  for (let i = values.length - 1; i >= 0; i--) {
    if (String(values[i][0]) === cleanToken) {
      const userId = String(values[i][1]);
      const found = findUserRowById(userId);
      return found ? found.user : null;
    }
  }
  return null;
}

function deleteSession(token) {
  const cleanToken = String(token || "").trim();
  if (!cleanToken) return;

  const sheet = getSessionsSheet();
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return;

  const tokens = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = tokens.length - 1; i >= 0; i--) {
    if (String(tokens[i][0]) === cleanToken) {
      sheet.deleteRow(i + 2);
      return;
    }
  }
}

// -------------------- GET Handler --------------------

function doGet(e) {
  try {
    const params = (e && e.parameter) ? e.parameter : {};
    const action = String(params.action || "ping");

    if (action === "ping") {
      // Allows connection test before a user registers or logs in
      getVisitsSheet();
      getUsersSheet();
      getSessionsSheet();
      getRetailersSheet();
      return jsonResponse({ ok: true, service: "retailer-checkin-tracker", authEnabled: true, retailersEnabled: true });
    }

    if (action === "list") {
      const token = params.token || "";
      const user = getSessionUser(token);
      if (!user) {
        return jsonResponse({ ok: false, error: "UNAUTHORIZED" });
      }

      const sheet = getVisitsSheet();
      const lastRow = sheet.getLastRow();
      if (lastRow <= 1) {
        return jsonResponse({
          ok: true,
          user: user,
          visits: [],
          retailers: getSavedRetailers([]),
          summary: { total: 0, active: 0, completed: 0, completedToday: 0 },
        });
      }

      const tz = Session.getScriptTimeZone() || "Asia/Kolkata";
      const todayKey = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");
      const values = sheet.getRange(2, 1, lastRow - 1, VISITS_HEADERS.length).getValues();

      const allUserVisits = values
        .filter((row) => row[0] && String(row[17] || "") === user.userId)
        .map((row) => ({
          id: String(row[0]),
          checkInDate: row[1] instanceof Date
            ? Utilities.formatDate(row[1], tz, "yyyy-MM-dd")
            : String(row[1] || ""),
          retailerName: String(row[2] || ""),
          phoneNumber: String(row[3] || "").replace(/^'/, ""),
          status: String(row[4] || "CHECKED_IN"),
          checkInDisplay: row[5] instanceof Date
            ? Utilities.formatDate(row[5], tz, "dd MMM yyyy, hh:mm:ss a")
            : String(row[5] || ""),
          checkInIso: row[6] instanceof Date ? row[6].toISOString() : String(row[6] || ""),
          checkInLat: row[7] !== "" ? row[7] : "",
          checkInLng: row[8] !== "" ? row[8] : "",
          checkInAccuracy: row[9] !== "" ? row[9] : "",
          checkInMapLink: String(row[10] || ""),
          checkOutDisplay: row[11] instanceof Date
            ? Utilities.formatDate(row[11], tz, "dd MMM yyyy, hh:mm:ss a")
            : String(row[11] || ""),
          checkOutIso: row[12] instanceof Date ? row[12].toISOString() : String(row[12] || ""),
          checkOutLat: row[13] !== "" ? row[13] : "",
          checkOutLng: row[14] !== "" ? row[14] : "",
          checkOutMapLink: String(row[15] || ""),
          durationMinutes: row[16] !== "" ? row[16] : "",
          userId: String(row[17] || ""),
          userName: String(row[18] || ""),
          userEmail: String(row[19] || ""),
          userMobile: String(row[20] || "").replace(/^'/, ""),
          areaName: String(row[21] || ""),
          cityName: String(row[22] || ""),
          pincode: String(row[23] || "").replace(/^'/, ""),
          fullAddress: String(row[24] || ""),
        }))
        .reverse();

      const active = allUserVisits.filter((v) => v.status === "CHECKED_IN").length;
      const completedVisits = allUserVisits.filter((v) => v.status === "CHECKED_OUT");
      const completedToday = completedVisits.filter((v) => {
        if (!v.checkOutIso) return false;
        const d = new Date(v.checkOutIso);
        if (isNaN(d.getTime())) return false;
        return Utilities.formatDate(d, tz, "yyyy-MM-dd") === todayKey;
      }).length;

      return jsonResponse({
        ok: true,
        user: user,
        visits: allUserVisits.slice(0, 500),
        retailers: getSavedRetailers(values),
        summary: {
          total: allUserVisits.length,
          active: active,
          completed: completedVisits.length,
          completedToday: completedToday,
        },
      });
    }

    return jsonResponse({ ok: false, error: "Unknown GET action: " + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message });
  }
}

// -------------------- POST Handler --------------------

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);

  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : "{}";
    const data = JSON.parse(raw);
    const action = String(data.action || "");

    // ---- Register (Admin-only: satyam333) ----
    if (action === "register") {
      const userName = String(data.userName || "").trim();
      const email = normalizeEmail(data.email);
      const mobileNorm = normalizeMobile(data.mobileNumber);
      const mobileRaw = String(data.mobileNumber || "").replace(/[^\d+]/g, "").trim();
      const password = String(data.password || "");

      const caller = getSessionUser(data.token);
      const usersSheet = getUsersSheet();
      const lastRow = usersSheet.getLastRow();
      const existing = lastRow > 1
        ? usersSheet.getRange(2, 1, lastRow - 1, 4).getValues()
        : [];

      const adminExists = existing.some(
        (r) => String(r[1] || "").trim().toLowerCase() === ADMIN_USERNAME
      );
      const isBootstrapAdmin = !adminExists && userName.toLowerCase() === ADMIN_USERNAME;

      if (!caller && !isBootstrapAdmin) {
        return jsonResponse({
          ok: false,
          error: "UNAUTHORIZED",
        });
      }

      if (!isAdminUser(caller) && !isBootstrapAdmin) {
        return jsonResponse({
          ok: false,
          error: "Only admin (satyam333) can register new users.",
        });
      }

      if (!userName || userName.length < 2) {
        return jsonResponse({ ok: false, error: "Please enter a valid user name." });
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return jsonResponse({ ok: false, error: "Please enter a valid email address." });
      }
      if (mobileNorm.length < 10) {
        return jsonResponse({ ok: false, error: "Please enter a valid 10-digit mobile number." });
      }
      if (password.length < 6) {
        return jsonResponse({ ok: false, error: "Password must be at least 6 characters." });
      }

      for (let i = 0; i < existing.length; i++) {
        if (normalizeEmail(existing[i][2]) === email) {
          return jsonResponse({ ok: false, error: "Email is already registered. Please login." });
        }
        if (normalizeMobile(existing[i][3]) === mobileNorm) {
          return jsonResponse({ ok: false, error: "Mobile number is already registered. Please login." });
        }
      }

      const userId = "USR-" + Date.now() + "-" + Utilities.getUuid().slice(0, 6).toUpperCase();
      const passwordHash = createPasswordHash(password);

      usersSheet.appendRow([
        userId,
        safeSheetText(userName),
        email,
        "'" + mobileRaw,
        passwordHash,
        new Date().toISOString(),
      ]);

      const user = {
        userId: userId,
        userName: userName,
        email: email,
        mobileNumber: mobileRaw,
      };

      if (isBootstrapAdmin) {
        const token = createSession(userId);
        return jsonResponse({ ok: true, token: token, user: user });
      }

      return jsonResponse({ ok: true, user: user, createdByAdmin: true });
    }

    // ---- Login (Email OR Mobile Number) ----
    if (action === "login") {
      const identifier = String(data.identifier || "").trim();
      const password = String(data.password || "");

      if (!identifier || !password) {
        return jsonResponse({ ok: false, error: "Please enter email/mobile number and password." });
      }

      const found = findUserByIdentifier(identifier);
      if (!found || !verifyPassword(password, found.passwordHash)) {
        return jsonResponse({ ok: false, error: "Invalid email/mobile number or password." });
      }

      const token = createSession(found.user.userId);
      return jsonResponse({ ok: true, token: token, user: found.user });
    }

    // ---- Logout ----
    if (action === "logout") {
      deleteSession(data.token);
      return jsonResponse({ ok: true });
    }

    // ---- Check-In (Authenticated, Idempotent by Visit ID) ----
    if (action === "checkin") {
      const user = getSessionUser(data.token);
      if (!user) {
        return jsonResponse({ ok: false, error: "UNAUTHORIZED" });
      }

      const visitId = String(data.id || "").trim();
      const sheet = getVisitsSheet();
      const existingLastRow = sheet.getLastRow();

      // Prevent duplicate check-in rows when offline queue replays
      if (visitId && existingLastRow > 1) {
        const existingRows = sheet.getRange(2, 1, existingLastRow - 1, VISITS_HEADERS.length).getValues();
        for (let i = existingRows.length - 1; i >= 0; i--) {
          if (String(existingRows[i][0]) === visitId) {
            return jsonResponse({
              ok: true,
              action: "checkin_exists",
              id: visitId,
              address: {
                areaName: String(existingRows[i][21] || ""),
                cityName: String(existingRows[i][22] || ""),
                pincode: String(existingRows[i][23] || "").replace(/^'/, ""),
                fullAddress: String(existingRows[i][24] || ""),
              },
            });
          }
        }
      }

      const geo = reverseGeocodeBackend(data.checkInLat, data.checkInLng);
      const areaName = String(data.areaName || (geo ? geo.areaName : "") || "").trim();
      const cityName = String(data.cityName || (geo ? geo.cityName : "") || "").trim();
      const pincode = String(data.pincode || (geo ? geo.pincode : "") || "").replace(/^'/, "").trim();
      const fullAddress = String((geo ? geo.fullAddress : "") || data.fullAddress || "").trim();

      sheet.appendRow([
        visitId,
        data.checkInDate || "",
        safeSheetText(data.retailerName),
        "'" + String(data.phoneNumber || ""),
        "CHECKED_IN",
        data.checkInDisplay || "",
        data.checkInIso || "",
        data.checkInLat ?? "",
        data.checkInLng ?? "",
        data.checkInAccuracy ?? "",
        data.checkInMapLink || "",
        "",
        "",
        "",
        "",
        "",
        "",
        user.userId,
        safeSheetText(user.userName),
        user.email,
        "'" + user.mobileNumber,
        safeSheetText(areaName),
        safeSheetText(cityName),
        pincode ? "'" + pincode : "",
        safeSheetText(fullAddress),
      ]);

      upsertRetailer(
        {
          retailerName: data.retailerName,
          phoneNumber: data.phoneNumber,
          areaName: areaName,
          cityName: cityName,
          pincode: pincode,
          fullAddress: fullAddress,
          checkInIso: data.checkInIso,
        },
        user.userName
      );

      return jsonResponse({
        ok: true,
        action: "checkin",
        id: data.id,
        address: {
          areaName: areaName,
          cityName: cityName,
          pincode: pincode,
          fullAddress: fullAddress,
        },
      });
    }

    // ---- Check-Out (Authenticated) ----
    if (action === "checkout") {
      const user = getSessionUser(data.token);
      if (!user) {
        return jsonResponse({ ok: false, error: "UNAUTHORIZED" });
      }

      const targetId = String(data.id || "");
      const sheet = getVisitsSheet();
      const lastRow = sheet.getLastRow();

      if (lastRow > 1) {
        const rows = sheet.getRange(2, 1, lastRow - 1, 18).getValues();
        for (let i = rows.length - 1; i >= 0; i--) {
          if (String(rows[i][0]) === targetId) {
            const ownerId = String(rows[i][17] || "");
            if (ownerId && ownerId !== user.userId) {
              return jsonResponse({ ok: false, error: "You can only check out your own visit." });
            }
            const rowNum = i + 2;
            sheet.getRange(rowNum, 5).setValue("CHECKED_OUT");
            sheet.getRange(rowNum, 12, 1, 6).setValues([[
              data.checkOutDisplay || "",
              data.checkOutIso || "",
              data.checkOutLat ?? "",
              data.checkOutLng ?? "",
              data.checkOutMapLink || "",
              data.durationMinutes ?? "",
            ]]);
            return jsonResponse({ ok: true, action: "checkout", id: targetId });
          }
        }
      }

      // Fallback if check-in happened offline earlier
      const fbGeo = reverseGeocodeBackend(data.checkInLat, data.checkInLng);
      const fbArea = String(data.areaName || (fbGeo ? fbGeo.areaName : "") || "").trim();
      const fbCity = String(data.cityName || (fbGeo ? fbGeo.cityName : "") || "").trim();
      const fbPincode = String(data.pincode || (fbGeo ? fbGeo.pincode : "") || "").replace(/^'/, "").trim();
      const fbFullAddress = String((fbGeo ? fbGeo.fullAddress : "") || data.fullAddress || "").trim();

      sheet.appendRow([
        targetId,
        data.checkInDate || (data.checkInIso ? String(data.checkInIso).slice(0, 10) : ""),
        safeSheetText(data.retailerName),
        "'" + String(data.phoneNumber || ""),
        "CHECKED_OUT",
        data.checkInDisplay || "",
        data.checkInIso || "",
        data.checkInLat ?? "",
        data.checkInLng ?? "",
        data.checkInAccuracy ?? "",
        data.checkInMapLink || "",
        data.checkOutDisplay || "",
        data.checkOutIso || "",
        data.checkOutLat ?? "",
        data.checkOutLng ?? "",
        data.checkOutMapLink || "",
        data.durationMinutes ?? "",
        user.userId,
        safeSheetText(user.userName),
        user.email,
        "'" + user.mobileNumber,
        safeSheetText(fbArea),
        safeSheetText(fbCity),
        fbPincode ? "'" + fbPincode : "",
        safeSheetText(fbFullAddress),
      ]);

      upsertRetailer(
        {
          retailerName: data.retailerName,
          phoneNumber: data.phoneNumber,
          areaName: fbArea,
          cityName: fbCity,
          pincode: fbPincode,
          fullAddress: fbFullAddress,
          checkInIso: data.checkInIso,
        },
        user.userName
      );

      return jsonResponse({ ok: true, action: "checkout_inserted", id: targetId });
    }

    return jsonResponse({ ok: false, error: "Unknown action: " + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message });
  } finally {
    lock.releaseLock();
  }
}
