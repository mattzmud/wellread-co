// ============================================================
// WellRead Co. — common.js
// Shared foundation for all pages
// ============================================================

// ─── Firebase Config ────────────────────────────────────────
// Replace these values with your Firebase project credentials
const FIREBASE_CONFIG = {
  apiKey:            "AIzaSyC9il8nGf3pz6Z6UqXnoKWFW3h2fBrUU5M",
  authDomain:        "wellread-co.firebaseapp.com",
  projectId:         "wellread-co",
  storageBucket:     "wellread-co.firebasestorage.app",
  messagingSenderId: "114566291288",
  appId:             "1:114566291288:web:d915eef5e65d1661e74f2d"
};

// ─── App Constants ───────────────────────────────────────────
const APP_NAME = "WellRead Co.";
const APP_VERSION = "1.0.0";
const ADMIN_UIDS = ["lxXxOVUQ8IVzBop4n1eqDHal6Gy2"];

// Pages that do not require authentication
const PUBLIC_PAGES = [
  "login.html",
  "reset.html",
  "setup.html",
  "wishlist-public.html"
];

// Pages that require admin access
const ADMIN_PAGES = ["admin.html"];

// ─── Cloudflare Worker URL ───────────────────────────────────
const WORKER_URL = "https://wellread-worker.matt-zmud.workers.dev";

// ─── Color Palette (CSS vars reference) ─────────────────────
// All colors are defined in each page's <style> block via CSS
// variables. This object is for any JS-driven color needs.
const COLORS = {
  lavenderMist:  "#F7F3FF",
  agedPaper:     "#FAF6EE",
  deepPlum:      "#2D1B4E",
  amethyst:      "#7B5EA7",
  fadedMoss:     "#9DC4B0",
  warmGold:      "#C9A84C",
  terracotta:    "#A0674A",
  border:        "#E8DFC8"
};

// ─── Globals ─────────────────────────────────────────────────
let _app = null;
let _auth = null;
let _db = null;
let _currentUser = null;
let _notifUnsubscribe = null;
let _unreadCount = 0;

// ─── Firebase Init ───────────────────────────────────────────
function initFirebase() {
  if (_app) return;
  _app  = firebase.initializeApp(FIREBASE_CONFIG);
  _auth = firebase.auth();
  _db   = firebase.firestore();

  // Disable auto-detect then force long-polling to fix Safari WebChannel drops.
  // These two settings cannot be used together, so we must set both explicitly.
  _db.settings({
    experimentalAutoDetectLongPolling: false,
    experimentalForceLongPolling:      true,
    merge:                             true
  });
}

// ─── Auth State ──────────────────────────────────────────────
// Call this on every authenticated page.
// onReady(user) fires once auth is confirmed.
// Pages in PUBLIC_PAGES skip the auth check.
function initAuth(onReady) {
  initFirebase();

  const page     = location.pathname.split("/").pop() || "index.html";
  const isPublic = PUBLIC_PAGES.includes(page);
  const isAdmin  = ADMIN_PAGES.includes(page);

  // Hide body on protected pages until auth is confirmed —
  // prevents flash of content before redirect to login
  if (!isPublic) {
    document.body.style.visibility = "hidden";
  }

  _auth.onAuthStateChanged(async (user) => {
    // Anonymous sessions are created by the public wishlist page so visitors can
    // read data. They are not real accounts: sign them out and let this listener
    // fire again with user = null, which routes to login (or public page) normally.
    if (user && user.isAnonymous) {
      try { await _auth.signOut(); } catch (e) { console.error("Anonymous sign-out error:", e); }
      return;
    }

    if (!user && !isPublic) {
      location.href = "login.html";
      return;
    }

    if (user) {
      _currentUser = user;

      // Redirect away from auth pages if already signed in
      if (page === "login.html") {
        location.href = "index.html";
        return;
      }

      // Check admin access
      if (isAdmin && !ADMIN_UIDS.includes(user.uid)) {
        location.href = "index.html";
        return;
      }

      // Fetch user profile doc
      try {
        const snap = await _db.collection("users").doc(user.uid).get();
        if (!snap.exists && page !== "setup.html") {
          location.href = "setup.html";
          return;
        }
        _currentUser._profile = snap.exists ? snap.data() : null;
      } catch (e) {
        console.error("Error fetching user profile:", e);
      }

      // Render nav and start notification listener
      if (!isPublic) {
        document.body.style.visibility = "visible";
        renderNav();
        startNotificationListener();
      }
    }

    // Make public pages visible too
    if (isPublic) {
      document.body.style.visibility = "visible";
    }

    if (onReady) onReady(user);

    // After page is ready, check for new badges and show popup if needed
    // Run async so it doesn't block page render
    if (user && !isPublic) {
      setTimeout(async () => {
        const newBadges = await checkBadges();
        await showBadgePopupIfNeeded();

        // If new badges were awarded, re-read the profile and refresh badges section
        if (newBadges?.length && page === "profile.html" && profileUid === user.uid) {
          try {
            const snap = await _db.collection("users").doc(user.uid).get();
            if (snap.exists && snap.data().badges?.length) {
              _currentUser._profile = { ..._currentUser._profile, badges: snap.data().badges };
            }
          } catch (e) { /* silent */ }
        }
      }, 1500);
    }
  });
}

// ─── Navigation ──────────────────────────────────────────────
function renderNav() {
  const page = location.pathname.split("/").pop() || "index.html";

  const navItems = [
    { icon: "🏠", label: "Home",     href: "index.html"    },
    { icon: "📚", label: "Library",  href: "library.html"  },
    { icon: "🔍", label: "Discover", href: "search.html"   },
    { icon: "👥", label: "Clubs",    href: "clubs.html"    },
    { icon: "✉️",  label: "Messages", href: "messages.html" },
    { icon: "👤", label: "Profile",  href: `profile.html?uid=${_currentUser.uid}` }
  ];
  // Admins get a shortcut to the admin panel (the page itself still enforces access)
  if (ADMIN_UIDS.includes(_currentUser.uid)) navItems.push({ icon: "⚙️", label: "Admin", href: "admin.html" });

  const navHTML = `
    <nav class="wr-nav" id="wrNav">
      <div class="wr-nav-inner">
        <a class="wr-nav-brand" href="index.html">
          <span class="wr-nav-logo">📖</span>
          <span class="wr-nav-title">${APP_NAME}</span>
        </a>
        <div class="wr-nav-links">
          ${navItems.map(item => {
            const active = page === item.href || page === item.href.split("?")[0];
            return `<a href="${item.href}" class="wr-nav-item${active ? " active" : ""}">
              <span class="wr-nav-icon">${item.icon}</span>
              <span class="wr-nav-label">${item.label}</span>
            </a>`;
          }).join("")}
          <button class="wr-nav-item wr-bell-btn" id="wrBellBtn" onclick="toggleNotifTray()" aria-label="Notifications">
            <span class="wr-nav-icon">🔔</span>
            <span class="wr-nav-label">Alerts</span>
            <span class="wr-bell-badge" id="wrBellBadge" style="display:none;">0</span>
          </button>
          <button class="wr-nav-item wr-signout-btn" onclick="signOut()" aria-label="Sign out" title="Sign out">
            <span class="wr-nav-icon">🚪</span>
            <span class="wr-nav-label">Sign Out</span>
          </button>
        </div>
      </div>
    </nav>
    <div class="wr-nav-spacer"></div>

    <!-- Mobile Bottom Tab Bar -->
    <nav class="wr-tab-bar" id="wrTabBar">
      ${navItems.map(item => {
        const active = page === item.href || page === item.href.split("?")[0];
        return `<a href="${item.href}" class="wr-tab-item${active ? " active" : ""}">
          <span class="wr-tab-icon">${item.icon}</span>
          <span class="wr-tab-label">${item.label}</span>
        </a>`;
      }).join("")}
      <button class="wr-tab-item wr-bell-btn" onclick="toggleNotifTray()" aria-label="Notifications">
        <span class="wr-tab-icon" style="position:relative;">
          🔔
          <span class="wr-bell-badge wr-bell-badge-mobile" id="wrBellBadgeMobile" style="display:none;">0</span>
        </span>
        <span class="wr-tab-label">Alerts</span>
      </button>
    </nav>

    <!-- Notification Tray -->
    <div class="wr-notif-overlay" id="wrNotifOverlay" onclick="closeNotifTray()"></div>
    <div class="wr-notif-tray" id="wrNotifTray">
      <div class="wr-notif-tray-header">
        <h3 class="wr-notif-tray-title">Notifications</h3>
        <button class="wr-notif-close" onclick="closeNotifTray()">✕</button>
      </div>
      <div class="wr-notif-tabs">
        <button class="wr-notif-tab active" id="tabActive" onclick="switchNotifTab('active')">Active</button>
        <button class="wr-notif-tab" id="tabPast" onclick="switchNotifTab('past')">Past</button>
      </div>
      <div class="wr-notif-list" id="wrNotifList">
        <div class="wr-notif-empty">Loading notifications...</div>
      </div>
    </div>

    <!-- Notification Detail Modal -->
    <div class="wr-modal-overlay" id="wrNotifModalOverlay" onclick="closeNotifModal()"></div>
    <div class="wr-modal wr-notif-modal" id="wrNotifModal">
      <div class="wr-modal-header">
        <h3 class="wr-modal-title" id="wrNotifModalTitle"></h3>
        <button class="wr-modal-close" onclick="closeNotifModal()">✕</button>
      </div>
      <div class="wr-modal-body" id="wrNotifModalBody"></div>
      <div class="wr-modal-footer" id="wrNotifModalFooter"></div>
    </div>
  `;

  // Inject nav styles
  if (!document.getElementById("wrNavStyles")) {
    const style = document.createElement("style");
    style.id = "wrNavStyles";
    style.textContent = getNavStyles();
    document.head.appendChild(style);
  }

  // Inject nav HTML at top of body
  const container = document.createElement("div");
  container.id = "wrNavContainer";
  container.innerHTML = navHTML;
  document.body.insertBefore(container, document.body.firstChild);
}

