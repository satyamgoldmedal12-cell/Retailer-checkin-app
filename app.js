/* =========================================================
 * Retailer Check-In / Check-Out Tracker
 * Features:
 *  - User Registration (Name, Email, Mobile, Password)
 *  - Login via Email OR Mobile Number
 *  - Per-user Check-In counts & Active/Completed lists
 *  - GPS Geolocation & Google Sheets sync (Apps Script)
 * ========================================================= */

const STORAGE_KEYS = {
  scriptUrl: "retailer_tracker_script_url_v1",
  visits: "retailer_tracker_visits_v1",
  queue: "retailer_tracker_sync_queue_v1",
  session: "retailer_tracker_session_v1",
  demoUsers: "retailer_tracker_demo_users_v1",
  retailers: "retailer_tracker_retailers_v1",
};

// Optional: paste your deployed Apps Script Web App URL directly here
// so every user opening the site connects automatically without using Settings.
const DEFAULT_SCRIPT_URL = "";
const ADMIN_USERNAME = "satyam333";

function isAdminUser(user) {
  return Boolean(user && String(user.userName || "").trim().toLowerCase() === ADMIN_USERNAME);
}

const state = {
  scriptUrl: "",
  currentUser: null, // { userId, userName, email, mobileNumber }
  sessionToken: "",
  demoUsers: [],
  visits: [],
  retailers: [],
  queue: [],
  currentTab: "active",
  authTab: "login",
  searchQuery: "",
  selectedRetailerKey: "",
  lastLocation: null,
  syncStatus: "demo", // "demo" | "connected" | "error"
  isSubmitting: false,
  isSyncing: false,
  checkingOutIds: new Set(),
};

// DOM References
const el = {
  openRegisterModalBtn: document.getElementById("openRegisterModalBtn"),
  userChip: document.getElementById("userChip"),
  userAvatar: document.getElementById("userAvatar"),
  userChipName: document.getElementById("userChipName"),
  logoutBtn: document.getElementById("logoutBtn"),

  syncBtn: document.getElementById("syncBtn"),
  settingsBtn: document.getElementById("settingsBtn"),
  connectionDot: document.getElementById("connectionDot"),
  connectionLabel: document.getElementById("connectionLabel"),
  modeBanner: document.getElementById("modeBanner"),
  modeBannerText: document.getElementById("modeBannerText"),
  modeBannerAction: document.getElementById("modeBannerAction"),

  // Auth
  authSection: document.getElementById("authSection"),
  authTitle: document.getElementById("authTitle"),
  authSubtitle: document.getElementById("authSubtitle"),
  authErrorBox: document.getElementById("authErrorBox"),

  loginForm: document.getElementById("loginForm"),
  loginIdentifier: document.getElementById("loginIdentifier"),
  loginPassword: document.getElementById("loginPassword"),
  loginSubmitBtn: document.getElementById("loginSubmitBtn"),

  // Admin-only Register modal
  registerModal: document.getElementById("registerModal"),
  closeRegisterModalBtn: document.getElementById("closeRegisterModalBtn"),
  cancelRegisterModalBtn: document.getElementById("cancelRegisterModalBtn"),
  registerErrorBox: document.getElementById("registerErrorBox"),
  registerSuccessBox: document.getElementById("registerSuccessBox"),
  registerForm: document.getElementById("registerForm"),
  regName: document.getElementById("regName"),
  regEmail: document.getElementById("regEmail"),
  regMobile: document.getElementById("regMobile"),
  regPassword: document.getElementById("regPassword"),
  registerSubmitBtn: document.getElementById("registerSubmitBtn"),

  // Dashboard
  dashboardSection: document.getElementById("dashboardSection"),
  welcomeUserHeading: document.getElementById("welcomeUserHeading"),
  welcomeUserMeta: document.getElementById("welcomeUserMeta"),
  heroTotalCheckIns: document.getElementById("heroTotalCheckIns"),

  totalCheckInsCount: document.getElementById("totalCheckInsCount"),
  activeCount: document.getElementById("activeCount"),
  completedTodayCount: document.getElementById("completedTodayCount"),
  pendingSyncCount: document.getElementById("pendingSyncCount"),

  checkinForm: document.getElementById("checkinForm"),
  retailerSelect: document.getElementById("retailerSelect"),
  savedRetailersCount: document.getElementById("savedRetailersCount"),
  clearRetailerBtn: document.getElementById("clearRetailerBtn"),
  selectedRetailerBadge: document.getElementById("selectedRetailerBadge"),
  retailerName: document.getElementById("retailerName"),
  phoneNumber: document.getElementById("phoneNumber"),
  areaName: document.getElementById("areaName"),
  cityName: document.getElementById("cityName"),
  pincode: document.getElementById("pincode"),
  locIndicator: document.getElementById("locIndicator"),
  locStatusText: document.getElementById("locStatusText"),
  locCoordsText: document.getElementById("locCoordsText"),
  refreshGpsBtn: document.getElementById("refreshGpsBtn"),
  checkInBtn: document.getElementById("checkInBtn"),
  checkInBtnText: document.getElementById("checkInBtnText"),

  tabActive: document.getElementById("tabActive"),
  tabHistory: document.getElementById("tabHistory"),
  tabActiveBadge: document.getElementById("tabActiveBadge"),
  tabHistoryBadge: document.getElementById("tabHistoryBadge"),
  panelActive: document.getElementById("panelActive"),
  panelHistory: document.getElementById("panelHistory"),
  searchInput: document.getElementById("searchInput"),
  activeTableWrap: document.getElementById("activeTableWrap"),
  activeList: document.getElementById("activeList"),
  activeEmpty: document.getElementById("activeEmpty"),
  historyTableWrap: document.getElementById("historyTableWrap"),
  historyList: document.getElementById("historyList"),
  historyEmpty: document.getElementById("historyEmpty"),

  // Settings modal
  settingsModal: document.getElementById("settingsModal"),
  closeSettingsBtn: document.getElementById("closeSettingsBtn"),
  scriptUrlInput: document.getElementById("scriptUrlInput"),
  scriptUrlModeHint: document.getElementById("scriptUrlModeHint"),
  copyConfigBtn: document.getElementById("copyConfigBtn"),
  copyShareLinkBtn: document.getElementById("copyShareLinkBtn"),
  testConnectionBtn: document.getElementById("testConnectionBtn"),
  saveSettingsBtn: document.getElementById("saveSettingsBtn"),
  clearLocalBtn: document.getElementById("clearLocalBtn"),

  toastContainer: document.getElementById("toastContainer"),
};

// -------------------- Initialization --------------------

function init() {
  loadLocalState();
  bindEvents();
  updateConnectionUI();
  updateAuthView();

  if (state.currentUser) {
    render();
    if (navigator.geolocation) {
      captureLocation({ silent: true }).catch(() => {});
    }
    if (state.scriptUrl && state.sessionToken) {
      syncAll({ silent: true });
    }
  }

  // Update live elapsed timers every second for active check-ins
  setInterval(updateLiveTimers, 1000);
}

