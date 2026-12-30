# Retailer Check-In / Check-Out Tracker

A mobile-friendly web app with **User Registration & Login** where field users enter a **Retailer Name** and **Phone Number**, tap **Check In** with automatic **GPS Geolocation**, see their own check-in count and **Active Check-Ins** list until they tap **Check Out**, and save everything directly to a **Google Sheet**.

## Features
- **Admin-Only Registration (`satyam333`)**: Public login screen hides self-registration. Only when logged in as **`satyam333`**, the **+ Register User** button appears to create accounts (User Name, Email, Mobile Number, Password). Also enforced on the Apps Script backend (`Code.gs`).
- **Login**: Log in using **Email OR Mobile Number** + Password.
- **Existing Retailer Dropdown**: Select any previously visited or admin-added retailer from the **Select Existing Retailer** dropdown to auto-fill Name, Phone, Area, City, and Pincode — then tap **Check In Now** (and later **Check Out**). New retailers entered manually are automatically saved for future visits.
- **Per-User Dashboard**: Each logged-in user sees:
  - **My Total Check-Ins** (highlighted in the welcome banner and stats card)
  - **Active Visits** (stays in the list until the user taps **Check Out**)
  - **Checked Out Today**
  - **Pending Sync** (offline queue count)
  - Only **their own** active and completed visits (other users cannot see them)
- **GPS + Backend Address + Table View**: Google Apps Script uses the built-in `Maps.newGeocoder()` service on the backend to reverse-geocode GPS coordinates and store the **Full Address, Area Name, City Name, and Pincode** in the `Visits` and `Retailers` sheets. Both **My Active Check-Ins** and **My Completed** details are displayed in responsive data tables.
- **Google Sheet Sync + Demo Mode**: Works with Google Apps Script Web App or locally in Demo Mode before connecting a sheet.

## Files
- [index.html](index.html) — Login/Register UI + main dashboard
- [styles.css](styles.css) — Responsive mobile & desktop styling
- [config.example.js](config.example.js) — Blank template for your local Apps Script configuration
- `config.js` — Local configuration file; ignored by Git so the deployed URL is not published
- [app.js](app.js) — Auth flow, per-user filtering, GPS capture, live timer, offline queue & sync
- [Code.gs](Code.gs) — Google Apps Script backend (auto-creates `Visits`, `Users`, `Sessions`, and `Retailers` tabs)

## Configure the Google Sheet connection
1. Copy `config.example.js` to `config.js` in your local project folder.
2. Paste your deployed Apps Script `/exec` URL into `SCRIPT_URL`.
3. Keep `config.js` private; it is ignored by Git. You can also use **Copy config.js** inside the website's Settings modal.

Alternatively, enter the URL in the Settings modal or use **Copy Auto-Connect Link** to connect from the browser. A public deployment needs its own runtime configuration; the local `config.js` is not included in the repository.

## Google Sheet Setup / Update Steps
1. Open your Google Sheet → **Extensions → Apps Script**.
2. Replace everything in the script editor with the latest [Code.gs](Code.gs) and click **Save** (`Ctrl+S`).
3. Deploy:
   - **First time:** Click **Deploy → New deployment** → Type: **Web app** → *Execute as:* `Me` → *Who has access:* `Anyone` → **Deploy**.
   - **Updating an existing deployment:** Click **Deploy → Manage deployments → Edit (pencil icon) → Version: New version → Deploy**.
4. Copy the **Web app URL** (ends with `/exec`).
5. On the website (even on the Login screen), click **Demo Mode** (top-right), paste the URL, click **Test Connection**, then **Save Settings**.

> **Important:** If you already had an older `Visits` sheet, `Code.gs` automatically appends the new `User ID`, `User Name`, `User Email`, and `User Mobile` columns to the end of row 1 without deleting existing rows.

## Google Sheet Tabs (Auto-Created)
- **`Users`**: `User ID`, `User Name`, `Email`, `Mobile Number`, `Password Hash`, `Created At`
- **`Sessions`**: `Token`, `User ID`, `Created At`
- **`Retailers`**: `Retailer ID`, `Retailer Name`, `Phone Number`, `Area Name`, `City Name`, `Pincode`, `Added By`, `Last Visit At`, `Full Address`
- **`Visits`**: `ID`, `Date`, `Retailer Name`, `Phone Number`, `Status`, `Check-In Time`, `Check-In ISO`, `Check-In Lat`, `Check-In Lng`, `Check-In Accuracy (m)`, `Check-In Map Link`, `Check-Out Time`, `Check-Out ISO`, `Check-Out Lat`, `Check-Out Lng`, `Check-Out Map Link`, `Duration (min)`, `User ID`, `User Name`, `User Email`, `User Mobile`, `Area Name`, `City Name`, `Pincode`, `Full Address`

## Notes on GPS Geolocation
- Browsers require **HTTPS** or `localhost` for GPS location access.
- For team field usage, set `DEFAULT_SCRIPT_URL` in `app.js` and host the files on Netlify, Vercel, or GitHub Pages.