function getNavStyles() {
  return `
    /* ── Nav Bar (Desktop) ── */
    .wr-nav {
      position: fixed;
      top: 0; left: 0; right: 0;
      z-index: 900;
      background: #2D1B4E;
      box-shadow: 0 2px 12px rgba(45,27,78,0.18);
      height: 60px;
    }
    .wr-nav-inner {
      max-width: 1100px;
      margin: 0 auto;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 1.5rem;
    }
    .wr-nav-brand {
      display: flex;
      align-items: center;
      gap: 8px;
      text-decoration: none;
    }
    .wr-nav-logo { font-size: 22px; }
    .wr-nav-title {
      font-family: 'Playfair Display', serif;
      font-size: 18px;
      color: #F7F3FF;
      letter-spacing: 0.01em;
    }
    .wr-nav-links {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .wr-nav-item {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      padding: 6px 12px;
      border-radius: 8px;
      text-decoration: none;
      background: none;
      border: none;
      cursor: pointer;
      transition: background 0.15s;
      position: relative;
    }
    .wr-nav-item:hover { background: rgba(255,255,255,0.08); }
    .wr-nav-item.active { background: rgba(201,168,76,0.18); }
    .wr-nav-icon { font-size: 18px; line-height: 1; }
    .wr-nav-label {
      font-family: 'Nunito Sans', sans-serif;
      font-size: 10px;
      color: #BDB5CC;
      white-space: nowrap;
    }
    .wr-nav-item.active .wr-nav-label { color: #C9A84C; }
    .wr-nav-spacer { height: 60px; }

    /* ── Sign Out Button ── */
    .wr-signout-btn {
      opacity: 0.7;
      transition: opacity 0.15s, background 0.15s !important;
    }
    .wr-signout-btn:hover { opacity: 1 !important; background: rgba(192,57,43,0.15) !important; }

    /* ── Bell Badge ── */
    .wr-bell-badge {
      position: absolute;
      top: 4px; right: 6px;
      background: #C0392B;
      color: #fff;
      font-family: 'Nunito Sans', sans-serif;
      font-size: 9px;
      font-weight: 700;
      min-width: 16px;
      height: 16px;
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 0 3px;
      border: 2px solid #2D1B4E;
    }
    .wr-bell-badge-mobile {
      position: absolute;
      top: -4px; right: -8px;
      border-color: #FAF6EE;
    }

    /* ── Mobile Tab Bar ── */
    .wr-tab-bar {
      display: none;
      position: fixed;
      bottom: 0; left: 0; right: 0;
      z-index: 900;
      background: #2D1B4E;
      box-shadow: 0 -2px 12px rgba(45,27,78,0.18);
      height: 64px;
      padding-bottom: env(safe-area-inset-bottom);
    }
    .wr-tab-item {
      display: flex;
      flex: 1;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 1px;
      text-decoration: none;
      background: none;
      border: none;
      cursor: pointer;
      padding: 6px 2px;
      position: relative;
      min-width: 0;
    }
    .wr-tab-icon { font-size: 18px; line-height: 1; }
    .wr-tab-label {
      font-family: 'Nunito Sans', sans-serif;
      font-size: 8px;
      color: #BDB5CC;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 100%;
    }
    .wr-tab-item.active .wr-tab-label { color: #C9A84C; }

    /* ── Notification Tray ── */
    .wr-notif-overlay {
      display: none;
      position: fixed;
      inset: 0;
      z-index: 950;
      background: rgba(45,27,78,0.3);
    }
    .wr-notif-overlay.open { display: block; }
    .wr-notif-tray {
      position: fixed;
      top: 60px; right: 0;
      width: 380px;
      max-height: calc(100vh - 80px);
      background: #FAF6EE;
      border-left: 1px solid #E8DFC8;
      border-bottom: 1px solid #E8DFC8;
      border-radius: 0 0 0 16px;
      box-shadow: -4px 4px 24px rgba(45,27,78,0.14);
      z-index: 960;
      display: flex;
      flex-direction: column;
      transform: translateX(110%);
      transition: transform 0.28s cubic-bezier(0.4,0,0.2,1);
    }
    .wr-notif-tray.open { transform: translateX(0); }
    .wr-notif-tray-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 1rem 1.25rem 0.75rem;
      border-bottom: 1px solid #E8DFC8;
    }
    .wr-notif-tray-title {
      font-family: 'Playfair Display', serif;
      font-size: 18px;
      color: #2D1B4E;
      margin: 0;
    }
    .wr-notif-close {
      background: none;
      border: none;
      font-size: 16px;
      color: #A0674A;
      cursor: pointer;
      padding: 4px 8px;
      border-radius: 6px;
      transition: background 0.15s;
    }
    .wr-notif-close:hover { background: #EDE4F7; }
    .wr-notif-tabs {
      display: flex;
      padding: 0.5rem 1.25rem 0;
      gap: 8px;
      border-bottom: 1px solid #E8DFC8;
    }
    .wr-notif-tab {
      background: none;
      border: none;
      font-family: 'Nunito Sans', sans-serif;
      font-size: 13px;
      font-weight: 500;
      color: #A0674A;
      padding: 6px 12px;
      border-radius: 8px 8px 0 0;
      cursor: pointer;
      border-bottom: 2px solid transparent;
      transition: all 0.15s;
    }
    .wr-notif-tab.active {
      color: #7B5EA7;
      border-bottom-color: #7B5EA7;
    }
    .wr-notif-list {
      flex: 1;
      overflow-y: auto;
      padding: 0.5rem;
    }
    .wr-notif-empty {
      text-align: center;
      padding: 2rem 1rem;
      font-family: 'Nunito Sans', sans-serif;
      font-size: 14px;
      color: #A0674A;
    }
    .wr-notif-item {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 0.75rem;
      border-radius: 10px;
      cursor: pointer;
      transition: background 0.15s;
      margin-bottom: 2px;
    }
    .wr-notif-item:hover { background: #EDE4F7; }
    .wr-notif-item.unread { background: #F0EAF8; }
    .wr-notif-item.unread:hover { background: #E8DEFA; }
    .wr-notif-item-icon {
      font-size: 20px;
      flex-shrink: 0;
      margin-top: 1px;
    }
    .wr-notif-item-body { flex: 1; min-width: 0; }
    .wr-notif-item-title {
      font-family: 'Nunito Sans', sans-serif;
      font-size: 13px;
      font-weight: 600;
      color: #2D1B4E;
      margin: 0 0 2px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .wr-notif-item-preview {
      font-family: 'Nunito Sans', sans-serif;
      font-size: 12px;
      color: #A0674A;
      margin: 0;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .wr-notif-item-time {
      font-family: 'Nunito Sans', sans-serif;
      font-size: 10px;
      color: #BDB5CC;
      margin: 3px 0 0;
    }
    .wr-unread-dot {
      width: 8px;
      height: 8px;
      background: #7B5EA7;
      border-radius: 50%;
      flex-shrink: 0;
      margin-top: 5px;
    }

    /* ── Notification Detail Modal ── */
    .wr-modal-overlay {
      display: none;
      position: fixed;
      inset: 0;
      z-index: 970;
      background: rgba(45,27,78,0.45);
    }
    .wr-modal-overlay.open { display: block; }
    .wr-modal {
      position: fixed;
      z-index: 980;
      background: #FAF6EE;
      border-radius: 16px;
      box-shadow: 0 8px 40px rgba(45,27,78,0.22);
      display: none;
      flex-direction: column;
      max-height: 80vh;
      overflow: hidden;
    }
    .wr-notif-modal {
      top: 50%; left: 50%;
      transform: translate(-50%, -50%);
      width: min(480px, 94vw);
    }
    .wr-modal.open { display: flex; }
    .wr-modal-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 1.25rem 1.5rem 0.75rem;
      border-bottom: 1px solid #E8DFC8;
    }
    .wr-modal-title {
      font-family: 'Playfair Display', serif;
      font-size: 18px;
      color: #2D1B4E;
      margin: 0;
    }
    .wr-modal-close {
      background: none;
      border: none;
      font-size: 16px;
      color: #A0674A;
      cursor: pointer;
      padding: 4px 8px;
      border-radius: 6px;
    }
    .wr-modal-close:hover { background: #EDE4F7; }
    .wr-modal-body {
      padding: 1.25rem 1.5rem;
      overflow-y: auto;
      font-family: 'Nunito Sans', sans-serif;
      font-size: 14px;
      color: #2D1B4E;
      line-height: 1.6;
    }
    .wr-modal-footer {
      padding: 0.75rem 1.5rem 1.25rem;
      display: flex;
      gap: 8px;
      justify-content: flex-end;
      border-top: 1px solid #E8DFC8;
    }

    /* ── Shared Button Styles ── */
    .wr-btn {
      font-family: 'Nunito Sans', sans-serif;
      font-size: 14px;
      font-weight: 600;
      padding: 10px 20px;
      border-radius: 8px;
      border: none;
      cursor: pointer;
      transition: opacity 0.15s, transform 0.1s;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .wr-btn:hover { opacity: 0.88; }
    .wr-btn:active { transform: scale(0.97); }
    .wr-btn-primary { background: #7B5EA7; color: #FAF6EE; }
    .wr-btn-secondary { background: transparent; color: #7B5EA7; border: 1.5px solid #7B5EA7; }
    .wr-btn-moss { background: #9DC4B0; color: #1A3D2E; }
    .wr-btn-gold { background: #C9A84C; color: #FAF6EE; }
    .wr-btn-danger { background: #C0392B; color: #fff; }
    .wr-btn-sm { font-size: 12px; padding: 6px 14px; }

    /* ── Toast ── */
    .wr-toast-container {
      position: fixed;
      bottom: 80px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 1100;
      display: flex;
      flex-direction: column;
      gap: 8px;
      align-items: center;
      pointer-events: none;
    }
    .wr-toast {
      background: #2D1B4E;
      color: #F7F3FF;
      font-family: 'Nunito Sans', sans-serif;
      font-size: 13px;
      font-weight: 500;
      padding: 10px 20px;
      border-radius: 24px;
      box-shadow: 0 4px 16px rgba(45,27,78,0.22);
      opacity: 0;
      transform: translateY(12px);
      transition: opacity 0.25s, transform 0.25s;
      pointer-events: none;
      white-space: nowrap;
    }
    .wr-toast.show { opacity: 1; transform: translateY(0); }
    .wr-toast.success { background: #9DC4B0; color: #1A3D2E; }
    .wr-toast.error   { background: #C0392B; color: #fff; }
    .wr-toast.gold    { background: #C9A84C; color: #FAF6EE; }

    /* ── Star Rating ── */
    .wr-stars { display: inline-flex; gap: 2px; }
    .wr-star { font-size: 16px; color: #E8DFC8; }
    .wr-star.filled { color: #C9A84C; }

    /* ── Collapsible ── */
    .wr-collapsible-toggle {
      display: flex;
      align-items: center;
      justify-content: space-between;
      cursor: pointer;
      padding: 0.75rem 0;
      font-family: 'Playfair Display', serif;
      font-size: 16px;
      color: #2D1B4E;
      border-bottom: 1px solid #E8DFC8;
      user-select: none;
    }
    .wr-collapsible-arrow {
      font-size: 12px;
      color: #A0674A;
      transition: transform 0.2s;
    }
    .wr-collapsible-toggle.open .wr-collapsible-arrow {
      transform: rotate(180deg);
    }
    .wr-collapsible-body {
      display: none;
      padding: 0.75rem 0;
    }
    .wr-collapsible-body.open { display: block; }

    /* ── Responsive ── */
    @media (max-width: 768px) {
      .wr-nav { display: none; }
      .wr-nav-spacer { height: 0; }
      .wr-tab-bar { display: flex; z-index: 950; }
      .wr-notif-overlay {
        bottom: calc(64px + env(safe-area-inset-bottom));
        z-index: 940;
      }
      .wr-notif-tray {
        top: auto;
        bottom: calc(64px + env(safe-area-inset-bottom));
        right: 0; left: 0;
        width: 100%;
        border-radius: 16px 16px 0 0;
        max-height: 70vh;
        transform: translateY(110%);
        z-index: 945;
      }
      .wr-notif-tray.open { transform: translateY(0); }
      .wr-modal-footer { flex-direction: column; }
      .wr-toast-container { bottom: 80px; }
    }
  `;
}

// ─── Notification Listener ───────────────────────────────────
let _currentNotifTab = "active";
let _activeNotifs  = [];
let _pastNotifs    = [];

function startNotificationListener() {
  if (_notifUnsubscribe) _notifUnsubscribe();

  _notifUnsubscribe = _db
    .collection("notifications")
    .doc(_currentUser.uid)
    .collection("items")
    .orderBy("createdAt", "desc")
    .limit(50)
    .onSnapshot((snap) => {
      _activeNotifs = [];
      _pastNotifs   = [];
      let unread    = 0;

      snap.forEach(doc => {
        const n = { id: doc.id, ...doc.data() };
        if (n.dismissed) {
          _pastNotifs.push(n);
        } else {
          _activeNotifs.push(n);
          if (!n.read) unread++;
        }
      });

      _unreadCount = unread;
      updateBellBadge();
      renderNotifList();
    }, (err) => {
      console.error("Notification listener error:", err);
    });
}

function updateBellBadge() {
  const badge       = document.getElementById("wrBellBadge");
  const badgeMobile = document.getElementById("wrBellBadgeMobile");
  const show        = _unreadCount > 0;
  const label       = _unreadCount > 99 ? "99+" : String(_unreadCount);

  [badge, badgeMobile].forEach(el => {
    if (!el) return;
    el.textContent    = label;
    el.style.display  = show ? "flex" : "none";
  });
}

function renderNotifList() {
  const list = document.getElementById("wrNotifList");
  if (!list) return;

  const notifs = _currentNotifTab === "active" ? _activeNotifs : _pastNotifs;

  if (notifs.length === 0) {
    list.innerHTML = `<div class="wr-notif-empty">${
      _currentNotifTab === "active"
        ? "You're all caught up! 🎉"
        : "No past notifications."
    }</div>`;
    return;
  }

  list.innerHTML = notifs.map(n => `
    <div class="wr-notif-item${!n.read ? " unread" : ""}"
         onclick="openNotifDetail('${n.id}')">
      <div class="wr-notif-item-icon">${getNotifIcon(n.type)}</div>
      <div class="wr-notif-item-body">
        <p class="wr-notif-item-title">${escapeHTML(n.title || "Notification")}</p>
        <p class="wr-notif-item-preview">${escapeHTML(n.body || "")}</p>
        <p class="wr-notif-item-time">${formatRelativeTime(n.createdAt)}</p>
      </div>
      ${!n.read ? '<div class="wr-unread-dot"></div>' : ""}
    </div>
  `).join("");
}

function getNotifIcon(type) {
  const icons = {
    friend_request:  "👤",
    club_invite:     "👥",
    club_admin:      "⭐",
    club_event:      "📅",
    monthly_goal:    "🎯",
    app_admin:       "📢",
    book_lent:       "📚",
    book_update:     "📖",
    message:         "✉️"
  };
  return icons[type] || "🔔";
}

function switchNotifTab(tab) {
  _currentNotifTab = tab;
  document.getElementById("tabActive").classList.toggle("active", tab === "active");
  document.getElementById("tabPast").classList.toggle("active", tab === "past");
  renderNotifList();
}

function toggleNotifTray() {
  const tray    = document.getElementById("wrNotifTray");
  const overlay = document.getElementById("wrNotifOverlay");
  const isOpen  = tray.classList.contains("open");

  if (isOpen) {
    closeNotifTray();
  } else {
    tray.classList.add("open");
    overlay.classList.add("open");
    // Mark active notifications as read
    markNotifsRead();
  }
}

function closeNotifTray() {
  document.getElementById("wrNotifTray")?.classList.remove("open");
  document.getElementById("wrNotifOverlay")?.classList.remove("open");
}

function markNotifsRead() {
  const batch = _db.batch();
  _activeNotifs.forEach(n => {
    if (!n.read) {
      const ref = _db
        .collection("notifications")
        .doc(_currentUser.uid)
        .collection("items")
        .doc(n.id);
      batch.update(ref, { read: true });
    }
  });
  batch.commit().catch(e => console.error("Error marking read:", e));
}

function openNotifDetail(notifId) {
  const notif = [..._activeNotifs, ..._pastNotifs].find(n => n.id === notifId);
  if (!notif) return;

  document.getElementById("wrNotifModalTitle").textContent = notif.title || "Notification";
  document.getElementById("wrNotifModalBody").innerHTML    = `
    <p style="margin:0 0 1rem;color:#A0674A;font-size:12px;">${formatFullDate(notif.createdAt)}</p>
    <div>${notif.bodyHTML || escapeHTML(notif.body || "")}</div>
  `;

  // Footer actions based on type
  const footer = document.getElementById("wrNotifModalFooter");
  footer.innerHTML = buildNotifModalFooter(notif);

  document.getElementById("wrNotifModal").classList.add("open");
  document.getElementById("wrNotifModalOverlay").classList.add("open");

  // Mark as read when opened (but NOT dismissed — stays in active until acted on)
  if (!notif.read) {
    _db.collection("notifications")
      .doc(_currentUser.uid)
      .collection("items")
      .doc(notifId)
      .update({ read: true })
      .catch(e => console.error("Error marking notif read:", e));
    notif.read = true;
  }
}

function buildNotifModalFooter(notif) {
  // Past notifications — show what action was taken, no buttons
  if (notif.dismissed) {
    const label = notif.actionTaken || "Dismissed";
    return `<div style="display:flex;align-items:center;gap:8px;font-size:13px;color:var(--terracotta);">
      <span style="font-size:16px;">✓</span>
      <span>${escapeHTML(label)}</span>
    </div>`;
  }

  // Active notifications — show action buttons
  switch (notif.type) {
    case "friend_request":
      return `
        <button class="wr-btn wr-btn-secondary wr-btn-sm" onclick="declineFriendRequest('${notif.linkedId}','${notif.id}');closeNotifModal()">Decline</button>
        <button class="wr-btn wr-btn-primary wr-btn-sm" onclick="acceptFriendRequest('${notif.linkedId}','${notif.id}');closeNotifModal()">Accept</button>
      `;
    case "club_invite":
      return `
        <button class="wr-btn wr-btn-secondary wr-btn-sm" onclick="declineClubInvite('${notif.linkedId}','${notif.id}');closeNotifModal()">Decline</button>
        <button class="wr-btn wr-btn-moss wr-btn-sm" onclick="acceptClubInvite('${notif.linkedId}','${notif.id}');closeNotifModal()">Join Club</button>
      `;
    case "club_event":
      return `<button class="wr-btn wr-btn-primary wr-btn-sm" onclick="dismissNotif('${notif.id}','Viewed');location.href='club.html?id=${notif.linkedId}'">View Club</button>`;
    case "book_update":
      return `<button class="wr-btn wr-btn-secondary wr-btn-sm" onclick="dismissNotif('${notif.id}','Dismissed');closeNotifModal()">Dismiss</button>
        ${notif.linkedId ? `<button class="wr-btn wr-btn-primary wr-btn-sm" onclick="dismissNotif('${notif.id}','Viewed');location.href='book.html?id=${encodeURIComponent(notif.linkedId)}'">View Book</button>` : ""}`;
    default:
      return `<button class="wr-btn wr-btn-secondary wr-btn-sm" onclick="dismissNotif('${notif.id}','Dismissed');closeNotifModal()">Dismiss</button>`;
  }
}

function closeNotifModal() {
  document.getElementById("wrNotifModal")?.classList.remove("open");
  document.getElementById("wrNotifModalOverlay")?.classList.remove("open");
}

// ─── Notification Writer ─────────────────────────────────────
// Call this from any page to create a notification for a user.
async function createNotification(targetUid, { type, title, body, bodyHTML, linkedId }) {
  try {
    await _db
      .collection("notifications")
      .doc(targetUid)
      .collection("items")
      .add({
        type:         type || "app_admin",
        title:        title || "",
        body:         body  || "",
        bodyHTML:     bodyHTML || null,
        linkedId:     linkedId || null,
        read:         false,
        dismissed:    false,
        createdByUid: _currentUser?.uid || null,
        createdAt:    firebase.firestore.FieldValue.serverTimestamp()
      });
  } catch (e) {
    console.error("Error creating notification:", e);
  }
}

// ─── Friend Actions ──────────────────────────────────────────
// Stub functions — full logic lives in profile.html and friends feature
async function dismissNotif(notifId, actionTaken) {
  if (!notifId || !_currentUser) return;
  try {
    const update = { dismissed: true, read: true };
    if (actionTaken) update.actionTaken = actionTaken;
    await _db.collection("notifications")
      .doc(_currentUser.uid)
      .collection("items")
      .doc(notifId)
      .update(update);
  } catch (e) { console.error("Dismiss notif error:", e); }
}