function getConfiguredScriptUrl() {
  const cfgUrl =
    window.APP_CONFIG && typeof window.APP_CONFIG.SCRIPT_URL === "string"
      ? window.APP_CONFIG.SCRIPT_URL.trim()
      : "";
  if (cfgUrl && isValidScriptUrl(cfgUrl)) {
    return { url: cfgUrl, source: "config" };
  }
  if (DEFAULT_SCRIPT_URL && isValidScriptUrl(DEFAULT_SCRIPT_URL.trim())) {
    return { url: DEFAULT_SCRIPT_URL.trim(), source: "config" };
  }

  // Optional one-click link: ?sheet=https://script.google.com/macros/s/.../exec
  try {
    const params = new URLSearchParams(window.location.search);
    const paramUrl = (params.get("sheet") || "").trim();
    if (paramUrl && isValidScriptUrl(paramUrl)) {
      localStorage.setItem(STORAGE_KEYS.scriptUrl, paramUrl);
      params.delete("sheet");
      const cleanQuery = params.toString();
      const cleanUrl = window.location.pathname + (cleanQuery ? `?${cleanQuery}` : "") + window.location.hash;
      window.history.replaceState({}, document.title, cleanUrl);
      return { url: paramUrl, source: "local" };
    }
  } catch {
    // ignore URL parsing errors
  }

  const savedUrl = (localStorage.getItem(STORAGE_KEYS.scriptUrl) || "").trim();
  if (savedUrl) {
    return { url: savedUrl, source: "local" };
  }
  return { url: "", source: "none" };
}

function loadLocalState() {
  const cfg = getConfiguredScriptUrl();
  state.scriptUrl = cfg.url;
  state.scriptUrlSource = cfg.source;

  try {
    state.visits = JSON.parse(localStorage.getItem(STORAGE_KEYS.visits) || "[]");
  } catch {
    state.visits = [];
  }

  try {
    state.queue = JSON.parse(localStorage.getItem(STORAGE_KEYS.queue) || "[]");
  } catch {
    state.queue = [];
  }

  try {
    state.demoUsers = JSON.parse(localStorage.getItem(STORAGE_KEYS.demoUsers) || "[]");
  } catch {
    state.demoUsers = [];
  }

  try {
    state.retailers = JSON.parse(localStorage.getItem(STORAGE_KEYS.retailers) || "[]");
  } catch {
    state.retailers = [];
  }

  state.currentUser = null;
  state.sessionToken = "";
  try {
    const rawSession = localStorage.getItem(STORAGE_KEYS.session);
    if (rawSession) {
      const parsed = JSON.parse(rawSession);
      const expectedMode = state.scriptUrl ? "sheet" : "demo";
      if (parsed && parsed.user && parsed.mode === expectedMode) {
        state.currentUser = parsed.user;
        state.sessionToken = parsed.token || "";
      }
    }
  } catch {
    state.currentUser = null;
    state.sessionToken = "";
  }

  state.syncStatus = state.scriptUrl ? "connected" : "demo";
}

function saveLocalState() {
  localStorage.setItem(STORAGE_KEYS.visits, JSON.stringify(state.visits));
  localStorage.setItem(STORAGE_KEYS.queue, JSON.stringify(state.queue));
  localStorage.setItem(STORAGE_KEYS.demoUsers, JSON.stringify(state.demoUsers));
  localStorage.setItem(STORAGE_KEYS.retailers, JSON.stringify(state.retailers));
}

function saveSession(user, token) {
  state.currentUser = user;
  state.sessionToken = token || "";
  localStorage.setItem(
    STORAGE_KEYS.session,
    JSON.stringify({
      user,
      token: state.sessionToken,
      mode: state.scriptUrl ? "sheet" : "demo",
    })
  );
}

function clearSession() {
  state.currentUser = null;
  state.sessionToken = "";
  localStorage.removeItem(STORAGE_KEYS.session);
}

function bindEvents() {
  // Auth & admin-only registration modal
  el.loginForm.addEventListener("submit", handleLoginSubmit);
  el.registerForm.addEventListener("submit", handleRegisterSubmit);
  el.logoutBtn.addEventListener("click", handleLogout);
  el.openRegisterModalBtn.addEventListener("click", openRegisterModal);
  el.closeRegisterModalBtn.addEventListener("click", closeRegisterModal);
  el.cancelRegisterModalBtn.addEventListener("click", closeRegisterModal);
  el.registerModal.addEventListener("click", (e) => {
    if (e.target === el.registerModal) closeRegisterModal();
  });

  // Password show/hide toggles
  document.querySelectorAll("[data-toggle-password]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const input = document.getElementById(btn.getAttribute("data-toggle-password"));
      if (!input) return;
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      btn.textContent = show ? "Hide" : "Show";
      btn.setAttribute("aria-label", show ? "Hide password" : "Show password");
    });
  });

  // Check-in form & existing retailer selector
  el.checkinForm.addEventListener("submit", handleCheckInSubmit);
  el.retailerSelect.addEventListener("change", handleSelectExistingRetailer);
  el.clearRetailerBtn.addEventListener("click", () => clearSelectedRetailer(true));
  el.retailerName.addEventListener("input", handleManualRetailerEdit);
  el.phoneNumber.addEventListener("input", handleManualRetailerEdit);
  el.refreshGpsBtn.addEventListener("click", () => {
    captureLocation({ silent: false, overwriteAddress: true }).catch(() => {});
  });

  // Close open modals with Escape key
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!el.registerModal.classList.contains("hidden")) closeRegisterModal();
    if (!el.settingsModal.classList.contains("hidden")) closeSettings();
  });

  // Visit list tabs & search
  el.tabActive.addEventListener("click", () => switchTab("active"));
  el.tabHistory.addEventListener("click", () => switchTab("history"));
  el.searchInput.addEventListener("input", (e) => {
    state.searchQuery = e.target.value.trim().toLowerCase();
    render();
  });

  el.syncBtn.addEventListener("click", () => {
    if (!state.scriptUrl) {
      openSettings();
      showToast("Add your Google Apps Script URL to sync with Google Sheets.", "warning");
      return;
    }
    syncAll({ silent: false });
  });

  el.settingsBtn.addEventListener("click", openSettings);
  el.closeSettingsBtn.addEventListener("click", closeSettings);
  el.settingsModal.addEventListener("click", (e) => {
    if (e.target === el.settingsModal) closeSettings();
  });
  el.saveSettingsBtn.addEventListener("click", handleSaveSettings);
  el.testConnectionBtn.addEventListener("click", handleTestConnection);
  el.copyConfigBtn.addEventListener("click", handleCopyConfigSnippet);
  el.copyShareLinkBtn.addEventListener("click", handleCopyShareLink);
  el.clearLocalBtn.addEventListener("click", handleClearLocalData);
  el.modeBannerAction.addEventListener("click", () => {
    if (getUserQueue().length > 0 && state.scriptUrl && state.currentUser) {
      syncAll({ silent: false });
    } else {
      openSettings();
    }
  });

  el.activeList.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-checkout-id]");
    if (!btn) return;
    handleCheckOut(btn.getAttribute("data-checkout-id"), btn);
  });

  window.addEventListener("online", () => {
    if (state.scriptUrl && state.currentUser && getUserQueue().length > 0) {
      showToast("Back online! Syncing pending visits...", "info");
      syncAll({ silent: true });
    }
  });

  // Sync Google Sheet URL and session automatically across open browser tabs
  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEYS.scriptUrl && state.scriptUrlSource !== "config") {
      const nextUrl = (e.newValue || "").trim();
      if (nextUrl !== state.scriptUrl) {
        state.scriptUrl = nextUrl;
        state.scriptUrlSource = nextUrl ? "local" : "none";
        state.syncStatus = nextUrl ? "connected" : "demo";
        updateConnectionUI();
      }
    }
    if (e.key === STORAGE_KEYS.session) {
      loadLocalState();
      updateAuthView();
      updateConnectionUI();
      if (state.currentUser) render();
    }
  });
}