async function acceptFriendRequest(friendshipId, notifId) {
  try {
    const friendSnap = await _db.collection("friends").doc(friendshipId).get();
    const users = friendSnap.exists ? friendSnap.data().users : [];

    await _db.collection("friends").doc(friendshipId).update({
      status: "accepted",
      acceptedAt: firebase.firestore.FieldValue.serverTimestamp()
    });

    // Maintain friendsList and friendCount on both user docs
    if (users.length === 2) {
      await Promise.all([
        _db.collection("users").doc(users[0]).set({
          friendsList:  firebase.firestore.FieldValue.arrayUnion(users[1]),
          friendCount:  firebase.firestore.FieldValue.increment(1)
        }, { merge: true }),
        _db.collection("users").doc(users[1]).set({
          friendsList:  firebase.firestore.FieldValue.arrayUnion(users[0]),
          friendCount:  firebase.firestore.FieldValue.increment(1)
        }, { merge: true })
      ]);
    }

    if (notifId) await dismissNotif(notifId, "Friend request accepted");
    showToast("Friend request accepted! 🎉", "success");
  } catch (e) {
    showToast("Error accepting request.", "error");
  }
}

async function declineFriendRequest(friendshipId, notifId) {
  try {
    await _db.collection("friends").doc(friendshipId).delete();
    if (notifId) await dismissNotif(notifId, "Friend request declined");
    showToast("Friend request declined.");
  } catch (e) {
    showToast("Error declining request.", "error");
  }
}

async function acceptClubInvite(clubId, notifId) {
  const uid = _currentUser.uid;
  try {
    const profile = _currentUser._profile;

    // Add member doc
    await _db.collection("clubs").doc(clubId)
      .collection("members").doc(uid).set({
        uid,
        displayName: profile?.displayName || "",
        photoURL:    profile?.photoURL    || null,
        role:        "member",
        status:      "active",
        joinedAt:    firebase.firestore.FieldValue.serverTimestamp()
      });

    // Update memberUids on club doc
    await _db.collection("clubs").doc(clubId).update({
      memberUids: firebase.firestore.FieldValue.arrayUnion(uid)
    });

    // Delete the pending invite doc so it clears from the invited list
    try {
      const invitesSnap = await _db
        .collection("clubs").doc(clubId)
        .collection("invites")
        .where("invitedUid", "==", uid)
        .where("status", "==", "pending")
        .limit(1)
        .get();
      if (!invitesSnap.empty) {
        await invitesSnap.docs[0].ref.delete();
      }
    } catch (e) { console.error("Invite cleanup error:", e); }

    if (notifId) await dismissNotif(notifId, "Joined club");
    showToast("You joined the club! 👥", "success");
    setTimeout(() => { location.href = "club.html?id=" + clubId; }, 800);
  } catch (e) {
    console.error("Accept club invite error:", e);
    showToast("Something went wrong joining the club.", "error");
  }
}

async function declineClubInvite(clubId, notifId) {
  try {
    // Delete the pending invite doc so the person can be re-invited
    const invitesSnap = await _db
      .collection("clubs").doc(clubId)
      .collection("invites")
      .where("invitedUid", "==", _currentUser.uid)
      .where("status", "==", "pending")
      .limit(1)
      .get();

    if (!invitesSnap.empty) {
      await invitesSnap.docs[0].ref.delete();
    }
  } catch (e) {
    console.error("Decline invite cleanup error:", e);
  }
  if (notifId) await dismissNotif(notifId, "Invite declined");
  showToast("Invite declined.");
}

// ─── Toast ───────────────────────────────────────────────────
function showToast(message, type = "default") {
  let container = document.getElementById("wrToastContainer");
  if (!container) {
    container = document.createElement("div");
    container.id = "wrToastContainer";
    container.className = "wr-toast-container";
    document.body.appendChild(container);
  }

  const toast = document.createElement("div");
  toast.className = `wr-toast${type !== "default" ? " " + type : ""}`;
  toast.textContent = message;
  container.appendChild(toast);

  requestAnimationFrame(() => {
    toast.classList.add("show");
    setTimeout(() => {
      toast.classList.remove("show");
      setTimeout(() => toast.remove(), 300);
    }, 3000);
  });
}

// ─── Star Rating Renderer (supports half stars) ──────────────
function _ensureStarCSS() {
  if (document.getElementById("wrStarCSS")) return;
  const s = document.createElement("style");
  s.id = "wrStarCSS";
  s.textContent = `
    .wr-rs { position:relative; display:inline-block; line-height:1; letter-spacing:1px; white-space:nowrap; vertical-align:middle; }
    .wr-rs-bg { color:#E4DDF0; }
    .wr-rs-fg { position:absolute; left:0; top:0; overflow:hidden; color:#C9A84C; }
    .wr-star-picker { display:inline-flex; gap:4px; cursor:pointer; user-select:none; align-items:center; }
    .wr-star-pick { position:relative; font-size:28px; color:#E8DFC8; line-height:1; transition:color 0.1s; }
    .wr-star-pick .wr-sp-fg { position:absolute; left:0; top:0; overflow:hidden; width:0; color:#C9A84C; pointer-events:none; }
    .wr-star-pick-val { font-size:13px; font-weight:700; color:var(--terracotta,#9A6B4F); margin-left:6px; min-width:2.2em; }
  `;
  document.head.appendChild(s);
}
// Inline stars as HTML for a numeric rating (e.g. 3.5)
function starsInline(rating) {
  const r = parseFloat(rating);
  if (!(r > 0)) return "";
  _ensureStarCSS();
  const pct = Math.max(0, Math.min(100, r / 5 * 100));
  return `<span class="wr-rs" title="${r} of 5"><span class="wr-rs-bg">★★★★★</span><span class="wr-rs-fg" style="width:${pct}%">★★★★★</span></span>`;
}
function renderStars(rating) { return starsInline(rating); }

// Interactive star picker (tap the left half of a star for a half rating)
// Returns HTML, call initStarPicker() after inserting
function renderStarPicker(containerId, initialRating = 0, onSelect) {
  _ensureStarCSS();
  _starPickerCallbacks[containerId] = onSelect;
  _starPickerValues[containerId]    = parseFloat(initialRating) || 0;
  return `
    <div class="wr-star-picker" id="${containerId}" data-rating="${parseFloat(initialRating) || 0}">
      ${[1,2,3,4,5].map(i => `<span class="wr-star-pick" data-val="${i}">★<span class="wr-sp-fg">★</span></span>`).join("")}
      <span class="wr-star-pick-val"></span>
    </div>
  `;
}

function _paintStarPicker(container, v) {
  container.querySelectorAll(".wr-star-pick").forEach(s => {
    const i = parseInt(s.dataset.val);
    const fill = Math.max(0, Math.min(1, v - (i - 1)));
    s.querySelector(".wr-sp-fg").style.width = (fill * 100) + "%";
  });
  const lab = container.querySelector(".wr-star-pick-val");
  if (lab) lab.textContent = v > 0 ? String(v) : "";
}

// Call this after inserting renderStarPicker HTML into the DOM
function initStarPicker(containerId) {
  const container = document.getElementById(containerId);
  if (!container) return;
  const valAt = (star, ev) => {
    const rect = star.getBoundingClientRect();
    const i = parseInt(star.dataset.val);
    return (ev.clientX - rect.left) < rect.width / 2 ? i - 0.5 : i;
  };
  _paintStarPicker(container, _starPickerValues[containerId] || 0);

  container.querySelectorAll(".wr-star-pick").forEach(star => {
    star.addEventListener("mousemove", ev => _paintStarPicker(container, valAt(star, ev)));
    star.addEventListener("mouseleave", () => _paintStarPicker(container, _starPickerValues[containerId] || 0));
    star.addEventListener("click", ev => {
      let val = valAt(star, ev);
      if (val === (_starPickerValues[containerId] || 0)) val = 0;   // tap the same value again to clear
      _starPickerValues[containerId] = val;
      container.dataset.rating = val;
      _paintStarPicker(container, val);
      if (_starPickerCallbacks[containerId]) _starPickerCallbacks[containerId](val);
    });
  });
}

const _starPickerValues    = {};
const _starPickerCallbacks = {};

// ─── Collapsible Sections ────────────────────────────────────
function initCollapsibles() {
  document.querySelectorAll(".wr-collapsible-toggle").forEach(toggle => {
    toggle.addEventListener("click", () => {
      const bodyId = toggle.dataset.target;
      const body   = document.getElementById(bodyId);
      if (!body) return;
      const isOpen = body.classList.contains("open");
      toggle.classList.toggle("open", !isOpen);
      body.classList.toggle("open", !isOpen);
    });
  });
}

// ─── Book Card HTML ──────────────────────────────────────────
// Reusable book card for search results, library, etc.
function buildBookCard(book, actions = []) {
  const cover = book.coverURL
    ? `<img src="${book.coverURL}" alt="Cover" class="wr-book-cover-img" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'">`
    : "";
  return `
    <div class="wr-book-card" data-book-id="${book.bookId || book.isbn13 || ""}">
      <a href="book.html?id=${book.bookId || book.isbn13 || ""}" class="wr-book-cover-link">
        <div class="wr-book-cover">
          ${cover}
          <div class="wr-book-cover-placeholder" style="${book.coverURL ? "display:none" : ""}">📖</div>
        </div>
      </a>
      <div class="wr-book-info">
        <a href="book.html?id=${book.bookId || book.isbn13 || ""}" class="wr-book-title-link">
          <h3 class="wr-book-title">${escapeHTML(book.title || "Unknown Title")}</h3>
        </a>
        <p class="wr-book-author">${escapeHTML(Array.isArray(book.authors) ? book.authors.join(", ") : (book.author || "Unknown Author"))}</p>
        ${book.averageRating ? renderStars(book.averageRating) : ""}
        <div class="wr-book-actions">
          ${actions.map(a => `<button class="wr-btn wr-btn-sm ${a.class || "wr-btn-primary"}" onclick="${a.onclick}">${a.label}</button>`).join("")}
        </div>
      </div>
    </div>
  `;
}

// ─── Google Books API ────────────────────────────────────────
async function searchGoogleBooks(query) {
  const encoded = encodeURIComponent(query);
  const url     = `https://www.googleapis.com/books/v1/volumes?q=${encoded}&maxResults=20&key=AIzaSyCdPs_QjB6XKHcx3Q18WQcqQezDn8hYVCo`;
  try {
    const res  = await fetch(url);
    const data = await res.json();
    if (!data.items) return [];
    return data.items.map(normalizeGoogleBook);
  } catch (e) {
    console.error("Google Books API error:", e);
    return [];
  }
}

async function searchGoogleBooksTitle(query) {
  // Single query — quota conservation is critical (1000/day limit)
  return searchGoogleBooks(`intitle:${query}`).catch(() => []);
}

async function getGoogleBookByISBN(isbn) {
  const url = `https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}&key=AIzaSyCdPs_QjB6XKHcx3Q18WQcqQezDn8hYVCo`;
  try {
    const res  = await fetch(url);
    const data = await res.json();
    if (data.items?.length) return normalizeGoogleBook(data.items[0]);
  } catch (e) {
    console.error("Google Books ISBN lookup error:", e);
  }
  return await getOpenLibraryByISBN(isbn);
}