// -------------------- Auth Logic --------------------

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function normalizeMobile(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

function normalizePhoneDisplay(raw) {
  return String(raw || "").replace(/[^\d+]/g, "").trim();
}

function setAuthError(msg) {
  if (!msg) {
    el.authErrorBox.classList.add("hidden");
    el.authErrorBox.textContent = "";
    return;
  }
  el.authErrorBox.textContent = msg;
  el.authErrorBox.classList.remove("hidden");
}

function switchAuthTab() {
  state.authTab = "login";
  setAuthError("");
}

function setRegisterFeedback(errorMsg = "", successMsg = "") {
  if (errorMsg) {
    el.registerErrorBox.textContent = errorMsg;
    el.registerErrorBox.classList.remove("hidden");
  } else {
    el.registerErrorBox.textContent = "";
    el.registerErrorBox.classList.add("hidden");
  }

  if (successMsg) {
    el.registerSuccessBox.textContent = successMsg;
    el.registerSuccessBox.classList.remove("hidden");
  } else {
    el.registerSuccessBox.textContent = "";
    el.registerSuccessBox.classList.add("hidden");
  }
}

function openRegisterModal() {
  if (!isAdminUser(state.currentUser)) {
    showToast("Only satyam333 can register new users.", "error");
    return;
  }
  setRegisterFeedback("", "");
  el.registerForm.reset();
  el.registerModal.classList.remove("hidden");
  el.regName.focus();
}

function closeRegisterModal() {
  el.registerModal.classList.add("hidden");
  setRegisterFeedback("", "");
}

function updateAuthView() {
  const loggedIn = Boolean(state.currentUser);
  const canRegister = loggedIn && isAdminUser(state.currentUser);
  el.authSection.classList.toggle("hidden", loggedIn);
  el.dashboardSection.classList.toggle("hidden", !loggedIn);
  el.userChip.classList.toggle("hidden", !loggedIn);
  el.syncBtn.classList.toggle("hidden", !loggedIn);
  el.openRegisterModalBtn.classList.toggle("hidden", !canRegister);

  if (!canRegister) {
    closeRegisterModal();
  }

  if (loggedIn) {
    const name = state.currentUser.userName || "User";
    el.userChipName.textContent = name;
    el.userAvatar.textContent = name.trim().charAt(0).toUpperCase() || "U";
    el.welcomeUserHeading.textContent = `Welcome, ${name}`;
    const metaParts = [];
    if (state.currentUser.email) metaParts.push(state.currentUser.email);
    if (state.currentUser.mobileNumber) metaParts.push(state.currentUser.mobileNumber);
    el.welcomeUserMeta.textContent = metaParts.join(" • ");
  }
}

async function hashDemoPassword(password, salt) {
  const input = `${salt}:${password}`;
  if (window.crypto && window.crypto.subtle) {
    const enc = new TextEncoder().encode(input);
    const buf = await window.crypto.subtle.digest("SHA-256", enc);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  // Fallback for non-secure file:// Demo Mode where Web Crypto is unavailable
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `demo-${(h >>> 0).toString(16)}`;
}

function createDemoSalt() {
  if (window.crypto && window.crypto.randomUUID) {
    return window.crypto.randomUUID().replace(/-/g, "");
  }
  return `${Date.now()}${Math.random().toString(36).slice(2, 12)}`;
}

async function handleRegisterSubmit(e) {
  e.preventDefault();
  setRegisterFeedback("", "");

  if (!isAdminUser(state.currentUser)) {
    setRegisterFeedback("Only admin (satyam333) can register new users.");
    return;
  }

  const userName = el.regName.value.trim();
  const email = normalizeEmail(el.regEmail.value);
  const mobileDisplay = normalizePhoneDisplay(el.regMobile.value);
  const mobileNorm = normalizeMobile(mobileDisplay);
  const password = el.regPassword.value;

  if (!userName || userName.length < 2) {
    setRegisterFeedback("Please enter a valid user name (at least 2 characters).");
    el.regName.focus();
    return;
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setRegisterFeedback("Please enter a valid email address.");
    el.regEmail.focus();
    return;
  }
  if (mobileNorm.length < 10) {
    setRegisterFeedback("Please enter a valid 10-digit mobile number.");
    el.regMobile.focus();
    return;
  }
  if (!password || password.length < 6) {
    setRegisterFeedback("Password must be at least 6 characters long.");
    el.regPassword.focus();
    return;
  }

  el.registerSubmitBtn.disabled = true;
  el.registerSubmitBtn.textContent = "Creating User...";

  try {
    let createdName = userName;
    if (state.scriptUrl) {
      const res = await postToSheet({
        action: "register",
        token: state.sessionToken,
        userName,
        email,
        mobileNumber: mobileDisplay,
        password,
      });
      if (res && res.user && res.user.userName) {
        createdName = res.user.userName;
      }
      state.syncStatus = "connected";
    } else {
      const emailExists = state.demoUsers.some((u) => normalizeEmail(u.email) === email);
      if (emailExists) {
        throw new Error("Email is already registered.");
      }
      const mobileExists = state.demoUsers.some((u) => normalizeMobile(u.mobileNumber) === mobileNorm);
      if (mobileExists) {
        throw new Error("Mobile number is already registered.");
      }

      const salt = createDemoSalt();
      const hash = await hashDemoPassword(password, salt);
      const userId = `USR-DEMO-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

      state.demoUsers.push({
        userId,
        userName,
        email,
        mobileNumber: mobileDisplay,
        passwordHash: `${salt}:${hash}`,
        createdAt: new Date().toISOString(),
      });
      saveLocalState();
    }

    el.registerForm.reset();
    el.regName.focus();
    const okText = `User "${createdName}" created! They can now login with email (${email}) or mobile (${mobileDisplay}).`;
    setRegisterFeedback("", okText);
    showToast(`User "${createdName}" registered successfully.`, "success");
  } catch (err) {
    if (err.message === "UNAUTHORIZED") {
      closeRegisterModal();
      handleUnauthorizedSession();
      return;
    }
    setRegisterFeedback(err.message || "Registration failed. Please try again.");
  } finally {
    el.registerSubmitBtn.disabled = false;
    el.registerSubmitBtn.textContent = "Create User";
  }
}

async function handleLoginSubmit(e) {
  e.preventDefault();
  setAuthError("");

  const identifier = el.loginIdentifier.value.trim();
  const password = el.loginPassword.value;

  if (!identifier) {
    setAuthError("Please enter your email or mobile number.");
    el.loginIdentifier.focus();
    return;
  }
  if (!password) {
    setAuthError("Please enter your password.");
    el.loginPassword.focus();
    return;
  }

  el.loginSubmitBtn.disabled = true;
  el.loginSubmitBtn.textContent = "Logging in...";

  try {
    if (state.scriptUrl) {
      const res = await postToSheet({
        action: "login",
        identifier,
        password,
      });
      saveSession(res.user, res.token);
      state.syncStatus = "connected";
      showToast(`Welcome back, ${res.user.userName}!`, "success");
    } else {
      const isEmail = identifier.includes("@");
      const idEmail = normalizeEmail(identifier);
      const idMobile = normalizeMobile(identifier);

      const found = state.demoUsers.find((u) =>
        isEmail
          ? normalizeEmail(u.email) === idEmail
          : idMobile.length >= 10 && normalizeMobile(u.mobileNumber) === idMobile
      );

      if (!found) {
        throw new Error("Invalid email/mobile number or password.");
      }

      const [salt, expectedHash] = String(found.passwordHash || "").split(":");
      const actualHash = await hashDemoPassword(password, salt || "");
      if (!salt || actualHash !== expectedHash) {
        throw new Error("Invalid email/mobile number or password.");
      }

      saveSession(
        {
          userId: found.userId,
          userName: found.userName,
          email: found.email,
          mobileNumber: found.mobileNumber,
        },
        `demo-token-${found.userId}`
      );
      showToast(`Welcome back, ${found.userName}! (Demo Mode)`, "success");
    }

    el.loginForm.reset();
    updateAuthView();
    updateConnectionUI();
    render();

    if (navigator.geolocation) {
      captureLocation({ silent: true }).catch(() => {});
    }
    if (state.scriptUrl) {
      syncAll({ silent: true });
    }
  } catch (err) {
    setAuthError(err.message || "Login failed. Please try again.");
  } finally {
    el.loginSubmitBtn.disabled = false;
    el.loginSubmitBtn.textContent = "Login";
  }
}

async function handleLogout() {
  const pendingCount = getUserQueue().length;
  if (pendingCount > 0) {
    const proceed = window.confirm(
      `You have ${pendingCount} unsynced visit(s). They will stay saved locally until you log in again and sync. Logout now?`
    );
    if (!proceed) return;
  }

  const token = state.sessionToken;
  if (state.scriptUrl && token) {
    postToSheet({ action: "logout", token }).catch(() => {});
  }

  clearSession();
  clearSelectedRetailer(true);
  state.searchQuery = "";
  el.searchInput.value = "";
  switchAuthTab("login");
  updateAuthView();
  updateConnectionUI();
  showToast("Logged out successfully.", "success");
}

function handleUnauthorizedSession() {
  clearSession();
  switchAuthTab("login");
  setAuthError("Your session expired. Please login again.");
  updateAuthView();
  updateConnectionUI();
}

// -------------------- Geolocation --------------------

function setLocationUI(mode, title, detail) {
  el.locIndicator.className = "loc-indicator " + (mode || "");
  el.locStatusText.textContent = title;
  el.locCoordsText.textContent = detail;
}

async function reverseGeocode(lat, lng) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&zoom=18&addressdetails=1`;
    const res = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    const a = (data && data.address) ? data.address : {};

    const areaName =
      a.suburb ||
      a.neighbourhood ||
      a.quarter ||
      a.hamlet ||
      a.locality ||
      a.residential ||
      a.city_district ||
      a.road ||
      "";
    const cityName =
      a.city ||
      a.town ||
      a.village ||
      a.municipality ||
      a.state_district ||
      a.county ||
      "";
    const pincode = a.postcode || "";

    return {
      areaName: String(areaName).trim(),
      cityName: String(cityName).trim(),
      pincode: String(pincode).trim(),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function applyAddressToForm(addr, overwrite = false) {
  if (!addr) return;
  if (addr.areaName && (overwrite || !el.areaName.value.trim())) {
    el.areaName.value = addr.areaName;
  }
  if (addr.cityName && (overwrite || !el.cityName.value.trim())) {
    el.cityName.value = addr.cityName;
  }
  if (addr.pincode && (overwrite || !el.pincode.value.trim())) {
    el.pincode.value = addr.pincode;
  }
}

function captureLocation({ silent = false, fillAddress = true, overwriteAddress = false } = {}) {
  if (!navigator.geolocation) {
    const msg = "Geolocation is not supported by this browser.";
    setLocationUI("err", "GPS unavailable", msg);
    if (!silent) showToast(msg, "error");
    return Promise.reject(new Error(msg));
  }

  setLocationUI("loading", "Fetching GPS location...", "Please allow location access if prompted.");
  el.refreshGpsBtn.disabled = true;

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const loc = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracy: Math.round(pos.coords.accuracy || 0),
          capturedAt: Date.now(),
        };
        loc.mapLink = `https://www.google.com/maps?q=${loc.lat},${loc.lng}`;
        state.lastLocation = loc;

        setLocationUI(
          "ok",
          "GPS location captured",
          `${loc.lat}, ${loc.lng} (±${loc.accuracy}m)`
        );
        el.refreshGpsBtn.disabled = false;

        if (fillAddress) {
          reverseGeocode(loc.lat, loc.lng).then((addr) => {
            if (!addr) return;
            loc.areaName = addr.areaName;
            loc.cityName = addr.cityName;
            loc.pincode = addr.pincode;
            applyAddressToForm(addr, overwriteAddress);
            const parts = [addr.areaName, addr.cityName, addr.pincode].filter(Boolean);
            if (parts.length > 0 && state.lastLocation === loc) {
              setLocationUI("ok", "GPS & address captured", parts.join(", "));
            }
          });
        }

        resolve(loc);
      },
      (err) => {
        el.refreshGpsBtn.disabled = false;
        let msg = "Could not get your location.";
        if (err.code === err.PERMISSION_DENIED) {
          msg = "Location permission denied. Please enable GPS permission in browser settings.";
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          msg = "Location unavailable. Turn on device GPS and retry.";
        } else if (err.code === err.TIMEOUT) {
          msg = "GPS request timed out. Move to an open area and try again.";
        }
        setLocationUI("err", "Location error", msg);
        if (!silent) showToast(msg, "error");
        reject(new Error(msg));
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 10000,
      }
    );
  });
}

// -------------------- Check-In / Check-Out --------------------

function makeRetailerKey(name, phone) {
  return `${String(name || "").trim().toLowerCase()}|${normalizeMobile(phone)}`;
}

function getAllSavedRetailers() {
  const map = new Map();

  for (const r of state.retailers) {
    if (!r || !r.retailerName) continue;
    const key = makeRetailerKey(r.retailerName, r.phoneNumber);
    map.set(key, {
      retailerName: String(r.retailerName).trim(),
      phoneNumber: String(r.phoneNumber || "").trim(),
      areaName: String(r.areaName || "").trim(),
      cityName: String(r.cityName || "").trim(),
      pincode: String(r.pincode || "").trim(),
      fullAddress: String(r.fullAddress || "").trim(),
    });
  }

  // Also include unique retailers from local visits so every visited retailer appears immediately
  for (const v of state.visits) {
    if (!v || !v.retailerName) continue;
    const key = makeRetailerKey(v.retailerName, v.phoneNumber);
    if (!map.has(key)) {
      map.set(key, {
        retailerName: String(v.retailerName).trim(),
        phoneNumber: String(v.phoneNumber || "").trim(),
        areaName: String(v.areaName || "").trim(),
        cityName: String(v.cityName || "").trim(),
        pincode: String(v.pincode || "").trim(),
        fullAddress: String(v.fullAddress || "").trim(),
      });
    }
  }

  return Array.from(map.values()).sort((a, b) =>
    a.retailerName.toLowerCase().localeCompare(b.retailerName.toLowerCase())
  );
}

function upsertLocalRetailer(visit) {
  if (!visit || !visit.retailerName) return;
  const key = makeRetailerKey(visit.retailerName, visit.phoneNumber);
  const existing = state.retailers.find(
    (r) => makeRetailerKey(r.retailerName, r.phoneNumber) === key
  );
  if (existing) {
    existing.areaName = visit.areaName || existing.areaName || "";
    existing.cityName = visit.cityName || existing.cityName || "";
    existing.pincode = visit.pincode || existing.pincode || "";
    existing.fullAddress = visit.fullAddress || existing.fullAddress || "";
  } else {
    state.retailers.push({
      retailerName: visit.retailerName,
      phoneNumber: visit.phoneNumber,
      areaName: visit.areaName || "",
      cityName: visit.cityName || "",
      pincode: visit.pincode || "",
      fullAddress: visit.fullAddress || "",
    });
  }
}

function renderRetailerDropdown() {
  if (!el.retailerSelect) return;
  const retailers = getAllSavedRetailers();
  const prevValue = state.selectedRetailerKey;

  if (el.savedRetailersCount) {
    el.savedRetailersCount.textContent =
      retailers.length > 0 ? `(${retailers.length} saved)` : "(none yet)";
  }

  const options = ['<option value="">-- Select saved retailer (or type below) --</option>'];
  for (const r of retailers) {
    const key = makeRetailerKey(r.retailerName, r.phoneNumber);
    const metaParts = [];
    if (r.phoneNumber) metaParts.push(r.phoneNumber);
    if (r.cityName) metaParts.push(r.cityName);
    const label = metaParts.length > 0
      ? `${r.retailerName} — ${metaParts.join(" • ")}`
      : r.retailerName;
    options.push(
      `<option value="${escapeHtml(key)}">${escapeHtml(label)}</option>`
    );
  }

  el.retailerSelect.innerHTML = options.join("");
  if (prevValue && retailers.some((r) => makeRetailerKey(r.retailerName, r.phoneNumber) === prevValue)) {
    el.retailerSelect.value = prevValue;
  } else {
    el.retailerSelect.value = "";
  }
}

function handleSelectExistingRetailer() {
  const key = el.retailerSelect.value;
  if (!key) {
    clearSelectedRetailer(false);
    return;
  }

  const found = getAllSavedRetailers().find(
    (r) => makeRetailerKey(r.retailerName, r.phoneNumber) === key
  );
  if (!found) return;

  state.selectedRetailerKey = key;
  el.retailerName.value = found.retailerName || "";
  el.phoneNumber.value = found.phoneNumber || "";
  el.areaName.value = found.areaName || "";
  el.cityName.value = found.cityName || "";
  el.pincode.value = found.pincode || "";

  el.clearRetailerBtn.classList.remove("hidden");
  el.selectedRetailerBadge.textContent = `✓ Selected: ${found.retailerName} — tap "Check In Now"`;
  el.selectedRetailerBadge.classList.remove("hidden");
  showToast(`Retailer selected: ${found.retailerName}`, "success");
}

function clearSelectedRetailer(resetInputs = false) {
  state.selectedRetailerKey = "";
  if (el.retailerSelect) el.retailerSelect.value = "";
  el.clearRetailerBtn.classList.add("hidden");
  el.selectedRetailerBadge.classList.add("hidden");
  el.selectedRetailerBadge.textContent = "";
  if (resetInputs) {
    el.retailerName.value = "";
    el.phoneNumber.value = "";
    el.areaName.value = "";
    el.cityName.value = "";
    el.pincode.value = "";
    el.retailerName.focus();
  }
}

function handleManualRetailerEdit() {
  if (!state.selectedRetailerKey) return;
  const currentKey = makeRetailerKey(el.retailerName.value, el.phoneNumber.value);
  if (currentKey !== state.selectedRetailerKey) {
    clearSelectedRetailer(false);
  }
}

function generateId() {
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `CHK-${Date.now()}-${rand}`;
}

function getUserVisits() {
  if (!state.currentUser) return [];
  return state.visits.filter((v) => v.userId === state.currentUser.userId);
}

function getUserQueue() {
  if (!state.currentUser) return [];
  return state.queue.filter((q) => q.userId === state.currentUser.userId);
}

async function handleCheckInSubmit(e) {
  e.preventDefault();
  if (!state.currentUser || state.isSubmitting) return;

  const retailerName = el.retailerName.value.trim();
  const phoneNumber = normalizePhoneDisplay(el.phoneNumber.value);

  if (!retailerName) {
    showToast("Please enter Retailer Name.", "error");
    el.retailerName.focus();
    return;
  }

  if (phoneNumber.replace(/\D/g, "").length < 10) {
    showToast("Please enter a valid phone number (at least 10 digits).", "error");
    el.phoneNumber.focus();
    return;
  }

  state.isSubmitting = true;
  el.checkInBtn.disabled = true;
  el.checkInBtnText.textContent = "Capturing GPS...";

  let location = null;
  try {
    location = await captureLocation({ silent: false, fillAddress: false });
  } catch {
    state.isSubmitting = false;
    el.checkInBtn.disabled = false;
    el.checkInBtnText.textContent = "Check In Now";
    return;
  }

  let areaName = el.areaName.value.trim();
  let cityName = el.cityName.value.trim();
  let pincode = el.pincode.value.trim();

  // In Demo Mode (no backend), auto-fetch Area/City/Pincode from Nominatim if empty.
  // When connected to Google Sheet, backend Maps.newGeocoder() resolves the authoritative address immediately.
  if (!state.scriptUrl && (!areaName || !cityName || !pincode)) {
    el.checkInBtnText.textContent = "Fetching Area & City...";
    const addr = await reverseGeocode(location.lat, location.lng);
    if (addr) {
      if (!areaName) areaName = addr.areaName;
      if (!cityName) cityName = addr.cityName;
      if (!pincode) pincode = addr.pincode;
      applyAddressToForm(addr, false);
    }
  }

  el.checkInBtnText.textContent = "Saving Check-In...";

  const now = new Date();
  const visit = {
    id: generateId(),
    retailerName,
    phoneNumber,
    areaName,
    cityName,
    pincode,
    fullAddress: "",
    status: "CHECKED_IN",
    checkInIso: now.toISOString(),
    checkInDisplay: formatDateTime(now),
    checkInDate: formatDateOnly(now),
    checkInLat: location.lat,
    checkInLng: location.lng,
    checkInAccuracy: location.accuracy,
    checkInMapLink: location.mapLink,
    checkOutIso: "",
    checkOutDisplay: "",
    checkOutLat: "",
    checkOutLng: "",
    checkOutMapLink: "",
    durationMinutes: "",
    userId: state.currentUser.userId,
    userName: state.currentUser.userName,
    userEmail: state.currentUser.email,
    userMobile: state.currentUser.mobileNumber,
    syncState: state.scriptUrl ? "pending" : "demo",
  };

  const previousRetailers = state.retailers.slice();
  state.visits.unshift(visit);
  upsertLocalRetailer(visit);
  saveLocalState();
  render();

  if (state.scriptUrl) {
    const payload = {
      action: "checkin",
      token: state.sessionToken,
      ...visit,
    };

    try {
      const res = await postToSheet(payload);
      // Apply the backend-resolved Google Maps address directly to this visit row
      if (res && res.address) {
        visit.areaName = res.address.areaName || visit.areaName;
        visit.cityName = res.address.cityName || visit.cityName;
        visit.pincode = res.address.pincode || visit.pincode;
        visit.fullAddress = res.address.fullAddress || visit.fullAddress;
        upsertLocalRetailer(visit);
      }
      visit.syncState = "synced";
      state.syncStatus = "connected";
      showToast(`Checked in: ${retailerName} (saved to Google Sheet)`, "success");
    } catch (err) {
      if (err.message === "UNAUTHORIZED") {
        // Roll back optimistic check-in & keep form values so user can re-login and retry
        state.visits = state.visits.filter((v) => v.id !== visit.id);
        state.retailers = previousRetailers;
        saveLocalState();
        state.isSubmitting = false;
        el.checkInBtn.disabled = false;
        el.checkInBtnText.textContent = "Check In Now";
        handleUnauthorizedSession();
        return;
      } else {
        console.error("Check-in sync failed:", err);
        state.queue.push(payload);
        visit.syncState = "pending";
        state.syncStatus = "error";
        showToast("Saved locally. Will sync to Google Sheet when online.", "warning");
      }
    }
    saveLocalState();
  } else {
    showToast(`Checked in: ${retailerName} (Demo Mode)`, "success");
  }

  el.checkinForm.reset();
  clearSelectedRetailer(false);
  if (state.currentUser) el.retailerName.focus();
  state.isSubmitting = false;
  el.checkInBtn.disabled = false;
  el.checkInBtnText.textContent = "Check In Now";
  updateConnectionUI();
  switchTab("active");
  render();
}

async function handleCheckOut(visitId, buttonEl) {
  if (!state.currentUser || state.checkingOutIds.has(visitId)) return;
  const visit = state.visits.find(
    (v) => v.id === visitId && v.userId === state.currentUser.userId
  );
  if (!visit || visit.status === "CHECKED_OUT") return;

  state.checkingOutIds.add(visitId);
  const originalText = buttonEl.textContent;
  buttonEl.disabled = true;
  buttonEl.textContent = "Getting GPS...";

  let outLoc = null;
  try {
    outLoc = await captureLocation({ silent: true, fillAddress: false });
  } catch {
    outLoc = null;
  }

  buttonEl.textContent = "Checking Out...";

  const now = new Date();
  const inTime = new Date(visit.checkInIso);
  const durationMinutes = Math.max(0, Math.round((now.getTime() - inTime.getTime()) / 60000));

  visit.status = "CHECKED_OUT";
  visit.checkOutIso = now.toISOString();
  visit.checkOutDisplay = formatDateTime(now);
  visit.checkOutLat = outLoc ? outLoc.lat : "";
  visit.checkOutLng = outLoc ? outLoc.lng : "";
  visit.checkOutMapLink = outLoc ? outLoc.mapLink : "";
  visit.durationMinutes = durationMinutes;
  visit.syncState = state.scriptUrl ? "pending" : "demo";

  saveLocalState();
  render();

  if (state.scriptUrl) {
    const payload = {
      action: "checkout",
      token: state.sessionToken,
      id: visit.id,
      userId: visit.userId,
      checkInDate: visit.checkInDate,
      retailerName: visit.retailerName,
      phoneNumber: visit.phoneNumber,
      areaName: visit.areaName || "",
      cityName: visit.cityName || "",
      pincode: visit.pincode || "",
      fullAddress: visit.fullAddress || "",
      checkInDisplay: visit.checkInDisplay,
      checkInIso: visit.checkInIso,
      checkInLat: visit.checkInLat,
      checkInLng: visit.checkInLng,
      checkInAccuracy: visit.checkInAccuracy,
      checkInMapLink: visit.checkInMapLink,
      checkOutIso: visit.checkOutIso,
      checkOutDisplay: visit.checkOutDisplay,
      checkOutLat: visit.checkOutLat,
      checkOutLng: visit.checkOutLng,
      checkOutMapLink: visit.checkOutMapLink,
      durationMinutes: visit.durationMinutes,
    };

    try {
      await postToSheet(payload);
      // Remove any stale queued checkin for this visit so replay doesn't create a duplicate row
      state.queue = state.queue.filter(
        (q) => !(q.id === visit.id && q.action === "checkin")
      );
      visit.syncState = "synced";
      state.syncStatus = "connected";
      showToast(`Checked out: ${visit.retailerName} (Google Sheet updated)`, "success");
    } catch (err) {
      if (err.message === "UNAUTHORIZED") {
        // Revert optimistic checkout so the user can re-login and retry cleanly
        visit.status = "CHECKED_IN";
        visit.checkOutIso = "";
        visit.checkOutDisplay = "";
        visit.checkOutLat = "";
        visit.checkOutLng = "";
        visit.checkOutMapLink = "";
        visit.durationMinutes = "";
        visit.syncState = "synced";
        state.checkingOutIds.delete(visitId);
        saveLocalState();
        handleUnauthorizedSession();
        return;
      } else {
        console.error("Check-out sync failed:", err);
        state.queue.push(payload);
        visit.syncState = "pending";
        state.syncStatus = "error";
        showToast("Checked out locally. Pending sync to Google Sheet.", "warning");
      }
    }
    saveLocalState();
  } else {
    showToast(`Checked out: ${visit.retailerName} (Demo Mode)`, "success");
  }

  state.checkingOutIds.delete(visitId);
  if (buttonEl && buttonEl.isConnected) {
    buttonEl.disabled = false;
    buttonEl.textContent = originalText;
  }
  updateConnectionUI();
  render();
}

// -------------------- Google Sheet API & Offline Queue --------------------

async function postToSheet(payload) {
  if (!state.scriptUrl) throw new Error("No script URL configured");

  // text/plain avoids CORS preflight OPTIONS requests, which Apps Script does not support
  const res = await fetch(state.scriptUrl, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(payload),
    redirect: "follow",
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }

  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("Invalid response from Apps Script. Make sure Web App is deployed with latest Code.gs.");
  }

  if (data && data.ok === false) {
    const errMsg = String(data.error || "Apps Script returned an error");
    if (errMsg.startsWith("Unknown action:")) {
      throw new Error(
        `${errMsg}. Your Apps Script Web App URL is still running an old version — in Apps Script, click Deploy -> Manage deployments -> Edit -> Version: New version -> Deploy.`
      );
    }
    throw new Error(errMsg);
  }
  return data;
}

async function pingSheet(url) {
  const pingUrl = `${url}${url.includes("?") ? "&" : "?"}action=ping&t=${Date.now()}`;
  const res = await fetch(pingUrl, { method: "GET", redirect: "follow" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!data || data.ok === false) {
    throw new Error((data && data.error) || "Ping failed");
  }
  return data;
}

async function fetchFromSheet() {
  if (!state.scriptUrl || !state.sessionToken) throw new Error("UNAUTHORIZED");
  const sep = state.scriptUrl.includes("?") ? "&" : "?";
  const url = `${state.scriptUrl}${sep}action=list&token=${encodeURIComponent(state.sessionToken)}&t=${Date.now()}`;
  const res = await fetch(url, { method: "GET", redirect: "follow" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!data || data.ok === false) {
    throw new Error((data && data.error) || "Failed to read Google Sheet");
  }
  return {
    visits: Array.isArray(data.visits) ? data.visits : [],
    retailers: Array.isArray(data.retailers) ? data.retailers : null,
  };
}

async function syncAll({ silent = false } = {}) {
  if (!state.scriptUrl || !state.currentUser || state.isSyncing) return;

  state.isSyncing = true;
  el.syncBtn.classList.add("spinning");

  try {
    const uid = state.currentUser.userId;

    // 1. Flush queued offline actions belonging to this user
    if (state.queue.length > 0) {
      const remaining = [];
      for (const item of state.queue) {
        if (item.userId !== uid) {
          remaining.push(item);
          continue;
        }
        try {
          const res = await postToSheet({ ...item, token: state.sessionToken });
          const v = state.visits.find((x) => x.id === item.id);
          if (v) {
            if (res && res.address) {
              v.areaName = res.address.areaName || v.areaName;
              v.cityName = res.address.cityName || v.cityName;
              v.pincode = res.address.pincode || v.pincode;
              v.fullAddress = res.address.fullAddress || v.fullAddress;
              upsertLocalRetailer(v);
            }
            v.syncState = "synced";
          }
        } catch (err) {
          if (err.message === "UNAUTHORIZED") {
            throw err;
          }
          remaining.push(item);
        }
      }
      state.queue = remaining;
      saveLocalState();
    }

    // 2. Pull only this user's records + saved retailers list from Google Sheet
    const remoteData = await fetchFromSheet();
    const remoteVisits = remoteData.visits;
    if (Array.isArray(remoteData.retailers)) {
      state.retailers = remoteData.retailers;
    }
    const pendingIds = new Set(getUserQueue().map((q) => q.id));
    const localOtherUsers = state.visits.filter((v) => v.userId !== uid);
    const localPendingForUser = state.visits.filter(
      (v) => v.userId === uid && (v.syncState === "pending" || pendingIds.has(v.id))
    );

    const mergedUserMap = new Map();
    for (const rv of remoteVisits) {
      mergedUserMap.set(rv.id, { ...rv, syncState: "synced" });
    }
    for (const lv of localPendingForUser) {
      mergedUserMap.set(lv.id, lv);
    }

    const mergedUserVisits = Array.from(mergedUserMap.values()).sort(
      (a, b) => new Date(b.checkInIso).getTime() - new Date(a.checkInIso).getTime()
    );

    state.visits = [...mergedUserVisits, ...localOtherUsers];
    state.syncStatus = getUserQueue().length > 0 ? "error" : "connected";
    saveLocalState();

    if (!silent) {
      showToast("Your visits synced with Google Sheet!", "success");
    }
  } catch (err) {
    if (err.message === "UNAUTHORIZED") {
      handleUnauthorizedSession();
      return;
    }
    console.error("Sync error:", err);
    state.syncStatus = "error";
    if (!silent) {
      showToast("Could not connect to Google Sheet. Check URL & deployment permissions.", "error");
    }
  } finally {
    state.isSyncing = false;
    el.syncBtn.classList.remove("spinning");
    updateConnectionUI();
    render();
  }
}

// -------------------- Settings Modal --------------------

function openSettings() {
  el.scriptUrlInput.value = state.scriptUrl;
  const locked = state.scriptUrlSource === "config";
  el.scriptUrlInput.readOnly = locked;
  el.saveSettingsBtn.disabled = locked;
  el.scriptUrlModeHint.textContent = locked
    ? "Permanently locked via config.js — auto-connected on every tab & device."
    : "Saved in this browser. To lock permanently across all tabs & devices, paste in config.js.";
  el.settingsModal.classList.remove("hidden");
  if (!locked) el.scriptUrlInput.focus();
}

async function copyText(text, okMsg) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(okMsg, "success");
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    showToast(okMsg, "success");
  }
}