async function searchOpenLibraryTitle(query) {
  try {
    const encoded = encodeURIComponent(query);
    const res  = await fetch(`https://openlibrary.org/search.json?title=${encoded}&limit=10&fields=key,title,author_name,isbn,cover_i,first_publish_year,number_of_pages_median,subject`);
    if (!res.ok) return [];
    const data = await res.json();
    return (data.docs || [])
      .filter(d => d.isbn?.length) // only include if has ISBN
      .map(d => {
        const isbn13 = d.isbn?.find(i => i.length === 13) || d.isbn?.[0] || null;
        const cover  = d.cover_i
          ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg`
          : null;
        return {
          bookId:        isbn13,
          googleBooksId: null,
          isbn13,
          isbn10:        d.isbn?.find(i => i.length === 10) || null,
          title:         d.title || "Unknown Title",
          authors:       d.author_name || [],
          description:   "",
          publisher:     "",
          publishedDate: d.first_publish_year?.toString() || "",
          pageCount:     d.number_of_pages_median || null,
          categories:    d.subject?.slice(0, 12) || [],
          coverURL:      cover,
          seriesInfo:    null,
          averageRating: null,
          ratingsCount:  0,
          source:        "openlibrary"
        };
      });
  } catch (e) {
    console.error("Open Library title search error:", e);
    return [];
  }
}

async function getOpenLibraryByISBN(isbn) {
  try {
    const res  = await fetch(`https://openlibrary.org/isbn/${isbn}.json`);
    if (!res.ok) return null;
    const data = await res.json();

    // Fetch work and author details
    const workKey  = data.works?.[0]?.key;
    const authorKey = data.authors?.[0]?.key;

    const [work, author] = await Promise.all([
      workKey  ? fetch(`https://openlibrary.org${workKey}.json`).then(r => r.json()).catch(() => null) : Promise.resolve(null),
      authorKey ? fetch(`https://openlibrary.org${authorKey}.json`).then(r => r.json()).catch(() => null) : Promise.resolve(null)
    ]);

    const title       = data.title || work?.title || "Unknown Title";
    const authorName  = author?.name || "";
    const description = typeof work?.description === "string"
      ? work.description
      : work?.description?.value || "";
    const cover       = data.covers?.[0]
      ? `https://covers.openlibrary.org/b/id/${data.covers[0]}-L.jpg`
      : null;

    return {
      bookId:        isbn,
      googleBooksId: null,
      isbn13:        isbn,
      isbn10:        null,
      title,
      authors:       authorName ? [authorName] : [],
      description,
      publisher:     data.publishers?.[0] || "",
      publishedDate: data.publish_date    || "",
      pageCount:     data.number_of_pages || null,
      categories:    [],
      coverURL:      cover,
      seriesInfo:    null,
      averageRating: null,
      ratingsCount:  0,
      source:        "openlibrary"
    };
  } catch (e) {
    console.error("Open Library ISBN lookup error:", e);
    return null;
  }
}

// ─── Genre Normalization ─────────────────────────────────────
// Only genres from this fixed list are ever stored. Raw category/subject text
// (e.g. Open Library subjects like "Leukemia") is classified into it by keyword.
const GENRE_LIST = [
  "Mystery", "Thriller", "Romance", "Fantasy", "Science Fiction", "Horror",
  "Historical Fiction", "Contemporary Fiction", "Classics", "Young Adult", "Children's",
  "Graphic Novels & Comics", "Poetry & Drama", "Humor",
  "Biography & Memoir", "True Crime", "History", "Self-Help", "Business & Money",
  "Science & Nature", "Health & Wellness", "Religion & Spirituality", "Politics & Society",
  "Cooking & Food", "Travel", "Arts & Hobbies", "LGBTQ+",
  "Fiction", "Nonfiction", "General"
];

// Ordered by priority: earlier rules win the (max 3) genre slots.
// Each rule is tested against ONE raw category string at a time (lowercased).
const GENRE_RULES = [
  ["True Crime",              /true crime/],
  ["Mystery",                 /mystery|detective|whodunit|cozy|crime fiction|police procedural/],
  ["Thriller",                /thriller|suspense|espionage|\bspy\b|legal fiction/],
  ["Romance",                 /romance|love stories|romantic/],
  ["LGBTQ+",                  /lgbt|\bgay\b|lesbian|bisexual|transgender|\bqueer|homosexual|same-sex|nonbinary|non-binary/],
  ["Science Fiction",         /science fiction|sci-?fi|dystopia|cyberpunk|space opera|time travel/],
  ["Fantasy",                 /fantasy|fairy tale|dragons?|wizards?|magic|paranormal|mythology/],
  ["Horror",                  /horror|ghost stor|vampire|supernatural|occult/],
  ["Historical Fiction",      /historical fiction|(historical|war|world war|civil war).*(fiction|novel)|(fiction|novel).*historical/],
  ["Graphic Novels & Comics", /comic|graphic novel|manga/],
  ["Poetry & Drama",          /poetry|poems|\bdrama\b|\bplays?\b/],
  ["Humor",                   /humou?r|comedy|satire/],
  ["Classics",                /classic/],
  ["Contemporary Fiction",    /contemporary|literary|family life|domestic|women'?s fiction|friendship|coming of age|sagas?/],
  ["Biography & Memoir",      /biograph|memoir|autobiograph/],
  ["Self-Help",               /self-?help|self-?improvement|personal (growth|development)|motivation|productivity|habits|parenting|relationships/],
  ["Business & Money",        /business|econom|financ|invest|manag|entrepreneur|marketing|leadership|\bmoney\b/],
  ["Health & Wellness",       /health|fitness|diet|nutrition|wellness|medic|psycholog|mental|mindful/],
  ["Religion & Spirituality", /religio|spiritual|bible|christian|faith|theolog|buddh|islam|jewish|\bgod\b/],
  ["Science & Nature",        /^(?!.*(?:social|political) science).*(?:science(?! fiction)|nature|biolog|physics|chemistry|astronom|mathemat|technolog|computers?|environment|animals|ecolog)/],
  ["Politics & Society",      /politic|social science|sociolog|current events|philosoph|\blaw\b|government|true story|activism/],
  ["Cooking & Food",          /cook|food|recipe|baking|beverage|\bwine\b|drink/],
  ["Travel",                  /travel|guidebook|voyages/],
  ["Arts & Hobbies",          /\bart\b|\barts\b|design|photograph|architecture|music|craft|hobb|garden|sports|games|house|home|pets/],
  ["History",                 /history|ancient|medieval|\bwars?\b/],
  ["Children's",              /juvenile|children|picture book|board book|early reader/],
  ["Young Adult",             /young adult|\bteen/],
];

function normalizeGenres(categories) {
  if (!categories?.length) return [];
  // Flatten "Fiction / Fantasy / Epic" and "a, b" style entries into separate parts
  const parts = [];
  categories.forEach(c => {
    String(c || "").split(/\/|,|;/).forEach(p => { p = p.trim().toLowerCase(); if (p) parts.push(p); });
  });
  if (!parts.length) return [];

  const joined   = parts.join(" | ");
  const hasFic   = /fiction|novel|stories/.test(joined.replace(/non-?fiction/g, ""));
  const hasNon   = /non-?fiction/.test(joined);
  const result   = [];

  for (const [genre, re] of GENRE_RULES) {
    if (result.length >= 3) break;
    const hit = parts.some(p => {
      // "Fiction / Historical / General": the word fiction and "historical" arrive as separate parts
      if (genre === "Historical Fiction" && hasFic && /historical/.test(p)) return true;
      if (!re.test(p)) return false;
      // "History" must not come from a fiction-ish tag (e.g. "Historical fiction")
      if (genre === "History" && /fiction|novel/.test(p)) return false;
      return true;
    });
    if (hit && !result.includes(genre)) result.push(genre);
  }

  if (result.length) return result;
  if (hasFic && !hasNon) return ["Fiction"];
  if (hasNon) return ["Nonfiction"];
  return ["General"];
}

// ── Second pass: infer genres from title + description when categories are too generic ──
// kind: "f" fiction-only, "n" nonfiction-only, "b" either
const GENRE_CUES = [
  ["Mystery", "f", [[/\b(murder|murdered|detective|sleuth|whodunit|homicide|private investigator)\b/, 2], [/\b(investigat\w*|killer|clues?|crime scene|police|missing|disappear\w*)\b/, 1]]],
  ["Thriller", "f", [[/\b(thriller|assassin|espionage|conspiracy|heart-?pounding|pulse-?pounding|psychological suspense|serial killer)\b/, 2], [/\b(suspense|kidnap\w*|hunted|danger\w*|twist\w*|race against)\b/, 1]]],
  ["Romance", "f", [[/\b(romance|love story|falling in love|fall in love|enemies[- ]to[- ]lovers|meet[- ]cute|second chance|swoon\w*)\b/, 2], [/\b(romantic|passion\w*|lovers?|kiss\w*|his heart|her heart|wedding)\b/, 1]]],
  ["LGBTQ+", "b", [[/\b(lgbtq\+?|lgbt|queer|gay|lesbian|bisexual|transgender|nonbinary|non-binary|same-sex|coming out)\b/, 2]]],
  ["Fantasy", "f", [[/\b(wizards?|dragons?|sorcer\w*|fae|faerie|elves|elf|witch(es)?|enchanted|magical kingdom|prophecy)\b/, 2], [/\b(magic\w*|kingdom|realm|quest|sword|throne|curse\w*|spell)\b/, 1]]],
  ["Science Fiction", "f", [[/\b(science fiction|spaceship|starship|galaxy|alien\w*|dystopian?|android|artificial intelligence|time travel|interstellar|cyborg)\b/, 2], [/\b(space|planet\w*|future|robots?|technology|colony|apocalypse)\b/, 1]]],
  ["Horror", "f", [[/\b(horror|haunt\w*|ghosts?|demons?|possess\w*|terrifying|nightmare\w*|macabre)\b/, 2], [/\b(creepy|sinister|blood\w*|dread|evil|monster\w*)\b/, 1]]],
  ["Historical Fiction", "f", [[/\b(world war|victorian|regency|medieval|civil war|18th century|19th century|1[0-9]00s|set in 1[0-9]{3})\b/, 2], [/\b(historical|revolution|empire|during the war|wartime)\b/, 1]]],
  ["Young Adult", "f", [[/\b(high school|teenage\w*|teen\b|seventeen-year-old|sixteen-year-old|fifteen-year-old|ya\b)/, 2], [/\b(coming[- ]of[- ]age|prom|senior year)\b/, 1]]],
  ["Contemporary Fiction", "f", [[/\b(family secrets?|family drama|marriage|divorce|sisters?|brothers?|siblings?|mothers?|daughters?|grief|friendship|motherhood)\b/, 1], [/\b(heartbreaking|moving|emotional|relationships?|small town|secrets?|forgive\w*|loss)\b/, 1]]],
  ["Children's", "b", [[/\b(picture book|bedtime|ages [0-9]|read[- ]aloud|young readers|early reader)\b/, 2]]],
  ["Biography & Memoir", "n", [[/\b(memoir|autobiograph\w*|biograph\w*|life story|true story|his life|her life|my life)\b/, 2], [/\b(growing up|childhood|journey|years as)\b/, 1]]],
  ["True Crime", "n", [[/\b(true crime|serial killer|murder case|cold case|trial)\b/, 2], [/\b(murder\w*|victims?|investigat\w*|killer)\b/, 1]]],
  ["History", "n", [[/\b(historian|history of|world war|ancient|empire|dynasty|civil war|revolution|medieval|centuries)\b/, 2], [/\b(history|historical|century|war)\b/, 1]]],
  ["Self-Help", "n", [[/\b(self-help|personal growth|habits?|mindset|transform your|practical (advice|strategies|steps)|proven (strategies|methods))\b/, 2], [/\b(strategies|productivity|goals?|confidence|achieve|success)\b/, 1]]],
  ["Business & Money", "n", [[/\b(entrepreneur\w*|startup|leadership|business|investing|marketing|wealth|management|economy)\b/, 2], [/\b(career|company|companies|financial|profit|managers?)\b/, 1]]],
  ["Science & Nature", "n", [[/\b(scientists?|biology|physics|neuroscience|astronomy|ecosystem|species|evolution|climate|universe|the natural world)\b/, 2], [/\b(science|scientific|nature|brain|research|discover\w*)\b/, 1]]],
  ["Health & Wellness", "n", [[/\b(mental health|anxiety|depression|therapy|nutrition|healing|trauma|mindfulness|wellness|diet|fitness)\b/, 2], [/\b(health|body|heal|stress|sleep)\b/, 1]]],
  ["Religion & Spirituality", "n", [[/\b(spiritual\w*|prayer|bible|christian\w*|faith|theology|meditation|buddh\w*)\b/, 2], [/\b(god|soul|sacred)\b/, 1]]],
  ["Politics & Society", "n", [[/\b(politic\w*|democracy|racism|feminis\w*|government|social justice|inequality|policy|immigration)\b/, 2], [/\b(society|culture|justice|power|rights)\b/, 1]]],
  ["Cooking & Food", "n", [[/\b(recipes?|cookbook|cooking|baking|kitchen|chef)\b/, 2], [/\b(food|meals?|ingredients?|dishes)\b/, 1]]],
  ["Travel", "n", [[/\b(travel\w*|around the world|road trip|expedition|backpack\w*)\b/, 2], [/\b(journey|trek|adventures?|destinations?)\b/, 1]]],
  ["Humor", "b", [[/\b(hilarious|laugh-out-loud|humou?r|comedian|funny|satir\w*)\b/, 2]]],
  ["Arts & Hobbies", "n", [[/\b(artists?|painting|photograph\w*|gardening|crafts?|knitting|architecture|musician|songwriter)\b/, 2], [/\b(art|music|design)\b/, 1]]],
];
const GENERIC_GENRES = ["Fiction", "Nonfiction", "General"];

function inferGenresFromText(title, description, kindHint) {
  const text = (String(title || "") + " . " + String(description || ""))
    .replace(/<[^>]*>/g, " ").toLowerCase();
  if (text.trim().length < 40) return [];
  const needed = kindHint ? 2 : 3;          // be stricter when we don't know fiction vs nonfiction
  const scored = [];
  for (const [genre, kind, cues] of GENRE_CUES) {
    if (kindHint === "fiction"    && kind === "n") continue;
    if (kindHint === "nonfiction" && kind === "f") continue;
    let score = 0;
    for (const [re, w] of cues) if (re.test(text)) score += w;
    if (score >= needed) scored.push([genre, score]);
  }
  scored.sort((a, b) => b[1] - a[1]);
  return scored.slice(0, 2).map(x => x[0]);
}

// Re-clean genres for a stored book: combine raw categories with whatever genres were saved,
// then (only if that is too generic) look at the title/description for stronger cues.
function reclassifyGenres(categories, existingGenres, title, description) {
  const base = normalizeGenres([...(categories || []), ...(existingGenres || [])]);
  const specific = base.filter(g => !GENERIC_GENRES.includes(g));
  if (specific.length >= 2 || (!title && !description)) return base;

  const kindHint = base.includes("Fiction") ? "fiction" : base.includes("Nonfiction") ? "nonfiction" : null;
  const kindFromSpecific = specific.some(g => ["Mystery","Thriller","Romance","Fantasy","Science Fiction","Horror","Historical Fiction","Contemporary Fiction","Young Adult","Classics"].includes(g)) ? "fiction"
    : specific.some(g => ["Biography & Memoir","True Crime","History","Self-Help","Business & Money","Science & Nature","Health & Wellness","Religion & Spirituality","Politics & Society","Cooking & Food","Travel","Arts & Hobbies"].includes(g)) ? "nonfiction" : null;
  const inferred = inferGenresFromText(title, description, kindFromSpecific || kindHint)
    .filter(g => !specific.includes(g));
  const merged = [...specific, ...inferred].slice(0, 3);
  return merged.length ? merged : base;
}

function normalizeGoogleBook(item) {
  const info    = item.volumeInfo || {};
  const isbns   = info.industryIdentifiers || [];
  const isbn13  = isbns.find(i => i.type === "ISBN_13")?.identifier || null;
  const isbn10  = isbns.find(i => i.type === "ISBN_10")?.identifier || null;
  const cover   = info.imageLinks?.thumbnail?.replace("http://", "https://") || null;

  // Surface series info — check seriesInfo field first, then subtitle
  // (Google often encodes series in the subtitle e.g. "Harry Potter, Book 1")
  let seriesInfo = null;
  if (info.seriesInfo?.bookDisplayNumber) {
    seriesInfo = `Book ${info.seriesInfo.bookDisplayNumber} in series`;
  } else if (info.subtitle) {
    // Many series books have subtitles like "Book 1 of the XYZ series" or "Harry Potter #1"
    const sub = info.subtitle;
    const seriesMatch = sub.match(/book\s+(\d+)/i) || sub.match(/#(\d+)/);
    if (seriesMatch) {
      seriesInfo = `Book ${seriesMatch[1]}${sub.length < 60 ? " — " + sub : ""}`;
    } else if (/series|trilogy|saga|chronicles|sequence/i.test(sub)) {
      seriesInfo = sub;
    }
  }

  return {
    bookId:        isbn13 || item.id,
    googleBooksId: item.id,
    isbn13,
    isbn10,
    title:         info.title         || "Unknown Title",
    authors:       info.authors        || [],
    description:   info.description    || "",
    publisher:     info.publisher      || "",
    publishedDate: info.publishedDate  || "",
    pageCount:     info.pageCount      || null,
    categories:    info.categories     || [],
    genres:        reclassifyGenres(info.categories, [], info.title, info.description),
    coverURL:      cover,
    seriesInfo,
    averageRating: null,
    ratingsCount:  0
  };
}

// ─── Firestore — Book DB ─────────────────────────────────────
// Title + optional author search — uses Google Books field operators
// for precision, then supplements with Open Library
// One author -> inauthor:Name.  Several authors joined with "|" -> every one must match.
function authorClause(author) {
  const names = String(author).split("|").map(n => n.trim()).filter(Boolean);
  return names.length > 1 ? names.map(n => `inauthor:"${n}"`).join(" ") : `inauthor:${names[0] || author}`;
}

async function lookupBookTitleAuthor(title, author = "") {
  const hasTitle  = title.trim().length > 0;
  const hasAuthor = author.trim().length > 0;

  // Build targeted Google Books queries
  let query = "";

  if (hasTitle && hasAuthor) {
    query = `intitle:${title} ${authorClause(author)}`;
  } else if (hasTitle) {
    query = `intitle:${title}`;
  } else if (hasAuthor) {
    query = authorClause(author);
  } else {
    return [];
  }

  const [primary, olResults, internalMap] = await Promise.all([
    searchGoogleBooks(query).catch(() => []),
    hasTitle ? searchOpenLibraryTitle(title).catch(() => []) : Promise.resolve([]),
    (async () => {
      const map = {};
      try {
        const snap = await _db.collection("books")
          .orderBy("addedAt", "desc").limit(200).get();
        const q = (title || author.split("|")[0]).toLowerCase();
        snap.docs.forEach(d => {
          const b = d.data();
          if (
            (b.title  || "").toLowerCase().includes(q) ||
            (b.authors || []).some(a => a.toLowerCase().includes(q))
          ) {
            map[b.isbn13 || b.googleBooksId] = { id: d.id, ...b };
          }
        });
      } catch (e) { /* silent */ }
      return map;
    })()
  ]);

  // Merge all sources, deduped by ISBN/googleBooksId, primary results first
  const seen   = new Set();
  const merged = [];

  for (const book of [...primary, ...olResults]) {
    const key = book.isbn13 || book.googleBooksId;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(internalMap[key] || book);
  }

  // Post-filter: when author is specified, remove results that don't
  // actually have that author (Google's inauthor: is not strict enough)
  let filtered = merged;
  if (hasAuthor) {
    const authorLower  = author.toLowerCase().trim();
    const authorParts  = authorLower.split(/\s+/).filter(w => w.length > 1);

    filtered = merged.filter(book => {
      return (book.authors || []).some(a => {
        const aLower = a.toLowerCase();
        return authorParts.every(part => aLower.includes(part));
      });
    });

    if (filtered.length === 0) {
      try {
        const res  = await fetch(`https://openlibrary.org/search.json?author=${encodeURIComponent(author)}&limit=20&fields=key,title,author_name,isbn,cover_i,first_publish_year,number_of_pages_median`);
        const data = await res.json();
        const olAuthorResults = (data.docs || [])
          .filter(d => (d.author_name || []).some(a =>
            authorParts.every(part => a.toLowerCase().includes(part))
          ))
          .map(d => {
            const isbn13 = d.isbn?.find(i => i.length === 13) || d.isbn?.[0] || null;
            return {
              bookId:        isbn13,
              googleBooksId: null,
              isbn13,
              isbn10:        d.isbn?.find(i => i.length === 10) || null,
              title:         d.title || "Unknown Title",
              authors:       d.author_name || [],
              description:   "",
              publisher:     "",
              publishedDate: d.first_publish_year?.toString() || "",
              pageCount:     d.number_of_pages_median || null,
              categories:    [],
              coverURL:      d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : null,
              seriesInfo:    null,
              averageRating: null,
              ratingsCount:  0,
              source:        "openlibrary"
            };
          })
          .filter(b => b.isbn13);

        if (olAuthorResults.length > 0) filtered = olAuthorResults;
      } catch (e) {
        console.error("Open Library author fallback error:", e);
      }
    }
  }

  return filtered;
}

async function lookupBook(query, type = "text") {
  // ISBN search — check Firestore first, it's exact match so no need for Google
  if (type === "isbn") {
    try {
      const snap = await _db.collection("books")
        .where("isbn13", "==", query).limit(1).get();
      if (!snap.empty) return [{ id: snap.docs[0].id, ...snap.docs[0].data() }];
    } catch (e) { console.error("ISBN DB search error:", e); }
    const result = await getGoogleBookByISBN(query);
    return result ? [result] : [];
  }

  // Text search — hit Google Books and Open Library in parallel
  const [apiResults, olResults, internalMap] = await Promise.all([
    searchGoogleBooksTitle(query).catch(() => []),
    searchOpenLibraryTitle(query).catch(() => []),
    (async () => {
      const map = {};
      try {
        const snap = await _db.collection("books")
          .orderBy("addedAt", "desc").limit(200).get();
        const q = query.toLowerCase();
        snap.docs.forEach(d => {
          const b = d.data();
          if (
            (b.title  || "").toLowerCase().includes(q) ||
            (b.authors || []).some(a => a.toLowerCase().includes(q))
          ) {
            map[b.isbn13 || b.googleBooksId] = { id: d.id, ...b };
          }
        });
      } catch (e) { console.error("Internal DB search error:", e); }
      return map;
    })()
  ]);

  // Merge: Google Books first, then add Open Library results not already present
  const seenKeys = new Set();
  const googleMerged = apiResults.map(book => {
    const key = book.isbn13 || book.googleBooksId;
    if (key) seenKeys.add(key);
    return internalMap[key] || book;
  });

  // Add Open Library results that weren't in Google Books, checking Firestore too
  const olMerged = olResults
    .filter(book => {
      const key = book.isbn13;
      if (!key || seenKeys.has(key)) return false;
      seenKeys.add(key);
      return true;
    })
    .map(book => internalMap[book.isbn13] || book);

  return [...googleMerged, ...olMerged];
}

// Returns the shared record if an admin has verified it (so callers use it instead of
// fresher-but-unverified data); otherwise saves the book and returns null.
async function saveBookToDb(book) {
  if (!book.bookId) return null;
  try {
    // Admin-verified records are never overwritten by search results or refreshes
    const existing = await _db.collection("books").doc(book.bookId).get();
    if (existing.exists && existing.data().adminVerified) return { id: existing.id, ...existing.data() };
  } catch (e) { /* fall through and try to save */ }
  try {
    await _db.collection("books").doc(book.bookId).set({
      bookId:        book.bookId,
      googleBooksId: book.googleBooksId || null,
      isbn13:        book.isbn13  || null,
      isbn10:        book.isbn10  || null,
      title:         book.title   || "",
      authors:       book.authors || [],
      description:   book.description   || "",
      publisher:     book.publisher     || "",
      publishedDate: book.publishedDate || "",
      pageCount:     book.pageCount     || null,
      categories:    book.categories    || [],
      genres:        reclassifyGenres(book.categories, book.genres, book.title, book.description),
      seriesInfo:    book.seriesInfo    || null,
      coverURL:      book.coverURL      || null,
      averageRating: book.averageRating || null,
      ratingsCount:  book.ratingsCount  || 0,
      addedAt:       firebase.firestore.FieldValue.serverTimestamp(),
      addedByUid:    _currentUser?.uid || null,
      ...(book.manual ? { manual: true } : {})
    }, { merge: true });
  } catch (e) {
    console.error("Error saving book to DB:", e);
  }
  return null;
}

// ─── User Book Actions ───────────────────────────────────────
// Returns true on success, false on error, and null if the user cancelled the
// "you may already have this book" prompt.  opts.skipDupeCheck bypasses the prompt (scan mode).
async function addBookToUserCollection(book, flags = {}, opts = {}) {
  if (!_currentUser || !book.bookId) return false;

  if (flags.inLibrary === true && !opts.skipDupeCheck) {
    try {
      const all  = await fetchAllUserBooks();
      const mine = all.find(u => u.id === book.bookId);
      if (!(mine && mine.inLibrary)) {
        const matches = findDuplicatesOf(book, all);
        if (matches.length && !(await dupePromptDialog(book, matches))) return null;
      }
    } catch (e) { console.error("Duplicate check error:", e); }
  }

  // Ensure book exists in global DB. If an admin has verified it, use the verified details
  // for this user's copy instead of whatever the search result said.
  const verified = await saveBookToDb(book);
  if (verified) {
    book = { ...book,
      title: verified.title, authors: verified.authors, author: undefined,
      isbn13: verified.isbn13 || null, isbn10: verified.isbn10 || null,
      coverURL: verified.coverURL || null, genres: verified.genres || [], categories: verified.categories || [],
      description: verified.description };
  }

  const ref = _db
    .collection("users")
    .doc(_currentUser.uid)
    .collection("books")
    .doc(book.bookId);

  try {
    // Build the update — only include flag fields that were explicitly passed
    // so we never accidentally overwrite existing flags with false
    const data = {
      bookId:    book.bookId,
      isbn:      book.isbn13  || book.isbn10 || null,
      title:     book.title   || "",
      author:    Array.isArray(book.authors) ? book.authors.join(", ") : (book.author || ""),
      coverURL:  book.coverURL || null,
      genres:    reclassifyGenres(book.categories, book.genres, book.title, book.description),
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    };

    // Only set these if explicitly provided in flags
    if (flags.inLibrary  !== undefined) data.inLibrary  = flags.inLibrary;
    if (flags.onReadList !== undefined) data.onReadList = flags.onReadList;
    if (flags.onWishlist !== undefined) data.onWishlist = flags.onWishlist;
    if (flags.onTBR      !== undefined) data.onTBR      = flags.onTBR;
    if (flags.tbrNeedsAcquisition !== undefined) data.tbrNeedsAcquisition = flags.tbrNeedsAcquisition;

    // Only set these on first add (merge:true won't overwrite existing arrays)
    const snap = await ref.get();
    if (flags.inLibrary === true && !(snap.exists && snap.data().inLibrary)) {
      data.libraryAddedMs = Date.now();
    }
    if (flags.onWishlist === true && !(snap.exists && snap.data().onWishlist)) {
      data.wishlistAddedMs = Date.now();
    }
    if (!snap.exists) {
      data.readingSessions = [];
      data.lendingHistory  = [];
      data.clubReads       = [];
      data.addedAt         = firebase.firestore.FieldValue.serverTimestamp();
    }

    await ref.set(data, { merge: true });
    return true;
  } catch (e) {
    console.error("Error adding book to user collection:", e);
    return false;
  }
}

async function getUserBook(bookId) {
  if (!_currentUser) return null;
  try {
    const snap = await _db
      .collection("users")
      .doc(_currentUser.uid)
      .collection("books")
      .doc(bookId)
      .get();
    return snap.exists ? { id: snap.id, ...snap.data() } : null;
  } catch (e) {
    console.error("Error fetching user book:", e);
    return null;
  }
}

// ─── Utility Functions ───────────────────────────────────────
function escapeHTML(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function formatRelativeTime(timestamp) {
  if (!timestamp) return "";
  const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
  const now   = new Date();
  const diffMs = now - date;
  const diffM  = Math.floor(diffMs / 60000);
  const diffH  = Math.floor(diffMs / 3600000);
  const diffD  = Math.floor(diffMs / 86400000);

  if (diffM < 1)  return "just now";
  if (diffM < 60) return `${diffM}m ago`;
  if (diffH < 24) return `${diffH}h ago`;
  if (diffD < 7)  return `${diffD}d ago`;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function formatFullDate(timestamp) {
  if (!timestamp) return "";
  const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
  return date.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function formatDateInput(dateStr) {
  if (!dateStr) return "";
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function generateId() {
  return _db ? _db.collection("_").doc().id : Math.random().toString(36).slice(2);
}

function getFriendshipId(uid1, uid2) {
  return [uid1, uid2].sort().join("_");
}

// ─── Sign Out ─────────────────────────────────────────────────
async function signOut() {
  try {
    if (_notifUnsubscribe) _notifUnsubscribe();
    await _auth.signOut();
    location.href = "login.html";
  } catch (e) {
    console.error("Sign out error:", e);
  }
}

// ─── Cloudflare Worker Caller ────────────────────────────────
async function callWorker(action, data = {}) {
  try {
    const res = await fetch(WORKER_URL, {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify({ action, ...data })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      console.error("Worker error response:", err);
      return { error: err.error || "Worker error" };
    }
    return await res.json();
  } catch (e) {
    console.error("Worker call failed:", e);
    return { error: e.message };
  }
}

// ─── Expose globals ──────────────────────────────────────────
// These need to be on window so HTML event handlers can reach them
window.toggleNotifTray    = toggleNotifTray;
window.closeNotifTray     = closeNotifTray;
window.switchNotifTab     = switchNotifTab;
window.openNotifDetail    = openNotifDetail;
window.closeNotifModal    = closeNotifModal;
window.acceptFriendRequest  = acceptFriendRequest;
window.declineFriendRequest = declineFriendRequest;
window.acceptClubInvite     = acceptClubInvite;
window.declineClubInvite    = declineClubInvite;
window.dismissNotif         = dismissNotif;
window.signOut            = signOut;

// ─── Exported API ────────────────────────────────────────────
// ═════════════════════════════════════════════════════════════
// ─── Duplicate Detection, Review & Merge ─────────────────────
// ═════════════════════════════════════════════════════════════
const DUPE_CSS = `
.dp-overlay{position:fixed;inset:0;background:rgba(45,27,78,.5);z-index:2500;display:flex;align-items:center;justify-content:center;padding:12px;}
.dp-modal{background:#fff;border-radius:24px;width:min(640px,100%);max-height:90vh;display:flex;flex-direction:column;overflow:hidden;font-family:'Nunito Sans',sans-serif;color:var(--deep-plum,#2D1B4E);}
.dp-small{width:min(460px,100%);}
.dp-head{padding:1.1rem 1.4rem .6rem;}
.dp-head h3{font-family:'Playfair Display',serif;font-size:19px;margin:0 0 4px;}
.dp-head p{font-size:13px;margin:0;color:var(--terracotta,#8A6F8E);line-height:1.45;}
.dp-body{overflow-y:auto;padding:.4rem 1.4rem 1rem;flex:1;}
.dp-foot{padding:.8rem 1.4rem 1.1rem;border-top:1px solid var(--border,#E5DEEA);display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;}
.dp-btn{font-family:'Nunito Sans',sans-serif;font-size:13px;font-weight:700;padding:9px 16px;border-radius:8px;cursor:pointer;border:1.5px solid var(--border,#E5DEEA);background:#fff;color:var(--deep-plum,#2D1B4E);}
.dp-primary{background:var(--amethyst,#6B3FA0);border-color:var(--amethyst,#6B3FA0);color:#FAF6EE;}
.dp-danger{background:#B3261E;border-color:#B3261E;color:#fff;}
.dp-btn:disabled{opacity:.5;cursor:not-allowed;}
.dp-group{border:1.5px solid var(--border,#E5DEEA);border-radius:16px;padding:12px;margin-bottom:10px;}
.dp-covers{display:flex;gap:8px;margin-bottom:8px;}
.dp-cover{width:52px;height:78px;border-radius:5px;object-fit:cover;background:var(--lavender-mist,#EDE4F7);flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:20px;}
.dp-title{font-family:'Playfair Display',serif;font-size:15px;line-height:1.3;}
.dp-meta{font-size:12px;color:var(--terracotta,#8A6F8E);margin-top:2px;line-height:1.4;}
.dp-row-actions{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;}
.dp-bookrow{display:flex;gap:10px;align-items:flex-start;padding:8px 0;border-bottom:1px solid var(--border,#E5DEEA);}
.dp-bookrow:last-child{border-bottom:none;}
.dp-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;}
.dp-col{border:1.5px solid var(--border,#E5DEEA);border-radius:14px;padding:10px;font-size:12.5px;line-height:1.5;}
.dp-col h4{margin:6px 0 2px;font-size:13px;}
.dp-sess{background:var(--lavender-mist,#EDE4F7);border-radius:8px;padding:6px 8px;margin:4px 0;font-size:12px;}
.dp-sec{margin:14px 0 4px;font-size:12px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--amethyst,#6B3FA0);}
.dp-opt{display:flex;gap:10px;align-items:flex-start;padding:8px;border:1.5px solid var(--border,#E5DEEA);border-radius:12px;margin:6px 0;cursor:pointer;font-size:13px;}
.dp-opt input{margin-top:3px;flex-shrink:0;}
.dp-opt:has(input:checked){border-color:var(--amethyst,#6B3FA0);background:var(--lavender-mist,#EDE4F7);}
.dp-warn{background:#FDECEA;border:1.5px solid #F5C2BE;color:#7A1C16;border-radius:12px;padding:10px 12px;font-size:13px;line-height:1.5;margin:8px 0;}
.dp-warn ul{margin:6px 0 0 18px;padding:0;}
.dp-empty{text-align:center;padding:2rem 1rem;color:var(--terracotta,#8A6F8E);font-size:14px;}
@media (max-width:600px){.dp-overlay{padding:0;align-items:flex-end;}.dp-modal{border-radius:24px 24px 0 0;max-height:94vh;width:100%;}}
`;

function injectDupeCSS() {
  if (document.getElementById("wr-dupe-css")) return;
  const st = document.createElement("style");
  st.id = "wr-dupe-css";
  st.textContent = DUPE_CSS;
  document.head.appendChild(st);
}

// ── Matching ─────────────────────────────────────────────────
function dupeNorm(s) { return titleSortKey(s).replace(/[^a-z0-9]+/g, ""); }

function dupeTitleParts(title) {
  let t = String(title || "").toLowerCase().replace(/\(.*?\)|\[.*?\]/g, " ");
  // Strip edition labels ("Collector's Edition", "10th Anniversary Edition", ...) but nothing else
  t = t.replace(/[,:\-–—]?\s*\b(?:(?:collector'?s|collectors|special|anniversary|deluxe|illustrated|limited|signed|exclusive|international|revised|updated|expanded|reissue|tie-?in|movie|tv|netflix|paperback|hardcover|new|first|final|\d+(?:st|nd|rd|th)|us|uk|ya|teen|large print|unabridged|abridged|annotated|enhanced|complete)\s+){1,3}edition\b/g, " ");
  t = t.replace(/\bedition\b/g, " ");
  const hasSub = /[:–—]| - /.test(t);
  const main   = t.split(/[:–—]| - /)[0];
  return { full: dupeNorm(t), main: dupeNorm(main), hasSub };
}

function dupeAuthorKey(author) {
  const first = String(author || "").split(/,|;|&| and /i)[0].trim().toLowerCase();
  if (!first) return "";
  const words = first.replace(/\./g, ". ").split(/\s+/).filter(Boolean);
  const suffixes = new Set(["jr.", "jr", "sr.", "sr", "ii", "iii", "iv", "md", "phd"]);
  while (words.length > 1 && suffixes.has(words[words.length - 1])) words.pop();
  const last = words[words.length - 1].replace(/[^a-z]/g, "");
  const init = words[0].replace(/[^a-z]/g, "").charAt(0);
  return last ? last + "|" + init : "";
}

function dupeTitlesMatch(a, b) {
  return !!a.full && !!b.full && (a.full === b.full ||
    (!b.hasSub && a.main === b.full) || (!a.hasSub && b.main === a.full));
}

function dupeIsCandidate(b) {
  return !!(b.inLibrary || b.onTBR || (b.readingSessions && b.readingSessions.length));
}

function dupePairIgnored(a, b) {
  return (a.notDuplicateOf || []).includes(b.id) || (b.notDuplicateOf || []).includes(a.id);
}

// Returns an array of groups; each group is an array of 2+ user-book docs ({id, ...data})
function findDuplicateGroups(books) {
  const items = (books || []).filter(dupeIsCandidate)
    .map(b => ({ b, t: dupeTitleParts(b.title), a: dupeAuthorKey(b.author) }))
    .filter(x => x.t.full && x.a);
  const parent = items.map((_, i) => i);
  const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const buckets = {};
  items.forEach((x, i) => { (buckets[x.a] = buckets[x.a] || []).push(i); });
  Object.values(buckets).forEach(idxs => {
    for (let i = 0; i < idxs.length; i++) for (let j = i + 1; j < idxs.length; j++) {
      const A = items[idxs[i]], B = items[idxs[j]];
      if (A.b.id !== B.b.id && dupeTitlesMatch(A.t, B.t) && !dupePairIgnored(A.b, B.b)) {
        parent[find(idxs[i])] = find(idxs[j]);
      }
    }
  });
  const comps = {};
  items.forEach((x, i) => { (comps[find(i)] = comps[find(i)] || []).push(x.b); });
  return Object.values(comps).filter(g => g.length > 1);
}

// Library books that look like a different edition of a book about to be added
function findDuplicatesOf(book, userBooks) {
  const author = Array.isArray(book.authors) ? book.authors.join(", ") : (book.author || "");
  const t = dupeTitleParts(book.title), a = dupeAuthorKey(author);
  if (!t.full || !a) return [];
  return (userBooks || []).filter(u => u.id !== book.bookId && u.inLibrary &&
    dupeAuthorKey(u.author) === a && dupeTitlesMatch(t, dupeTitleParts(u.title)) &&
    !(u.notDuplicateOf || []).includes(book.bookId));
}

async function fetchAllUserBooks() {
  const snap = await _db.collection("users").doc(_currentUser.uid).collection("books").get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

// ── Small helpers ────────────────────────────────────────────
function dpDate(d) {
  if (!d) return "";
  const x = typeof d === "string" ? new Date(d + "T12:00:00") : new Date(tsMillis(d));
  return isNaN(x) ? "" : x.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function dpCover(b) {
  return b.coverURL
    ? `<img class="dp-cover" src="${escapeHTML(b.coverURL)}" alt="" loading="lazy" onerror="this.outerHTML='<div class=&quot;dp-cover&quot;>📖</div>'">`
    : `<div class="dp-cover">📖</div>`;
}

function dpAddedLabel(b) {
  const ms = libraryAddedMillis(b);
  return ms ? dpDate({ seconds: ms / 1000 }) : "";
}

function dpSessionLabel(s) {
  const status = s.dnf ? "DNF" : s.completed ? "Completed" : "In progress";
  const dates  = [s.startDate && ("Started " + dpDate(s.startDate)), s.endDate && ("Finished " + dpDate(s.endDate))].filter(Boolean).join(" · ");
  const bits   = [status, dates, s.format === "listened" ? "Audiobook" : "", s.rating ? "★ " + s.rating : ""].filter(Boolean);
  const rev    = s.review ? `<div style="opacity:.8;margin-top:2px;">“${escapeHTML(String(s.review).slice(0, 110))}${String(s.review).length > 110 ? "…" : ""}”</div>` : "";
  return `${escapeHTML(bits.join(" · "))}${rev}`;
}

function dpOverlay() {
  injectDupeCSS();
  const ov = document.createElement("div");
  ov.className = "dp-overlay";
  document.body.appendChild(ov);
  document.body.style.overflow = "hidden";
  return ov;
}

function dpClose(ov) {
  ov.remove();
  if (!document.querySelector(".dp-overlay")) document.body.style.overflow = "";
}

// ── Prompt when adding another edition ───────────────────────
function dupePromptDialog(book, matches) {
  return new Promise(resolve => {
    const ov = dpOverlay();
    ov.innerHTML = `
      <div class="dp-modal dp-small">
        <div class="dp-head">
          <h3>You may already have this book</h3>
          <p>A different version of <strong>${escapeHTML(book.title || "this book")}</strong> is already in your library:</p>
        </div>
        <div class="dp-body">
          ${matches.map(m => `<div class="dp-bookrow">${dpCover(m)}<div>
            <div class="dp-title">${escapeHTML(m.title || "")}</div>
            <div class="dp-meta">${escapeHTML(m.author || "")}${m.isbn ? " · ISBN " + escapeHTML(m.isbn) : ""}${dpAddedLabel(m) ? "<br>Added " + dpAddedLabel(m) : ""}</div>
          </div></div>`).join("")}
          <p class="dp-meta" style="margin-top:10px;">You can still add this one, and merge the two later from <strong>View duplicates</strong> in your library.</p>
        </div>
        <div class="dp-foot">
          <button class="dp-btn" data-act="cancel">Cancel</button>
          <button class="dp-btn dp-primary" data-act="add">Add anyway</button>
        </div>
      </div>`;
    const done = v => { dpClose(ov); resolve(v); };
    ov.addEventListener("click", e => {
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (act === "add") done(true);
      else if (act === "cancel" || e.target === ov) done(false);
    });
  });
}

// ── Duplicates modal: list → details → merge → confirm ───────
// opts: { filterGroups(groups)->groups, title, intro, quietIfEmpty, onChange() }
async function openDuplicatesModal(opts = {}) {
  if (!_currentUser) return;
  let books;
  try { books = await fetchAllUserBooks(); } catch (e) { console.error(e); showToast("Couldn't load your books.", "error"); return; }
  const compute = () => {
    let g = findDuplicateGroups(books);
    return opts.filterGroups ? opts.filterGroups(g) : g;
  };
  if (opts.quietIfEmpty && !compute().length) return;

  const ov = dpOverlay();
  const st = { view: "list", group: null, extras: {}, form: null, changed: false };

  const close = async () => {
    dpClose(ov);
    if (st.changed && opts.onChange) { try { await opts.onChange(); } catch (e) { console.error(e); } }
  };

  const render = () => {
    if (st.view === "list")    return renderList();
    if (st.view === "details") return renderDetails();
    if (st.view === "merge")   return renderMerge();
    if (st.view === "confirm") return renderConfirm();
  };

  // ---------- list ----------
  function renderList() {
    const groups = compute();
    ov.innerHTML = `
      <div class="dp-modal">
        <div class="dp-head"><h3>${escapeHTML(opts.title || "Possible duplicates")}</h3>
          <p>${escapeHTML(opts.intro || "These books share a title and author but have different ISBNs. Review any you think are the same book.")}</p></div>
        <div class="dp-body">
          ${groups.length ? groups.map((g, i) => `
            <div class="dp-group">
              <div class="dp-covers">${g.map(dpCover).join("")}</div>
              <div class="dp-title">${escapeHTML(g[0].title || "")}</div>
              <div class="dp-meta">${escapeHTML(g[0].author || "")} · ${g.length} copies</div>
              <div class="dp-row-actions">
                <button class="dp-btn dp-primary" data-act="review" data-i="${i}">Review Details</button>
                <button class="dp-btn" data-act="ignore" data-i="${i}">Not a duplicate</button>
              </div>
            </div>`).join("") : `<div class="dp-empty">🎉 No possible duplicates found.</div>`}
        </div>
        <div class="dp-foot"><button class="dp-btn" data-act="close">Close</button></div>
      </div>`;
    st.listGroups = groups;
  }

  // ---------- details ----------
  async function loadExtras(group) {
    const uid = _currentUser.uid;
    await Promise.all(group.map(async b => {
      if (st.extras[b.id]) return;
      const [g, r] = await Promise.all([
        _db.collection("books").doc(b.id).get().catch(() => null),
        _db.collection("books").doc(b.id).collection("reviews").doc(uid).get().catch(() => null)
      ]);
      st.extras[b.id] = { global: g && g.exists ? g.data() : {}, review: r && r.exists ? r.data() : null };
    }));
  }

  function bookColumn(b) {
    const x = st.extras[b.id] || { global: {}, review: null };
    const sessions = b.readingSessions || [];
    const flags = [b.inLibrary && "In library", b.onTBR && "TBR", b.onWishlist && "Wishlist"].filter(Boolean).join(" · ");
    return `<div class="dp-col">
      <div style="display:flex;gap:10px;">${dpCover(b)}<div>
        <div class="dp-title">${escapeHTML(b.title || "")}</div>
        <div class="dp-meta">${escapeHTML(b.author || "")}</div></div></div>
      <div style="margin-top:8px;">
        <div><strong>ISBN:</strong> ${escapeHTML(b.isbn || x.global.isbn13 || x.global.isbn10 || "—")}</div>
        <div><strong>Pages:</strong> ${x.global.pageCount || "—"}</div>
        ${x.global.publisher ? `<div><strong>Publisher:</strong> ${escapeHTML(x.global.publisher)}</div>` : ""}
        <div><strong>Added to library:</strong> ${dpAddedLabel(b) || "—"}</div>
        <div><strong>Status:</strong> ${escapeHTML(flags || "—")}</div>
        <h4>Reading sessions (${sessions.length})</h4>
        ${sessions.length ? sessions.map(s => `<div class="dp-sess">${dpSessionLabel(s)}</div>`).join("") : `<div class="dp-meta">None</div>`}
        ${x.review ? `<h4>Public review</h4><div class="dp-sess">${x.review.rating ? starsInline(x.review.rating) + " " : ""}${escapeHTML(String(x.review.review || "").slice(0, 160))}</div>` : ""}
        ${(b.lendingHistory || []).length ? `<h4>Lending history (${b.lendingHistory.length})</h4>` : ""}
        ${(b.clubReads || []).length ? `<h4>Book club reads (${b.clubReads.length})</h4>` : ""}
      </div></div>`;
  }

  async function showDetails(group) {
    st.group = group;
    ov.innerHTML = `<div class="dp-modal"><div class="dp-head"><h3>Loading…</h3></div></div>`;
    await loadExtras(group);
    st.view = "details";
    render();
  }

  function renderDetails() {
    ov.innerHTML = `
      <div class="dp-modal">
        <div class="dp-head"><h3>Review details</h3>
          <p>Compare the copies side by side. Merge them to keep just one record.</p></div>
        <div class="dp-body"><div class="dp-cols">${st.group.map(bookColumn).join("")}</div></div>
        <div class="dp-foot">
          <button class="dp-btn" data-act="back">← Back</button>
          <button class="dp-btn" data-act="ignoreGroup">Not a duplicate</button>
          <button class="dp-btn dp-primary" data-act="toMerge">Merge…</button>
        </div>
      </div>`;
  }

  // ---------- merge form ----------
  function defaultKeepId(group) {
    const score = b => (b.coverURL ? 4 : 0) + (b.readingSessions || []).length + (b.inLibrary ? 1 : 0);
    return [...group].sort((a, b) => score(b) - score(a))[0].id;
  }

  function renderMerge() {
    const g = st.group;
    const f = st.form || (st.form = { keep: defaultKeepId(g) });
    const sessList = [];
    g.forEach(b => (b.readingSessions || []).forEach((s, i) => sessList.push({ b, s, i })));
    sessList.sort((a, b) => String(b.s.endDate || b.s.startDate || "").localeCompare(String(a.s.endDate || a.s.startDate || "")));
    const lend = [], clubs = [];
    g.forEach(b => {
      (b.lendingHistory || []).forEach((l, i) => lend.push({ b, l, i }));
      (b.clubReads || []).forEach((c, i) => clubs.push({ b, c, i }));
    });
    const titles  = [...new Set(g.map(b => b.title || "").filter(Boolean))];
    const authors = [...new Set(g.map(b => b.author || "").filter(Boolean))];
    const revBooks = g.filter(b => st.extras[b.id]?.review);
    const edLabel = b => `${b.isbn ? "ISBN " + escapeHTML(b.isbn) : "No ISBN"}${dpAddedLabel(b) ? " · added " + dpAddedLabel(b) : ""}`;

    ov.innerHTML = `
      <div class="dp-modal">
        <div class="dp-head"><h3>Merge copies</h3>
          <p>Choose what to keep. Anything you leave unchecked is deleted when you merge.</p></div>
        <div class="dp-body" id="dpMergeForm">
          <div class="dp-sec">Which version stays in your library?</div>
          <p class="dp-meta">Its cover and ISBN become the record you keep.</p>
          ${g.map(b => `<label class="dp-opt"><input type="radio" name="keep" value="${escapeHTML(b.id)}" ${f.keep === b.id ? "checked" : ""}>
            ${dpCover(b)}<div><div class="dp-title">${escapeHTML(b.title || "")}</div><div class="dp-meta">${escapeHTML(b.author || "")}<br>${edLabel(b)}</div></div></label>`).join("")}

          ${titles.length > 1 ? `<div class="dp-sec">Title</div>${titles.map((t, i) => `<label class="dp-opt"><input type="radio" name="title" value="${i}" ${i === 0 ? "checked" : ""}>${escapeHTML(t)}</label>`).join("")}` : ""}
          ${authors.length > 1 ? `<div class="dp-sec">Author</div>${authors.map((t, i) => `<label class="dp-opt"><input type="radio" name="author" value="${i}" ${i === 0 ? "checked" : ""}>${escapeHTML(t)}</label>`).join("")}` : ""}

          <div class="dp-sec">Reading sessions to keep</div>
          ${sessList.length ? sessList.map(({ b, s, i }) => `<label class="dp-opt"><input type="checkbox" data-sess="${escapeHTML(b.id)}|${i}" checked>
            <div>${dpSessionLabel(s)}<div class="dp-meta">From ISBN ${escapeHTML(b.isbn || "—")}</div></div></label>`).join("") : `<p class="dp-meta">No reading sessions on either copy.</p>`}

          ${revBooks.length ? `<div class="dp-sec">Public review — keep one</div>
            ${revBooks.map((b, i) => { const r = st.extras[b.id].review; return `<label class="dp-opt"><input type="radio" name="review" value="${escapeHTML(b.id)}" ${i === 0 ? "checked" : ""}>
              <div>${r.rating ? starsInline(r.rating) + " " : ""}${escapeHTML(String(r.review || "(rating only)").slice(0, 160))}<div class="dp-meta">From ISBN ${escapeHTML(b.isbn || "—")}</div></div></label>`; }).join("")}
            <label class="dp-opt"><input type="radio" name="review" value="none">Don't keep a public review</label>` : ""}

          ${lend.length ? `<div class="dp-sec">Lending history to keep</div>${lend.map(({ b, l, i }) => `<label class="dp-opt"><input type="checkbox" data-lend="${escapeHTML(b.id)}|${i}" checked>
            <div>Lent to ${escapeHTML(l.borrowerName || "someone")}${l.lentDate ? " · " + escapeHTML(dpDate(l.lentDate)) : ""}</div></label>`).join("")}` : ""}
          ${clubs.length ? `<div class="dp-sec">Book club reads to keep</div>${clubs.map(({ b, c, i }) => `<label class="dp-opt"><input type="checkbox" data-club="${escapeHTML(b.id)}|${i}" checked>
            <div>${escapeHTML(c.clubName || c.name || "Book club read")}</div></label>`).join("")}` : ""}

          <p class="dp-meta" style="margin-top:12px;">Library, TBR and wishlist status are combined automatically.</p>
        </div>
        <div class="dp-foot">
          <button class="dp-btn" data-act="toDetails">← Back</button>
          <button class="dp-btn dp-primary" data-act="toConfirm">Continue</button>
        </div>
      </div>`;
  }

  function readForm() {
    const g = st.group, root = ov.querySelector("#dpMergeForm");
    const val = n => root.querySelector(`input[name="${n}"]:checked`)?.value;
    const keepId = val("keep");
    const pick = (attr) => [...root.querySelectorAll(`input[${attr}]`)].map(el => ({ chk: el.checked, key: el.getAttribute(attr) }));
    const byRef = (list, field) => list.map(({ chk, key }) => {
      const [id, i] = key.split("|");
      const b = g.find(x => x.id === id);
      return { chk, b, i: +i, item: (b[field] || [])[+i] };
    });
    const titles  = [...new Set(g.map(b => b.title || "").filter(Boolean))];
    const authors = [...new Set(g.map(b => b.author || "").filter(Boolean))];
    const keepBook = g.find(b => b.id === keepId);
    return {
      keepId, keepBook,
      title:  titles.length  > 1 ? titles[+val("title")]   : (titles[0]  || keepBook.title  || ""),
      author: authors.length > 1 ? authors[+val("author")] : (authors[0] || keepBook.author || ""),
      sessions: byRef(pick("data-sess"), "readingSessions"),
      lending:  byRef(pick("data-lend"), "lendingHistory"),
      clubs:    byRef(pick("data-club"), "clubReads"),
      reviewFrom: root.querySelector('input[name="review"]') ? val("review") : null
    };
  }

  function renderConfirm() {
    const g = st.group, f = st.read;
    const gone   = g.filter(b => b.id !== f.keepId);
    const dropS  = f.sessions.filter(x => !x.chk);
    const dropL  = f.lending.filter(x => !x.chk).length;
    const dropC  = f.clubs.filter(x => !x.chk).length;
    const items = [
      ...gone.map(b => `The copy with ISBN ${escapeHTML(b.isbn || "—")} (its record is removed from your account)`),
      ...(dropS.length ? [`${dropS.length} reading session${dropS.length === 1 ? "" : "s"} you unchecked`] : []),
      ...(dropL ? [`${dropL} lending record${dropL === 1 ? "" : "s"}`] : []),
      ...(dropC ? [`${dropC} book club read${dropC === 1 ? "" : "s"}`] : []),
      ...(g.some(b => st.extras[b.id]?.review) ? [
        f.reviewFrom === "none" ? "All public reviews on these copies" : "Public reviews you didn't choose"] : [])
    ];
    ov.innerHTML = `
      <div class="dp-modal dp-small">
        <div class="dp-head"><h3>Confirm merge</h3>
          <p>You're keeping <strong>${escapeHTML(f.title)}</strong> (ISBN ${escapeHTML(f.keepBook.isbn || "—")}).</p></div>
        <div class="dp-body">
          <div class="dp-warn"><strong>This will permanently delete:</strong>
            <ul>${items.map(i => `<li>${i}</li>`).join("")}</ul>
            <div style="margin-top:8px;"><strong>This can't be undone.</strong></div></div>
        </div>
        <div class="dp-foot">
          <button class="dp-btn" data-act="toMerge">← Back</button>
          <button class="dp-btn dp-danger" data-act="doMerge" id="dpDoMerge">Merge &amp; delete</button>
        </div>
      </div>`;
  }

  // ---------- actions ----------
  async function ignoreGroup(group) {
    const batch = _db.batch();
    const col = _db.collection("users").doc(_currentUser.uid).collection("books");
    group.forEach(b => batch.set(col.doc(b.id),
      { notDuplicateOf: firebase.firestore.FieldValue.arrayUnion(...group.filter(o => o.id !== b.id).map(o => o.id)) }, { merge: true }));
    await batch.commit();
    group.forEach(b => { b.notDuplicateOf = [...(b.notDuplicateOf || []), ...group.filter(o => o.id !== b.id).map(o => o.id)]; });
    st.changed = true;
    showToast("Okay — won't flag these again.", "success");
  }

  async function doMerge() {
    const btn = ov.querySelector("#dpDoMerge");
    if (btn) { btn.disabled = true; btn.textContent = "Merging…"; }
    try {
      const f = st.read, g = st.group, uid = _currentUser.uid;
      const col  = _db.collection("users").doc(uid).collection("books");
      const keep = f.keepBook, others = g.filter(b => b.id !== keep.id);

      const sessions = f.sessions.filter(x => x.chk).map(x => x.item)
        .sort((a, b) => String(b.endDate || b.startDate || "").localeCompare(String(a.endDate || a.startDate || "")));
      const lending = f.lending.filter(x => x.chk).map(x => x.item);
      const clubs   = f.clubs.filter(x => x.chk).map(x => x.item);
      const libMs   = g.filter(b => b.inLibrary).map(libraryAddedMillis).filter(Boolean);
      const genres  = [...new Set(g.flatMap(b => b.genres || []))].slice(0, 3);

      const anyLib = g.some(b => b.inLibrary);
      const merged = {
        bookId: keep.id, isbn: keep.isbn || null, coverURL: keep.coverURL || null,
        title: f.title, author: f.author, genres,
        readingSessions: sessions, lendingHistory: lending, clubReads: clubs,
        inLibrary: anyLib,
        onTBR: g.some(b => b.onTBR),
        onWishlist: g.some(b => b.onWishlist),
        onReadList: sessions.length > 0 || g.some(b => b.onReadList),
        tbrNeedsAcquisition: g.some(b => b.onTBR) && !anyLib,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      };
      if (libMs.length) merged.libraryAddedMs = Math.min(...libMs);

      const batch = _db.batch();
      batch.set(col.doc(keep.id), merged, { merge: true });
      others.forEach(b => batch.delete(col.doc(b.id)));

      // TBR order: swap removed ids for the kept id
      const userRef = _db.collection("users").doc(uid);
      const usnap = await userRef.get();
      const order = usnap.exists ? (usnap.data().tbrOrder || []) : [];
      if (order.some(id => others.some(o => o.id === id))) {
        const gone = new Set(others.map(o => o.id));
        const next = [];
        order.forEach(id => { const v = gone.has(id) ? keep.id : id; if (!next.includes(v)) next.push(v); });
        batch.set(userRef, { tbrOrder: next }, { merge: true });
      }

      // Public review: only the chosen one survives, attached to the kept book
      const revCol = id => _db.collection("books").doc(id).collection("reviews").doc(uid);
      const chosen = f.reviewFrom && f.reviewFrom !== "none" ? f.reviewFrom : null;
      g.forEach(b => {
        if (!st.extras[b.id]?.review) return;
        if (b.id === keep.id) { if (!chosen) batch.delete(revCol(b.id)); }
        else batch.delete(revCol(b.id));
      });
      if (chosen && chosen !== keep.id) {
        batch.set(revCol(keep.id), { ...st.extras[chosen].review, updatedAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
      }

      await batch.commit();
      st.changed = true;
      showToast("Merged into one copy. 📚", "success");
      st.view = "list"; st.group = null; st.form = null; st.read = null;
      books = await fetchAllUserBooks();
      render();
    } catch (e) {
      console.error("Merge error:", e);
      showToast("Merge failed — nothing was changed.", "error");
      st.view = "merge"; render();
    }
  }

  ov.addEventListener("click", async e => {
    const el = e.target.closest("[data-act]");
    if (!el) { if (e.target === ov) close(); return; }
    const act = el.dataset.act;
    if (act === "close") return close();
    if (act === "review") return showDetails(st.listGroups[+el.dataset.i]);
    if (act === "ignore") { await ignoreGroup(st.listGroups[+el.dataset.i]); return render(); }
    if (act === "back" || act === "toDetails") { st.view = act === "back" ? "list" : "details"; return render(); }
    if (act === "ignoreGroup") { await ignoreGroup(st.group); st.view = "list"; return render(); }
    if (act === "toMerge") { st.view = "merge"; return render(); }
    if (act === "toConfirm") { st.read = readForm(); st.form = { keep: st.read.keepId }; st.view = "confirm"; return render(); }
    if (act === "doMerge") return doMerge();
  });

  render();
}

// ─── Badge System ─────────────────────────────────────────────

const BADGE_DEFS = {
  // Monthly goal badges (generated dynamically for each YYYY-MM)
  goal_met:       { name: "On Track",         icon: "🎯", desc: "Met your monthly reading goal",           rarity: "common"    },
  goal_surpassed: { name: "Overachiever",      icon: "🏆", desc: "Surpassed your monthly reading goal",    rarity: "rare"      },
  // Streak badges
  streak_3:       { name: "Hat Trick",         icon: "🔥", desc: "Met your goal 3 months in a row",        rarity: "uncommon"  },
  streak_6:       { name: "On a Roll",         icon: "🚀", desc: "Met your goal 6 months in a row",        rarity: "rare"      },
  streak_12:      { name: "Year of Reading",   icon: "🌟", desc: "Met your goal 12 months in a row",       rarity: "legendary" },
  // Books read
  read_10:        { name: "Getting Cozy",      icon: "📖", desc: "Read 10 books",                          rarity: "common"    },
  read_25:        { name: "Bookworm",          icon: "🪱", desc: "Read 25 books",                          rarity: "uncommon"  },
  read_50:        { name: "Page Turner",       icon: "📚", desc: "Read 50 books",                          rarity: "rare"      },
  read_100:       { name: "Literary Legend",   icon: "👑", desc: "Read 100 books",                         rarity: "legendary" },
  // Reviews
  review_5:       { name: "Critic's Corner",   icon: "✍️", desc: "Wrote 5 book reviews",                   rarity: "common"    },
  review_25:      { name: "The Reviewer",      icon: "📝", desc: "Wrote 25 book reviews",                  rarity: "uncommon"  },
  review_50:      { name: "Voice of the People", icon: "📣", desc: "Wrote 50 book reviews",                rarity: "rare"      },
  // Social
  club_joined:    { name: "Social Reader",     icon: "👥", desc: "Joined your first book club",            rarity: "common"    },
  club_founded:   { name: "Club Founder",      icon: "🏛️", desc: "Created a book club",                   rarity: "uncommon"  },
  friend_5:       { name: "Well-Connected",    icon: "🤝", desc: "Made 5 friends on WellRead Co.",         rarity: "common"    },
  // Library
  wishlist_10:    { name: "Ambitious Reader",  icon: "⭐", desc: "Added 10 books to your wishlist",        rarity: "common"    },
  dnf_3:          { name: "Life's Too Short",  icon: "🚪", desc: "DNF'd 3 books — no shame in that!",     rarity: "common"    },
  annual_goal_met:       { name: "Year Achieved",   icon: "🗓️", desc: "Met your annual reading goal",          rarity: "rare"      },
  annual_goal_surpassed: { name: "Year Conquered",  icon: "🏆", desc: "Surpassed your annual reading goal",    rarity: "legendary" },
};

const RARITY_COLORS = {
  common:    { bg: "#EDE4F7", text: "#5B3E8A", border: "#C9B8E8" },
  uncommon:  { bg: "#DCF0E8", text: "#2E6B50", border: "#9DC4B0" },
  rare:      { bg: "#FEF3CD", text: "#8B6914", border: "#E8D88A" },
  legendary: { bg: "#FCE8E8", text: "#8B2020", border: "#F5C6C6" },
};

function getBadgeDef(badgeId) {
  if (badgeId.startsWith("goal_met_"))              return { ...BADGE_DEFS.goal_met,              id: badgeId };
  if (badgeId.startsWith("goal_surpassed_"))        return { ...BADGE_DEFS.goal_surpassed,        id: badgeId };
  if (badgeId.startsWith("annual_goal_met_"))       return { ...BADGE_DEFS.annual_goal_met,       id: badgeId };
  if (badgeId.startsWith("annual_goal_surpassed_")) return { ...BADGE_DEFS.annual_goal_surpassed, id: badgeId };
  return BADGE_DEFS[badgeId] ? { ...BADGE_DEFS[badgeId], id: badgeId } : null;
}

function getBadgeMonthLabel(badgeId) {
  // goal_met_2026_07 -> "Jul 2026"; annual_goal_met_2026 -> "2026"
  let m = String(badgeId).match(/_(\d{4})_(\d{1,2})$/);
  if (m) return new Date(+m[1], +m[2] - 1, 1).toLocaleDateString("en-US", { month: "short", year: "numeric" });
  m = String(badgeId).match(/_(\d{4})$/);
  return m ? m[1] : "";
}

// ─── Sort helpers ────────────────────────────────────────────
// Title key: lowercase, drop leading "the/a/an", strip punctuation
// ─── Annual reads helpers ────────────────────────────────────
// Groups finished reads by the year they were finished. A book read more than once
// in the same year counts (and shows) once; its latest finish date and rating win.
function getBooksReadByYear(books) {
  const byYear = {};
  (books || []).forEach(b => {
    const perYear = {};
    (b.readingSessions || []).forEach(s => {
      if (!s.completed || !s.endDate) return;
      const y = parseInt(String(s.endDate).substring(0, 4), 10);
      if (!y) return;
      const r = parseFloat(s.rating);
      const cur = perYear[y];
      if (!cur) perYear[y] = { endDate: s.endDate, rating: r > 0 ? r : null };
      else {
        if (s.endDate > cur.endDate) cur.endDate = s.endDate;
        if (r > 0 && (!cur.rating || s.endDate >= cur.endDate)) cur.rating = r;
      }
    });
    Object.keys(perYear).forEach(y => {
      (byYear[y] = byYear[y] || []).push({ book: b, endDate: perYear[y].endDate, rating: perYear[y].rating });
    });
  });
  Object.keys(byYear).forEach(y => byYear[y].sort((a, c) => c.endDate.localeCompare(a.endDate)));
  return byYear;
}

// Books with a finished read but no finish date (can't be placed in a year)
function countUndatedReads(books) {
  return (books || []).filter(b => (b.readingSessions || []).some(s => s.completed && !s.endDate)).length;
}

// Goal for a given year (new annualGoals map first, then the legacy single annualGoal)
function getAnnualGoalFor(profile, year) {
  const g = profile?.annualGoals?.[year];
  if (g?.target) return g;
  if (profile?.annualGoal?.year === year) return profile.annualGoal;
  return null;
}

function titleSortKey(title) {
  return String(title || "").toLowerCase().trim()
    .replace(/^[^a-z0-9]+/, "")
    .replace(/^(the|a|an)\s+/, "")
    .replace(/^[^a-z0-9]+/, "");
}

// Author key: last name of the FIRST author, then full name for tie-breaks
function authorSortKey(author) {
  const first = String(author || "").split(/,|;|&| and /i)[0].trim();
  if (!first) return "";
  const words = first.replace(/\./g, ". ").split(/\s+/).filter(Boolean);
  const suffixes = new Set(["jr.", "jr", "sr.", "sr", "ii", "iii", "iv", "md", "phd"]);
  while (words.length > 1 && suffixes.has(words[words.length - 1].toLowerCase())) words.pop();
  const last = words[words.length - 1].toLowerCase();
  return last + " " + first.toLowerCase();
}

// Firestore Timestamp / millis / Date -> millis
function tsMillis(t) {
  if (!t) return 0;
  if (typeof t === "number") return t;
  if (typeof t.toMillis === "function") return t.toMillis();
  if (t.seconds != null) return t.seconds * 1000;
  const d = new Date(t).getTime();
  return isNaN(d) ? 0 : d;
}

// When a book joined the library (falls back to first-saved time)
function libraryAddedMillis(b) {
  return b?.libraryAddedMs || tsMillis(b?.addedAt);
}

async function checkBadges(context = {}) {
  if (!_currentUser) return [];
  const uid = _currentUser.uid;

  try {
    // Load current badge state and user data
    const userSnap   = await _db.collection("users").doc(uid).get();
    const userData   = userSnap.exists ? userSnap.data() : {};
    const existing   = new Set((userData.badges || []).map(b => b.id));
    const newBadges  = [];

    // Load books for count-based badges
    const booksSnap  = await _db.collection("users").doc(uid).collection("books").get();
    const books      = booksSnap.docs.map(d => d.data());

    const totalRead  = books.filter(b => b.readingSessions?.some(s => s.completed)).length;
    const totalDNF   = books.reduce((acc, b) => acc + (b.readingSessions?.filter(s => s.dnf).length || 0), 0);
    const totalWish  = books.filter(b => b.onWishlist).length;
    const totalReviews = books.filter(b => b.readingSessions?.some(s => s.review)).length;

    // Books read thresholds
    for (const [id, threshold] of [["read_10",10],["read_25",25],["read_50",50],["read_100",100]]) {
      if (totalRead >= threshold && !existing.has(id)) newBadges.push(id);
    }

    // Reviews
    for (const [id, threshold] of [["review_5",5],["review_25",25],["review_50",50]]) {
      if (totalReviews >= threshold && !existing.has(id)) newBadges.push(id);
    }

    // Wishlist
    if (totalWish >= 10 && !existing.has("wishlist_10")) newBadges.push("wishlist_10");

    // DNF
    if (totalDNF >= 3 && !existing.has("dnf_3")) newBadges.push("dnf_3");

    // Club badges from context
    if (context.joinedClub && !existing.has("club_joined")) newBadges.push("club_joined");
    if (context.foundedClub && !existing.has("club_founded")) newBadges.push("club_founded");

    // Friend count
    if (context.friendCount >= 5 && !existing.has("friend_5")) newBadges.push("friend_5");

    // Monthly goal and streak badges from goalHistory
    const history = userData.goalHistory || {};
    const metMonths = Object.entries(history)
      .filter(([, v]) => v.met)
      .map(([k]) => k)
      .sort();

    for (const [month, entry] of Object.entries(history)) {
      const metId  = `goal_met_${month.replace("-","_")}`;
      const surpId = `goal_surpassed_${month.replace("-","_")}`;
      if (entry.met       && !existing.has(metId))  newBadges.push(metId);
      if (entry.surpassed && !existing.has(surpId)) newBadges.push(surpId);
    }

    // Streak badges — check for consecutive months
    const streak = longestCurrentStreak(metMonths);
    if (streak >= 3  && !existing.has("streak_3"))  newBadges.push("streak_3");
    if (streak >= 6  && !existing.has("streak_6"))  newBadges.push("streak_6");
    if (streak >= 12 && !existing.has("streak_12")) newBadges.push("streak_12");

    // Annual goal badges
    const annualGoal = userData.annualGoal;
    if (annualGoal?.year) {
      const annMetId  = `annual_goal_met_${annualGoal.year}`;
      const annSurpId = `annual_goal_surpassed_${annualGoal.year}`;
      if (annualGoal.met       && !existing.has(annMetId))  newBadges.push(annMetId);
      if (annualGoal.surpassed && !existing.has(annSurpId)) newBadges.push(annSurpId);
    }

    if (!newBadges.length) return [];

    // Award new badges
    const now        = firebase.firestore.FieldValue.serverTimestamp();
    const newEntries = newBadges.map(id => ({ id, earnedAt: new Date().toISOString(), seen: false }));

    await _db.collection("users").doc(uid).update({
      badges: firebase.firestore.FieldValue.arrayUnion(...newEntries)
    });

    // Create friend activity notifications for each new badge
    try {
      const friendsSnap = await _db.collection("friends")
        .where("users", "array-contains", uid)
        .where("status", "==", "accepted")
        .get();

      const friendUids = friendsSnap.docs
        .map(d => d.data().users.find(u => u !== uid))
        .filter(Boolean);

      const profile  = _currentUser._profile;
      const name     = profile?.displayName || "A reader";

      await Promise.all(newBadges.flatMap(badgeId => {
        const def = getBadgeDef(badgeId);
        if (!def) return [];
        return friendUids.map(fuid => createNotification(fuid, {
          type:    "badge_earned",
          title:   `${name} earned a badge!`,
          body:    `${def.icon} ${def.name} — ${def.desc}`,
          linkedId: uid
        }));
      }));
    } catch (e) { console.error("Badge friend notify error:", e); }

    return newBadges;
  } catch (e) {
    console.error("Badge check error:", e);
    return [];
  }
}

function longestCurrentStreak(sortedMonths) {
  if (!sortedMonths.length) return 0;
  // Walk backwards from most recent month checking consecutive months
  let streak = 1;
  for (let i = sortedMonths.length - 1; i > 0; i--) {
    const curr = sortedMonths[i];
    const prev = sortedMonths[i - 1];
    const [cy, cm] = curr.split("-").map(Number);
    const [py, pm] = prev.split("-").map(Number);
    const expectedPrev = cm === 1
      ? `${cy - 1}-12`
      : `${cy}-${String(cm - 1).padStart(2, "0")}`;
    if (prev === expectedPrev) { streak++; }
    else break;
  }
  return streak;
}

// Show a popup for newly earned badges (called on login)
async function showBadgePopupIfNeeded() {
  if (!_currentUser) return;
  const uid = _currentUser.uid;
  try {
    const snap = await _db.collection("users").doc(uid).get();
    if (!snap.exists) return;
    const unseen = (snap.data().badges || []).filter(b => !b.seen);
    if (!unseen.length) return;

    // Mark all as seen
    const allBadges = (snap.data().badges || []).map(b => ({ ...b, seen: true }));
    await _db.collection("users").doc(uid).update({ badges: allBadges });

    // Build popup HTML
    const badgeItems = unseen.map(b => {
      const def    = getBadgeDef(b.id);
      if (!def) return "";
      const rarity = RARITY_COLORS[def.rarity] || RARITY_COLORS.common;
      const lbl = getBadgeMonthLabel(b.id);
      const monthLabel = lbl ? ` <span style="font-size:10px;opacity:0.7;">${lbl}</span>` : "";
      return `
        <div style="display:flex;align-items:center;gap:12px;padding:10px;border-radius:10px;background:${rarity.bg};border:1.5px solid ${rarity.border};margin-bottom:8px;">
          <span style="font-size:28px;flex-shrink:0;">${def.icon}</span>
          <div>
            <div style="font-family:'Playfair Display',serif;font-size:15px;color:${rarity.text};font-weight:600;">${def.name}${monthLabel}</div>
            <div style="font-size:12px;color:${rarity.text};opacity:0.85;margin-top:2px;">${def.desc}</div>
          </div>
        </div>`;
    }).join("");

    const overlay = document.createElement("div");
    overlay.id    = "badgePopupOverlay";
    overlay.innerHTML = `
      <div style="position:fixed;inset:0;background:rgba(45,27,78,0.5);z-index:9000;display:flex;align-items:center;justify-content:center;padding:1rem;">
        <div style="background:var(--aged-paper);border-radius:20px;padding:2rem;max-width:420px;width:100%;max-height:80vh;overflow-y:auto;box-shadow:0 8px 40px rgba(45,27,78,0.25);text-align:center;">
          <div style="font-size:48px;margin-bottom:0.5rem;">🎉</div>
          <h2 style="font-family:'Playfair Display',serif;font-size:22px;color:var(--deep-plum);margin-bottom:0.25rem;">
            ${unseen.length === 1 ? "You earned a badge!" : `You earned ${unseen.length} badges!`}
          </h2>
          <p style="font-size:13px;color:var(--terracotta);margin-bottom:1.25rem;">Keep up the great reading!</p>
          <div style="text-align:left;margin-bottom:1.25rem;">${badgeItems}</div>
          <button onclick="document.getElementById('badgePopupOverlay').remove()"
            style="font-family:'Nunito Sans',sans-serif;font-size:14px;font-weight:600;padding:12px 32px;border-radius:8px;border:none;background:var(--amethyst);color:#FAF6EE;cursor:pointer;width:100%;">
            Claim ${unseen.length === 1 ? "Badge" : "Badges"} 🏅
          </button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
  } catch (e) {
    console.error("Badge popup error:", e);
  }
}

function buildBadgeGrid(earnedBadges) {
  // Build a map of earned badges by id for quick lookup
  // For repeatable badges (goal_met_, goal_surpassed_) we may have multiple
  const earnedMap = {};
  const repeatables = [];

  (earnedBadges || []).forEach(entry => {
    if (!entry.id) return;
    if (entry.id.startsWith("goal_met_") || entry.id.startsWith("goal_surpassed_") ||
        entry.id.startsWith("annual_goal_met_") || entry.id.startsWith("annual_goal_surpassed_")) {
      repeatables.push(entry);
    } else {
      earnedMap[entry.id] = entry;
    }
  });

  const rows = [];

  // 1. Render all non-repeatable badge defs — greyed if not earned
  Object.keys(BADGE_DEFS).forEach(id => {
    if (id === "goal_met" || id === "goal_surpassed") return; // handle separately
    const def    = getBadgeDef(id);
    if (!def) return;
    const entry  = earnedMap[id];
    const earned = !!entry;
    const rarity = RARITY_COLORS[def.rarity] || RARITY_COLORS.common;
    const dateLabel = earned && entry.earnedAt
      ? new Date(entry.earnedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
      : null;

    rows.push(`
      <div title="${def.name}: ${def.desc}" style="
        display:flex;flex-direction:column;align-items:center;gap:3px;padding:10px 8px;
        border-radius:12px;border:1.5px solid ${earned ? rarity.border : "var(--border)"};
        background:${earned ? rarity.bg : "#F5F3F8"};
        opacity:${earned ? "1" : "0.45"};
        text-align:center;">
        <span style="font-size:24px;${earned ? "" : "filter:grayscale(1);"}">${def.icon}</span>
        <span style="font-size:10px;font-weight:700;color:${earned ? rarity.text : "#BDB5CC"};line-height:1.3;">${def.name}</span>
        <span style="font-size:9px;color:${earned ? rarity.text : "#BDB5CC"};opacity:${earned ? "0.8" : "0.7"};line-height:1.3;">${def.desc}</span>
        ${dateLabel ? `<span style="font-size:9px;color:${rarity.text};opacity:0.6;margin-top:1px;">${dateLabel}</span>` : ""}
      </div>`);
  });

  // 2. Render repeatable badges — one entry per earned month, plus one greyed placeholder
  ["goal_met", "goal_surpassed", "annual_goal_met", "annual_goal_surpassed"].forEach(baseId => {
    const def      = BADGE_DEFS[baseId];
    if (!def) return;
    const rarity   = RARITY_COLORS[def.rarity] || RARITY_COLORS.common;
    const instances = repeatables.filter(e => e.id.startsWith(baseId + "_"));

    if (instances.length === 0) {
      // Show one greyed placeholder
      rows.push(`
        <div title="${def.name}: ${def.desc}" style="
          display:flex;flex-direction:column;align-items:center;gap:3px;padding:10px 8px;
          border-radius:12px;border:1.5px solid var(--border);
          background:#F5F3F8;opacity:0.45;text-align:center;">
          <span style="font-size:24px;filter:grayscale(1);">${def.icon}</span>
          <span style="font-size:10px;font-weight:700;color:#BDB5CC;line-height:1.3;">${def.name}</span>
          <span style="font-size:9px;color:#BDB5CC;opacity:0.7;line-height:1.3;">${def.desc}</span>
        </div>`);
    } else {
      // Show one card per earned month
      instances.sort((a, b) => (a.id > b.id ? 1 : -1));
      instances.forEach(entry => {
        const monthLabel = getBadgeMonthLabel(entry.id);
        rows.push(`
          <div title="${def.name} — ${monthLabel}" style="
            display:flex;flex-direction:column;align-items:center;gap:3px;padding:10px 8px;
            border-radius:12px;border:1.5px solid ${rarity.border};
            background:${rarity.bg};text-align:center;">
            <span style="font-size:24px;">${def.icon}</span>
            <span style="font-size:10px;font-weight:700;color:${rarity.text};line-height:1.3;">${def.name}</span>
            <span style="font-size:9px;color:${rarity.text};opacity:0.8;line-height:1.3;">${def.desc}</span>
            <span style="font-size:9px;color:${rarity.text};opacity:0.65;margin-top:1px;">${monthLabel}</span>
          </div>`);
      });
    }
  });

  return rows.join("");
}

window.WR = {
  // Auth
  initAuth,
  getCurrentUser: () => _currentUser,
  getDb:          () => _db,
  getAuth:        () => _auth,
  isAdmin:        () => ADMIN_UIDS.includes(_currentUser?.uid),
  signOut,
  titleSortKey,
  getBooksReadByYear,
  countUndatedReads,
  getAnnualGoalFor,
  authorSortKey,
  libraryAddedMillis,
  findDuplicateGroups,
  findDuplicatesOf,
  openDuplicatesModal,
  dupePromptDialog,

  // Notifications
  createNotification,

  // Badges
  checkBadges,
  showBadgePopupIfNeeded,
  buildBadgeGrid,
  getBadgeDef,
  BADGE_DEFS,
  RARITY_COLORS,

  // Books
  lookupBook,
  lookupBookTitleAuthor,
  saveBookToDb,
  addBookToUserCollection,
  getUserBook,
  searchGoogleBooks,
  searchGoogleBooksTitle,
  searchOpenLibraryTitle,
  getGoogleBookByISBN,
  getOpenLibraryByISBN,
  normalizeGenres,
  reclassifyGenres,
  GENRE_LIST,
  normalizeGoogleBook,

  // UI
  showToast,
  renderStars,
  starsInline,
  renderStarPicker,
  initStarPicker,
  buildBookCard,
  initCollapsibles,

  // Geocoding (via Radar.io through Cloudflare Worker)
  // Returns { found, results: [{ label, city, state, lat, lng, ... }] }
  geocode: async (query) => callWorker("geocode", { query }),

  // Worker
  callWorker,

  // Utils
  escapeHTML,
  formatRelativeTime,
  formatFullDate,
  formatDateInput,
  generateId,
  getFriendshipId,
  COLORS
};