function handleCopyConfigSnippet() {
  const url = (el.scriptUrlInput.value || state.scriptUrl || "").trim();
  if (!url || !isValidScriptUrl(url)) {
    showToast("Paste a valid Apps Script Web App URL (/exec) first.", "warning");
    return;
  }
  const snippet = `window.APP_CONFIG = {\n  SCRIPT_URL: "${url}",\n};\n`;
  copyText(snippet, "Copied config.js snippet! Paste it into config.js and save.");
}

function handleCopyShareLink() {
  const url = (el.scriptUrlInput.value || state.scriptUrl || "").trim();
  if (!url || !isValidScriptUrl(url)) {
    showToast("Paste a valid Apps Script Web App URL (/exec) first.", "warning");
    return;
  }
  const base = window.location.origin === "null"
    ? window.location.href.split("?")[0]
    : `${window.location.origin}${window.location.pathname}`;
  const shareLink = `${base}?sheet=${encodeURIComponent(url)}`;
  copyText(shareLink, "Auto-connect link copied! Open it on any tab or phone.");
}

function closeSettings() {
  el.settingsModal.classList.add("hidden");
}

function isValidScriptUrl(url) {
  if (!url) return true;
  return /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec(\?.*)?$/i.test(url);
}

async function handleSaveSettings() {
  const newUrl = el.scriptUrlInput.value.trim();
  if (!isValidScriptUrl(newUrl)) {
    showToast("Please paste a valid Google Apps Script Web App URL ending in /exec", "error");
    return;
  }

  const modeChanged = Boolean(state.scriptUrl) !== Boolean(newUrl) || state.scriptUrl !== newUrl;
  state.scriptUrl = newUrl;
  state.scriptUrlSource = newUrl ? "local" : "none";
  localStorage.setItem(STORAGE_KEYS.scriptUrl, newUrl);
  state.syncStatus = newUrl ? "connected" : "demo";
  closeSettings();

  if (modeChanged && state.currentUser) {
    clearSession();
    switchAuthTab("login");
    showToast(
      newUrl
        ? "Google Sheet connected! Please register or login."
        : "Switched to Demo Mode. Please login.",
      "warning"
    );
  } else {
    showToast(newUrl ? "Google Sheet URL saved." : "Running in Demo Mode.", "success");
  }

  updateConnectionUI();
  updateAuthView();
  if (state.currentUser) render();
}

async function handleTestConnection() {
  const url = el.scriptUrlInput.value.trim();
  if (!url) {
    showToast("Enter your Google Apps Script URL first.", "warning");
    return;
  }
  if (!isValidScriptUrl(url)) {
    showToast("URL should look like https://script.google.com/macros/s/.../exec", "error");
    return;
  }

  el.testConnectionBtn.disabled = true;
  el.testConnectionBtn.textContent = "Testing...";

  try {
    const data = await pingSheet(url);
    if (!data.authEnabled || !data.retailersEnabled) {
      showToast("Old Code.gs detected! Deploy latest Code.gs as a New version.", "warning");
      return;
    }
    showToast("Connection successful! Google Sheet is ready.", "success");
  } catch (err) {
    console.error(err);
    showToast("Connection failed. Ensure latest Code.gs is deployed as 'Anyone'.", "error");
  } finally {
    el.testConnectionBtn.disabled = false;
    el.testConnectionBtn.textContent = "Test Connection";
  }
}

function handleClearLocalData() {
  const ok = window.confirm(
    "This clears only local browser cache, demo accounts, and session (Google Sheet data is NOT deleted). Continue?"
  );
  if (!ok) return;
  state.visits = [];
  state.retailers = [];
  state.queue = [];
  state.demoUsers = [];
  state.selectedRetailerKey = "";
  state.checkingOutIds.clear();
  clearSession();
  saveLocalState();
  el.checkinForm.reset();
  clearSelectedRetailer(false);
  el.activeList.innerHTML = "";
  el.historyList.innerHTML = "";
  el.activeTableWrap.classList.add("hidden");
  el.historyTableWrap.classList.add("hidden");
  el.activeEmpty.classList.remove("hidden");
  el.historyEmpty.classList.remove("hidden");
  closeSettings();
  updateAuthView();
  updateConnectionUI();
  showToast("Local cache cleared.", "success");
}

// -------------------- UI Rendering --------------------

function switchTab(tab) {
  state.currentTab = tab;
  const isActive = tab === "active";

  el.tabActive.classList.toggle("active", isActive);
  el.tabActive.setAttribute("aria-selected", String(isActive));
  el.tabHistory.classList.toggle("active", !isActive);
  el.tabHistory.setAttribute("aria-selected", String(!isActive));

  el.panelActive.classList.toggle("hidden", !isActive);
  el.panelHistory.classList.toggle("hidden", isActive);
}

function updateConnectionUI() {
  el.connectionDot.className = "status-dot";
  const pendingCount = getUserQueue().length;

  if (!state.scriptUrl) {
    el.connectionDot.classList.add("dot-demo");
    el.connectionLabel.textContent = "Demo Mode";
    el.modeBanner.classList.remove("hidden");
    el.modeBannerText.textContent =
      "Running in Demo Mode (accounts & check-ins saved in this browser only). Connect your Google Sheet for live storage.";
    el.modeBannerAction.textContent = "Connect Sheet";
  } else if (pendingCount > 0 || state.syncStatus === "error") {
    el.connectionDot.classList.add("dot-error");
    el.connectionLabel.textContent = pendingCount > 0 ? `${pendingCount} Pending` : "Sync Issue";
    el.modeBanner.classList.remove("hidden");
    el.modeBannerText.textContent =
      pendingCount > 0
        ? `${pendingCount} visit update(s) are queued locally and waiting to sync to Google Sheets.`
        : "Unable to reach Google Sheet right now. Check internet or script permissions.";
    el.modeBannerAction.textContent = "Retry Sync";
  } else {
    el.connectionDot.classList.add("dot-connected");
    el.connectionLabel.textContent = "Sheet Connected";
    el.modeBanner.classList.add("hidden");
  }
}

function matchesSearch(v) {
  if (!state.searchQuery) return true;
  return (
    String(v.retailerName || "").toLowerCase().includes(state.searchQuery) ||
    String(v.phoneNumber || "").toLowerCase().includes(state.searchQuery) ||
    String(v.areaName || "").toLowerCase().includes(state.searchQuery) ||
    String(v.cityName || "").toLowerCase().includes(state.searchQuery) ||
    String(v.pincode || "").toLowerCase().includes(state.searchQuery) ||
    String(v.fullAddress || "").toLowerCase().includes(state.searchQuery)
  );
}

function formatAddress(v) {
  if (v.fullAddress) return String(v.fullAddress).trim();
  const parts = [];
  if (v.areaName) parts.push(v.areaName);
  if (v.cityName) parts.push(v.cityName);
  let text = parts.join(", ");
  if (v.pincode) {
    text = text ? `${text} - ${v.pincode}` : String(v.pincode);
  }
  return text;
}

function render() {
  if (!state.currentUser) return;

  const myVisits = getUserVisits();
  const activeVisits = myVisits.filter((v) => v.status === "CHECKED_IN");
  const completedVisits = myVisits.filter((v) => v.status === "CHECKED_OUT");

  const todayKey = formatDateOnly(new Date());
  const completedToday = completedVisits.filter((v) => {
    const outDate = v.checkOutIso ? formatDateOnly(new Date(v.checkOutIso)) : "";
    return outDate === todayKey;
  }).length;

  const totalCount = myVisits.length;
  el.heroTotalCheckIns.textContent = totalCount;
  el.totalCheckInsCount.textContent = totalCount;
  el.activeCount.textContent = activeVisits.length;
  el.completedTodayCount.textContent = completedToday;
  el.pendingSyncCount.textContent = getUserQueue().length;

  el.tabActiveBadge.textContent = activeVisits.length;
  el.tabHistoryBadge.textContent = completedVisits.length;

  const filteredActive = activeVisits.filter(matchesSearch);
  const filteredHistory = completedVisits.filter(matchesSearch);

  el.activeList.innerHTML = filteredActive.map((v, i) => renderActiveRow(v, i)).join("");
  el.activeTableWrap.classList.toggle("hidden", filteredActive.length === 0);
  el.activeEmpty.classList.toggle("hidden", filteredActive.length > 0);

  el.historyList.innerHTML = filteredHistory.map((v, i) => renderHistoryRow(v, i)).join("");
  el.historyTableWrap.classList.toggle("hidden", filteredHistory.length === 0);
  el.historyEmpty.classList.toggle("hidden", filteredHistory.length > 0);

  renderRetailerDropdown();
}

function renderSyncPill(syncState) {
  if (syncState === "synced") {
    return `<span class="pill pill-synced">✓ Synced</span>`;
  }
  if (syncState === "pending") {
    return `<span class="pill pill-pending">⏳ Pending</span>`;
  }
  return `<span class="pill pill-demo">Demo</span>`;
}

function renderActiveRow(v, index) {
  const mapUrl = v.checkInMapLink || (v.checkInLat && v.checkInLng ? `https://www.google.com/maps?q=${v.checkInLat},${v.checkInLng}` : "");
  const inTimeStr = v.checkInDisplay || formatDateTime(new Date(v.checkInIso));
  const addressText = formatAddress(v);

  return `
    <tr data-id="${escapeHtml(v.id)}">
      <td class="col-num">${index + 1}</td>
      <td>
        <div class="tbl-retailer-name">${escapeHtml(v.retailerName)}</div>
        <a class="tbl-phone" href="tel:${escapeHtml(v.phoneNumber)}">📞 ${escapeHtml(v.phoneNumber)}</a>
      </td>
      <td class="tbl-address">
        ${addressText ? `<div>${escapeHtml(addressText)}</div>` : `<span class="tbl-coords">${escapeHtml(formatCoords(v.checkInLat, v.checkInLng))}</span>`}
        ${
          mapUrl
            ? `<a class="map-link" href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener noreferrer">Map ↗</a>`
            : ""
        }
      </td>
      <td class="tbl-time">${escapeHtml(inTimeStr)}</td>
      <td class="tbl-time"><span class="live-timer" data-checkin-iso="${escapeHtml(v.checkInIso)}">${formatElapsed(v.checkInIso)}</span></td>
      <td>${renderSyncPill(v.syncState)}</td>
      <td class="col-action">
        <button type="button" class="btn btn-checkout btn-sm" data-checkout-id="${escapeHtml(v.id)}" ${state.checkingOutIds.has(v.id) ? "disabled" : ""}>
          ${state.checkingOutIds.has(v.id) ? "Checking Out..." : "Check Out"}
        </button>
      </td>
    </tr>
  `;
}

function renderHistoryRow(v, index) {
  const mapUrl = v.checkInMapLink || (v.checkInLat && v.checkInLng ? `https://www.google.com/maps?q=${v.checkInLat},${v.checkInLng}` : "");
  const inTimeStr = v.checkInDisplay || (v.checkInIso ? formatDateTime(new Date(v.checkInIso)) : "-");
  const outTimeStr = v.checkOutDisplay || (v.checkOutIso ? formatDateTime(new Date(v.checkOutIso)) : "-");
  const addressText = formatAddress(v);
  const durationLabel =
    v.durationMinutes !== "" && v.durationMinutes !== undefined
      ? formatDurationMinutes(Number(v.durationMinutes))
      : "-";

  return `
    <tr data-id="${escapeHtml(v.id)}">
      <td class="col-num">${index + 1}</td>
      <td>
        <div class="tbl-retailer-name">${escapeHtml(v.retailerName)}</div>
        <a class="tbl-phone" href="tel:${escapeHtml(v.phoneNumber)}">📞 ${escapeHtml(v.phoneNumber)}</a>
      </td>
      <td class="tbl-address">
        ${addressText ? `<div>${escapeHtml(addressText)}</div>` : `<span class="tbl-coords">${escapeHtml(formatCoords(v.checkInLat, v.checkInLng))}</span>`}
        ${
          mapUrl
            ? `<a class="map-link" href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener noreferrer">Map ↗</a>`
            : ""
        }
      </td>
      <td class="tbl-time">${escapeHtml(inTimeStr)}</td>
      <td class="tbl-time">${escapeHtml(outTimeStr)}</td>
      <td class="tbl-duration">${escapeHtml(durationLabel)}</td>
      <td>${renderSyncPill(v.syncState)}</td>
    </tr>
  `;
}

function updateLiveTimers() {
  if (!state.currentUser) return;
  const nodes = document.querySelectorAll(".live-timer[data-checkin-iso]");
  nodes.forEach((node) => {
    const iso = node.getAttribute("data-checkin-iso");
    if (iso) node.textContent = formatElapsed(iso);
  });
}

// -------------------- Helpers --------------------

function formatDateTime(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
}

function formatDateOnly(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatElapsed(checkInIso) {
  const start = new Date(checkInIso).getTime();
  if (Number.isNaN(start)) return "00:00:00";
  const sec = Math.max(0, Math.floor((Date.now() - start) / 1000));
  const h = String(Math.floor(sec / 3600)).padStart(2, "0");
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  return `${h}:${m}:${s}`;
}

function formatDurationMinutes(mins) {
  if (Number.isNaN(mins) || mins < 0) return "-";
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${m}m`;
}

function formatCoords(lat, lng) {
  if (lat === "" || lng === "" || lat === undefined || lng === undefined) return "Not captured";
  return `${lat}, ${lng}`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function showToast(message, type = "info") {
  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  el.toastContainer.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, 3800);
}

init();
