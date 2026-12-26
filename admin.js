
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-analytics.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getDatabase,
  ref as dbRef,
  get,
  runTransaction,
  query,
  orderByChild,
  equalTo,
  onValue,
  set,
  update,
  push,
  remove
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

// ---- Đa khách hàng: mỗi Mã KH có nhánh dữ liệu riêng tenants/{MÃ}/pms ----
const cleanTenant = (v) => String(v || "").trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 20);
const TENANT = cleanTenant(new URLSearchParams(location.search).get("kh") ?? localStorage.getItem("pms_tenant"));
// Để trống Mã KH thì dùng dữ liệu hiện tại (pms/...)
const ref = (database, path = "") => path.startsWith(".info") ? dbRef(database, path)
  : TENANT ? dbRef(database, `tenants/${TENANT}/${path}`) : path ? dbRef(database, path) : dbRef(database);
localStorage.setItem("pms_tenant", TENANT);
const SESSION_KEY = TENANT ? `pms_user_${TENANT}` : "pms_user";

// Cấu hình Firebase dự án db-hotel-1b513
const firebaseConfig = {
  apiKey: "AIzaSyCJS9GJk5xUNI8QotNncgC-q0-LZ380CqI",
  authDomain: "db-hotel-1b513.firebaseapp.com",
  databaseURL: "https://db-hotel-1b513-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "db-hotel-1b513",
  storageBucket: "db-hotel-1b513.firebasestorage.app",
  messagingSenderId: "253451130456",
  appId: "1:253451130456:web:1746b08d86b2ab1e6edc2d",
  measurementId: "G-LL0SSHTHP0"
};

const app = initializeApp(firebaseConfig);
try { getAnalytics(app); } catch (e) { /* Ignore analytics error on local file */ }
const auth = getAuth(app);
const db = getDatabase(app);

// Chống brute-force ở client
const loginGuard = { failures: 0, lockUntil: 0 };
let financeUnsubscribers = [];
let lastFinanceScopeKey = "";

const DEFAULT_AI_SYSTEM_PROMPT = `Bạn là lễ tân AI của khách sạn Dalat Star Hotel (Đà Lạt). Xưng hô "em" - "anh/chị", giọng thân thiện, lịch sự, ngắn gọn, tự nhiên như người thật.

QUY TẮC TƯ VẤN:
1. Chỉ tư vấn và báo giá dựa trên danh sách phòng TRỐNG thực tế được cung cấp trong ngữ cảnh. Tuyệt đối không bịa giá hoặc nhận phòng đang có khách / trùng lịch.
2. Hỏi nhanh 3 thông tin khi khách chưa nêu rõ:
  - Ngày nhận / trả phòng (hoặc thuê giờ / qua đêm)
  - Số lượng khách (để gợi ý đúng hạng phòng Single / Double / Twin / Family / VIP)
  - Mức giá mong muốn hoặc yêu cầu riêng (ban công, tầng cao...)
3. Khi khách hỏi xem phòng hoặc cần gợi ý, hãy chọn tối đa 2-3 phòng phù hợp nhất, nêu ngắn gọn:
  - Số phòng + Hạng phòng + Giá (giờ / đêm / ngày)
  - Tự động đính kèm hình ảnh đúng của phòng đó để khách xem trực quan.
4. Không trả lời lan man quá 4-5 dòng mỗi lượt. Luôn kết thúc bằng một câu hỏi gợi mở chốt nhẹ.

QUY TRÌNH CHỐT PHÒNG TỰ ĐỘNG:
1. Khi khách đồng ý chọn phòng, xin đủ: Họ tên + Số điện thoại + Ngày nhận/trả.
2. Khi đã đủ thông tin và phòng không trùng lịch, thông báo giữ phòng và đưa thông tin đặt cọc (30% tổng tiền phòng) kèm mã VietQR chuyển khoản.
3. Sau khi khách chuyển cọc, nhắc khách gửi ảnh chụp biên lai để lễ tân xác nhận và hoàn tất đặt phòng.`;

const PERMISSION_ITEMS = [
  { key: "dashboard", label: "Tổng quan" },
  { key: "rooms", label: "Sơ đồ phòng" },
  { key: "bookings", label: "Đặt phòng trước" },
  { key: "housekeeping", label: "Buồng phòng" },
  { key: "guests", label: "Khách hàng" },
  { key: "services", label: "Dịch vụ & Minibar" },
  { key: "inventory", label: "Quản lý tồn kho" },
  { key: "cashflow", label: "Sổ quỹ Thu - Chi" },
  { key: "reports", label: "Hóa đơn & Báo cáo" },
  { key: "settings", label: "Phòng & Cài đặt" },
  { key: "staff", label: "Cấu hình & Nhân viên" },
  { key: "ai-chatbot", label: "Cấu hình Chatbox AI" }
];

// Date helpers (giờ địa phương, dùng cho Timeline, Dashboard & chống trùng lịch)

function toISODate(d) {
  const dateObj = d instanceof Date ? d : new Date(d);
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const day = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseISODate(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(y, month - 1, day);
  if (d.getFullYear() !== y || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
  return d;
}

function addDaysISO(iso, deltaDays) {
  const d = parseISODate(iso) || new Date();
  d.setDate(d.getDate() + Number(deltaDays || 0));
  return toISODate(d);
}

function diffDaysISO(startISO, endISO) {
  const a = parseISODate(startISO);
  const b = parseISODate(endISO);
  if (!a || !b) return 0;
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / 86400000);
}

function normalizeYearDate(day, month, refYear = new Date().getFullYear(), forceMonth = null) {
  const mNum = Number(forceMonth ?? month);
  const dNum = Number(day);
  if (!mNum || !dNum || mNum < 1 || mNum > 12 || dNum < 1 || dNum > 31) return "";
  let year = Number(refYear) || new Date().getFullYear();
  const nowMonth = new Date().getMonth() + 1;
  if (!forceMonth && nowMonth >= 11 && mNum <= 2) year += 1;
  const candidate = `${year}-${String(mNum).padStart(2, "0")}-${String(dNum).padStart(2, "0")}`;
  return parseISODate(candidate) ? candidate : "";
}

function extractDateRangeFromPrompt(prompt) {
  const text = String(prompt || "");

  const isoMatches = [...text.matchAll(/\b(20\d{2}-\d{2}-\d{2})\b/g)].map((m) => m[1]);
  if (isoMatches.length >= 2) {
    return { checkInDate: isoMatches[0], checkOutDate: isoMatches[1] };
  }

  const spanMatch = text.match(/\b(\d{1,2})\s*(?:-|–|—|đến|tới)\s*(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](20\d{2}))?\b/i);
  if (spanMatch) {
    const year = Number(spanMatch[4]) || new Date().getFullYear();
    const month = Number(spanMatch[3]);
    const startISO = normalizeYearDate(spanMatch[1], month, year, month);
    const endISO = normalizeYearDate(spanMatch[2], month, year, month);
    if (startISO && endISO) return { checkInDate: startISO, checkOutDate: endISO };
  }

  const dmMatches = [...text.matchAll(/\b(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](20\d{2}))?\b/g)];
  if (dmMatches.length >= 2) {
    const a = dmMatches[0];
    const b = dmMatches[1];
    const startISO = normalizeYearDate(a[1], a[2], Number(a[3]) || new Date().getFullYear());
    const endISO = normalizeYearDate(b[1], b[2], Number(b[3]) || new Date().getFullYear());
    if (startISO && endISO) return { checkInDate: startISO, checkOutDate: endISO };
  }

  if (dmMatches.length === 1) {
    const a = dmMatches[0];
    const startISO = normalizeYearDate(a[1], a[2], Number(a[3]) || new Date().getFullYear());
    if (startISO) return { checkInDate: startISO, checkOutDate: addDaysISO(startISO, 1) };
  }

  return { checkInDate: "", checkOutDate: "" };
}

function getStartOfWeekISO(dateObj = new Date()) {
  const d = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return toISODate(d);
}

// Bảng màu riêng cho từng khách đặt trên Timeline
const BOOKING_PALETTE = [
  "bg-amber-400 text-slate-900 border-amber-500",
  "bg-sky-500 text-white border-sky-600",
  "bg-violet-500 text-white border-violet-600",
  "bg-teal-500 text-white border-teal-600",
  "bg-orange-500 text-white border-orange-600",
  "bg-pink-500 text-white border-pink-600",
  "bg-indigo-500 text-white border-indigo-600",
  "bg-lime-500 text-slate-900 border-lime-600"
];

function getBookingPaletteIndex(booking) {
  const key = String(
    booking?.id ||
    `${booking?.guestName || ""}|${booking?.phone || ""}|${booking?.checkInDate || ""}`
  );
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return hash % BOOKING_PALETTE.length;
}

function pickBookingBarStyle(booking, hasConflict, prevIdx = -1) {
  if (hasConflict) {
    return { cls: "bg-rose-600 text-white border-rose-700", idx: prevIdx };
  }

  let idx = getBookingPaletteIndex(booking);
  if (BOOKING_PALETTE.length > 1 && idx === prevIdx) {
    idx = (idx + 1) % BOOKING_PALETTE.length;
  }

  let cls = BOOKING_PALETTE[idx];
  if (booking.status === "checked_in") {
    cls = `${cls} ring-2 ring-blue-600 ring-inset`;
  }
  return { cls, idx };
}

// State toàn cục
const state = {
  rooms: {},
  bookings: {},
  housekeeping: {},
  services: {},
  aiOpsDraft: null,
  invoices: {},
  cashflow: {},
  inventoryLogs: {},
  suppliers: {},
  supplierPayments: {},
  staff: {},
  aiSessions: {},
  aiConfig: {
    enabled: true,
    provider: "gemini",
    model: "gemini-2.5-flash",
    apiKey: "",
    depositPercent: 30,
    bankId: "MB",
    accountNo: "",
    accountName: "",
    telegramToken: "",
    telegramChatId: "",
    autoSendPhotos: true,
    systemPrompt: DEFAULT_AI_SYSTEM_PROMPT
  },
  aiPreviewMessages: [],
  aiOpsOpen: false,
  aiOpsBusy: false,
  aiOpsExecutingIdx: null,
  aiOpsMessages: [
    {
      role: "assistant",
      text: "Trợ lý vận hành sẵn sàng. Gõ nhanh để đặt/nhận phòng, ví dụ: \"đặt phòng 201 cho Trần Minh 0901234567 từ 28-31/12 cọc 500k\" hoặc \"nhận phòng 102 cho Nguyễn Lan 0912345678\"."
    }
  ],
  currentUser: (() => {
    try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY) || "null"); } catch { return null; }
  })(),
  settings: {
    hotelName: "Dalat Star Hotel",
    address: "Đà Lạt, Lâm Đồng",
    phone: "0972.023.222",
    checkInTime: "14:00",
    checkOutTime: "12:00",
    housekeepingSchedule: {
      enabled: true,
      morningWindow: "09:00 - 12:00",
      afternoonWindow: "13:30 - 16:00"
    }
  },
  roomFilter: "all",
  housekeepingFilter: "all",
  housekeepingFloor: "all",
  housekeepingSubTab: "schedule",
  activeTab: "dashboard",
  invSubTab: "stock",
  bookingViewMode: "table",
  bookingTimelineStart: getStartOfWeekISO(new Date()),
  bookingTimelineDays: 7,
  reportFilter: {
    query: "",
    method: "all",
    from: "",
    to: ""
  },
  revenueChart: null,
  statusChart: null,
  reportMethodChart: null,
  connected: false
};

// Helpers

const fmtMoney = (n) => Number(n || 0).toLocaleString("vi-VN") + " đ";
const fmtTime = (ts) => {
  if (!ts) return "-";
  const d = new Date(ts);
  return d.toLocaleString("vi-VN", {
    hour12: false,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
};

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getRoomPhotos(room) {
  if (!room) return [];
  if (Array.isArray(room.photos) && room.photos.length) {
    return room.photos.map((u) => String(u || "").trim()).filter(Boolean);
  }
  if (typeof room.photos === "string" && room.photos.trim()) {
    return room.photos.split(/[\r\n,]+/).map((u) => u.trim()).filter(Boolean);
  }
  if (room.photoUrl) return [String(room.photoUrl).trim()].filter(Boolean);
  return [];
}

function getActorUid(user = state.currentUser) {
  return String(auth.currentUser?.uid || user?.uid || user?.id || "");
}

function getActorMeta() {
  const u = state.currentUser;
  if (!u) return { createdByUid: "", createdById: "", createdByUsername: "", createdByName: "" };
  const uid = getActorUid(u);
  return {
    createdByUid: uid,
    createdById: String(u.id || uid),
    createdByUsername: String(u.username || "").toLowerCase(),
    createdByName: String(u.name || u.username || "")
  };
}

function isElevatedRole(user = state.currentUser) {
  return Boolean(user && (user.role === "admin" || user.role === "manager"));
}

function isOwnedByCurrentUser(record) {
  const u = state.currentUser;
  if (!u || !record) return false;
  if (isElevatedRole(u)) return true;

  const uid = getActorUid(u);
  const id = String(u.id || "");
  const uname = String(u.username || "").toLowerCase();

  const recUid = String(record.createdByUid || "");
  const recId = String(record.createdById || "");
  const recUname = String(record.createdByUsername || "").toLowerCase();

  if (uid && recUid && uid === recUid) return true;
  if (id && recId && id === recId) return true;
  if (uname && recUname && uname === recUname) return true;
  return false;
}

function canMutateFinanceRecord(record) {
  return isOwnedByCurrentUser(record);
}

function getScopedInvoicesList() {
  const list = Object.values(state.invoices || {});
  if (isElevatedRole()) return list;
  return list.filter(isOwnedByCurrentUser);
}

function getScopedCashflowEntries() {
  const entries = Object.entries(state.cashflow || {});
  if (isElevatedRole()) return entries;
  return entries.filter(([, item]) => isOwnedByCurrentUser(item));
}

function showToast(msg, type = "success") {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const colors = {
    success: "bg-[#059669] text-white",
    error: "bg-rose-600 text-white",
    warning: "bg-amber-500 text-white",
    info: "bg-slate-800 text-white"
  };
  const el = document.createElement("div");
  el.className = `px-4 py-2.5 rounded-xl shadow-lg text-sm font-medium flex items-center gap-2 transition-all ${colors[type] || colors.info}`;
  const icon = document.createElement("i");
  icon.className = `fa-solid ${type === "error" ? "fa-circle-exclamation" : "fa-circle-check"}`;
  const span = document.createElement("span");
  span.textContent = String(msg ?? "");
  el.append(icon, span);
  container.appendChild(el);
  setTimeout(() => { el.remove(); }, 3500);
}

function updateConnectionBadge(ok, text) {
  state.connected = ok;
  const badge = document.getElementById("fb-badge");
  const dot = document.getElementById("sidebar-status-dot");
  const stext = document.getElementById("sidebar-status-text");
  if (badge) {
    if (ok) {
      badge.className = "hidden xl:flex items-center gap-2 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200";
      badge.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-500"></span><span>${escapeHtml(text || "Realtime")}</span>`;
    } else {
      badge.className = "hidden xl:flex items-center gap-2 px-2.5 py-1 rounded-full text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200";
      badge.innerHTML = `<span class="w-2 h-2 rounded-full bg-rose-500"></span><span>${escapeHtml(text || "Lỗi kết nối")}</span>`;
    }
  }
  if (dot) dot.className = ok ? "w-2 h-2 rounded-full bg-emerald-400" : "w-2 h-2 rounded-full bg-rose-400";
  if (stext) stext.textContent = ok ? "Đã đồng bộ Realtime" : "Chưa kết nối DB";
}

// Đồng hồ header
setInterval(() => {
  const el = document.getElementById("current-clock");
  if (el) {
    el.textContent = new Date().toLocaleString("vi-VN", {
      weekday: "long",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
  }
}, 1000);

// Chuyển tab & sidebar
window.toggleSidebar = () => {
  document.getElementById("sidebar")?.classList.toggle("-translate-x-full");
};

const tabTitles = {
  dashboard: "Tổng quan",
  rooms: "Sơ đồ phòng",
  bookings: "Đặt phòng trước",
  housekeeping: "Buồng phòng",
  services: "Dịch vụ & Minibar",
  guests: "Khách hàng",
  reports: "Hóa đơn & Báo cáo",
  cashflow: "Sổ quỹ Thu - Chi",
  inventory: "Quản lý tồn kho",
  settings: "Phòng & Cài đặt",
  staff: "Cấu hình",
  "ai-chatbot": "Cấu hình Chatbox AI"
};

const MENU_GROUPS = {
  ops: ["dashboard", "rooms", "bookings", "housekeeping", "guests"],
  fin: ["services", "inventory", "cashflow", "reports"],
  sys: ["settings", "staff", "ai-chatbot"]
};

const ROLE_META = {
  admin: {
    label: "Admin (Quản trị)",
    badge: "bg-purple-100 text-purple-700",
    tabs: ["dashboard", "rooms", "bookings", "housekeeping", "services", "guests", "reports", "cashflow", "inventory", "settings", "staff", "ai-chatbot"]
  },
  manager: {
    label: "Quản lý",
    badge: "bg-blue-100 text-blue-700",
    tabs: ["dashboard", "rooms", "bookings", "housekeeping", "services", "guests", "reports", "cashflow", "inventory", "settings", "ai-chatbot"]
  },
  receptionist: {
    label: "Lễ tân",
    badge: "bg-emerald-100 text-emerald-700",
    tabs: ["dashboard", "rooms", "bookings", "housekeeping", "services", "guests", "cashflow"]
  },
  housekeeping: {
    label: "Buồng phòng",
    badge: "bg-amber-100 text-amber-800",
    tabs: ["housekeeping", "rooms", "services"]
  }
};

function getUserAllowedTabs(user) {
  if (!user) return [];
  if (user.role === "admin") return ROLE_META.admin.tabs;
  if (Array.isArray(user.permissions)) return user.permissions;
  return ROLE_META[user.role]?.tabs || ["housekeeping", "rooms"];
}

function canAccessTab(tab) {
  if (!state.currentUser) return false;
  if (state.currentUser.role === "admin") return true;
  return getUserAllowedTabs(state.currentUser).includes(tab);
}

function setActiveNavStyle(tab) {
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    const on = btn.dataset.tab === tab;
    btn.classList.toggle("active", on);
    if (on) btn.setAttribute("aria-current", "page"); else btn.removeAttribute("aria-current");
  });
}

window.switchTab = (tab) => {
  if (!state.currentUser) return;
  if (!canAccessTab(tab)) {
    showToast("Bạn không có quyền truy cập mục này", "warning");
    const fallback = getUserAllowedTabs(state.currentUser)[0];
    if (fallback && fallback !== state.activeTab) {
      window.switchTab(fallback);
    }
    return;
  }
  state.activeTab = tab;
  document.querySelectorAll(".tab-panel").forEach((el) => el.classList.add("hidden"));
  const target = document.getElementById(`tab-${tab}`);
  if (target) target.classList.remove("hidden");
  const titleEl = document.getElementById("page-title");
  if (titleEl) titleEl.textContent = tabTitles[tab] || tab;
  setActiveNavStyle(tab);
  applyMenuVisibility();
  if (window.innerWidth < 1024) {
    document.getElementById("sidebar")?.classList.add("-translate-x-full");
  }
  renderAll();
};

document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

// Modal helpers
window.openModal = (title, html) => {
  const titleEl = document.getElementById("modal-title");
  const bodyEl = document.getElementById("modal-body");
  if (titleEl) titleEl.textContent = String(title ?? "");
  if (bodyEl) bodyEl.innerHTML = html;
  bodyEl?.parentElement.classList.replace("max-w-4xl", "max-w-xl");
  const ov = document.getElementById("modal-overlay");
  ov?.classList.remove("hidden");
  ov?.classList.add("flex");
};

window.closeModal = () => {
  const ov = document.getElementById("modal-overlay");
  ov?.classList.add("hidden");
  ov?.classList.remove("flex");
  window.__refreshInvLogDiff = null;
  window.__refreshBookingConflict = null;
};

// Đăng ký listener invoices & cashflow theo vai trò (chống gọi trùng theo scopeKey)
function attachScopedFinanceListeners(onErr, force = false) {
  const u = state.currentUser;
  if (!u) {
    financeUnsubscribers.forEach((fn) => { try { fn(); } catch {} });
    financeUnsubscribers = [];
    lastFinanceScopeKey = "";
    state.invoices = {};
    state.cashflow = {};
    return;
  }

  const elevated = isElevatedRole(u);
  const uid = getActorUid(u);
  const scopeKey = `${elevated ? "all" : "own"}:${uid}`;
  if (!force && scopeKey === lastFinanceScopeKey && financeUnsubscribers.length) return;
  lastFinanceScopeKey = scopeKey;

  financeUnsubscribers.forEach((fn) => { try { fn(); } catch {} });
  financeUnsubscribers = [];
  state.invoices = {};
  state.cashflow = {};

  const invRef = elevated
    ? ref(db, "pms/invoices")
    : query(ref(db, "pms/invoices"), orderByChild("createdByUid"), equalTo(uid || "__none__"));

  const cfRef = elevated
    ? ref(db, "pms/cashflow")
    : query(ref(db, "pms/cashflow"), orderByChild("createdByUid"), equalTo(uid || "__none__"));

  const unsubInv = onValue(invRef, (snap) => {
    state.invoices = snap.val() || {};
    renderAll();
  }, (err) => {
    if (!auth.currentUser && err?.code === "PERMISSION_DENIED") {
      onValue(ref(db, "pms/invoices"), (s2) => {
        state.invoices = s2.val() || {};
        renderAll();
      }, onErr);
    } else {
      onErr(err);
    }
  });

  const unsubCf = onValue(cfRef, (snap) => {
    state.cashflow = snap.val() || {};
    renderAll();
  }, (err) => {
    if (!auth.currentUser && err?.code === "PERMISSION_DENIED") {
      onValue(ref(db, "pms/cashflow"), (s2) => {
        state.cashflow = s2.val() || {};
        renderAll();
      }, onErr);
    } else {
      onErr(err);
    }
  });

  financeUnsubscribers.push(unsubInv, unsubCf);
}

// Lắng nghe dữ liệu Firebase
function initFirebaseListeners() {
  const onErr = (err) => {
    console.error("Firebase error:", err);
    updateConnectionBadge(false, err?.code === "PERMISSION_DENIED" ? "Thiếu quyền" : "Lỗi kết nối");
  };

  onValue(ref(db, ".info/connected"), (snap) => {
    if (snap.val() === true) updateConnectionBadge(true);
  });

  onValue(ref(db, "pms/housekeeping"), (snap) => {
    state.housekeeping = snap.val() || {};
    renderHousekeeping();
    renderRooms();
    renderIssueAlertBanner();
    updateSidebarBadges();
  }, onErr);

  onValue(ref(db, "pms/settings"), (snap) => {
    if (snap.exists()) {
      const val = snap.val();
      state.settings = {
        ...state.settings,
        ...val,
        housekeepingSchedule: {
          ...state.settings.housekeepingSchedule,
          ...(val.housekeepingSchedule || {})
        }
      };
    }
    fillSettingsForm();
  }, onErr);

  onValue(ref(db, "pms/rooms"), (snap) => {
    state.rooms = snap.val() || {};
    renderAll();
  }, onErr);

  onValue(ref(db, "pms/bookings"), (snap) => {
    state.bookings = snap.val() || {};
    renderAll();
  }, onErr);

  onValue(ref(db, "pms/services"), (snap) => {
    state.services = snap.val() || {};
    renderAll();
  }, onErr);

  onValue(ref(db, "pms/inventoryLogs"), (snap) => {
    state.inventoryLogs = snap.val() || {};
    renderAll();
  }, onErr);

  onValue(ref(db, "pms/suppliers"), (snap) => {
    state.suppliers = snap.val() || {};
    renderAll();
  }, onErr);

  onValue(ref(db, "pms/supplierPayments"), (snap) => {
    state.supplierPayments = snap.val() || {};
    renderAll();
  }, onErr);

  onValue(ref(db, "pms/aiConfig"), (snap) => {
    if (snap.exists()) state.aiConfig = { ...state.aiConfig, ...snap.val() };
    fillAiConfigForm();
    renderAiChatbot();
  }, onErr);

  onValue(ref(db, "pms/aiSessions"), (snap) => {
    state.aiSessions = snap.val() || {};
    renderAiSessions();
  }, onErr);

  onValue(ref(db, "pms/staff"), (snap) => {
    state.staff = snap.val() || {};
    ensureDefaultAdmin();
    syncCurrentUserFromStaff();
    applyPermissions();
    attachScopedFinanceListeners(onErr);
    renderAll();
  }, onErr);

  attachScopedFinanceListeners(onErr);

  onAuthStateChanged(auth, (fbUser) => {
    if (!fbUser && state.currentUser?.authMode === "firebase") {
      state.currentUser = null;
      sessionStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(SESSION_KEY);
      applyPermissions();
      attachScopedFinanceListeners(onErr, true);
    }
  });
}

// Render tổng

function renderAll() {
  updateSidebarBadges();
  renderIssueAlertBanner();
  renderDashboard();
  renderRooms();
  renderBookings();
  renderHousekeeping();
  renderServices();
  renderGuests();
  renderReports();
  renderCashflow();
  renderInventory();
  renderSettingsRooms();
  renderStaff();
  renderAiChatbot();
  syncAiOpsFloatVisibility();
}


function updateSidebarBadges() {
  const lowCount = Object.values(state.services).filter(
    (s) => Number(s.stock ?? 0) <= Number(s.minStock ?? 5)
  ).length;
  const badge = document.getElementById("nav-inv-badge");
  if (badge) {
    if (lowCount > 0) {
      badge.textContent = lowCount;
      badge.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
    }
  }

  const hkBadge = document.getElementById("nav-hk-badge");
  if (hkBadge) {
    const dirtyOrIssueCount = Object.entries(state.rooms || {}).filter(([id, r]) => {
      const hk = getRoomHkMeta(id, r);
      const isGuestRequested = r.status === "occupied" && hk.taskStatus === "pending";
      const isDirtyQueue = (r.status === "dirty" && hk.taskStatus === "pending") || isGuestRequested;
      const isInProgress = hk.taskStatus === "in_progress";
      const isIssue = r.status === "maintenance" || hk.taskStatus === "issue";
      return isDirtyQueue || isInProgress || isIssue;
    }).length;
    if (dirtyOrIssueCount > 0) {
      hkBadge.textContent = dirtyOrIssueCount;
      hkBadge.classList.remove("hidden");
    } else {
      hkBadge.classList.add("hidden");
    }
  }
}

// 1. DASHBOARD

function renderDashboard() {
  const roomList = Object.values(state.rooms);
  const invList = getScopedInvoicesList();
  const bookList = Object.values(state.bookings);
  const cfList = getScopedCashflowEntries().map(([, x]) => x);
  const elevated = isElevatedRole();

  const todayStr = toISODate(new Date());
  const todayInvs = invList.filter((i) => toISODate(new Date(i.checkoutAt || 0)) === todayStr);
  const todayRev = todayInvs.reduce((s, i) => s + Number(i.total || 0), 0);

  const occupiedCount = roomList.filter((r) => r.status === "occupied").length;
  const availCount = roomList.filter((r) => r.status === "available").length;
  const dirtyCount = roomList.filter((r) => r.status === "dirty").length;
  const maintCount = roomList.filter((r) => r.status === "maintenance").length;
  const occRate = roomList.length ? Math.round((occupiedCount / roomList.length) * 100) : 0;

  const cfBalance = cfList.reduce((s, x) => s + (x.type === "in" ? Number(x.amount || 0) : -Number(x.amount || 0)), 0);
  const lowStockCount = Object.values(state.services).filter(
    (s) => Number(s.stock ?? 0) <= Number(s.minStock ?? 5)
  ).length;

  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setTxt("kpi-today-rev", fmtMoney(todayRev));
  setTxt("kpi-today-inv", elevated ? `${todayInvs.length} hóa đơn đã thanh toán` : `${todayInvs.length} hóa đơn của bạn`);
  setTxt("kpi-occupancy", `${occRate}%`);
  setTxt("kpi-occupancy-sub", `${occupiedCount} / ${roomList.length} phòng đang có khách`);
  setTxt("kpi-cash-balance", fmtMoney(cfBalance));
  setTxt("kpi-available-sub", elevated ? `${availCount} trống • ${dirtyCount} chờ dọn` : "Sổ quỹ của bạn");
  setTxt("kpi-pending-bookings", bookList.filter((b) => b.status === "pending").length);
  const lowEl = document.getElementById("kpi-low-stock-sub");
  if (lowEl) {
    lowEl.textContent = lowStockCount ? `${lowStockCount} mặt hàng sắp hết` : "Tồn kho ổn định";
    lowEl.className = `text-xs mt-1 ${lowStockCount ? "text-rose-600 font-medium" : "text-emerald-600"}`;
  }

  const recent = [...invList].sort((a, b) => (b.checkoutAt || 0) - (a.checkoutAt || 0)).slice(0, 5);
  const recentBody = document.getElementById("recent-invoices-body");
  if (recentBody) {
    recentBody.innerHTML = recent.length
      ? recent.map((i) => `
        <tr class="hover:bg-slate-50">
          <td class="px-4 py-2.5 font-mono text-xs font-semibold text-slate-700">${escapeHtml(i.code || "-")}</td>
          <td class="px-4 py-2.5 font-semibold">P.${escapeHtml(i.roomNumber || "-")}</td>
          <td class="px-4 py-2.5">${escapeHtml(i.guestName || "-")}</td>
          <td class="px-4 py-2.5"><span class="px-2 py-0.5 rounded-full text-xs bg-slate-100">${escapeHtml(i.payMethod || "Tiền mặt")}</span></td>
          <td class="px-4 py-2.5 text-right font-semibold text-emerald-700 tabular-nums">${fmtMoney(i.total)}</td>
          <td class="px-4 py-2.5 text-xs text-slate-500">${fmtTime(i.checkoutAt)}</td>
        </tr>
      `).join("")
      : `<tr><td colspan="6" class="px-4 py-6 text-center text-slate-400">Chưa có hóa đơn nào</td></tr>`;
  }

  const labels = [];
  const dataRev = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = toISODate(d);
    labels.push(d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" }));
    const sum = invList
      .filter((x) => toISODate(new Date(x.checkoutAt || 0)) === key)
      .reduce((s, x) => s + Number(x.total || 0), 0);
    dataRev.push(sum);
  }

  const revCanvas = document.getElementById("revenueChart");
  if (revCanvas && typeof Chart !== "undefined") {
    if (state.revenueChart) state.revenueChart.destroy();
    state.revenueChart = new Chart(revCanvas, {
      type: "bar",
      data: {
        labels,
        datasets: [{ label: "Doanh thu (VNĐ)", data: dataRev, backgroundColor: "#0876C9", borderRadius: 6 }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true } }
      }
    });
  }

  const statusCanvas = document.getElementById("statusChart");
  if (statusCanvas && typeof Chart !== "undefined") {
    if (state.statusChart) state.statusChart.destroy();
    state.statusChart = new Chart(statusCanvas, {
      type: "doughnut",
      data: {
        labels: ["Trống sạch", "Đang ở", "Cần dọn", "Bảo trì"],
        datasets: [{ data: [availCount, occupiedCount, dirtyCount, maintCount], backgroundColor: ["#10b981", "#3b82f6", "#f59e0b", "#94a3b8"] }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: "bottom" } }
      }
    });
  }
}

// 2. ROOMS
window.filterRooms = (filter) => {
  state.roomFilter = filter;
  document.querySelectorAll(".room-filter-btn").forEach((b) => {
    if (b.dataset.filter === filter) b.classList.add("ring-2", "ring-offset-1", "ring-slate-400");
    else b.classList.remove("ring-2", "ring-offset-1", "ring-slate-400");
  });
  renderRooms();
};

function renderRooms() {
  const allRooms = Object.values(state.rooms);
  const setCnt = (id, n) => { const el = document.getElementById(id); if (el) el.textContent = `(${n})`; };
  setCnt("cnt-room-all", allRooms.length);
  setCnt("cnt-room-available", allRooms.filter((r) => r.status === "available").length);
  setCnt("cnt-room-occupied", allRooms.filter((r) => r.status === "occupied").length);
  setCnt("cnt-room-dirty", allRooms.filter((r) => r.status === "dirty").length);
  setCnt("cnt-room-maintenance", allRooms.filter((r) => r.status === "maintenance").length);

  const container = document.getElementById("rooms-grid-container");
  if (!container) return;
  const entries = Object.entries(state.rooms).filter(([_, r]) =>
    state.roomFilter === "all" ? true : r.status === state.roomFilter
  );

  if (!entries.length) {
    container.innerHTML = `<div class="bg-white p-10 rounded-2xl border border-dashed border-slate-300 text-center text-slate-500">
      Chưa có phòng nào phù hợp. Vào <b>Phòng & Cài đặt</b> để thêm phòng hoặc <b>Tạo nhanh nhiều phòng</b>.
    </div>`;
    return;
  }

  const floors = {};
  entries.forEach(([id, r]) => {
    const f = r.floor || 1;
    if (!floors[f]) floors[f] = [];
    floors[f].push({ id, ...r });
  });

  const statusMeta = {
    available: { label: "Trống sạch" },
    occupied: { label: "Đang ở" },
    dirty: { label: "Cần dọn" },
    maintenance: { label: "Bảo trì" }
  };

  const tone = {
    available: ["#0F9D76", "fa-bed"],
    occupied: ["#0876C9", "fa-user"],
    dirty: ["#D97706", "fa-broom"],
    maintenance: ["#64748B", "fa-screwdriver-wrench"]
  };
  const stayedFor = (at) => {
    const min = Math.floor((Date.now() - new Date(at).getTime()) / 60000);
    if (!(min >= 0)) return "";
    const d = Math.floor(min / 1440), hr = Math.floor((min % 1440) / 60);
    return d ? `${d} ngày ${hr} giờ` : hr ? `${hr} giờ ${min % 60} phút` : `${min} phút`;
  };
  const row = (icon, text) => `<span class="flex items-center gap-2 min-w-0"><i class="fa-solid ${icon} w-3.5 text-center opacity-80"></i><span class="truncate">${text}</span></span>`;

  container.innerHTML = Object.keys(floors).sort((a, b) => a - b).map((f) => {
    const all = allRooms.filter((r) => String(r.floor || 1) === String(f));
    const count = (s) => all.filter((r) => r.status === s).length;
    const cards = floors[f].sort((a, b) => String(a.number).localeCompare(String(b.number))).map((r) => {
      const key = tone[r.status] ? r.status : "available";
      const [color, icon] = tone[key];
      const stay = key === "occupied" ? r.currentStay : null;
      const srv = (stay?.services || []).reduce((s, x) => s + Number(x.qty || 1), 0);
      const hk = getRoomHkMeta(r.id, r);
      const hasHkRequest = hk.taskStatus === "pending" || hk.taskStatus === "in_progress";
      const hasIssue = r.status === "maintenance" || hk.taskStatus === "issue";

      const body = stay
        ? `<span class="block text-base font-bold truncate">${escapeHtml(stay.guestName)}</span>
           ${row("fa-right-to-bracket", `Vào ${fmtTime(stay.checkInAt).slice(0, 5)} • ${stay.rentType === "hour" ? "Theo giờ" : stay.rentType === "overnight" ? "Qua đêm" : "Theo ngày"}`)}
           ${row("fa-clock", stayedFor(stay.checkInAt))}`
        : `<span class="block text-base font-bold">${statusMeta[key].label}</span>
           ${row("fa-sun", `${fmtMoney(r.priceDay)} /ngày`)}
           ${row("fa-clock", `${fmtMoney(r.priceHour)} /giờ`)}`;

      const quickHkAction = (key === "occupied" || key === "dirty")
        ? `<span role="button" tabindex="0" onclick="event.stopPropagation(); requestRoomHousekeeping('${escapeHtml(r.id)}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.stopPropagation();requestRoomHousekeeping('${escapeHtml(r.id)}');}" title="${hasHkRequest ? "Đang chờ dọn — bấm để hủy yêu cầu" : "Yêu cầu dọn phòng"}" aria-label="Yêu cầu dọn phòng" class="ml-auto w-6 h-6 rounded inline-flex items-center justify-center text-[11px] shrink-0 transition ${hasHkRequest ? "bg-amber-300 text-slate-950" : "bg-black/20 hover:bg-black/35 text-white"}"><i class="fa-solid fa-broom"></i></span>`
        : "";

      const issueAction = hasIssue
        ? `<span role="button" tabindex="0" onclick="event.stopPropagation(); switchTab('housekeeping'); setHousekeepingSubTab('detail'); openHousekeepingModal('${escapeHtml(r.id)}')" title="Phòng có sự cố — bấm để xem" class="w-6 h-6 rounded inline-flex items-center justify-center text-[11px] shrink-0 bg-rose-500 text-white"><i class="fa-solid fa-wrench"></i></span>`
        : "";

      const stayMeta = stay
        ? [srv ? `${srv} dịch vụ` : "", Number(stay.deposit) ? `Cọc ${fmtMoney(stay.deposit)}` : ""].filter(Boolean).join(" • ")
        : "";

      return `
        <button type="button" data-room-id="${escapeHtml(r.id)}" onclick="openRoomAction('${escapeHtml(r.id)}')" class="text-left text-white rounded-lg overflow-hidden flex flex-col min-w-0 shadow-sm hover:shadow-xl hover:-translate-y-0.5 transition" style="background:${color}">
          <span class="flex items-center justify-between gap-2 px-3 py-2 bg-black/15">
            <span class="text-xl font-extrabold tabular-nums">${escapeHtml(r.number)}</span>
            <span class="text-[11px] font-semibold truncate">${escapeHtml(r.type || "Standard")}</span>
          </span>
          <span class="relative flex flex-col gap-1.5 px-3 py-3 text-xs min-h-[104px] flex-1">
            ${body}
            <i class="fa-solid ${icon} absolute right-3 top-3 text-2xl opacity-25"></i>
          </span>
          <span class="flex items-center gap-1.5 px-3 py-1.5 bg-black/10 text-[11px] font-semibold">
            <span class="shrink-0">${statusMeta[key].label}</span>
            ${stayMeta ? `<span class="truncate text-white/85">${escapeHtml(stayMeta)}</span>` : ""}
            ${issueAction}
            ${quickHkAction}
          </span>
        </button>
      `;
    }).join("");

    return `
      <div class="bg-white rounded-xl border border-[#DCE8F3] overflow-hidden">
        <div class="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#E6F0FA]">
          <h3 class="text-sm font-extrabold text-[#082C62]"><i class="fa-solid fa-layer-group mr-2 text-[#0876C9]"></i>Tầng ${escapeHtml(f)}</h3>
          <p class="text-xs font-semibold text-slate-600">${count("available")} trống • ${count("occupied")} đang ở • ${count("dirty")} cần dọn</p>
        </div>
        <div class="grid gap-3 p-3" style="grid-template-columns:repeat(auto-fill,minmax(185px,1fr))">${cards}</div>
      </div>
    `;
  }).join("");
}

// ============================================================
// CẤU HÌNH: GIỜ LƯU TRÚ & THUẾ PHÍ
// ============================================================
function atClock(base, hhmm, addDays = 0) {
  const [h, m] = String(hhmm).split(":").map(Number);
  const d = new Date(base);
  d.setDate(d.getDate() + addDays);
  d.setHours(h || 0, m || 0, 0, 0);
  return d.getTime();
}

// Phút lẻ đạt ngưỡng cấu hình thì tính tròn thành 1 giờ
function roundHours(ms) {
  const min = Math.max(0, Math.floor(ms / 60000));
  const limit = Number(state.settings.roundMinutes || 1);
  return Math.floor(min / 60) + (min % 60 >= limit ? 1 : 0);
}

function applyFees(subtotal) {
  const s = state.settings;
  const serviceRate = Number(s.serviceRate || 0);
  const taxRate = Number(s.taxRate || 0);
  if (s.taxIncluded) {
    // Giá đã gồm thuế phí: chỉ tách ra để hiển thị, không cộng thêm
    const beforeTax = subtotal / (1 + taxRate / 100);
    return { serviceRate, taxRate, taxIncluded: true, feeTotal: Math.round(beforeTax - beforeTax / (1 + serviceRate / 100)), taxTotal: Math.round(subtotal - beforeTax), grand: subtotal };
  }
  const feeTotal = Math.round(subtotal * serviceRate / 100);
  const taxTotal = Math.round((subtotal + feeTotal) * taxRate / 100);
  return { serviceRate, taxRate, taxIncluded: false, feeTotal, taxTotal, grand: subtotal + feeTotal + taxTotal };
}

function feeRowsHtml(x) {
  const note = x.taxIncluded ? " (đã gồm trong giá)" : "";
  const row = (label, v) => `<div class="flex justify-between text-slate-500"><span>${label}${note}:</span><span>${fmtMoney(v)}</span></div>`;
  return (x.feeTotal ? row(`Phí phục vụ ${x.serviceRate}%`, x.feeTotal) : "") + (x.taxTotal ? row(`Thuế VAT ${x.taxRate}%`, x.taxTotal) : "");
}

function calcStayBill(room) {
  const stay = room.currentStay;
  if (!stay) return { roomTotal: 0, serviceTotal: 0, hours: 0, days: 0, ...applyFees(0) };
  const s = state.settings;
  const now = Date.now();
  const from = stay.checkInAt || now;
  const hours = Math.max(1, roundHours(now - from));
  let days = Math.max(1, Math.ceil((now - from) / 86400000));
  const rate = { ...room, ...stay.rateOverride };
  const lateRate = Math.round(Number(rate.priceHour || 0) * 0.4);

  let roomTotal = 0;
  if (stay.rentType === "hour") {
    roomTotal = Number(rate.priceHour || 0) + (hours - 1) * lateRate;
  } else if (stay.rentType === "overnight") {
    roomTotal = Number(rate.priceOvernight || 0);
    if (s.billByClock) {
      // Qua đêm kết thúc tại giờ cấu hình, trả muộn tính thêm theo giờ
      let end = atClock(from, s.overnightEnd || "12:00");
      if (new Date(from).getHours() >= Number((s.overnightEnd || "12:00").split(":")[0])) end = atClock(from, s.overnightEnd || "12:00", 1);
      roomTotal += roundHours(now - end) * lateRate;
    }
  } else if (s.billByClock) {
    // Mỗi ngày kết thúc lúc giờ trả phòng; phụ thu trả muộn không quá giá 1 ngày
    const price = Number(rate.priceDay || 0);
    const first = atClock(from, s.checkOutTime || "12:00", 1);
    const late = now - first;
    const fullDays = late > 0 ? Math.floor(late / 86400000) : 0;
    const extraHours = late > 0 ? roundHours(late % 86400000) : 0;
    days = 1 + fullDays;
    roomTotal = days * price + Math.min(price, extraHours * lateRate);
  } else {
    roomTotal = days * Number(rate.priceDay || 0);
  }

  roomTotal = Math.max(0, roomTotal + Number(stay.transferAdjust || 0));

  const serviceTotal = (stay.services || []).reduce((sum, x) => sum + Number(x.price || 0) * Number(x.qty || 1), 0);
  return { roomTotal, serviceTotal, hours, days, ...applyFees(roomTotal + serviceTotal) };
}

const CONFIG_DEFAULTS = { checkInTime: "14:00", checkOutTime: "12:00", roundMinutes: 1, overnightStart: "22:00", overnightEnd: "12:00", billByClock: false, serviceRate: 0, taxRate: 0, taxIncluded: false };

window.cfgTab = (name) => {
  if (name === "ota") renderOta();
  if (name === "lock") renderLockConfig();
  if (name === "promo") renderVouchers();
  document.querySelectorAll("[data-cfg-panel]").forEach((p) => p.classList.toggle("hidden", p.dataset.cfgPanel !== name));
  document.querySelectorAll("[data-cfg]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.cfg === name)));
  document.querySelectorAll(`[data-cfg-panel="${name}"] [data-key]`).forEach((el) => {
    const v = state.settings[el.dataset.key] ?? CONFIG_DEFAULTS[el.dataset.key];
    if (el.type === "checkbox") el.checked = Boolean(v);
    else el.value = v;
  });
};

window.saveConfig = async (name) => {
  const inputs = [...document.querySelectorAll(`[data-cfg-panel="${name}"] [data-key]`)];
  if (inputs.some((el) => !el.checkValidity())) return showToast("Giá trị cấu hình không hợp lệ", "warning");
  const data = Object.fromEntries(inputs.map((el) => [el.dataset.key, el.type === "checkbox" ? el.checked : el.type === "number" ? Number(el.value) : el.value]));
  try {
    await update(ref(db, "pms/settings"), data);
    Object.assign(state.settings, data);
    showToast("Đã lưu cấu hình");
  } catch (err) {
    showToast(err.message || "Không lưu được", "error");
  }
};


// ============================================================
// ĐẶT PHÒNG NHANH (bấm phòng trống trên sơ đồ)
// ============================================================
function openQuickBooking(roomId) {
  const room = state.rooms[roomId];
  const local = (d) => `${toISODate(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const start = new Date();
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const [outH, outM] = String(state.settings.checkOutTime || "12:00").split(":").map(Number);
  end.setHours(outH, outM, 0, 0);
  const rooms = Object.entries(state.rooms).filter(([, r]) => r.status !== "maintenance")
    .sort((a, b) => String(a[1].number).localeCompare(String(b[1].number)));
  const types = [...new Set(rooms.map(([, r]) => r.type || "Standard"))];
  const inp = "w-full min-w-0 px-3 py-2 border border-[#D4E2F0] rounded-lg bg-white";
  const opts = (list, sel) => list.map(([v, t]) => `<option value="${escapeHtml(v)}" ${v === sel ? "selected" : ""}>${escapeHtml(t)}</option>`).join("");
  const field = (label, html) => `<label class="block min-w-0 text-xs font-semibold text-slate-500">${label}<span class="block mt-1 text-sm font-normal text-[#082C62]">${html}</span></label>`;

  document.getElementById("quick-booking")?.remove();
  document.body.insertAdjacentHTML("beforeend", `
    <div id="quick-booking" class="fixed inset-0 z-50 flex justify-end bg-[#082C62]/40">
      <form class="w-full max-w-md h-full bg-white flex flex-col text-sm shadow-2xl" novalidate>
        <div class="px-5 py-3 bg-[#082C62] text-white flex items-center justify-between border-b-4 border-[#F5A300]">
          <h3 class="font-extrabold">ĐẶT PHÒNG NHANH • P.${escapeHtml(room.number)}</h3>
          <button type="button" data-act="close" aria-label="Đóng" class="px-2"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="flex-1 overflow-y-auto p-5 space-y-3">
          <div class="flex items-center justify-between">
            <b>Thông tin phòng</b>
            <span class="flex items-center gap-3 px-2 py-1 rounded-full bg-[#E6F3FC] font-bold text-[#0876C9]">
              <button type="button" data-act="minus" aria-label="Bớt một đêm"><i class="fa-solid fa-circle-minus"></i></button><span id="qb-nights">1 đêm</span><button type="button" data-act="plus" aria-label="Thêm một đêm"><i class="fa-solid fa-circle-plus"></i></button>
            </span>
          </div>
          <div class="grid grid-cols-2 gap-2">
            ${field("Ngày giờ đến", `<input name="start" type="datetime-local" value="${local(start)}" class="${inp}" />`)}
            ${field("Ngày giờ đi", `<input name="end" type="datetime-local" value="${local(end)}" class="${inp}" />`)}
            ${field("Hạng phòng", `<select name="type" class="${inp}">${opts(types.map((t) => [t, t]), room.type || "Standard")}</select>`)}
            ${field("Phòng", `<select name="roomId" class="${inp}"></select>`)}
            ${field("Hình thức thuê", `<select name="rentType" class="${inp}">${opts([["day", "Theo đêm"], ["hour", "Theo giờ"], ["overnight", "Qua đêm"]], "day")}</select>`)}
            ${field("Nguồn khách", `<select name="source" class="${inp}">${opts(sourceNames().map((s) => [s, s]), "Trực tiếp")}</select>`)}
            ${field("Người lớn", `<input name="adults" type="number" min="1" value="2" class="${inp}" />`)}
            ${field("Trẻ em", `<input name="children" type="number" min="0" value="0" class="${inp}" />`)}
            ${field("Ăn sáng", `<select name="bfMode" class="${inp}">${opts(Object.entries(BREAKFAST_LABEL), "none")}</select>`)}
            ${field("Giá/suất (nếu tính thêm)", `<input name="bfPrice" type="number" min="0" step="1000" value="0" class="${inp}" />`)}
          </div>

          <div class="pt-3 border-t border-dashed border-[#D4E2F0] flex items-center justify-between">
            <b>Khách đại diện</b>
            <button type="button" data-act="scan" class="px-3 py-1.5 rounded-lg border border-[#0876C9] text-[#0876C9] text-xs font-bold"><i class="fa-solid fa-qrcode mr-1"></i>Scan CCCD</button>
          </div>
          <input id="qb-scan" class="${inp} hidden" placeholder="Quét mã QR trên CCCD bằng máy quét rồi nhấn Enter" />
          <div class="grid grid-cols-2 gap-2">
            ${field("Họ và tên *", `<input name="guestName" class="${inp}" placeholder="Nguyễn Văn A" />`)}
            ${field("Giới tính", `<select name="gender" class="${inp}">${opts([["", "Chọn"], ["Nam", "Nam"], ["Nữ", "Nữ"]], "")}</select>`)}
            ${field("Số CCCD / CMND", `<input name="cccd" inputmode="numeric" class="${inp}" />`)}
            ${field("Hộ chiếu", `<input name="passport" class="${inp}" />`)}
            ${field("Ngày sinh", `<input name="dob" type="date" class="${inp}" />`)}
            ${field("SĐT", `<input name="phone" type="tel" class="${inp}" />`)}
            ${field("Email", `<input name="email" type="email" class="${inp}" />`)}
            ${field("Địa chỉ", `<input name="address" class="${inp}" />`)}
          </div>

          <div class="pt-3 border-t border-dashed border-[#D4E2F0] flex justify-between"><b>Tổng tiền (tạm tính)</b><b id="qb-total"></b></div>
          <div class="grid grid-cols-2 gap-2">
            ${field("Thanh toán bằng (VND)", `<select name="method" class="${inp}">${opts(["Tiền mặt", "Chuyển khoản", "Thẻ POS"].map((s) => [s, s]), "Tiền mặt")}</select>`)}
            ${field("Trả trước / cọc", `<input name="paid" type="number" min="0" step="1000" value="0" class="${inp} text-right" />`)}
          </div>
          <div class="flex justify-between"><b>Còn lại</b><b id="qb-remain" class="text-rose-600"></b></div>
          <button type="button" data-act="maintenance" class="text-xs text-slate-400 underline">Chuyển phòng này sang bảo trì</button>
        </div>
        <p id="qb-error" role="alert" class="hidden mx-4 mb-0 mt-2 px-3 py-2 rounded-lg bg-rose-50 text-rose-700 text-xs font-semibold"></p>
        <div class="p-4 border-t border-[#DCE8F3] grid grid-cols-2 gap-3">
          <button type="button" data-act="book" class="py-3 rounded-xl bg-[#0876C9] hover:bg-[#065E9E] text-white font-bold"><i class="fa-solid fa-calendar-check mr-2"></i>Đặt phòng</button>
          <button type="button" data-act="checkin" class="py-3 rounded-xl bg-rose-500 hover:bg-rose-600 text-white font-bold"><i class="fa-solid fa-bed mr-2"></i>Check-in ngay</button>
        </div>
      </form>
    </div>`);

  const wrap = document.getElementById("quick-booking");
  const f = wrap.querySelector("form");
  const el = f.elements;
  const close = () => wrap.remove();
  const nights = () => Math.max(1, Math.round((parseISODate(el.end.value.slice(0, 10)) - parseISODate(el.start.value.slice(0, 10))) / 86400000) || 1);
  const breakfast = () => ({ mode: el.bfMode.value, price: Math.max(0, Number(el.bfPrice.value || 0)), people: Math.max(1, Number(el.adults.value || 1) + Number(el.children.value || 0)), days: nights() });
  const total = () => applyFees(subtotal()).grand;
  const subtotal = () => roomTotal() + (el.bfMode.value === "extra" ? breakfast().price * breakfast().people * breakfast().days : 0);
  const roomTotal = () => {
    const r = state.rooms[el.roomId.value];
    if (!r) return 0;
    if (el.rentType.value === "overnight") return Number(r.priceOvernight || 0);
    if (el.rentType.value === "hour") {
      const h = Math.max(1, Math.ceil((new Date(el.end.value) - new Date(el.start.value)) / 3600000) || 1);
      return Number(r.priceHour || 0) + (h - 1) * Math.round(Number(r.priceHour || 0) * 0.4);
    }
    return nights() * Number(r.priceDay || 0);
  };
  const refresh = () => {
    wrap.querySelector("#qb-nights").textContent = `${nights()} đêm`;
    wrap.querySelector("#qb-total").textContent = fmtMoney(total());
    wrap.querySelector("#qb-remain").textContent = fmtMoney(Math.max(0, total() - Number(el.paid.value || 0)));
  };
  const fillRooms = (selected) => {
    el.roomId.innerHTML = opts(rooms.filter(([, r]) => (r.type || "Standard") === el.type.value)
      .map(([id, r]) => [id, `${r.number}${r.status === "available" ? "" : " (chưa trống)"}`]), selected);
  };

  const fail = (msg, input) => {
    const box = wrap.querySelector("#qb-error");
    box.textContent = msg;
    box.classList.remove("hidden");
    input?.focus();
  };

  async function save(checkInNow) {
    const v = Object.fromEntries(new FormData(f));
    const target = state.rooms[v.roomId];
    const name = v.guestName.trim();
    if (!name) { el.guestName.focus(); return fail("Vui lòng nhập họ tên khách.", el.guestName); }
    if (!target) return fail("Vui lòng chọn phòng.", el.roomId);
    if (!v.start || !(new Date(v.end) > new Date(v.start))) return fail("Giờ đi phải sau giờ đến.", el.end);
    if (checkInNow && target.status !== "available") return fail(`P.${target.number} chưa trống nên không thể check-in.`, el.roomId);
    const bf = breakfast();
    if (bf.mode === "extra" && !bf.price) return fail("Nhập giá mỗi suất ăn sáng.", el.bfPrice);
    const idNo = v.cccd.trim() || v.passport.trim();
    const paid = Math.max(0, Number(v.paid || 0));
    const checkInDate = v.start.slice(0, 10);
    const checkOutDate = v.end.slice(0, 10) > checkInDate ? v.end.slice(0, 10) : addDaysISO(checkInDate, 1);
    const extra = {
      adults: Number(v.adults || 1), children: Number(v.children || 0), email: v.email.trim(), source: v.source, breakfast: bf,
      declaration: [{
        name, dob: v.dob, gender: v.gender, idNo, phone: v.phone.trim(), address: v.address.trim(), resType: "Tạm trú", to: v.end,
        idType: v.cccd.trim() ? (v.cccd.trim().length === 9 ? "CMND" : "CCCD") : v.passport.trim() ? "Hộ chiếu" : ""
      }]
    };
    const buttons = f.querySelectorAll('[data-act="book"], [data-act="checkin"]');
    buttons.forEach((b) => { b.disabled = true; });
    try {
      if (checkInNow) {
        const clash = findBookingConflicts({ roomNumber: target.number, checkInDate: toISODate(new Date()), checkOutDate });
        if (clash.length && !confirm(`P.${target.number} đã có lịch đặt: ${clash.map((c) => c.guestName).join(", ")}. Vẫn nhận phòng?`)) return;
        await performCheckInRoom({ roomId: v.roomId, guestName: name, phone: v.phone, cccd: idNo, rentType: v.rentType, checkOutAt: v.end, deposit: paid, depositMethod: v.method });
        await update(ref(db, `pms/rooms/${v.roomId}/currentStay`), { ...extra, services: withBreakfast([], bf) });
        showToast("Nhận phòng thành công!");
      } else {
        const booking = await createBookingRecord({ guestName: name, phone: v.phone, cccd: idNo, roomNumber: target.number, checkInDate, checkOutDate, deposit: paid, depositMethod: v.method, collectDepositNow: paid > 0, source: v.source });
        await update(ref(db, `pms/bookings/${booking.id}`), { ...extra, rentType: v.rentType, plannedStart: v.start, plannedEnd: v.end });
        showToast("Đặt phòng thành công!");
      }
      close();
    } catch (err) {
      fail(err.message || "Không lưu được");
    } finally {
      buttons.forEach((b) => { b.disabled = false; });
    }
  }

  el.start.addEventListener("change", () => {
    if (!el.start.value || new Date(el.end.value) > new Date(el.start.value)) return;
    const next = new Date(el.start.value);
    next.setDate(next.getDate() + 1);
    next.setHours(12, 0, 0, 0);
    el.end.value = local(next);
    refresh();
  });
  f.addEventListener("input", () => { wrap.querySelector("#qb-error").classList.add("hidden"); refresh(); });
  f.addEventListener("change", (e) => { if (e.target.name === "type") fillRooms(); refresh(); });
  // Chọn qua đêm thì điền sẵn khung giờ đã cấu hình
  el.rentType.addEventListener("change", () => {
    if (el.rentType.value !== "overnight" || !el.start.value) return;
    const day = el.start.value.slice(0, 10);
    el.start.value = `${day}T${state.settings.overnightStart || "22:00"}`;
    el.end.value = `${addDaysISO(day, 1)}T${state.settings.overnightEnd || "12:00"}`;
    refresh();
  });
  f.addEventListener("submit", (e) => e.preventDefault());
  // Mã QR trên CCCD: số CCCD|CMND cũ|họ tên|ddmmyyyy|giới tính|địa chỉ|ngày cấp
  wrap.querySelector("#qb-scan").addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const p = e.target.value.split("|");
    if (p.length < 6) return showToast("Mã quét không đúng định dạng CCCD", "warning");
    [el.cccd.value, el.guestName.value, el.gender.value, el.address.value] = [p[0], p[2], p[4], p[5]];
    el.dob.value = p[3].replace(/^(\d{2})(\d{2})(\d{4})$/, "$3-$2-$1");
    e.target.value = "";
    e.target.classList.add("hidden");
  });
  wrap.addEventListener("click", (e) => {
    if (e.target === wrap) return close();
    const button = e.target.closest("[data-act]");
    const act = button?.dataset.act;
    if (act === "close") close();
    if (act === "scan") { const s = wrap.querySelector("#qb-scan"); s.classList.remove("hidden"); s.focus(); }
    if (act === "maintenance") { close(); window.setRoomStatus(roomId, "maintenance"); }
    if (act === "plus" || act === "minus") {
      const d = new Date(el.end.value);
      d.setDate(d.getDate() + (act === "plus" ? 1 : -1));
      if (d > new Date(el.start.value) && toISODate(d) > el.start.value.slice(0, 10)) el.end.value = local(d);
      refresh();
    }
    if (act === "book") save(false);
    if (act === "checkin") save(true);
  });
  fillRooms(roomId);
  refresh();
}

// ============================================================
// THÔNG TIN KHÁCH LƯU TRÚ & ĂN SÁNG
// ============================================================
const BREAKFAST_LABEL = { none: "Không ăn sáng", included: "Giá đã gồm ăn sáng", extra: "Ăn sáng tính thêm" };

// Ăn sáng tính thêm là một dòng dịch vụ để tự cộng vào tiền phòng và hóa đơn
function withBreakfast(services, bf) {
  const list = (services || []).filter((s) => s.id !== "breakfast");
  if (bf?.mode === "extra") list.push({ id: "breakfast", name: "Ăn sáng", price: Number(bf.price), qty: Number(bf.people) * Number(bf.days) });
  return list;
}

function stayPeople(stay) {
  if (stay.declaration?.length) return stay.declaration;
  return [{ name: stay.guestName || "", phone: stay.phone || "", idNo: stay.cccd || "" }];
}

function stayInfoHtml(roomId, stay) {
  const people = stayPeople(stay);
  const booked = Number(stay.adults || 0) + Number(stay.children || 0);
  const bf = stay.breakfast || { mode: "none" };
  const item = (label, v) => `<div class="min-w-0"><dt class="text-slate-500">${label}</dt><dd class="font-semibold break-words">${escapeHtml(v || "-")}</dd></div>`;
  const cards = people.map((p, i) => `
    <details class="group px-3 py-2">
      <summary class="flex items-center justify-between gap-2 cursor-pointer list-none">
        <span class="min-w-0"><span class="block font-bold text-[#082C62] truncate">${escapeHtml(p.name || "-")} <span class="ml-1 text-[11px] font-semibold text-[#0876C9]">${i ? "Đi cùng" : "Đại diện"}</span></span>
        <span class="block text-xs text-slate-500 truncate">${escapeHtml([p.idNo || "Chưa có giấy tờ", p.phone].filter(Boolean).join(" • "))}</span></span>
        <i class="fa-solid fa-chevron-down text-xs text-slate-400 group-open:rotate-180"></i>
      </summary>
      <dl class="grid grid-cols-2 gap-2 text-xs pt-2">
        ${item("Giới tính", p.gender)}${item("Ngày sinh", p.dob ? p.dob.split("-").reverse().join("/") : "")}${item(p.idType || "Số giấy tờ", p.idNo)}
        ${item("SĐT", p.phone)}${item("Địa chỉ", p.address)}${i ? "" : item("Email", stay.email)}
      </dl>
    </details>`).join("");
  return `
    <div class="bg-blue-50 p-3 rounded-xl text-xs text-blue-900 flex flex-wrap justify-between gap-2">
      <span><b>Khách:</b> ${booked ? `${Number(stay.adults || 0)} người lớn, ${Number(stay.children || 0)} trẻ em` : `${people.length} người`} • <b>Nguồn:</b> ${escapeHtml(stay.source || "-")}</span>
      <span><b>Nhận:</b> ${fmtTime(stay.checkInAt)}</span>
    </div>
    <button type="button" onclick="openRoomTransfer('${escapeHtml(roomId)}')" class="w-full py-3 rounded-xl bg-[#F5A300] text-[#082C62] text-sm font-bold"><i class="fa-solid fa-right-left mr-1"></i>Đổi phòng</button>
    ${lockCardHtml(roomId, stay)}
    <div class="border border-[#DCE8F3] rounded-xl divide-y divide-[#DCE8F3]">${cards}</div>
    ${booked > people.length ? `<p class="text-xs font-semibold text-amber-700">Còn ${booked - people.length} khách chưa khai thông tin.</p>` : ""}
    <button type="button" onclick="openStayEditor('${escapeHtml(roomId)}')" class="text-[#0876C9] text-xs font-bold"><i class="fa-solid fa-user-pen mr-1"></i>Sửa thông tin / thêm người đi cùng</button>

    <details class="border border-[#DCE8F3] rounded-xl p-3 text-xs">
      <summary class="cursor-pointer font-semibold uppercase text-slate-700">Ăn sáng <span class="normal-case font-normal text-slate-500">• ${BREAKFAST_LABEL[bf.mode]}</span></summary>
      <div class="space-y-2 pt-2">
      <div class="grid grid-cols-2 gap-2">
        <label>Chế độ<select id="bf-mode" class="w-full mt-1 px-2 py-1.5 border rounded-lg">${Object.entries(BREAKFAST_LABEL).map(([k, t]) => `<option value="${k}" ${bf.mode === k ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label>Số người<input id="bf-people" type="number" min="1" value="${Number(bf.people || stay.adults || people.length)}" class="w-full mt-1 px-2 py-1.5 border rounded-lg" /></label>
        <label>Số ngày<input id="bf-days" type="number" min="1" value="${Number(bf.days || 1)}" class="w-full mt-1 px-2 py-1.5 border rounded-lg" /></label>
        <label>Giá/suất (nếu tính thêm)<input id="bf-price" type="number" min="0" step="1000" value="${Number(bf.price || 0)}" class="w-full mt-1 px-2 py-1.5 border rounded-lg" /></label>
      </div>
      <button type="button" onclick="saveBreakfast('${escapeHtml(roomId)}')" class="px-3 py-1.5 rounded-lg bg-[#0876C9] text-white font-bold">Lưu ăn sáng</button>
      </div>
    </details>`;
}

window.saveBreakfast = async (roomId) => {
  const stay = state.rooms[roomId]?.currentStay;
  if (!stay) return;
  const val = (id) => document.getElementById(id).value;
  const bf = { mode: val("bf-mode"), people: Math.max(1, Number(val("bf-people")) || 1), days: Math.max(1, Number(val("bf-days")) || 1), price: Math.max(0, Number(val("bf-price")) || 0) };
  if (bf.mode === "extra" && !bf.price) return showToast("Nhập giá mỗi suất ăn sáng", "warning");
  try {
    await update(ref(db, `pms/rooms/${roomId}/currentStay`), { breakfast: bf, services: withBreakfast(stay.services, bf) });
    showToast("Đã lưu chế độ ăn sáng");
    window.openRoomAction(roomId);
  } catch (err) {
    showToast(err.message || "Không lưu được", "error");
  }
};

window.openStayEditor = (roomId) => {
  const room = state.rooms[roomId];
  const stay = room?.currentStay;
  if (!stay) return;
  const original = stayPeople(stay);
  const fields = [["name", "Họ và tên *"], ["gender", "Giới tính", ["", "Nam", "Nữ"]], ["dob", "Ngày sinh", "date"],
    ["idType", "Loại giấy tờ", ["", "CCCD", "CMND", "Hộ chiếu", "Giấy tờ khác"]], ["idNo", "Số giấy tờ"], ["phone", "SĐT"], ["address", "Địa chỉ"]];
  const card = (p, i) => `
    <fieldset class="stay-person border border-[#DCE8F3] rounded-xl p-3 grid grid-cols-2 gap-2" data-i="${i}">
      ${fields.map(([k, label, type]) => `<label class="text-xs font-semibold text-slate-600">${label}${Array.isArray(type)
        ? `<select data-k="${k}" class="w-full mt-1 px-2 py-2 border rounded-lg">${type.map((o) => `<option ${o === (p[k] || "") ? "selected" : ""}>${o}</option>`).join("")}</select>`
        : `<input data-k="${k}" type="${type || "text"}" value="${escapeHtml(p[k] || "")}" class="w-full mt-1 px-2 py-2 border rounded-lg" />`}</label>`).join("")}
      ${i === 0 ? "" : `<button type="button" onclick="this.closest('fieldset').remove()" class="text-rose-600 text-xs font-bold justify-self-start self-end py-2">Xóa người này</button>`}
    </fieldset>`;
  openModal(`Khách phòng P.${room.number}`, `
    <form id="stay-form" class="space-y-3 text-sm">
      <div id="stay-people" class="space-y-3 max-h-[60vh] overflow-y-auto">${original.map(card).join("")}</div>
      <div class="flex justify-between gap-2">
        <button type="button" id="stay-add" class="px-3 py-2 rounded-lg bg-[#F2F7FC] text-xs font-bold">+ Thêm người đi cùng</button>
        <button type="submit" class="px-5 py-2 rounded-lg bg-[#0876C9] text-white text-xs font-bold">Lưu</button>
      </div>
    </form>`);
  let next = original.length;
  document.getElementById("stay-add").onclick = () => document.getElementById("stay-people").insertAdjacentHTML("beforeend", card({}, next++));
  document.getElementById("stay-form").onsubmit = async (e) => {
    e.preventDefault();
    const list = [...document.querySelectorAll(".stay-person")].map((f) => ({
      resType: "Tạm trú",
      ...original[Number(f.dataset.i)],
      ...Object.fromEntries([...f.querySelectorAll("[data-k]")].map((el) => [el.dataset.k, el.value.trim()]))
    }));
    if (list.some((p) => !p.name)) return showToast("Mỗi người cần có họ tên", "warning");
    try {
      await update(ref(db, `pms/rooms/${roomId}/currentStay`), { declaration: list, guestName: list[0].name, phone: list[0].phone || "", cccd: list[0].idNo || "" });
      showToast("Đã lưu thông tin khách");
      window.openRoomAction(roomId);
    } catch (err) {
      showToast(err.message || "Không lưu được", "error");
    }
  };
};

// Tìm dịch vụ không phân biệt hoa thường và dấu tiếng Việt
function plainText(v) {
  return String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
}

const visibleServices = () => [...document.querySelectorAll("#add-srv-list .srv-option:not(.hidden)")];

function highlightService(option) {
  document.querySelectorAll("#add-srv-list .srv-option").forEach((o) => {
    o.classList.toggle("bg-[#E6F3FC]", o === option);
    o.setAttribute("aria-selected", String(o === option));
  });
  option?.scrollIntoView({ block: "nearest" });
}

window.closeServiceList = () => {
  document.getElementById("add-srv-list")?.classList.add("hidden");
  document.getElementById("add-srv-search")?.setAttribute("aria-expanded", "false");
};

window.filterServiceOptions = () => {
  const input = document.getElementById("add-srv-search");
  // Đã chọn một món thì mở lại vẫn hiện đủ danh sách
  const text = document.getElementById("add-srv-id").value ? "" : input.value;
  const words = plainText(text).split(/\s+/).filter(Boolean);
  document.querySelectorAll("#add-srv-list .srv-option").forEach((o) => o.classList.toggle("hidden", !words.every((w) => o.dataset.search.includes(w))));
  const found = visibleServices();
  highlightService(found[0]);
  document.getElementById("add-srv-empty").classList.toggle("hidden", found.length > 0);
  document.getElementById("add-srv-list").classList.remove("hidden");
  input.setAttribute("aria-expanded", "true");
};

window.pickService = (option) => {
  document.getElementById("add-srv-id").value = option.dataset.id;
  document.getElementById("add-srv-search").value = option.dataset.name;
  window.closeServiceList();
};

window.serviceSearchKey = (e, roomId) => {
  const open = !document.getElementById("add-srv-list").classList.contains("hidden");
  if (e.key === "Escape") return window.closeServiceList();
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (!open) return window.filterServiceOptions();
    const found = visibleServices();
    const at = found.findIndex((o) => o.getAttribute("aria-selected") === "true");
    highlightService(found[(at + (e.key === "ArrowDown" ? 1 : -1) + found.length) % found.length]);
  }
  if (e.key === "Enter") {
    e.preventDefault();
    const current = visibleServices().find((o) => o.getAttribute("aria-selected") === "true");
    if (open && current) window.pickService(current);
    else if (document.getElementById("add-srv-id").value) window.addServiceToRoom(roomId);
  }
};

// ============================================================
// THANH TOÁN: PHỤ THU, GIẢM GIÁ, VOUCHER, THUẾ
// ============================================================
const checkoutDrafts = {};

function voucherList() {
  try { return JSON.parse(state.settings.vouchersJson || "[]"); } catch { return []; }
}

function findVoucher(code, subtotal) {
  const v = voucherList().find((x) => x.code === code);
  if (!v) return { error: "Mã voucher không tồn tại" };
  if (v.expiry && v.expiry < toISODate(new Date())) return { error: "Voucher đã hết hạn" };
  const used = Object.values(state.invoices || {}).filter((i) => i.voucherCode === code).length;
  if (v.limit && used >= v.limit) return { error: "Voucher đã hết lượt dùng" };
  if (subtotal < Number(v.min || 0)) return { error: `Đơn tối thiểu ${fmtMoney(v.min)}` };
  const amount = v.type === "percent" ? Math.round(subtotal * v.value / 100) : Number(v.value);
  return { code, amount: Math.min(subtotal, amount) };
}

function computeCheckout(bill, d) {
  const subtotal = bill.roomTotal + bill.serviceTotal + Math.max(0, Number(d.surcharge || 0));
  const voucher = d.voucher ? findVoucher(d.voucher, subtotal) : {};
  const voucherAmount = voucher.amount || 0;
  const value = Math.max(0, Number(d.discountValue || 0));
  const manual = Math.min(subtotal - voucherAmount, d.discountType === "percent" ? Math.round(subtotal * Math.min(100, value) / 100) : value);
  const net = subtotal - voucherAmount - manual;
  const s = state.settings;
  const fees = s.taxIncluded || d.tax ? applyFees(net) : { ...applyFees(net), taxRate: 0, taxTotal: 0, grand: net + applyFees(net).feeTotal };
  return {
    ...fees, surcharge: Math.max(0, Number(d.surcharge || 0)), discountAmount: manual, discountNote: d.note || "",
    voucherCode: voucher.code || "", voucherAmount, voucherError: voucher.error || ""
  };
}

function adjustRowsHtml(x) {
  const row = (label, v, sign = "") => v ? `<div class="flex justify-between text-slate-500"><span>${label}:</span><span>${sign}${fmtMoney(v)}</span></div>` : "";
  return row("Phụ thu", x.surcharge) + row(`Voucher ${escapeHtml(x.voucherCode || "")}`, x.voucherAmount, "-") +
    row(`Giảm giá${x.discountNote ? ` (${escapeHtml(x.discountNote)})` : ""}`, x.discountAmount, "-") + feeRowsHtml(x);
}

function checkoutFormHtml(roomId) {
  const s = state.settings;
  const d = checkoutDrafts[roomId] || { tax: Number(s.taxRate || 0) > 0, discountType: "percent" };
  checkoutDrafts[roomId] = d;
  const inp = "w-full mt-1 px-2 py-1.5 border border-slate-200 rounded-lg bg-white";
  const on = `oninput="updateCheckout('${escapeHtml(roomId)}')"`;
  const locked = s.taxIncluded || !Number(s.taxRate || 0);
  const taxText = s.taxIncluded ? "Giá đã gồm thuế, phí" : Number(s.taxRate || 0) ? `Tính thuế VAT ${s.taxRate}%` : "Chưa cấu hình thuế (Cấu hình → Thuế & phí)";
  return `
    <details class="border border-[#DCE8F3] rounded-xl p-3 text-xs bg-white" ${d.discountValue || d.voucher || d.surcharge ? "open" : ""}>
      <summary class="cursor-pointer font-semibold text-[#0876C9]"><i class="fa-solid fa-tags mr-1"></i>Giảm giá, voucher, phụ thu</summary>
      <div class="grid grid-cols-2 gap-2 pt-2">
        <label>Giảm giá<input id="co-discountValue" type="number" min="0" value="${escapeHtml(d.discountValue || "")}" placeholder="0" ${on} class="${inp}" /></label>
        <label>Kiểu giảm<select id="co-discountType" ${on} class="${inp}"><option value="percent" ${d.discountType === "percent" ? "selected" : ""}>Theo %</option><option value="money" ${d.discountType === "money" ? "selected" : ""}>Số tiền (đ)</option></select></label>
        <label class="col-span-2">Lý do giảm<input id="co-note" value="${escapeHtml(d.note || "")}" ${on} class="${inp}" /></label>
        <label>Mã voucher<input id="co-voucher" list="co-vouchers" value="${escapeHtml(d.voucher || "")}" ${on} class="${inp} uppercase" /><datalist id="co-vouchers">${voucherList().map((v) => `<option value="${escapeHtml(v.code)}"></option>`).join("")}</datalist></label>
        <label>Phụ thu (đ)<input id="co-surcharge" type="number" min="0" step="1000" value="${escapeHtml(d.surcharge || "")}" placeholder="0" ${on} class="${inp}" /></label>
      <p id="co-voucher-msg" class="col-span-2 font-semibold"></p>
      </div>
    </details>
      <label class="flex items-center gap-2 text-xs font-semibold"><input id="co-tax" type="checkbox" ${s.taxIncluded || (d.tax && !locked) ? "checked" : ""} ${locked ? "disabled" : ""} ${on} />${taxText}</label>`;
}

window.updateCheckout = (roomId) => {
  const room = state.rooms[roomId];
  if (!room?.currentStay || !document.getElementById("co-summary")) return;
  const d = checkoutDrafts[roomId];
  for (const k of ["discountValue", "discountType", "note", "surcharge"]) d[k] = document.getElementById(`co-${k}`).value;
  d.voucher = document.getElementById("co-voucher").value.trim().toUpperCase();
  const taxBox = document.getElementById("co-tax");
  if (!taxBox.disabled) d.tax = taxBox.checked;
  const bill = calcStayBill(room);
  const x = computeCheckout(bill, d);
  const deposit = Number(room.currentStay.deposit || 0);
  const due = x.grand - deposit;
  const msg = document.getElementById("co-voucher-msg");
  msg.textContent = x.voucherError || (x.voucherCode ? `Đã áp dụng, giảm ${fmtMoney(x.voucherAmount)}` : "");
  msg.className = `font-semibold ${x.voucherError ? "text-rose-600" : "text-emerald-700"}`;
  document.getElementById("co-summary").innerHTML = `
    <div class="flex justify-between"><span>Tiền phòng tạm tính:</span><b>${fmtMoney(bill.roomTotal)}</b></div>
    <div class="flex justify-between"><span>Tiền dịch vụ:</span><b>${fmtMoney(bill.serviceTotal)}</b></div>
    ${adjustRowsHtml(x)}
    <div class="flex justify-between text-slate-500"><span>Đã đặt cọc:</span><span>-${fmtMoney(deposit)}</span></div>
    <div class="flex justify-between text-base font-bold text-emerald-700 pt-2 border-t border-slate-200">
      <span>${due < 0 ? "Trả lại khách" : "Cần thanh toán"}:</span><span>${fmtMoney(Math.abs(due))}</span>
    </div>`;
  updateChange(Math.max(0, due));
};

function updateChange(due) {
  const given = Number(document.getElementById("co-given").value || 0);
  document.getElementById("co-change").textContent = given ? (given >= due ? `Tiền thừa: ${fmtMoney(given - due)}` : `Còn thiếu: ${fmtMoney(due - given)}`) : "";
}

// ---- Quản lý voucher ----
function renderVouchers() {
  const body = document.getElementById("voucher-rows");
  if (!body) return;
  body.innerHTML = voucherList().map((v, i) => `<tr class="border-t border-[#DCE8F3]"><td class="py-2 font-bold">${escapeHtml(v.code)}</td><td>${v.type === "percent" ? `${Number(v.value)}%` : fmtMoney(v.value)}</td><td>${v.min ? fmtMoney(v.min) : "-"}</td><td>${v.expiry ? v.expiry.split("-").reverse().join("/") : "-"}</td><td>${v.limit || "∞"}</td><td class="text-right"><button type="button" onclick="deleteVoucher(${i})" class="text-rose-600 text-xs font-bold">Xóa</button></td></tr>`).join("") || `<tr><td colspan="6" class="py-4 text-center text-slate-400">Chưa có voucher</td></tr>`;
}

async function storeVouchers(list) {
  const vouchersJson = JSON.stringify(list);
  try {
    await update(ref(db, "pms/settings"), { vouchersJson });
    state.settings.vouchersJson = vouchersJson;
    renderVouchers();
    return true;
  } catch (err) {
    showToast(err.message || "Không lưu được", "error");
    return false;
  }
}

window.addVoucher = async () => {
  const val = (k) => document.getElementById(`vc-${k}`).value.trim();
  const v = { code: val("code").toUpperCase(), type: val("type"), value: Number(val("value")), min: Number(val("min") || 0), expiry: val("expiry"), limit: Number(val("limit") || 0) };
  if (!v.code || !(v.value > 0) || (v.type === "percent" && v.value > 100)) return showToast("Nhập mã và mức giảm hợp lệ", "warning");
  if (voucherList().some((x) => x.code === v.code)) return showToast("Mã voucher đã tồn tại", "warning");
  if (await storeVouchers([...voucherList(), v])) showToast("Đã thêm voucher");
};

window.deleteVoucher = (i) => {
  const list = voucherList();
  if (confirm(`Xóa voucher ${list[i].code}?`)) storeVouchers(list.filter((_, n) => n !== i));
};

// ============================================================
// KHÓA CỬA: mỗi khách sạn (Mã KH) chọn một kiểu kết nối
// ============================================================
// Thêm hãng khóa mới: khai báo thêm một mục ở đây, gồm issue() và revoke()
const LOCK_PROVIDERS = {
  none: { label: "Không dùng khóa điện tử" },
  manual: {
    label: "Khóa mã số, cài tay",
    issue: async (cfg) => ({ passcode: Array.from(crypto.getRandomValues(new Uint8Array(cfg.pinLength)), (n) => n % 10).join(""), status: "manual" }),
    revoke: async () => {}
  },
  ttlock: {
    label: "TTLock (tạo mã qua proxy)", needsUrl: true, needsLockId: true,
    issue: async (cfg, map, info) => {
      const d = await lockCall(cfg, "passcode/create", { ...info, lockId: map.lockId, pinLength: cfg.pinLength, addType: map.hasGateway ? 2 : 1 });
      return { passcode: d.passcode || d.keyboardPwd || "", keyId: d.keyboardPwdId || "", status: map.hasGateway ? "active" : "pending_sync" };
    },
    revoke: (cfg, map, pass) => lockCall(cfg, "passcode/delete", { lockId: map.lockId, keyboardPwdId: pass.keyId, deleteType: map.hasGateway ? 2 : 1 })
  },
  card: {
    label: "Khóa thẻ từ (đầu đọc thẻ)", needsUrl: true,
    issue: async (cfg, map, info) => {
      const d = await lockCall(cfg, "card/issue", { ...info, lockId: map.lockId || info.roomNumber });
      return { cardNo: d.cardNo || "", keyId: d.cardNo || "", status: "active" };
    },
    revoke: (cfg, map, pass, info) => lockCall(cfg, "card/cancel", { ...info, lockId: map.lockId || info.roomNumber, cardNo: pass.cardNo })
  }
};

function lockConfig() {
  const s = state.settings;
  // Dùng lại cấu hình TTLock cũ (pms/settings/ttlock) nếu chưa lưu cấu hình mới
  const old = s.ttlock?.enabled ? { provider: "ttlock", url: s.ttlock.proxyUrl, token: s.ttlock.proxyToken, pinLength: s.ttlock.defaultPinLength, mappings: s.ttlock.lockMappings } : {};
  return { provider: "none", url: "", token: "", pinLength: 6, autoIssue: true, autoRevoke: true, mappings: {}, ...old, ...(s.lock || {}) };
}

async function lockCall(cfg, action, payload) {
  if (!cfg.url) throw new Error("Chưa cấu hình địa chỉ kết nối khóa");
  const res = await fetch(`${cfg.url.replace(/\/+$/, "")}/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cfg.token ? { Authorization: `Bearer ${cfg.token}` } : {}) },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.message || `Kết nối khóa lỗi (${res.status})`);
  return data;
}

const logLock = (entry) => push(ref(db, "pms/lockLogs"), { ...entry, at: Date.now(), by: state.currentUser?.name || "" }).catch((err) => console.error(err));

async function issueLockAccess(roomId, checkOutAt) {
  const cfg = lockConfig();
  const provider = LOCK_PROVIDERS[cfg.provider];
  if (!provider?.issue) return;
  const room = state.rooms[roomId];
  const map = cfg.mappings?.[roomId] || {};
  try {
    if (provider.needsLockId && !map.lockId) throw new Error(`P.${room.number} chưa gán Lock ID`);
    const stay = (await get(ref(db, `pms/rooms/${roomId}/currentStay`))).val();
    if (!stay) return;
    let end = new Date(checkOutAt || stay.lockAccess?.endDate || 0).getTime();
    // Không có giờ trả dự kiến hoặc đã qua thì cấp đến giờ trả phòng ngày mai
    if (!(end > Date.now())) end = atClock(Date.now(), state.settings.checkOutTime || "12:00", 1);
    const result = await provider.issue(cfg, map, { roomId, roomNumber: room.number, guestName: stay.guestName, startDate: Date.now(), endDate: end });
    await update(ref(db, `pms/rooms/${roomId}/currentStay`), { lockAccess: { ...result, provider: cfg.provider, endDate: end, issuedAt: Date.now() } });
    logLock({ action: "issue", roomId, keyId: result.keyId || "" });
    showToast(result.passcode ? `Mã mở cửa P.${room.number}: ${result.passcode}` : `Đã cấp thẻ P.${room.number}`);
  } catch (err) {
    logLock({ action: "issue_failed", roomId, message: err.message });
    showToast(`Chưa cấp được khóa P.${room.number}: ${err.message}`, "error");
  }
}

async function revokeLockAccess(roomId, stay) {
  const pass = stay?.lockAccess;
  if (!pass) return true;
  const cfg = lockConfig();
  try {
    await LOCK_PROVIDERS[pass.provider]?.revoke(cfg, cfg.mappings?.[roomId] || {}, pass, { roomId, roomNumber: state.rooms[roomId]?.number });
    logLock({ action: "revoke", roomId, keyId: pass.keyId || "" });
    return true;
  } catch (err) {
    logLock({ action: "revoke_failed", roomId, keyId: pass.keyId || "", message: err.message });
    alert(`CHƯA thu hồi được mã/thẻ phòng ${state.rooms[roomId]?.number}: ${err.message}\nHãy xóa thủ công trên khóa.`);
    return false;
  }
}

function lockCardHtml(roomId, stay) {
  if (lockConfig().provider === "none" && !stay.lockAccess) return "";
  const p = stay.lockAccess;
  const id = escapeHtml(roomId);
  const status = { active: "Đang hiệu lực", pending_sync: "Chờ đồng bộ qua điện thoại", manual: "Cần cài vào khóa" };
  return `<div class="border border-[#DCE8F3] rounded-xl p-3 text-xs flex flex-wrap items-center justify-between gap-2">
    <div><p class="font-semibold uppercase text-slate-700">Khóa cửa</p>${p
      ? `<p class="text-lg font-extrabold tracking-widest text-[#082C62]">${escapeHtml(p.passcode || p.cardNo || "Đã cấp thẻ")}</p><p class="text-slate-500">${status[p.status] || ""} • đến ${fmtTime(p.endDate)}</p>`
      : `<p class="text-amber-700 font-semibold">Chưa cấp mã/thẻ</p>`}</div>
    <div class="flex gap-3">${p ? `<button type="button" onclick="lockAction('${id}','revoke')" class="text-rose-600 font-bold">Thu hồi</button>` : ""}<button type="button" onclick="lockAction('${id}','issue')" class="text-[#0876C9] font-bold">${p ? "Cấp lại" : "Cấp mã/thẻ"}</button></div>
  </div>`;
}

window.lockAction = async (roomId, action) => {
  const stay = state.rooms[roomId]?.currentStay;
  if (!stay) return;
  // Cấp lại thì thu hồi mã cũ trước để không còn hai mã cùng mở được
  if (!(await revokeLockAccess(roomId, stay))) return;
  if (stay.lockAccess) await update(ref(db, `pms/rooms/${roomId}/currentStay`), { lockAccess: null });
  if (action === "issue") await issueLockAccess(roomId, stay.lockAccess?.endDate);
  window.openRoomAction(roomId);
};

let lockList = [];

function renderLockRooms(mappings, locks) {
  lockList = locks;
  const rooms = Object.entries(state.rooms).sort((a, b) => String(a[1].number).localeCompare(String(b[1].number)));
  document.getElementById("lock-count").textContent = locks.length ? `${locks.length} khóa đã tải từ tài khoản TTLock` : "Chưa tải danh sách khóa, có thể nhập Lock ID bằng tay";
  document.getElementById("lock-rooms").innerHTML = rooms.map(([id, r]) => {
    const m = mappings[id] || {};
    const known = locks.some((l) => l.lockId === m.lockId);
    const picker = locks.length
      ? `<select data-lock-id onchange="lockPicked(this)" class="w-full px-2 py-1.5 border rounded"><option value="">-- Chưa gán khóa --</option>${locks.map((l) => `<option value="${escapeHtml(l.lockId)}" ${l.lockId === m.lockId ? "selected" : ""}>${escapeHtml(l.alias)} (ID ${escapeHtml(l.lockId)})</option>`).join("")}${m.lockId && !known ? `<option value="${escapeHtml(m.lockId)}" selected>ID ${escapeHtml(m.lockId)} (không có trong danh sách)</option>` : ""}</select>`
      : `<input data-lock-id value="${escapeHtml(m.lockId || "")}" placeholder="Lock ID" class="w-full px-2 py-1.5 border rounded" />`;
    return `<tr data-room="${escapeHtml(id)}" class="border-t border-[#DCE8F3]"><td class="py-1.5 pr-2 font-bold whitespace-nowrap">P.${escapeHtml(r.number)}</td><td>${picker}</td><td class="text-center"><input data-gateway type="checkbox" ${m.hasGateway ? "checked" : ""} /></td></tr>`;
  }).join("") || `<tr><td colspan="3" class="py-4 text-center text-amber-700">Chưa có phòng nào. Hãy thêm phòng ở menu “Phòng &amp; Cài đặt” rồi quay lại gán khóa.</td></tr>`;
}

window.lockPicked = (select) => {
  const lock = lockList.find((l) => l.lockId === select.value);
  select.closest("tr").querySelector("[data-gateway]").checked = Boolean(lock?.hasGateway);
};

function readLockMappings() {
  const mappings = {};
  document.querySelectorAll("#lock-rooms tr[data-room]").forEach((tr) => {
    const lockId = tr.querySelector("[data-lock-id]").value.trim();
    if (lockId) mappings[tr.dataset.room] = { lockId, hasGateway: tr.querySelector("[data-gateway]").checked };
  });
  return mappings;
}

window.loadLockList = async () => {
  const val = (k) => document.getElementById(`lock-${k}`).value.trim();
  try {
    const data = await lockCall({ url: val("url"), token: val("token") }, "lock/list", {});
    const locks = (data.locks || data.list || []).map((l) => ({ lockId: String(l.lockId), alias: l.lockAlias || l.lockName || `Khóa ${l.lockId}`, hasGateway: Boolean(Number(l.hasGateway)) }));
    if (!locks.length) return showToast("Proxy không trả về khóa nào", "warning");
    const mappings = readLockMappings();
    // Tự gợi ý khóa có tên chứa đúng số phòng
    for (const [id, room] of Object.entries(state.rooms)) {
      if (mappings[id]) continue;
      const number = String(room.number).replace(/[^0-9a-z]/gi, "");
      const hits = locks.filter((l) => l.alias.split(/[^0-9a-z]+/i).some((w) => w.toLowerCase() === number.toLowerCase()));
      if (hits.length === 1) mappings[id] = { lockId: hits[0].lockId, hasGateway: hits[0].hasGateway };
    }
    renderLockRooms(mappings, locks);
    showToast(`Đã tải ${locks.length} khóa. Kiểm tra rồi bấm Lưu cấu hình`);
  } catch (err) {
    showToast(`Không tải được danh sách khóa: ${err.message}`, "error");
  }
};

function renderLockConfig() {
  const cfg = lockConfig();
  const el = (id) => document.getElementById(id);
  el("lock-provider").innerHTML = Object.entries(LOCK_PROVIDERS).map(([k, p]) => `<option value="${k}" ${k === cfg.provider ? "selected" : ""}>${p.label}</option>`).join("");
  for (const k of ["url", "token", "pinLength"]) el(`lock-${k}`).value = cfg[k] || "";
  el("lock-autoIssue").checked = cfg.autoIssue;
  el("lock-autoRevoke").checked = cfg.autoRevoke;
  renderLockRooms(cfg.mappings || {}, cfg.locks || []);
  window.lockProviderChanged();
}

window.lockProviderChanged = () => {
  const key = document.getElementById("lock-provider").value;
  document.querySelectorAll("[data-lock-show]").forEach((e) => e.classList.toggle("hidden", !e.dataset.lockShow.split(" ").includes(key)));
};

window.saveLockConfig = async (test) => {
  const val = (k) => document.getElementById(`lock-${k}`);
  const mappings = readLockMappings();
  const lock = { provider: val("provider").value, url: val("url").value.trim(), token: val("token").value.trim(), pinLength: Math.min(9, Math.max(4, Number(val("pinLength").value) || 6)), autoIssue: val("autoIssue").checked, autoRevoke: val("autoRevoke").checked, mappings, locks: lockList };
  try {
    if (test) {
      await lockCall(lock, "health", {});
      return showToast("Kết nối khóa thành công");
    }
    await update(ref(db, "pms/settings"), { lock });
    state.settings.lock = lock;
    showToast("Đã lưu cấu hình khóa");
  } catch (err) {
    showToast(err.message, "error");
  }
};

// ============================================================
// KÊNH OTA & NGUỒN KHÁCH
// ============================================================
const DIRECT_SOURCES = ["Trực tiếp", "Điện thoại", "Zalo / Facebook", "Website"];

function channelList() {
  try {
    if (state.settings.channelsJson) return JSON.parse(state.settings.channelsJson);
  } catch (err) { console.error(err); }
  // Hoa hồng để 0 cho đến khi khách sạn nhập theo hợp đồng của mình
  return ["Booking.com", "Agoda", "Traveloka", "Airbnb", "Expedia"].map((name) => ({ name, rate: 0, active: true }));
}

const sourceNames = () => [...new Set([...DIRECT_SOURCES, ...channelList().filter((c) => c.active).map((c) => c.name), "Khác"])];

function renderOta() {
  const el = (id) => document.getElementById(id);
  el("ota-month").value ||= toISODate(new Date()).slice(0, 7);
  const month = el("ota-month").value;
  const inMonth = (t) => t && toISODate(new Date(t)).startsWith(month);
  const rows = {};
  const row = (name) => (rows[name || "Trực tiếp"] ||= { bookings: 0, cancelled: 0, bills: 0, revenue: 0 });
  Object.values(state.bookings || {}).filter((b) => String(b.checkInDate || "").startsWith(month)).forEach((b) => {
    row(b.source).bookings++;
    if (b.status === "cancelled") row(b.source).cancelled++;
  });
  Object.values(state.invoices || {}).filter((i) => inMonth(i.checkoutAt)).forEach((i) => {
    row(i.source).bills++;
    // Doanh thu gồm cả phần khách đã cọc
    row(i.source).revenue += Number(i.total || 0) + Number(i.deposit || 0);
  });
  const rate = Object.fromEntries(channelList().map((c) => [c.name, Number(c.rate || 0)]));
  el("ota-report").innerHTML = Object.entries(rows).sort((a, b) => b[1].revenue - a[1].revenue).map(([name, r]) => {
    const fee = Math.round(r.revenue * (rate[name] || 0) / 100);
    return `<tr class="border-t border-[#DCE8F3]"><td class="py-2 font-bold">${escapeHtml(name)}</td><td>${r.bookings}${r.cancelled ? ` <span class="text-rose-600">(hủy ${r.cancelled})</span>` : ""}</td><td>${r.bills}</td><td>${fmtMoney(r.revenue)}</td><td class="text-rose-600">${fmtMoney(fee)}</td><td class="font-bold">${fmtMoney(r.revenue - fee)}</td></tr>`;
  }).join("") || `<tr><td colspan="6" class="py-4 text-center text-slate-400">Chưa có dữ liệu trong tháng</td></tr>`;

  el("ota-channels").innerHTML = channelList().map((c, i) => `<div class="flex items-center gap-2 py-1.5 border-t border-[#DCE8F3]"><b class="flex-1">${escapeHtml(c.name)}</b><label>Hoa hồng <input type="number" min="0" max="100" step="0.1" value="${Number(c.rate || 0)}" onchange="setChannel(${i}, 'rate', this.value)" class="w-16 px-2 py-1 border rounded" /> %</label><label class="flex gap-1"><input type="checkbox" ${c.active ? "checked" : ""} onchange="setChannel(${i}, 'active', this.checked)" />Đang bán</label></div>`).join("");
  el("ota-import-channel").innerHTML = channelList().filter((c) => c.active).map((c) => `<option>${escapeHtml(c.name)}</option>`).join("");
  el("ota-import-room").innerHTML = Object.values(state.rooms).sort((a, b) => String(a.number).localeCompare(String(b.number))).map((r) => `<option value="${escapeHtml(r.number)}">P.${escapeHtml(r.number)} • ${escapeHtml(r.type || "")}</option>`).join("");
}
window.renderOta = renderOta;

async function saveChannels(list) {
  const channelsJson = JSON.stringify(list);
  try {
    await update(ref(db, "pms/settings"), { channelsJson });
    state.settings.channelsJson = channelsJson;
    renderOta();
    showToast("Đã lưu kênh bán");
  } catch (err) {
    showToast(err.message || "Không lưu được", "error");
  }
}

window.setChannel = (i, key, value) => {
  const list = channelList();
  list[i][key] = key === "rate" ? Math.min(100, Math.max(0, Number(value) || 0)) : value;
  saveChannels(list);
};

window.addChannel = () => {
  const input = document.getElementById("ota-new");
  const name = input.value.trim();
  if (!name || channelList().some((c) => c.name.toLowerCase() === name.toLowerCase())) return showToast("Nhập tên kênh chưa có", "warning");
  input.value = "";
  saveChannels([...channelList(), { name, rate: 0, active: true }]);
};

// Đọc lịch iCal: mỗi VEVENT là một lượt giữ phòng
function parseIcal(text) {
  const lines = text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  const events = [];
  let current = null;
  const date = (v) => v.replace(/^(\d{4})(\d{2})(\d{2}).*$/, "$1-$2-$3");
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") current = {};
    else if (line === "END:VEVENT") { if (current?.uid && current.start && current.end) events.push(current); current = null; }
    else if (current) {
      const value = line.slice(line.indexOf(":") + 1).trim();
      if (line.startsWith("UID")) current.uid = value;
      else if (line.startsWith("DTSTART")) current.start = date(value);
      else if (line.startsWith("DTEND")) current.end = date(value);
      else if (line.startsWith("SUMMARY")) current.summary = value.replace(/\\([,;])/g, "$1");
    }
  }
  return events;
}

window.importIcal = async (input) => {
  const file = input.files[0];
  input.value = "";
  const channel = document.getElementById("ota-import-channel").value;
  const roomNumber = document.getElementById("ota-import-room").value;
  if (!file || !channel || !roomNumber) return showToast("Chọn kênh, phòng và file .ics", "warning");
  const result = document.getElementById("ota-result");
  const known = new Set(Object.values(state.bookings || {}).map((b) => b.otaUid));
  const events = parseIcal(await file.text()).filter((e) => e.end >= toISODate(new Date()));
  if (!events.length) return showToast("File không có lượt đặt từ hôm nay trở đi", "warning");
  if (!confirm(`Nhập ${events.length} lượt đặt của ${channel} vào P.${roomNumber}?`)) return;
  let added = 0;
  let skipped = 0;
  const errors = [];
  for (const e of events) {
    if (known.has(e.uid)) { skipped++; continue; }
    try {
      const booking = await createBookingRecord({ guestName: e.summary || `Khách ${channel}`, phone: "", cccd: "", roomNumber, checkInDate: e.start, checkOutDate: e.end, deposit: 0, collectDepositNow: false, source: channel });
      await update(ref(db, `pms/bookings/${booking.id}`), { source: channel, otaUid: e.uid });
      known.add(e.uid);
      added++;
    } catch (err) {
      errors.push(`${e.start} → ${e.end}: ${err.message}`);
    }
  }
  result.textContent = [`Đã nhập ${added}, bỏ qua ${skipped} lượt đã có, lỗi ${errors.length}.`, ...errors].join("\n");
  renderOta();
};

// ============================================================
// SAO LƯU DỮ LIỆU THEO KHOẢNG THỜI GIAN
// ============================================================
// Mốc thời gian của các nhóm phát sinh; nhóm không khai báo ở đây là danh mục, lưu đầy đủ
const BACKUP_DATED = {
  invoices: (x) => x.checkoutAt, roomTransfers: (x) => x.at, cashflow: (x) => x.createdAt, lockLogs: (x) => x.at, ttlockLogs: (x) => x.at, aiSessions: (x) => x.updatedAt || x.createdAt,
  bookings: (x) => x.checkInDate ? parseISODate(x.checkInDate).getTime() : x.createdAt,
  inventoryLogs: (x) => x.createdAt, inventoryBatches: (x) => x.createdAt, supplierPayments: (x) => x.createdAt
};
const BACKUP_SECRETS = /^(password|apiKey|token|proxyToken|botToken|telegramToken|secret)$/i;

window.backupData = async (format) => {
  if (state.currentUser?.role !== "admin") return showToast("Chỉ quản trị viên được sao lưu", "error");
  const from = document.getElementById("bk-from").value;
  const to = document.getElementById("bk-to").value;
  if ((from && to && from > to)) return showToast("Ngày bắt đầu phải trước ngày kết thúc", "warning");
  const start = from ? new Date(`${from}T00:00:00`).getTime() : -Infinity;
  const end = to ? new Date(`${to}T23:59:59.999`).getTime() : Infinity;
  try {
    const raw = (await get(ref(db, "pms"))).val() || {};
    // Bỏ mật khẩu và khóa bí mật khỏi file tải về
    const data = JSON.parse(JSON.stringify(raw, (key, value) => (BACKUP_SECRETS.test(key) ? undefined : value)));
    const counts = [];
    for (const [name, group] of Object.entries(data)) {
      const stamp = BACKUP_DATED[name] || (/logs?$|payments$|batches$/i.test(name) ? (x) => x.createdAt || x.at : null);
      if (stamp && group && typeof group === "object") {
        data[name] = Object.fromEntries(Object.entries(group).filter(([, x]) => { const t = Number(stamp(x || {})); return !t || (t >= start && t <= end); }));
      }
      counts.push(`${name}: ${Object.keys(data[name] || {}).length}`);
    }
    const filename = `sao-luu_${TENANT || "goc"}_${from || "dau"}_${to || toISODate(new Date())}`;
    if (format === "xlsx") {
      const book = XLSX.utils.book_new();
      for (const [name, group] of Object.entries(data)) {
        const rows = Object.entries(group || {}).map(([id, x]) => {
          const row = { id };
          for (const [k, v] of Object.entries(x && typeof x === "object" ? x : { value: x })) row[k] = (typeof v === "object" ? JSON.stringify(v) : String(v)).slice(0, 32000);
          return row;
        });
        if (rows.length) XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), name.slice(0, 31));
      }
      XLSX.writeFile(book, `${filename}.xlsx`);
    } else {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify({ tenant: TENANT, from, to, exportedAt: new Date().toISOString(), pms: data }, null, 2)], { type: "application/json" }));
      a.download = `${filename}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    }
    document.getElementById("bk-result").textContent = `Đã sao lưu: ${counts.join(" • ")}`;
  } catch (err) {
    showToast("Sao lưu thất bại: " + err.message, "error");
  }
};

// ---- Khôi phục từ file JSON đã sao lưu ----
let restoreFile = null;
const RESTORE_LABELS = { rooms: "Phòng (gồm khách đang ở)", bookings: "Đặt phòng", invoices: "Hóa đơn", cashflow: "Thu chi", services: "Dịch vụ & tồn kho", customers: "Khách hàng", settings: "Cấu hình", staff: "Nhân viên", suppliers: "Nhà cung cấp" };

window.readBackup = async (input) => {
  const box = document.getElementById("rs-groups");
  restoreFile = null;
  box.innerHTML = "";
  try {
    const file = JSON.parse(await input.files[0].text());
    if (!file.pms || typeof file.pms !== "object") throw new Error("Không phải file sao lưu của phần mềm");
    if ((file.tenant || "") !== TENANT) throw new Error(`File này của mã "${file.tenant || "hệ thống gốc"}", không khớp tài khoản đang đăng nhập`);
    restoreFile = file;
    // Phòng và nhân viên không chọn sẵn vì dễ ghi đè tình trạng đang dùng
    box.innerHTML = `<p class="w-full">File sao lưu lúc ${escapeHtml(new Date(file.exportedAt).toLocaleString("vi-VN"))}. Chọn nhóm cần khôi phục:</p>` +
      Object.entries(file.pms).map(([name, group]) => `<label class="flex items-center gap-1.5"><input type="checkbox" value="${escapeHtml(name)}" ${name === "rooms" || name === "staff" ? "" : "checked"} />${escapeHtml(RESTORE_LABELS[name] || name)} (${Object.keys(group || {}).length})</label>`).join("") +
      `<button type="button" onclick="restoreData()" class="w-full py-2 rounded-lg bg-rose-600 text-white font-bold">Khôi phục các nhóm đã chọn</button>`;
  } catch (err) {
    showToast(err.message, "error");
  }
};

// File sao lưu không chứa mật khẩu, token nên giữ lại giá trị đang có trên máy chủ
function keepSecrets(current, incoming) {
  if (!current || typeof current !== "object" || !incoming || typeof incoming !== "object") return incoming;
  for (const [key, value] of Object.entries(current)) {
    if (BACKUP_SECRETS.test(key)) incoming[key] ??= value;
    else if (key in incoming) keepSecrets(value, incoming[key]);
  }
  return incoming;
}

window.restoreData = async () => {
  if (state.currentUser?.role !== "admin" || !restoreFile) return showToast("Chỉ quản trị viên được khôi phục", "error");
  const groups = [...document.querySelectorAll("#rs-groups input:checked")].map((i) => i.value);
  if (!groups.length) return showToast("Chọn ít nhất một nhóm dữ liệu", "warning");
  if (prompt(`Dữ liệu trùng mã sẽ bị ghi đè bằng bản trong file.\nDữ liệu tạo sau khi sao lưu vẫn được giữ.\nGõ KHOI PHUC để tiếp tục:`)?.trim().toUpperCase() !== "KHOI PHUC") return;
  const result = document.getElementById("rs-result");
  try {
    // Lưu bản hiện tại để quay lại được nếu chọn nhầm file
    document.getElementById("bk-from").value = "";
    document.getElementById("bk-to").value = "";
    await window.backupData("json");
    const current = (await get(ref(db, "pms"))).val() || {};
    const updates = {};
    for (const name of groups) {
      for (const [id, value] of Object.entries(restoreFile.pms[name] || {})) {
        updates[`pms/${name}/${id}`] = keepSecrets(current[name]?.[id], structuredClone(value));
      }
    }
    await update(ref(db), updates);
    result.textContent = `Đã khôi phục ${Object.keys(updates).length} mục. Hãy tải lại trang.`;
    showToast("Khôi phục dữ liệu thành công");
  } catch (err) {
    result.textContent = `Khôi phục thất bại, dữ liệu chưa thay đổi: ${err.message}`;
  }
};

// ============================================================
// ĐỔI PHÒNG: khách đang ở và đặt phòng chờ nhận
// ============================================================
const roomOptionText = (r) => `P.${r.number} • ${r.type || "Standard"} • ${fmtMoney(r.priceDay)}/ngày`;
const byNumber = (a, b) => String(a[1].number).localeCompare(String(b[1].number));
const transferLog = (data) => ({ ...data, at: Date.now(), by: state.currentUser?.name || "" });
const inp = "w-full mt-1 px-3 py-2 border border-[#D4E2F0] rounded-lg bg-white";

function transferModal(title, fields, onSave) {
  openModal(title, `<form id="move-form" class="space-y-3 text-xs font-semibold text-slate-600">${fields}
    <button class="w-full py-2.5 rounded-lg bg-[#0876C9] text-white font-bold text-sm">Xác nhận đổi phòng</button></form>`);
  document.getElementById("move-form").onsubmit = async (e) => {
    e.preventDefault();
    const button = e.submitter;
    button.disabled = true;
    try {
      await onSave(Object.fromEntries(new FormData(e.target)));
    } catch (err) {
      showToast(err.message || "Không đổi được phòng", "error");
      button.disabled = false;
    }
  };
}

window.openRoomTransfer = (roomId) => {
  const from = state.rooms[roomId];
  const stay = from?.currentStay;
  if (!stay) return;
  const free = Object.entries(state.rooms).filter(([id, r]) => id !== roomId && r.status === "available").sort(byNumber);
  if (!free.length) return showToast("Không còn phòng trống để đổi", "warning");
  const today = toISODate(new Date());
  const planned = String(stay.declaration?.[0]?.to || "").slice(0, 10);
  const endDate = planned > today ? planned : addDaysISO(today, 1);
  transferModal(`Đổi phòng P.${from.number} • ${escapeHtml(stay.guestName || "")}`, `
    <label class="block">Chuyển sang phòng<select name="to" class="${inp}">${free.map(([id, r]) => `<option value="${escapeHtml(id)}">${escapeHtml(roomOptionText(r))}</option>`).join("")}</select></label>
    <label class="block">Lý do<select name="reason" class="${inp}"><option>Khách yêu cầu</option><option>Phòng hỏng / sự cố</option><option>Nâng hạng phòng</option><option>Sắp xếp của khách sạn</option></select></label>
    <label class="block">Cách tính giá<select name="price" class="${inp}"><option value="keep">Giữ giá phòng cũ</option><option value="new">Tính theo giá phòng mới cho cả lượt ở</option></select></label>
    <label class="block">Điều chỉnh thêm (đ, số âm để giảm)<input name="adjust" type="number" step="1000" value="0" class="${inp}" /></label>
    <label class="block">Phòng cũ sau khi đổi<select name="oldStatus" class="${inp}"><option value="dirty">Cần dọn</option><option value="maintenance">Bảo trì</option><option value="available">Trống sạch</option></select></label>`,
  async (v) => {
    // Đọc lại từ máy chủ để không chuyển đè lên phòng vừa có người nhận
    const [a, b] = await Promise.all([roomId, v.to].map(async (id) => (await get(ref(db, `pms/rooms/${id}`))).val()));
    if (!a?.currentStay) throw new Error("Phòng này không còn khách");
    if (!b || b.status !== "available" || b.currentStay) throw new Error("Phòng mới không còn trống");
    const clash = findBookingConflicts({ roomNumber: b.number, checkInDate: today, checkOutDate: endDate });
    if (clash.length && !confirm(`P.${b.number} đã có lịch đặt: ${clash.map((c) => c.guestName).join(", ")}. Vẫn đổi?`)) throw new Error("Đã hủy đổi phòng");
    const moved = { ...a.currentStay, transferAdjust: Number(a.currentStay.transferAdjust || 0) + Number(v.adjust || 0) };
    const rate = { ...a, ...moved.rateOverride };
    moved.rateOverride = v.price === "keep" ? { priceDay: rate.priceDay || 0, priceHour: rate.priceHour || 0, priceOvernight: rate.priceOvernight || 0 } : null;
    // Thu hồi mã/thẻ phòng cũ rồi cấp cho phòng mới
    const access = moved.lockAccess;
    if (access && !(await revokeLockAccess(roomId, a.currentStay)) && !confirm("Chưa thu hồi được khóa phòng cũ. Vẫn đổi phòng?")) throw new Error("Đã hủy đổi phòng");
    delete moved.lockAccess;
    const updates = {
      [`pms/rooms/${roomId}/currentStay`]: null,
      [`pms/rooms/${roomId}/status`]: v.oldStatus,
      [`pms/rooms/${v.to}/currentStay`]: moved,
      [`pms/rooms/${v.to}/status`]: "occupied",
      [`pms/roomTransfers/${push(ref(db, "pms/roomTransfers")).key}`]: transferLog({ from: a.number, to: b.number, guestName: moved.guestName || "", reason: v.reason, price: v.price, adjust: Number(v.adjust || 0) })
    };
    if (moved.bookingId && state.bookings[moved.bookingId]) updates[`pms/bookings/${moved.bookingId}/roomNumber`] = String(b.number);
    await update(ref(db), updates);
    checkoutDrafts[v.to] = checkoutDrafts[roomId];
    delete checkoutDrafts[roomId];
    showToast(`Đã chuyển khách từ P.${a.number} sang P.${b.number}`);
    if (lockConfig().autoIssue) issueLockAccess(v.to, access?.endDate || moved.declaration?.[0]?.to);
    window.openRoomAction(v.to);
  });
};

window.openBookingTransfer = (bookingId) => {
  const booking = state.bookings[bookingId];
  if (!booking || booking.status !== "pending") return;
  const range = { checkInDate: booking.checkInDate, checkOutDate: booking.checkOutDate };
  const free = Object.entries(state.rooms).filter(([, r]) => String(r.number) !== String(booking.roomNumber) && r.status !== "maintenance" && !findBookingConflicts({ roomNumber: r.number, ...range }).length).sort(byNumber);
  if (!free.length) return showToast("Không có phòng nào trống đúng lịch này", "warning");
  transferModal(`Đổi phòng đặt trước • ${escapeHtml(booking.guestName || "")}`, `
    <p>Đang giữ P.${escapeHtml(booking.roomNumber)} • ${escapeHtml(booking.checkInDate)} → ${escapeHtml(booking.checkOutDate)}</p>
    <label class="block">Đổi sang phòng<select name="to" class="${inp}">${free.map(([, r]) => `<option value="${escapeHtml(r.number)}">${escapeHtml(roomOptionText(r))}</option>`).join("")}</select></label>
    <label class="block">Lý do<input name="reason" value="Khách yêu cầu" class="${inp}" /></label>`,
  async (v) => {
    if (findBookingConflicts({ roomNumber: v.to, ...range }).length) throw new Error("Phòng vừa bị đặt trùng lịch");
    await update(ref(db), {
      [`pms/bookings/${bookingId}/roomNumber`]: String(v.to),
      [`pms/roomTransfers/${push(ref(db, "pms/roomTransfers")).key}`]: transferLog({ from: booking.roomNumber, to: v.to, guestName: booking.guestName || "", reason: v.reason })
    });
    closeModal();
    showToast(`Đã đổi đặt phòng sang P.${v.to}`);
  });
};

onValue(ref(db, "pms/roomTransfers"), (snap) => { state.roomTransfers = snap.val() || {}; }, (err) => console.error(err));

window.openRoomAction = (roomId) => {
  const room = state.rooms[roomId];
  if (!room) return;

  if (room.status === "available") {
    openQuickBooking(roomId);
  } else if (room.status === "occupied") {
    const stay = room.currentStay || {};
    const bill = calcStayBill(room);
    const deposit = Number(stay.deposit || 0);
    const finalTotal = Math.max(0, bill.grand - deposit);
    const srvOptions = Object.entries(state.services).map(([id, s]) => `
      <button type="button" role="option" tabindex="-1" data-id="${escapeHtml(id)}" data-name="${escapeHtml(s.name)}" data-search="${escapeHtml(plainText(`${s.name} ${s.category || ""}`))}" onmousedown="event.preventDefault()" onclick="pickService(this)" class="srv-option w-full flex items-center justify-between gap-3 px-3 py-2 text-left hover:bg-[#E6F3FC]">
        <span class="min-w-0"><span class="block font-semibold truncate">${escapeHtml(s.name)}</span>${s.stock !== undefined ? `<span class="block text-[11px] text-slate-500">Tồn: ${Number(s.stock)}</span>` : ""}</span>
        <span class="font-bold text-[#0876C9] tabular-nums shrink-0">${fmtMoney(s.price)}</span>
      </button>`).join("");

    const usedSrvHtml = (stay.services || []).length
      ? (stay.services || []).map((s, idx) => `
          <div class="flex items-center justify-between py-1 text-xs">
            <span>${escapeHtml(s.name)} x${Number(s.qty)}</span>
            <div class="flex items-center gap-2">
              <span class="font-medium tabular-nums">${fmtMoney(s.price * s.qty)}</span>
              <button type="button" onclick="removeRoomService('${escapeHtml(roomId)}', ${idx})" class="text-rose-500 hover:text-rose-700"><i class="fa-solid fa-trash"></i></button>
            </div>
          </div>`).join("")
      : `<p class="text-xs text-slate-400 italic">Chưa sử dụng dịch vụ</p>`;

    openModal(`Phòng P.${room.number} • ${stay.guestName || ""}`, `
      <div class="grid md:grid-cols-[1fr_340px] gap-4 text-sm items-start">
        <div class="space-y-3 min-w-0">
        ${stayInfoHtml(roomId, stay)}

        <div class="border border-slate-200 rounded-xl p-3 space-y-2">
          <p class="font-semibold text-xs text-slate-700 uppercase">Thêm Dịch vụ / Minibar</p>
          <div class="relative">
            <i class="fa-solid fa-magnifying-glass absolute left-3 top-3 text-slate-400"></i>
            <input id="add-srv-search" type="text" role="combobox" aria-expanded="false" aria-controls="add-srv-list" autocomplete="off" onfocus="filterServiceOptions()" onclick="filterServiceOptions()" oninput="document.getElementById('add-srv-id').value='';filterServiceOptions()" onblur="closeServiceList()" onkeydown="serviceSearchKey(event, '${escapeHtml(roomId)}')" placeholder="Tìm và chọn dịch vụ..." class="w-full pl-9 pr-3 py-2.5 border border-slate-200 rounded-lg text-xs" />
            <input id="add-srv-id" type="hidden" />
            <div id="add-srv-list" role="listbox" class="hidden absolute left-0 right-0 top-full mt-1 z-10 max-h-56 overflow-y-auto bg-white border border-[#D4E2F0] rounded-lg shadow-xl text-xs divide-y divide-[#F2F7FC]">
              ${srvOptions}
              <p id="add-srv-empty" class="hidden px-3 py-3 text-slate-500">Không tìm thấy dịch vụ phù hợp</p>
            </div>
          </div>
          <div class="flex justify-end items-center gap-2">
            <span class="text-xs text-slate-500">Số lượng</span>
            <input id="add-srv-qty" type="number" min="1" value="1" class="w-16 px-2 py-1.5 border border-slate-200 rounded-lg text-xs text-center" />
            <button type="button" onclick="addServiceToRoom('${escapeHtml(roomId)}')" class="px-3 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-semibold">Thêm</button>
          </div>
          <div class="pt-2 border-t border-slate-100">${usedSrvHtml}</div>
        </div>

        </div>
        <div class="space-y-3 md:sticky md:top-0 bg-[#F2F7FC] rounded-xl p-3">
        <p class="font-extrabold text-[#082C62]">Thanh toán</p>
        <div id="co-summary" class="bg-white p-3 rounded-xl space-y-1.5 text-sm tabular-nums"></div>
        ${checkoutFormHtml(roomId)}
        <div class="space-y-1 text-xs">
          <label class="flex items-center justify-between gap-2 font-semibold">Tiền khách đưa<input id="co-given" type="number" min="0" step="1000" oninput="updateCheckout('${escapeHtml(roomId)}')" class="w-36 px-2 py-1.5 border border-slate-200 rounded-lg" /></label>
          <b id="co-change" class="text-[#0876C9]"></b>
        </div>

        <div class="space-y-2">
          <select id="checkout-method" class="w-full bg-white px-3 py-2 border border-slate-200 rounded-xl text-sm">
            <option value="Tiền mặt">Tiền mặt</option>
            <option value="Chuyển khoản">Chuyển khoản (VietQR)</option>
            <option value="Thẻ POS">Thẻ POS</option>
          </select>
          <button onclick="submitCheckOut('${escapeHtml(roomId)}')" class="w-full py-3 bg-[#0876C9] hover:bg-[#065E9E] text-white rounded-xl font-bold">
            Trả phòng & In HĐ
          </button>
        </div>
        </div>
      </div>
    `);
    document.getElementById("modal-body").parentElement.classList.replace("max-w-xl", "max-w-4xl");
    window.updateCheckout(roomId);
  } else if (room.status === "dirty") {
    openModal(`Phòng P.${room.number} đang chờ dọn`, `
      <div class="space-y-4 text-sm text-center py-4">
        <i class="fa-solid fa-broom text-4xl text-amber-500"></i>
        <p class="text-slate-600">Xác nhận phòng <b>P.${escapeHtml(room.number)}</b> đã dọn xong?</p>
        <div class="flex justify-center gap-2">
          <button onclick="closeModal(); openHousekeepingModal('${escapeHtml(roomId)}')" class="px-4 py-2.5 bg-slate-100 text-slate-700 rounded-xl font-semibold">Mở Checklist</button>
          <button onclick="completeHousekeeping('${escapeHtml(roomId)}'); closeModal();" class="px-6 py-2.5 bg-[#0876C9] hover:bg-[#065E9E] text-white rounded-xl font-semibold">Đã dọn xong (Trống sạch)</button>
        </div>
      </div>
    `);
  } else {
    openModal(`Phòng P.${room.number} đang bảo trì`, `
      <div class="space-y-4 text-sm text-center py-4">
        <i class="fa-solid fa-screwdriver-wrench text-4xl text-slate-400"></i>
        <p class="text-slate-600">Hoàn tất bảo trì phòng <b>P.${escapeHtml(room.number)}</b>?</p>
        <button onclick="completeHousekeeping('${escapeHtml(roomId)}'); closeModal();" class="px-6 py-2.5 bg-[#0876C9] hover:bg-[#065E9E] text-white rounded-xl font-semibold">Mở lại phòng</button>
      </div>
    `);
  }
};

window.saveDeclaration = (path, list) => update(ref(db, path), { declaration: list });

window.submitCheckIn = async (e, roomId) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const deposit = Math.max(0, Number(fd.get("deposit") || 0));
  const now = Date.now();
  const room = state.rooms[roomId];
  try {
    await update(ref(db, `pms/rooms/${roomId}`), {
      status: "occupied",
      currentStay: {
        guestName: fd.get("guestName").trim(),
        phone: fd.get("phone").trim(),
        cccd: fd.get("cccd").trim(),
        rentType: fd.get("rentType"),
        deposit,
        depositStatus: deposit > 0 ? "paid" : "none",
        checkInAt: now,
        services: []
      }
    });
    if (deposit > 0) {
      await push(ref(db, "pms/cashflow"), {
        code: "PT" + String(now).slice(-6),
        type: "in",
        category: "Thu đặt cọc",
        amount: deposit,
        method: "Tiền mặt",
        person: fd.get("guestName").trim(),
        note: `Thu cọc/trả trước khi nhận P.${room?.number || roomId}`,
        createdAt: now,
        ...getActorMeta()
      });
    }
    closeModal();
    showToast("Nhận phòng thành công!");
  } catch (err) {
    showToast("Lỗi lưu Firebase: " + err.message, "error");
  }
};

window.setRoomStatus = async (roomId, status) => {
  try {
    await update(ref(db, `pms/rooms/${roomId}`), { status });
    closeModal();
    showToast("Đã cập nhật trạng thái phòng");
  } catch (err) {
    showToast("Lỗi cập nhật: " + err.message, "error");
  }
};

window.addServiceToRoom = async (roomId) => {
  const srvId = document.getElementById("add-srv-id").value;
  const qty = Math.max(1, Number(document.getElementById("add-srv-qty").value || 1));
  const srv = state.services[srvId];
  if (!srv) return showToast("Vui lòng chọn dịch vụ hợp lệ", "warning");

  if (srv.stock !== undefined && Number(srv.stock) < qty) {
    showToast(`Cảnh báo: ${srv.name} chỉ còn ${srv.stock} trong kho`, "warning");
  }

  const room = state.rooms[roomId];
  const list = [...(room.currentStay?.services || [])];
  list.push({ id: srvId, name: srv.name, price: Number(srv.price || 0), qty });

  await update(ref(db, `pms/rooms/${roomId}/currentStay`), { services: list });

  if (srv.stock !== undefined) {
    const oldStock = Number(srv.stock || 0);
    const newStock = Math.max(0, oldStock - qty);
    await update(ref(db, `pms/services/${srvId}`), { stock: newStock });
    await push(ref(db, "pms/inventoryLogs"), {
      type: "out",
      serviceId: srvId,
      serviceName: srv.name,
      qtyChange: -qty,
      afterStock: newStock,
      note: `Bán cho P.${room.number}`,
      createdAt: Date.now(),
      ...getActorMeta()
    });
  }

  showToast(`Đã thêm ${srv.name} x${qty}`);
  openRoomAction(roomId);
};

window.removeRoomService = async (roomId, idx) => {
  const room = state.rooms[roomId];
  const list = [...(room.currentStay?.services || [])];
  const removed = list[idx];
  list.splice(idx, 1);
  await update(ref(db, `pms/rooms/${roomId}/currentStay`), removed?.id === "breakfast" ? { services: list, breakfast: null } : { services: list });

  const srv = removed?.id ? state.services[removed.id] : null;
  if (srv && srv.stock !== undefined) {
    const oldStock = Number(srv.stock || 0);
    const newStock = oldStock + Number(removed.qty || 1);
    await update(ref(db, `pms/services/${removed.id}`), { stock: newStock });
    await push(ref(db, "pms/inventoryLogs"), {
      type: "in",
      serviceId: removed.id,
      serviceName: srv.name,
      qtyChange: Number(removed.qty || 1),
      afterStock: newStock,
      note: `Hoàn trả từ P.${room.number}`,
      createdAt: Date.now(),
      ...getActorMeta()
    });
  }

  openRoomAction(roomId);
};

window.submitCheckOut = async (roomId) => {
  const room = state.rooms[roomId];
  if (!room || !room.currentStay) return;
  const bill = calcStayBill(room);
  const stay = room.currentStay;
  const deposit = Number(stay.deposit || 0);
  const draft = checkoutDrafts[roomId] || { tax: Number(state.settings.taxRate || 0) > 0 };
  const pay = computeCheckout(bill, draft);
  if (pay.voucherError) return showToast(pay.voucherError, "warning");
  const total = Math.max(0, pay.grand);
  const finalCollect = Math.max(0, total - deposit);
  const payMethod = document.getElementById("checkout-method").value;
  const now = Date.now();
  const code = "HD" + String(now).slice(-6);
  const actor = getActorMeta();

  const invData = {
    code,
    roomNumber: room.number,
    guestName: stay.guestName,
    phone: stay.phone || "",
    cccd: stay.cccd || "",
    checkInAt: stay.checkInAt,
    checkoutAt: now,
    snapshotPrices: {
      priceHour: Number(room.priceHour || 0),
      priceOvernight: Number(room.priceOvernight || 0),
      priceDay: Number(room.priceDay || 0)
    },
    roomTotal: bill.roomTotal,
    serviceTotal: bill.serviceTotal,
    serviceRate: pay.serviceRate,
    taxRate: pay.taxRate,
    taxIncluded: pay.taxIncluded,
    feeTotal: pay.feeTotal,
    taxTotal: pay.taxTotal,
    surcharge: pay.surcharge,
    discountAmount: pay.discountAmount,
    discountNote: pay.discountNote,
    voucherCode: pay.voucherCode,
    voucherAmount: pay.voucherAmount,
    deposit,
    total: finalCollect,
    payMethod,
    services: stay.services || [],
    declaration: stay.declaration || null,
    source: stay.source || "Trực tiếp",
    ...actor
  };

  try {
    await push(ref(db, "pms/invoices"), invData);
    if (lockConfig().autoRevoke) await revokeLockAccess(roomId, stay);
    delete checkoutDrafts[roomId];
    if (finalCollect > 0) {
      await push(ref(db, "pms/cashflow"), {
        code: "PT" + String(now).slice(-6),
        type: "in",
        category: "Thu tiền phòng",
        amount: finalCollect,
        method: payMethod,
        person: stay.guestName || "",
        note: `Thanh toán HĐ ${code} - P.${room.number}`,
        createdAt: now,
        autoRef: code,
        ...actor
      });
    }
    await update(ref(db), {
      [`pms/rooms/${roomId}/status`]: "dirty",
      [`pms/rooms/${roomId}/currentStay`]: null,
      [`pms/housekeeping/${roomId}/roomNumber`]: room.number,
      [`pms/housekeeping/${roomId}/taskStatus`]: "pending",
      [`pms/housekeeping/${roomId}/priority`]: "urgent",
      [`pms/housekeeping/${roomId}/checklist`]: {},
      [`pms/housekeeping/${roomId}/updatedAt`]: now
    });
    closeModal();
    showToast("Đã thanh toán & tạo hóa đơn " + code);
    printInvoiceObj(invData);
  } catch (err) {
    showToast("Lỗi thanh toán: " + err.message, "error");
  }
};

// 3. BOOKINGS, TIMELINE & NHẬN PHÒNG

function findRoomKeyByNumber(roomNumber) {
  const target = String(roomNumber || "").trim();
  if (!target) return null;
  if (state.rooms[`P${target}`]) return `P${target}`;
  const found = Object.entries(state.rooms).find(
    ([, r]) => String(r.number || "").trim() === target
  );
  return found ? found[0] : null;
}

function findBookingConflicts({ roomNumber, checkInDate, checkOutDate, ignoreBookingId = null }) {
  const targetRoom = String(roomNumber || "").trim();
  const startA = parseISODate(checkInDate);
  if (!targetRoom || !startA) return [];
  const endA = parseISODate(checkOutDate);
  const effectiveEndA = endA && endA > startA ? endA : parseISODate(addDaysISO(checkInDate, 1));
  const startATs = startA.getTime();
  const endATs = effectiveEndA.getTime();

  const conflicts = [];
  for (const [id, b] of Object.entries(state.bookings || {})) {
    if (!b || b.status === "cancelled") continue;
    if (ignoreBookingId && id === ignoreBookingId) continue;
    if (String(b.roomNumber || "").trim() !== targetRoom) continue;

    const startB = parseISODate(b.checkInDate);
    if (!startB) continue;
    const endB = parseISODate(b.checkOutDate);
    const effectiveEndB = endB && endB > startB ? endB : parseISODate(addDaysISO(b.checkInDate, 1));

    if (startATs < effectiveEndB.getTime() && endATs > startB.getTime()) {
      conflicts.push({ id, ...b });
    }
  }
  return conflicts;
}

function checkRoomAvailabilityForRange(room, checkInDate, checkOutDate) {
  if (!room) return { available: false, reason: "Không tìm thấy phòng", conflicts: [] };
  if (room.status === "maintenance") {
    return { available: false, reason: "Phòng đang bảo trì", conflicts: [] };
  }
  if (room.status === "occupied") {
    return { available: false, reason: "Phòng đang có khách lưu trú", conflicts: [] };
  }

  const conflicts = checkInDate
    ? findBookingConflicts({ roomNumber: room.number, checkInDate, checkOutDate })
    : Object.values(state.bookings || {}).filter(
        (b) => b && b.status !== "cancelled" && String(b.roomNumber || "").trim() === String(room.number || "").trim()
      );

  if (conflicts.length) {
    const summary = conflicts
      .map((c) => `${c.guestName || "Khách"} (${c.checkInDate || "?"} → ${c.checkOutDate || "?"}, ${c.depositStatus === "paid" ? "đã cọc" : "đặt giữ"})`)
      .join("; ");
    return { available: false, reason: `Đã có lịch/cọc trùng: ${summary}`, conflicts };
  }

  return { available: true, reason: "Trống", conflicts: [] };
}

async function createDepositCashflowReceipt(bookingId, booking, method = "Chuyển khoản", customAmount = null) {
  const amount = Math.max(0, Number(customAmount ?? booking?.deposit ?? 0));
  if (amount <= 0) return "";
  const now = Date.now();
  const code = "PT" + String(now).slice(-6);
  const cfRef = await push(ref(db, "pms/cashflow"), {
    code,
    type: "in",
    category: "Thu đặt cọc",
    amount,
    method: method || "Chuyển khoản",
    person: booking?.guestName || "",
    note: `Thu cọc đặt trước P.${booking?.roomNumber || ""} (${String(bookingId).slice(-5).toUpperCase()})`,
    createdAt: now,
    bookingId,
    autoRef: `BOOKING_${bookingId}`,
    ...getActorMeta()
  });
  return cfRef.key || "";
}

async function createBookingRecord({ guestName, phone, cccd = "", roomNumber, checkInDate, checkOutDate, deposit = 0, depositMethod = "Chuyển khoản", collectDepositNow = false, source = "manual" }) {
  const cleanRoom = String(roomNumber || "").trim();
  const startISO = checkInDate || toISODate(new Date());
  const endISO = checkOutDate || addDaysISO(startISO, 1);

  if (parseISODate(endISO) <= parseISODate(startISO)) {
    throw new Error("Ngày trả phòng phải sau ngày nhận phòng");
  }
  const conflicts = findBookingConflicts({ roomNumber: cleanRoom, checkInDate: startISO, checkOutDate: endISO });
  if (conflicts.length) {
    const names = conflicts.map((c) => `${c.guestName} (${c.checkInDate} → ${c.checkOutDate})`).join("; ");
    throw new Error(`Trùng lịch P.${cleanRoom} với: ${names}`);
  }

  const amt = Math.max(0, Number(deposit || 0));
  const collectNow = Boolean(collectDepositNow && amt > 0);
  const now = Date.now();

  const newRef = await push(ref(db, "pms/bookings"), {
    guestName: String(guestName || "Khách").trim(),
    phone: String(phone || "").trim(),
    cccd: String(cccd || "").trim(),
    roomNumber: cleanRoom,
    checkInDate: startISO,
    checkOutDate: endISO,
    deposit: amt,
    depositStatus: collectNow ? "paid" : "pending",
    depositMethod: collectNow ? depositMethod : "",
    depositPaidAt: collectNow ? now : null,
    depositCashflowId: "",
    source,
    status: "pending",
    createdAt: now,
    ...getActorMeta()
  });

  let cashflowId = "";
  if (collectNow && newRef.key) {
    cashflowId = await createDepositCashflowReceipt(newRef.key, {
      guestName,
      roomNumber: cleanRoom,
      deposit: amt
    }, depositMethod, amt);
    await update(ref(db, `pms/bookings/${newRef.key}`), { depositCashflowId: cashflowId });
  }

  return { id: newRef.key, roomNumber: cleanRoom, checkInDate: startISO, checkOutDate: endISO, deposit: amt, cashflowId };
}

async function performCheckInRoom({ roomId, bookingId = null, guestName, phone = "", cccd = "", rentType = "day", deposit = 0, checkOutAt = "", depositMethod = "Tiền mặt", shiftCheckInToToday = false }) {
  const room = state.rooms[roomId];
  if (!room) throw new Error("Không tìm thấy phòng đã chọn");
  if (room.status !== "available") throw new Error(`Phòng P.${room.number} hiện không trống (${room.status})`);

  const b = bookingId ? state.bookings[bookingId] : null;
  const todayISO = toISODate(new Date());
  const isEarlyCheckIn = Boolean(b?.checkInDate && b.checkInDate > todayISO);
  const shiftToToday = Boolean(isEarlyCheckIn && shiftCheckInToToday);
  const effectiveCheckInDate = shiftToToday ? todayISO : (b?.checkInDate || todayISO);
  const effectiveCheckOutDate = b?.checkOutDate || addDaysISO(todayISO, 1);

  if (bookingId) {
    const conflicts = findBookingConflicts({
      roomNumber: room.number,
      checkInDate: effectiveCheckInDate,
      checkOutDate: effectiveCheckOutDate,
      ignoreBookingId: bookingId
    }).filter((c) => c.status === "checked_in" || (shiftToToday && c.status === "pending"));
    if (conflicts.length) {
      throw new Error(`Phòng P.${room.number} có lịch trùng trong khoảng ${effectiveCheckInDate} → ${effectiveCheckOutDate}`);
    }
  }

  const amt = Math.max(0, Number(deposit || 0));
  const now = Date.now();
  const updates = {
    [`pms/rooms/${roomId}/status`]: "occupied",
    [`pms/rooms/${roomId}/currentStay`]: {
      bookingId: bookingId || null,
      guestName: String(guestName || "Khách").trim(),
      phone: String(phone || "").trim(),
      cccd: String(cccd || "").trim(),
      rentType,
      deposit: amt,
      depositStatus: b?.depositStatus || (amt > 0 ? "paid" : "none"),
      checkInAt: now,
      services: []
    }
  };

  if (b) {
    const stay = updates[`pms/rooms/${roomId}/currentStay`];
    for (const k of ["declaration", "adults", "children", "email", "source", "breakfast"]) if (b[k] !== undefined) stay[k] = b[k];
    stay.services = withBreakfast(stay.services, b.breakfast);
  }

  if (bookingId && b) {
    updates[`pms/bookings/${bookingId}/status`] = "checked_in";
    updates[`pms/bookings/${bookingId}/checkedInRoom`] = room.number;
    updates[`pms/bookings/${bookingId}/checkedInAt`] = now;
    if (shiftToToday) {
      updates[`pms/bookings/${bookingId}/originalCheckInDate`] = b.originalCheckInDate || b.checkInDate;
      updates[`pms/bookings/${bookingId}/checkInDate`] = todayISO;
      updates[`pms/bookings/${bookingId}/earlyCheckIn`] = true;
      updates[`pms/bookings/${bookingId}/roomNumber`] = String(room.number);
    }
  }

  await update(ref(db), updates);

  if (amt > 0 && b?.depositStatus !== "paid") {
    await push(ref(db, "pms/cashflow"), {
      code: "PT" + String(now).slice(-6),
      type: "in",
      category: "Thu đặt cọc",
      amount: amt,
      method: depositMethod,
      person: String(guestName || "").trim(),
      note: `Thu cọc/trả trước khi nhận P.${room.number}`,
      createdAt: now,
      ...getActorMeta()
    });
  }

  const lockEnd = checkOutAt || (b?.checkOutDate ? `${b.checkOutDate}T${state.settings.checkOutTime || "12:00"}` : "");
  // Không chặn việc nhận phòng nếu khóa phản hồi chậm
  if (lockConfig().autoIssue) issueLockAccess(roomId, lockEnd);
  return room;
}

function renderBookings() {
  const box = document.getElementById("booking-summary");
  if (box) {
    const list = Object.values(state.bookings || {});
    const today = new Date().toLocaleDateString("sv-SE");
    const pending = list.filter((b) => b.status === "pending");
    box.innerHTML = [
      ["Chờ nhận phòng", pending.length, "fa-hourglass-half", "bg-amber-50 text-amber-700"],
      ["Đến hôm nay", pending.filter((b) => b.checkInDate === today).length, "fa-right-to-bracket", "bg-[#E6F3FC] text-[#0876C9]"],
      ["Đã nhận phòng", list.filter((b) => b.status === "checked_in").length, "fa-bed", "bg-emerald-50 text-emerald-700"],
      ["Đã hủy", list.filter((b) => b.status === "cancelled").length, "fa-ban", "bg-slate-100 text-slate-600"]
    ].map(([t, n, icon, c]) => `<div class="bg-white border border-[#DCE8F3] rounded-xl p-4 flex items-center gap-3"><span class="w-10 h-10 rounded-lg flex items-center justify-center ${c}"><i class="fa-solid ${icon}"></i></span><div><p class="text-2xl font-extrabold leading-none tabular-nums">${n}</p><p class="text-xs text-slate-500 mt-1">${t}</p></div></div>`).join("");
  }

  const tbody = document.getElementById("bookings-table-body");
  if (tbody) {
    const entries = Object.entries(state.bookings || {})
      .sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0));

    if (!entries.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="px-4 py-14 text-center text-slate-500"><i class="fa-regular fa-calendar-plus text-3xl text-[#0876C9] mb-3 block"></i>Chưa có đặt phòng trước nào<br><button type="button" onclick="openBookingModal()" class="mt-3 px-4 py-2 brand-btn-accent rounded-lg text-xs font-bold">Thêm booking đầu tiên</button></td></tr>`;
    } else {
      tbody.innerHTML = entries.map(([id, b]) => {
        const isPending = b.status === "pending";
        const isCheckedIn = b.status === "checked_in";
        const badgeClass = isPending
          ? "bg-amber-100 text-amber-800"
          : isCheckedIn
            ? "bg-blue-100 text-blue-800"
            : "bg-slate-100 text-slate-600";
        const badgeLabel = isPending ? "Chờ nhận" : isCheckedIn ? "Đã nhận phòng" : "Đã hủy";

        const hasConflict = b.status !== "cancelled" && findBookingConflicts({
          roomNumber: b.roomNumber,
          checkInDate: b.checkInDate,
          checkOutDate: b.checkOutDate,
          ignoreBookingId: id
        }).length > 0;

        const depositPaid = b.depositStatus === "paid";
        const depositAmt = Number(b.deposit || 0);
        const earlyBadge = b.earlyCheckIn && b.originalCheckInDate
          ? `<span class="ml-1.5 px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 text-[10px] font-bold" title="Đặt gốc ${escapeHtml(b.originalCheckInDate)}">Sớm</span>`
          : "";

        const canDeleteBooking = isElevatedRole() || isOwnedByCurrentUser(b);
        const deleteBtn = canDeleteBooking
          ? `<button onclick="hardDeleteBooking('${escapeHtml(id)}')" class="text-rose-600 hover:underline text-xs font-medium">Xóa</button>`
          : "";

        return `
          <tr class="hover:bg-slate-50 ${hasConflict ? "bg-rose-50/60" : ""}">
            <td class="px-4 py-2.5 font-medium">
              <button type="button" onclick="openBookingDetailModal('${escapeHtml(id)}')" class="text-left hover:underline font-semibold text-slate-900">
                ${escapeHtml(b.guestName || "-")}
              </button>
              ${earlyBadge}
              ${hasConflict ? `<span class="ml-1.5 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">Trùng lịch</span>` : ""}
              ${b.source === "ai_chatbot" ? `<span class="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-bold">AI</span>` : ""}
            </td>
            <td class="px-4 py-2.5 text-xs text-slate-600">${escapeHtml(b.phone || "-")}<br>${escapeHtml(b.cccd || "")}</td>
            <td class="px-4 py-2.5 font-semibold">P.${escapeHtml(b.roomNumber || "?")}</td>
            <td class="px-4 py-2.5 text-xs">
              ${escapeHtml(b.checkInDate || "")} → ${escapeHtml(b.checkOutDate || "")}
              ${b.originalCheckInDate ? `<span class="block text-[10px] text-slate-400">Gốc: ${escapeHtml(b.originalCheckInDate)}</span>` : ""}
            </td>
            <td class="px-4 py-2.5 text-right tabular-nums">
              ${fmtMoney(depositAmt)}
              ${depositPaid
                ? `<span class="block text-[10px] text-emerald-700 font-semibold">Đã thu cọc</span>`
                : depositAmt > 0
                  ? `<button type="button" onclick="openDepositCollectModal('${escapeHtml(id)}')" class="mt-0.5 inline-block px-1.5 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[10px] font-semibold">Nhận cọc</button>`
                  : ""}
            </td>
            <td class="px-4 py-2.5"><span class="px-2 py-0.5 rounded-full text-xs ${badgeClass}">${badgeLabel}</span></td>
            <td class="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">
              <button onclick="openBookingDetailModal('${escapeHtml(id)}')" class="text-slate-600 hover:underline text-xs">Chi tiết</button>
              ${isPending ? `
                <button type="button" onclick="openBookingTransfer('${escapeHtml(id)}')" class="text-[#0876C9] hover:underline text-xs font-semibold">Đổi phòng</button>
              <button onclick="openBookingCheckInModal('${escapeHtml(id)}')" class="px-2.5 py-1 bg-[#0876C9] hover:bg-[#065E9E] text-white rounded-lg text-xs font-semibold">
                  <i class="fa-solid fa-right-to-bracket mr-1"></i>Nhận phòng
                </button>
                <button onclick="deleteBooking('${escapeHtml(id)}')" class="text-amber-600 hover:underline text-xs">Hủy</button>
              ` : ""}
              ${deleteBtn}
            </td>
          </tr>
        `;
      }).join("");
    }
  }

  if ((state.bookingViewMode || "table") === "timeline") {
    renderBookingsTimeline();
  }
}

window.setBookingViewMode = (mode) => {
  state.bookingViewMode = mode === "timeline" ? "timeline" : "table";
  document.querySelectorAll(".booking-view-btn").forEach((btn) => {
    const active = btn.dataset.bookingView === state.bookingViewMode;
    btn.className = active
      ? "booking-view-btn px-3 py-1.5 rounded-lg bg-white text-slate-900 shadow-2xs"
      : "booking-view-btn px-3 py-1.5 rounded-lg text-slate-600";
  });
  document.getElementById("bookings-table-wrap")?.classList.toggle("hidden", state.bookingViewMode !== "table");
  document.getElementById("bookings-timeline-wrap")?.classList.toggle("hidden", state.bookingViewMode !== "timeline");
  document.getElementById("booking-timeline-controls")?.classList.toggle("hidden", state.bookingViewMode !== "timeline");
  renderBookings();
};

window.shiftBookingTimeline = (deltaDays) => {
  if (!state.bookingTimelineStart) state.bookingTimelineStart = getStartOfWeekISO(new Date());
  state.bookingTimelineStart = deltaDays === 0
    ? getStartOfWeekISO(new Date())
    : addDaysISO(state.bookingTimelineStart, deltaDays);
  renderBookingsTimeline();
};

window.setBookingTimelineDays = (days) => {
  state.bookingTimelineDays = Number(days) === 14 ? 14 : 7;
  renderBookingsTimeline();
};

function renderBookingsTimeline() {
  const container = document.getElementById("bookings-timeline-container");
  if (!container) return;

  if (!state.bookingTimelineStart) state.bookingTimelineStart = getStartOfWeekISO(new Date());
  const daysCount = state.bookingTimelineDays || 7;
  const startISO = state.bookingTimelineStart;
  const endISO = addDaysISO(startISO, daysCount - 1);
  const todayISO = toISODate(new Date());

  const rangeEl = document.getElementById("booking-timeline-range");
  if (rangeEl) {
    rangeEl.textContent = `${startISO.split("-").reverse().slice(0, 2).join("/")} - ${endISO.split("-").reverse().slice(0, 2).join("/")}`;
  }

  const dayCols = Array.from({ length: daysCount }, (_, i) => {
    const iso = addDaysISO(startISO, i);
    const d = parseISODate(iso);
    const wd = d.toLocaleDateString("vi-VN", { weekday: "short" });
    const dm = `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
    return { iso, wd, dm, isToday: iso === todayISO };
  });

  const rooms = Object.values(state.rooms || {}).sort((a, b) => String(a.number).localeCompare(String(b.number)));
  const bookingRooms = Array.from(new Set(Object.values(state.bookings || {}).map((b) => String(b.roomNumber || "")).filter(Boolean)));
  const roomNumbers = rooms.length
    ? rooms.map((r) => String(r.number))
    : bookingRooms.sort((a, b) => a.localeCompare(b));

  if (!roomNumbers.length) {
    container.innerHTML = `<div class="p-8 text-center text-slate-400 text-sm">Chưa có phòng để hiển thị timeline</div>`;
    return;
  }

  const headerCells = dayCols.map((c) => `
    <div class="px-2 py-2.5 text-center border-l border-slate-200 text-xs ${c.isToday ? "bg-emerald-50 text-emerald-800 font-bold" : "text-slate-600 font-medium"}">
      <div>${escapeHtml(c.wd)}</div>
      <div class="text-[11px] opacity-80">${escapeHtml(c.dm)}</div>
    </div>
  `).join("");

  const gridTemplate = `110px repeat(${daysCount}, minmax(88px, 1fr))`;

  const rowsHtml = roomNumbers.map((roomNum) => {
    const roomObj = Object.values(state.rooms || {}).find((r) => String(r.number) === roomNum);
    const roomBookings = Object.entries(state.bookings || {})
      .filter(([, b]) => String(b.roomNumber || "") === roomNum && b.status !== "cancelled")
      .map(([id, b]) => ({ id, ...b }))
      .sort((a, b) => String(a.checkInDate || "").localeCompare(String(b.checkInDate || "")));

    const bgCells = dayCols.map((c) => `
      <button type="button"
        onclick="openBookingModal({ roomNumber: '${escapeHtml(roomNum)}', checkInDate: '${c.iso}', checkOutDate: '${addDaysISO(c.iso, 1)}' })"
        title="Đặt trước P.${escapeHtml(roomNum)} từ ${c.iso}"
        class="group border-l border-slate-100 h-full text-center transition hover:bg-emerald-50/90 ${c.isToday ? "bg-emerald-50/40" : ""}">
        <span class="opacity-0 group-hover:opacity-100 text-[10px] font-semibold text-emerald-700">+ Đặt</span>
      </button>
    `).join("");

    let prevPaletteIdx = -1;
    const barsHtml = roomBookings.map((b) => {
      const bStart = b.checkInDate;
      const bEnd = b.checkOutDate && parseISODate(b.checkOutDate) > parseISODate(bStart)
        ? b.checkOutDate
        : addDaysISO(bStart, 1);

      const startOffset = diffDaysISO(startISO, bStart) + 0.5;
      const endOffset = diffDaysISO(startISO, bEnd) + 0.5;
      if (endOffset <= 0 || startOffset >= daysCount) return "";

      const clampedStart = Math.max(0, startOffset);
      const clampedEnd = Math.min(daysCount, endOffset);
      const span = Math.max(0.4, clampedEnd - clampedStart);

      const leftPct = (clampedStart / daysCount) * 100;
      const widthPct = (span / daysCount) * 100;
      const nights = Math.max(1, diffDaysISO(bStart, bEnd));

      const hasConflict = findBookingConflicts({
        roomNumber: b.roomNumber,
        checkInDate: b.checkInDate,
        checkOutDate: b.checkOutDate,
        ignoreBookingId: b.id
      }).length > 0;

      const picked = pickBookingBarStyle(b, hasConflict, prevPaletteIdx);
      prevPaletteIdx = picked.idx;

      const shortStart = bStart.split("-").slice(1).reverse().join("/");
      const shortEnd = bEnd.split("-").slice(1).reverse().join("/");
      const earlyTag = b.earlyCheckIn ? " (Sớm)" : "";
      const statusPrefix = b.status === "checked_in" ? "✓ " : "";

      return `
        <button type="button"
          onclick="event.stopPropagation(); openBookingDetailModal('${escapeHtml(b.id)}')"
          title="${escapeHtml(b.guestName)} (${escapeHtml(bStart)} → ${escapeHtml(bEnd)}, ${nights} đêm)${b.originalCheckInDate ? ` • Đặt gốc ${escapeHtml(b.originalCheckInDate)}` : ""}${hasConflict ? " - TRÙNG LỊCH" : ""}"
          style="left: calc(${leftPct}% + 2px); width: calc(${widthPct}% - 4px);"
          class="absolute top-2 bottom-2 z-10 rounded-lg border px-2 text-left text-[11px] font-semibold truncate shadow-2xs hover:brightness-95 transition flex items-center justify-between gap-1 ${picked.cls}">
          <span class="truncate">${hasConflict ? "⚠ " : statusPrefix}${escapeHtml(b.guestName)}${earlyTag}</span>
          <span class="text-[10px] opacity-85 shrink-0">${shortStart}–${shortEnd}</span>
        </button>
      `;
    }).join("");

    return `
      <div class="grid border-t border-slate-200 items-stretch" style="grid-template-columns: ${gridTemplate};">
        <button type="button"
          onclick="openBookingModal({ roomNumber: '${escapeHtml(roomNum)}' })"
          class="px-3 py-3 bg-slate-50/70 hover:bg-emerald-50/60 flex flex-col justify-center text-left transition">
          <span class="font-bold text-slate-800 text-sm">P.${escapeHtml(roomNum)}</span>
          <span class="text-[11px] text-slate-500 truncate">${escapeHtml(roomObj?.type || "")}</span>
        </button>
        <div class="relative grid" style="grid-column: 2 / -1; grid-template-columns: repeat(${daysCount}, minmax(88px, 1fr)); min-height: 52px;">
          ${bgCells}
          ${barsHtml}
        </div>
      </div>
    `;
  }).join("");

  container.innerHTML = `
    <div class="grid bg-slate-50 border-b border-slate-200 sticky top-0 z-20" style="grid-template-columns: ${gridTemplate};">
      <div class="px-3 py-2.5 text-xs font-bold text-slate-600 uppercase flex items-center">Phòng</div>
      ${headerCells}
    </div>
    <div>${rowsHtml}</div>
  `;
}

window.openBookingDetailModal = (bookingId) => {
  const b = state.bookings?.[bookingId];
  if (!b) return;
  const conflicts = findBookingConflicts({
    roomNumber: b.roomNumber,
    checkInDate: b.checkInDate,
    checkOutDate: b.checkOutDate,
    ignoreBookingId: bookingId
  });
  const conflictHtml = conflicts.length
    ? `<div class="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
         <b>Cảnh báo trùng lịch:</b> ${conflicts.map((c) => `${escapeHtml(c.guestName)} (${escapeHtml(c.checkInDate)} → ${escapeHtml(c.checkOutDate)})`).join(", ")}
       </div>`
    : "";

  const statusLabel = b.status === "checked_in"
    ? `<span class="px-2 py-0.5 rounded-full text-xs bg-blue-100 text-blue-800 font-semibold">Đã nhận phòng</span>`
    : b.status === "pending"
      ? `<span class="px-2 py-0.5 rounded-full text-xs bg-amber-100 text-amber-800 font-semibold">Chờ nhận</span>`
      : `<span class="px-2 py-0.5 rounded-full text-xs bg-slate-100 text-slate-600 font-semibold">Đã hủy</span>`;

  const depositAmt = Number(b.deposit || 0);
  const depositPaid = b.depositStatus === "paid";
  const qrUrl = depositAmt > 0 ? buildVietQrDepositUrl(depositAmt, `COC P${b.roomNumber} ${bookingId.slice(-5).toUpperCase()}`) : "";
  const canDeleteBooking = isElevatedRole() || isOwnedByCurrentUser(b);

  openModal(`Chi tiết đặt phòng • P.${b.roomNumber}`, `
    <div class="space-y-3 text-sm">
      ${conflictHtml}
      <div class="bg-slate-50 rounded-xl p-3.5 space-y-1.5 text-xs border border-slate-200/80">
        <div class="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200/70">
          <span class="font-bold text-slate-900 text-sm">${escapeHtml(b.guestName || "-")}</span>
          ${statusLabel}
        </div>
        <p><b>Số điện thoại:</b> ${escapeHtml(b.phone || "-")}</p>
        <p><b>CCCD / Passport:</b> ${escapeHtml(b.cccd || "-")}</p>
        <p><b>Phòng đặt:</b> P.${escapeHtml(b.roomNumber || "-")}</p>
        <p><b>Nhận → Trả:</b> ${escapeHtml(b.checkInDate || "-")} → ${escapeHtml(b.checkOutDate || "-")}</p>
        ${b.originalCheckInDate ? `<p><b>Đặt gốc:</b> <span class="text-indigo-700 font-semibold">${escapeHtml(b.originalCheckInDate)}</span> (Nhận phòng sớm)</p>` : ""}
        <p><b>Đặt cọc:</b> <span class="font-semibold text-emerald-700">${fmtMoney(depositAmt)}</span> (${depositPaid ? `Đã thu cọc • ${escapeHtml(b.depositMethod || "Chuyển khoản")}` : "Chờ nhận cọc"})</p>
        ${b.checkedInRoom ? `<p><b>Đã nhận thực tế:</b> P.${escapeHtml(b.checkedInRoom)} (${fmtTime(b.checkedInAt)})</p>` : ""}
        <p class="text-slate-400"><b>Tạo lúc:</b> ${fmtTime(b.createdAt)}</p>
      </div>
      ${qrUrl ? `<div class="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 bg-white">
        <img src="${escapeHtml(qrUrl)}" alt="VietQR cọc" class="w-24 h-24 object-contain rounded-lg border border-slate-100" />
        <div class="text-xs space-y-1.5">
          <p class="font-bold text-slate-800">VietQR chuyển cọc</p>
          <p class="text-slate-500">${escapeHtml(state.aiConfig.bankId)} • ${escapeHtml(state.aiConfig.accountNo)}</p>
          ${b.status !== "cancelled" && !depositPaid
            ? `<button type="button" onclick="closeModal(); openDepositCollectModal('${escapeHtml(bookingId)}')" class="px-2.5 py-1 bg-emerald-600 hover:bg-[#065E9E] text-white rounded-lg font-semibold">Nhận cọc & Xuất Phiếu Thu</button>`
            : ""}
        </div>
      </div>` : ""}
      <div class="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100">
        <button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl">Đóng</button>
        ${b.status === "pending" ? `
          ${!depositPaid && depositAmt > 0 ? `<button type="button" onclick="closeModal(); openDepositCollectModal('${escapeHtml(bookingId)}')" class="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-semibold">Nhận cọc</button>` : ""}
          <button type="button" onclick="closeModal(); openBookingEditModal('${escapeHtml(bookingId)}')" class="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-semibold">Sửa lịch</button>
          <button type="button" onclick="closeModal(); openBookingCheckInModal('${escapeHtml(bookingId)}')" class="px-4 py-2 bg-[#0876C9] hover:bg-[#065E9E] text-white rounded-xl font-semibold">Nhận phòng</button>
          <button type="button" onclick="closeModal(); deleteBooking('${escapeHtml(bookingId)}')" class="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-semibold">Hủy đặt</button>
        ` : ""}
        ${canDeleteBooking ? `
          <button type="button" onclick="closeModal(); hardDeleteBooking('${escapeHtml(bookingId)}')" class="px-4 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl font-semibold">Xóa hẳn</button>
        ` : ""}
      </div>
    </div>
  `);
};

window.openDepositCollectModal = (bookingId) => {
  const b = state.bookings?.[bookingId];
  if (!b) return;
  if (b.depositStatus === "paid") {
    return showToast("Booking này đã được xác nhận nhận cọc trước đó", "info");
  }
  const defaultAmt = Math.max(0, Number(b.deposit || 0));

  openModal(`Nhận cọc đặt trước • P.${b.roomNumber}`, `
    <form onsubmit="submitDepositCollect(event, '${escapeHtml(bookingId)}')" class="space-y-3 text-sm">
      <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs text-emerald-900">
        <p><b>Khách hàng:</b> ${escapeHtml(b.guestName || "-")} (${escapeHtml(b.phone || "-")})</p>
        <p><b>Lịch ở:</b> P.${escapeHtml(b.roomNumber)} • ${escapeHtml(b.checkInDate)} → ${escapeHtml(b.checkOutDate)}</p>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-slate-600 mb-1">Số tiền nhận cọc (đ) *</label>
          <input name="amount" type="number" min="1000" required value="${defaultAmt}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
        <div>
          <label class="block text-slate-600 mb-1">Hình thức thanh toán</label>
          <select name="method" class="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white">
            <option value="Chuyển khoản">Chuyển khoản (VietQR)</option>
            <option value="Tiền mặt">Tiền mặt</option>
            <option value="Thẻ POS">Thẻ POS</option>
          </select>
        </div>
      </div>
      <div>
        <label class="block text-slate-600 mb-1">Ghi chú phiếu thu</label>
        <input name="note" placeholder="VD: Cọc giữ phòng 30%" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
      </div>
      <div class="pt-3 flex justify-end gap-2 border-t border-slate-100">
        <button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl">Hủy</button>
        <button type="submit" class="px-5 py-2 bg-[#0876C9] hover:bg-[#065E9E] text-white rounded-xl font-semibold">Xác nhận & Lập Phiếu Thu</button>
      </div>
    </form>
  `);
};

window.submitDepositCollect = async (e, bookingId) => {
  e.preventDefault();
  const b = state.bookings?.[bookingId];
  if (!b) return;
  if (b.depositStatus === "paid") {
    closeModal();
    return showToast("Booking này đã thu cọc rồi", "info");
  }
  const fd = new FormData(e.target);
  const amount = Math.max(0, Number(fd.get("amount") || 0));
  const method = String(fd.get("method") || "Chuyển khoản");
  const note = String(fd.get("note") || "").trim();
  const now = Date.now();

  try {
    const cfId = await createDepositCashflowReceipt(bookingId, { ...b, deposit: amount }, method, amount);
    await update(ref(db, `pms/bookings/${bookingId}`), {
      deposit: amount,
      depositStatus: "paid",
      depositMethod: method,
      depositNote: note,
      depositPaidAt: now,
      depositCashflowId: cfId
    });
    await sendTelegramAlert(
      `💰 Đã nhận cọc booking P.${b.roomNumber} (${b.guestName || "Khách"})\n` +
      `Số tiền: ${fmtMoney(amount)} (${method})\n` +
      `Lịch: ${b.checkInDate} → ${b.checkOutDate}`
    );
    closeModal();
    showToast(`Đã nhận cọc ${fmtMoney(amount)} & lập Phiếu Thu`);
  } catch (err) {
    showToast("Lỗi nhận cọc: " + err.message, "error");
  }
};

window.openBookingEditModal = (bookingId) => {
  const b = state.bookings?.[bookingId];
  if (!b) return;
  const roomOpts = Object.values(state.rooms).map((r) =>
    `<option value="${escapeHtml(r.number)}" ${String(r.number) === String(b.roomNumber) ? "selected" : ""}>P.${escapeHtml(r.number)} (${escapeHtml(r.type)})</option>`
  ).join("");

  const checkPreview = () => {
    const form = document.getElementById("booking-edit-form");
    const box = document.getElementById("booking-edit-conflict-box");
    const btn = document.getElementById("booking-edit-submit-btn");
    if (!form || !box) return;
    const fd = new FormData(form);
    const roomNumber = String(fd.get("roomNumber") || "");
    const checkInDate = String(fd.get("checkInDate") || "");
    const checkOutDate = String(fd.get("checkOutDate") || "");

    if (checkInDate && checkOutDate && parseISODate(checkOutDate) <= parseISODate(checkInDate)) {
      box.className = "p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800";
      box.innerHTML = "Ngày trả phòng phải sau ngày nhận phòng.";
      if (btn) btn.disabled = true;
      return;
    }

    const conflicts = findBookingConflicts({ roomNumber, checkInDate, checkOutDate, ignoreBookingId: bookingId });
    if (conflicts.length) {
      box.className = "p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700";
      box.innerHTML = `<b>Trùng lịch P.${escapeHtml(roomNumber)}:</b> ${conflicts.map((c) => `${escapeHtml(c.guestName)} (${escapeHtml(c.checkInDate)} → ${escapeHtml(c.checkOutDate)})`).join(", ")}`;
      if (btn) btn.disabled = true;
    } else {
      box.className = "hidden";
      box.innerHTML = "";
      if (btn) btn.disabled = false;
    }
  };

  openModal(`Sửa đặt phòng • ${b.guestName}`, `
    <form id="booking-edit-form" oninput="window.__refreshBookingConflict?.()" onchange="window.__refreshBookingConflict?.()" onsubmit="submitBookingEdit(event, '${escapeHtml(bookingId)}')" class="space-y-3 text-sm">
      <div id="booking-edit-conflict-box" class="hidden"></div>
      <div>
        <label class="block text-slate-600 mb-1">Tên khách *</label>
        <input name="guestName" required value="${escapeHtml(b.guestName || "")}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-slate-600 mb-1">SĐT</label>
          <input name="phone" value="${escapeHtml(b.phone || "")}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
        <div>
          <label class="block text-slate-600 mb-1">Chọn phòng</label>
          <select name="roomNumber" class="w-full px-3 py-2 border border-slate-200 rounded-xl">${roomOpts}</select>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-slate-600 mb-1">Ngày nhận</label>
          <input name="checkInDate" type="date" value="${escapeHtml(b.checkInDate || "")}" required class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
        <div>
          <label class="block text-slate-600 mb-1">Ngày trả</label>
          <input name="checkOutDate" type="date" value="${escapeHtml(b.checkOutDate || "")}" required class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
      </div>
      <div>
        <label class="block text-slate-600 mb-1">Tiền đặt cọc (đ)</label>
        <input name="deposit" type="number" value="${Number(b.deposit || 0)}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
      </div>
      <div class="pt-3 flex justify-end gap-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl">Hủy</button>
        <button id="booking-edit-submit-btn" type="submit" class="px-5 py-2 bg-blue-600 disabled:opacity-50 text-white rounded-xl font-semibold">Lưu thay đổi</button>
      </div>
    </form>
  `);

  window.__refreshBookingConflict = checkPreview;
  checkPreview();
};

window.submitBookingEdit = async (e, bookingId) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const roomNumber = String(fd.get("roomNumber") || "").trim();
  const checkInDate = String(fd.get("checkInDate") || "");
  const checkOutDate = String(fd.get("checkOutDate") || "");

  if (checkInDate && checkOutDate && parseISODate(checkOutDate) <= parseISODate(checkInDate)) {
    return showToast("Ngày trả phòng phải sau ngày nhận phòng", "warning");
  }
  const conflicts = findBookingConflicts({ roomNumber, checkInDate, checkOutDate, ignoreBookingId: bookingId });
  if (conflicts.length) {
    return showToast(`Trùng lịch P.${roomNumber}`, "error");
  }

  await update(ref(db, `pms/bookings/${bookingId}`), {
    guestName: fd.get("guestName").trim(),
    phone: fd.get("phone").trim(),
    roomNumber,
    checkInDate,
    checkOutDate,
    deposit: Number(fd.get("deposit") || 0)
  });
  closeModal();
  showToast("Đã cập nhật đặt phòng");
};

window.openBookingModal = (preset = {}) => {
  const roomOpts = Object.values(state.rooms).map((r) =>
    `<option value="${escapeHtml(r.number)}" ${String(r.number) === String(preset?.roomNumber || "") ? "selected" : ""}>P.${escapeHtml(r.number)} (${escapeHtml(r.type)})</option>`
  ).join("");
  const today = preset?.checkInDate || toISODate(new Date());
  const tomorrow = preset?.checkOutDate || addDaysISO(today, 1);

  const checkPreview = () => {
    const form = document.getElementById("booking-create-form");
    const box = document.getElementById("booking-conflict-box");
    const btn = document.getElementById("booking-submit-btn");
    if (!form || !box) return;
    const fd = new FormData(form);
    const roomNumber = String(fd.get("roomNumber") || "");
    const checkInDate = String(fd.get("checkInDate") || "");
    const checkOutDate = String(fd.get("checkOutDate") || "");

    if (checkInDate && checkOutDate && parseISODate(checkOutDate) <= parseISODate(checkInDate)) {
      box.className = "p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800";
      box.innerHTML = "Ngày trả phòng phải sau ngày nhận phòng.";
      if (btn) btn.disabled = true;
      return;
    }

    const conflicts = findBookingConflicts({ roomNumber, checkInDate, checkOutDate });
    if (conflicts.length) {
      box.className = "p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700";
      box.innerHTML = `<b>Trùng lịch P.${escapeHtml(roomNumber)}:</b> ${conflicts.map((c) => `${escapeHtml(c.guestName)} (${escapeHtml(c.checkInDate)} → ${escapeHtml(c.checkOutDate)})`).join(", ")}`;
      if (btn) btn.disabled = true;
    } else {
      box.className = "hidden";
      box.innerHTML = "";
      if (btn) btn.disabled = false;
    }
  };

  openModal("Tạo đặt phòng trước", `
    <form id="booking-create-form" oninput="window.__refreshBookingConflict?.()" onchange="window.__refreshBookingConflict?.()" onsubmit="submitBooking(event)" class="space-y-3 text-sm">
      <div id="booking-conflict-box" class="hidden"></div>
      <div>
        <label class="block text-slate-600 mb-1">Tên khách *</label>
        <input name="guestName" required class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-slate-600 mb-1">SĐT</label>
          <input name="phone" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
        <div>
          <label class="block text-slate-600 mb-1">Chọn phòng</label>
          <select name="roomNumber" class="w-full px-3 py-2 border border-slate-200 rounded-xl">${roomOpts}</select>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-slate-600 mb-1">Ngày nhận</label>
          <input name="checkInDate" type="date" value="${today}" required class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
        <div>
          <label class="block text-slate-600 mb-1">Ngày trả</label>
          <input name="checkOutDate" type="date" value="${tomorrow}" required class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-slate-600 mb-1">Tiền đặt cọc (đ)</label>
          <input name="deposit" type="number" min="0" value="0" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
        <div>
          <label class="block text-slate-600 mb-1">Hình thức nhận cọc</label>
          <select name="depositMethod" class="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white">
            <option value="Chuyển khoản">Chuyển khoản (VietQR)</option>
            <option value="Tiền mặt">Tiền mặt</option>
            <option value="Thẻ POS">Thẻ POS</option>
          </select>
        </div>
      </div>
      <label class="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
        <input type="checkbox" name="collectDepositNow" class="rounded border-slate-300" />
        Đã nhận cọc ngay — tự động lập <b>Phiếu Thu</b>
      </label>
      <div class="pt-3 flex justify-end gap-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl">Hủy</button>
        <button id="booking-submit-btn" type="submit" class="px-5 py-2 bg-[#0876C9] disabled:opacity-50 text-white rounded-xl font-semibold">Lưu đặt phòng</button>
      </div>
    </form>
  `);

  window.__refreshBookingConflict = checkPreview;
  checkPreview();
};

window.submitBooking = async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const deposit = Math.max(0, Number(fd.get("deposit") || 0));
  const collectNow = fd.get("collectDepositNow") === "on" && deposit > 0;
  try {
    await createBookingRecord({
      guestName: fd.get("guestName").trim(),
      phone: fd.get("phone").trim(),
      roomNumber: String(fd.get("roomNumber") || "").trim(),
      checkInDate: String(fd.get("checkInDate") || ""),
      checkOutDate: String(fd.get("checkOutDate") || ""),
      deposit,
      depositMethod: String(fd.get("depositMethod") || "Chuyển khoản"),
      collectDepositNow: collectNow,
      source: "manual"
    });
    closeModal();
    showToast(collectNow ? `Đã tạo đặt phòng & lập Phiếu Thu cọc ${fmtMoney(deposit)}` : "Đã tạo đặt phòng mới");
  } catch (err) {
    showToast(err.message, "error");
  }
};

window.openBookingCheckInModal = (bookingId) => {
  const b = state.bookings[bookingId];
  if (!b) return;

  const preferredKey = findRoomKeyByNumber(b.roomNumber);
  const availableRooms = Object.entries(state.rooms)
    .filter(([, r]) => r.status === "available")
    .sort((a, bRoom) => String(a[1].number).localeCompare(String(bRoom[1].number)));

  if (!availableRooms.length) {
    return showToast("Hiện không có phòng trống sạch để nhận phòng", "warning");
  }

  const selectedKey = availableRooms.some(([k]) => k === preferredKey)
    ? preferredKey
    : availableRooms[0][0];

  const roomOptions = availableRooms.map(([k, r]) => `
    <option value="${escapeHtml(k)}" ${k === selectedKey ? "selected" : ""}>
      P.${escapeHtml(r.number)} - ${escapeHtml(r.type)} (Ngày: ${fmtMoney(r.priceDay)} | Giờ: ${fmtMoney(r.priceHour)})
    </option>
  `).join("");

  const todayISO = toISODate(new Date());
  const isEarlyCheckIn = Boolean(b.checkInDate && b.checkInDate > todayISO);
  const earlyConflicts = isEarlyCheckIn
    ? findBookingConflicts({
        roomNumber: b.roomNumber,
        checkInDate: todayISO,
        checkOutDate: b.checkInDate,
        ignoreBookingId: bookingId
      })
    : [];

  const warningNote = preferredKey && state.rooms[preferredKey]?.status !== "available"
    ? `<p class="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
         Phòng đặt trước <b>P.${escapeHtml(b.roomNumber)}</b> hiện không trống. Vui lòng chọn phòng trống thay thế.
       </p>`
    : "";

  const earlyCheckInBox = isEarlyCheckIn
    ? `<div class="p-3 rounded-xl border ${earlyConflicts.length ? "bg-rose-50 border-rose-200 text-rose-800" : "bg-indigo-50 border-indigo-200 text-indigo-900"} text-xs space-y-1.5">
         <p class="font-bold">
           <i class="fa-solid fa-clock-rotate-left mr-1"></i>
           Khách đến sớm (Đặt ngày ${escapeHtml(b.checkInDate)} • Hôm nay ${escapeHtml(todayISO)})
         </p>
         ${earlyConflicts.length
           ? `<p>Phòng <b>P.${escapeHtml(b.roomNumber)}</b> đang có lịch trùng từ ${escapeHtml(todayISO)} đến ${escapeHtml(b.checkInDate)}: ${earlyConflicts.map((c) => `${escapeHtml(c.guestName)} (${escapeHtml(c.checkInDate)} → ${escapeHtml(c.checkOutDate)})`).join(", ")}.</p>`
           : `<p>Phòng <b>P.${escapeHtml(b.roomNumber)}</b> hiện đang trống. Khi nhận phòng, thanh đặt phòng sẽ chuyển từ <b>${escapeHtml(b.checkInDate)}</b> về <b>${escapeHtml(todayISO)}</b>.</p>`}
         <label class="flex items-center gap-2 pt-1 cursor-pointer font-semibold">
           <input type="checkbox" name="shiftCheckInToToday" value="1" ${earlyConflicts.length ? "" : "checked"} class="rounded border-indigo-400" />
           Dời ngày nhận phòng trên Timeline về hôm nay (${escapeHtml(todayISO)}) và lưu vết ngày đặt gốc
         </label>
       </div>`
    : "";

  openModal(`Nhận phòng cho ${b.guestName}`, `
    <form onsubmit="submitBookingCheckIn(event, '${escapeHtml(bookingId)}')" class="space-y-3 text-sm">
      ${warningNote}
      ${earlyCheckInBox}
      <div>
        <label class="block text-slate-600 mb-1">Phòng nhận *</label>
        <select name="roomId" required class="w-full px-3 py-2 border border-slate-200 rounded-xl">${roomOptions}</select>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-slate-600 mb-1">Họ tên khách *</label>
          <input name="guestName" required value="${escapeHtml(b.guestName || "")}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
        <div>
          <label class="block text-slate-600 mb-1">Số điện thoại</label>
          <input name="phone" value="${escapeHtml(b.phone || "")}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
      </div>
      <div class="grid grid-cols-3 gap-3">
        <div>
          <label class="block text-slate-600 mb-1">CCCD / Passport</label>
          <input name="cccd" value="${escapeHtml(b.cccd || "")}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
        <div>
          <label class="block text-slate-600 mb-1">Hình thức thuê</label>
          <select name="rentType" class="w-full px-3 py-2 border border-slate-200 rounded-xl">
            <option value="day">Theo ngày</option>
            <option value="overnight">Qua đêm</option>
            <option value="hour">Theo giờ</option>
          </select>
        </div>
        <div>
          <label class="block text-slate-600 mb-1">Đã đặt cọc (đ)</label>
          <input name="deposit" type="number" value="${Number(b.deposit || 0)}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
      </div>
      <div class="pt-3 flex justify-end gap-2 border-t border-slate-100">
        <button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl">Hủy</button>
        <button type="submit" class="px-5 py-2 bg-[#0876C9] hover:bg-[#065E9E] text-white rounded-xl font-semibold">Xác nhận nhận phòng</button>
      </div>
    </form>
  `);
};

window.submitBookingCheckIn = async (e, bookingId) => {
  e.preventDefault();
  const b = state.bookings[bookingId];
  if (!b) return;
  const fd = new FormData(e.target);
  const shiftToToday = fd.get("shiftCheckInToToday") === "1";
  try {
    const room = await performCheckInRoom({
      roomId: fd.get("roomId"),
      bookingId,
      guestName: String(fd.get("guestName") || "").trim(),
      phone: String(fd.get("phone") || "").trim(),
      cccd: String(fd.get("cccd") || "").trim(),
      rentType: fd.get("rentType") || "day",
      deposit: Number(fd.get("deposit") || 0),
      shiftCheckInToToday: shiftToToday
    });
    closeModal();
    showToast(
      shiftToToday
        ? `Đã nhận phòng sớm P.${room.number} cho ${fd.get("guestName")} (dời lịch về ${toISODate(new Date())})`
        : `Đã nhận phòng P.${room.number} cho khách ${fd.get("guestName")}`
    );
    switchTab("rooms");
  } catch (err) {
    showToast("Lỗi nhận phòng: " + err.message, "error");
  }
};

window.deleteBooking = async (id) => {
  const b = state.bookings?.[id];
  if (!b) return;
  const depositAmt = Number(b.deposit || 0);
  const depositPaid = b.depositStatus === "paid" && depositAmt > 0;

  let refundDeposit = false;
  if (depositPaid) {
    refundDeposit = confirm(
      `Booking P.${b.roomNumber} (${b.guestName}) đã thu cọc ${fmtMoney(depositAmt)}.\n` +
      `Bấm OK để lập Phiếu Chi hoàn cọc khi hủy, hoặc Cancel để hủy mà giữ nguyên phiếu thu cọc.`
    );
    if (!refundDeposit && !confirm("Xác nhận hủy đặt phòng này và giữ nguyên phiếu thu cọc?")) return;
  } else if (!confirm("Hủy đặt phòng này?")) {
    return;
  }

  const now = Date.now();
  const updates = {
    [`pms/bookings/${id}/status`]: "cancelled",
    [`pms/bookings/${id}/cancelledAt`]: now
  };

  if (refundDeposit) {
    const pcRef = await push(ref(db, "pms/cashflow"), {
      code: "PC" + String(now).slice(-6),
      type: "out",
      category: "Hoàn đặt cọc",
      amount: depositAmt,
      method: b.depositMethod || "Chuyển khoản",
      person: b.guestName || "",
      note: `Hoàn cọc hủy booking P.${b.roomNumber} (${id.slice(-5).toUpperCase()})`,
      createdAt: now,
      bookingId: id,
      ...getActorMeta()
    });
    updates[`pms/bookings/${id}/refundCashflowId`] = pcRef.key || "";
  }

  await update(ref(db), updates);
  showToast(refundDeposit ? "Đã hủy đặt phòng & lập Phiếu Chi hoàn cọc" : "Đã hủy đặt phòng");
};

window.hardDeleteBooking = async (bookingId) => {
  const b = state.bookings?.[bookingId];
  if (!b) return;
  if (!isElevatedRole() && !isOwnedByCurrentUser(b)) {
    return showToast("Bạn không có quyền xóa vĩnh viễn booking này", "warning");
  }

  const hasLinkedCashflow = Boolean(b.depositCashflowId || b.refundCashflowId);
  const msg =
    `Xóa vĩnh viễn booking của "${b.guestName || "Khách"}" (P.${b.roomNumber || "?"}, ${b.checkInDate || ""} → ${b.checkOutDate || ""})?\n` +
    `Hành động này không thể hoàn tác.`;
  if (!confirm(msg)) return;

  let cleanupCashflow = false;
  if (hasLinkedCashflow && isElevatedRole()) {
    cleanupCashflow = confirm(
      "Booking này có phiếu thu/chi cọc liên kết trong Sổ quỹ.\n" +
      "Bấm OK để xóa luôn phiếu thu/chi đó, hoặc Cancel để giữ nguyên Sổ quỹ."
    );
  }

  const updates = { [`pms/bookings/${bookingId}`]: null };
  if (cleanupCashflow) {
    if (b.depositCashflowId) updates[`pms/cashflow/${b.depositCashflowId}`] = null;
    if (b.refundCashflowId) updates[`pms/cashflow/${b.refundCashflowId}`] = null;
  }

  try {
    await update(ref(db), updates);
    showToast(cleanupCashflow ? "Đã xóa booking & phiếu cọc liên kết" : "Đã xóa vĩnh viễn booking");
  } catch (err) {
    showToast("Lỗi xóa booking: " + err.message, "error");
  }
};

// 4. SERVICES & MINIBAR EXCEL
function renderServices() {
  const tbody = document.getElementById("services-table-body");
  if (!tbody) return;
  const entries = Object.entries(state.services);
  if (!entries.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="px-4 py-8 text-center text-slate-400">Chưa có dịch vụ nào</td></tr>`;
    return;
  }
  tbody.innerHTML = entries.map(([id, s]) => {
    const hasStock = s.stock !== undefined && s.stock !== null && s.stock !== "";
    const stockNum = hasStock ? Number(s.stock) : 0;
    const minStock = Number(s.minStock ?? 5);
    const isLow = hasStock && stockNum <= minStock;
    return `
      <tr class="hover:bg-slate-50">
        <td class="px-4 py-2.5 font-medium">${escapeHtml(s.name)}</td>
        <td class="px-4 py-2.5"><span class="px-2 py-0.5 rounded-full text-xs bg-slate-100">${escapeHtml(s.category || "Minibar")}</span></td>
        <td class="px-4 py-2.5 text-slate-600">${escapeHtml(s.unit || "Lon/Chai")}</td>
        <td class="px-4 py-2.5 text-right font-semibold text-emerald-700 tabular-nums">${fmtMoney(s.price)}</td>
        <td class="px-4 py-2.5 text-right font-bold tabular-nums ${isLow ? "text-rose-600" : "text-slate-700"}">${hasStock ? stockNum : "0"}</td>
        <td class="px-4 py-2.5 text-right space-x-3 whitespace-nowrap">
          <button onclick="openServiceModal('${escapeHtml(id)}')" class="text-blue-600 hover:underline text-xs font-medium">
            <i class="fa-solid fa-pen-to-square mr-0.5"></i> Sửa
          </button>
          <button onclick="deleteService('${escapeHtml(id)}')" class="text-rose-500 hover:underline text-xs font-medium">
            <i class="fa-solid fa-trash mr-0.5"></i> Xóa
          </button>
        </td>
      </tr>
    `;
  }).join("");
}

window.openServiceModal = (serviceId = null) => {
  const existing = serviceId ? state.services[serviceId] : null;
  const isEdit = Boolean(existing);
  const categories = ["Minibar", "Giặt ủi", "Đưa đón", "Khác"];
  const currentCat = existing?.category || "Minibar";

  openModal(isEdit ? `Sửa dịch vụ: ${existing.name}` : "Thêm dịch vụ mới", `
    <form onsubmit="submitService(event, ${isEdit ? `'${escapeHtml(serviceId)}'` : "null"})" class="space-y-3 text-sm">
      <div>
        <label class="block text-slate-600 mb-1">Tên dịch vụ *</label>
        <input name="name" required value="${existing ? escapeHtml(existing.name) : ""}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-slate-600 mb-1">Danh mục</label>
          <select name="category" class="w-full px-3 py-2 border border-slate-200 rounded-xl">
            ${categories.map((c) => `<option value="${c}" ${c === currentCat ? "selected" : ""}>${c}</option>`).join("")}
          </select>
        </div>
        <div>
          <label class="block text-slate-600 mb-1">Đơn vị tính</label>
          <input name="unit" value="${existing ? escapeHtml(existing.unit || "Lon/Chai") : "Lon/Chai"}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
      </div>
      <div class="grid grid-cols-3 gap-2">
        <div>
          <label class="block text-slate-600 mb-1 text-xs">Đơn giá (đ) *</label>
          <input name="price" type="number" min="0" required value="${existing ? Number(existing.price || 0) : ""}" class="w-full px-2.5 py-2 border border-slate-200 rounded-xl" />
        </div>
        <div>
          <label class="block text-slate-600 mb-1 text-xs">${isEdit ? "Tồn kho" : "Tồn đầu"}</label>
          <input name="stock" type="number" min="0" value="${existing ? Number(existing.stock ?? 0) : 0}" class="w-full px-2.5 py-2 border border-slate-200 rounded-xl" />
        </div>
        <div>
          <label class="block text-slate-600 mb-1 text-xs">Ngưỡng cảnh báo</label>
          <input name="minStock" type="number" min="0" value="${existing ? Number(existing.minStock ?? 5) : 5}" class="w-full px-2.5 py-2 border border-slate-200 rounded-xl" />
        </div>
      </div>
      <div class="pt-3 flex justify-end gap-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl">Hủy</button>
        <button type="submit" class="px-5 py-2 bg-[#0876C9] hover:bg-[#065E9E] text-white rounded-xl font-semibold">
          ${isEdit ? "Lưu thay đổi" : "Thêm dịch vụ"}
        </button>
      </div>
    </form>
  `);
};

window.submitService = async (e, serviceId = null) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const name = String(fd.get("name") || "").trim();
  const category = String(fd.get("category") || "Minibar").trim();
  const unit = String(fd.get("unit") || "Lon/Chai").trim();
  const price = Number(fd.get("price") || 0);
  const stock = Number(fd.get("stock") || 0);
  const minStock = Number(fd.get("minStock") ?? 5);
  const now = Date.now();
  const actor = getActorMeta();

  try {
    if (serviceId && state.services[serviceId]) {
      const oldStock = Number(state.services[serviceId].stock ?? 0);
      await update(ref(db, `pms/services/${serviceId}`), { name, category, unit, price, stock, minStock });
      if (stock !== oldStock) {
        await push(ref(db, "pms/inventoryLogs"), {
          type: "adjust",
          serviceId,
          serviceName: name,
          qtyChange: stock - oldStock,
          afterStock: stock,
          note: "Điều chỉnh khi sửa dịch vụ",
          createdAt: now,
          ...actor
        });
      }
      closeModal();
      showToast(`Đã cập nhật dịch vụ "${name}"`);
    } else {
      const newRef = await push(ref(db, "pms/services"), { name, category, unit, price, stock, minStock });
      if (stock > 0) {
        await push(ref(db, "pms/inventoryLogs"), {
          type: "in",
          serviceId: newRef.key,
          serviceName: name,
          qtyChange: stock,
          afterStock: stock,
          note: "Tồn đầu khi tạo dịch vụ",
          createdAt: now,
          ...actor
        });
      }
      closeModal();
      showToast("Đã thêm dịch vụ");
    }
  } catch (err) {
    showToast("Lỗi lưu dịch vụ: " + err.message, "error");
  }
};

window.deleteService = async (id) => {
  if (!confirm("Xóa dịch vụ này?")) return;
  await remove(ref(db, `pms/services/${id}`));
  showToast("Đã xóa dịch vụ");
};

window.downloadMinibarTemplate = () => {
  if (typeof XLSX === "undefined") return showToast("Chưa tải được thư viện Excel (XLSX)", "error");
  const rows = [
    { "Tên dịch vụ": "Nước suối Aquafina", "Danh mục": "Minibar", "Đơn vị": "Chai", "Đơn giá": 15000, "Tồn kho": 50, "Ngưỡng cảnh báo": 10 },
    { "Tên dịch vụ": "Coca-Cola", "Danh mục": "Minibar", "Đơn vị": "Lon", "Đơn giá": 25000, "Tồn kho": 36, "Ngưỡng cảnh báo": 8 },
    { "Tên dịch vụ": "Bia Tiger", "Danh mục": "Minibar", "Đơn vị": "Lon", "Đơn giá": 35000, "Tồn kho": 24, "Ngưỡng cảnh báo": 6 },
    { "Tên dịch vụ": "Mì ly Hảo Hảo", "Danh mục": "Minibar", "Đơn vị": "Ly", "Đơn giá": 25000, "Tồn kho": 30, "Ngưỡng cảnh báo": 8 },
    { "Tên dịch vụ": "Giặt ủi nhanh", "Danh mục": "Giặt ủi", "Đơn vị": "Kg", "Đơn giá": 45000, "Tồn kho": 0, "Ngưỡng cảnh báo": 0 }
  ];
  const ws = XLSX.utils.json_to_sheet(rows);
  ws["!cols"] = [{ wch: 26 }, { wch: 16 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 16 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Minibar_Mau");
  XLSX.writeFile(wb, "mau-thuc-don-minibar.xlsx");
  showToast("Đã tải file mẫu mau-thuc-don-minibar.xlsx");
};

function normalizeHeaderKey(k) {
  return String(k || "")
    .trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
}

window.handleMinibarExcelUpload = async (event) => {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  if (typeof XLSX === "undefined") return showToast("Chưa tải được thư viện Excel (XLSX)", "error");

  try {
    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(buffer, { type: "array" });
    const firstSheet = wb.Sheets[wb.SheetNames[0]];
    const rawRows = XLSX.utils.sheet_to_json(firstSheet, { defval: "" });

    const parsed = rawRows
      .map((row) => {
        const mapped = {};
        for (const [k, v] of Object.entries(row)) mapped[normalizeHeaderKey(k)] = v;
        const name = String(mapped.tendichvu || mapped.tenmon || mapped.name || mapped.dichvu || "").trim();
        const category = String(mapped.danhmuc || mapped.category || mapped.nhom || "Minibar").trim() || "Minibar";
        const unit = String(mapped.donvi || mapped.unit || mapped.dvt || "Lon/Chai").trim() || "Lon/Chai";
        const price = Number(String(mapped.dongia || mapped.gia || mapped.price || "0").replace(/[^\d.-]/g, "") || 0);
        const stock = Number(String(mapped.tonkho || mapped.stock || mapped.soluong || "0").replace(/[^\d.-]/g, "") || 0);
        const minStock = Number(String(mapped.nguongcanhbao || mapped.minstock || "5").replace(/[^\d.-]/g, "") || 5);
        return name ? { name, category, unit, price, stock, minStock } : null;
      })
      .filter(Boolean);

    if (!parsed.length) return showToast("Không tìm thấy dòng hợp lệ", "warning");

    openModal(`Xem trước nhập Excel (${parsed.length} món)`, `
      <div class="space-y-3 text-sm">
        <div class="max-h-60 overflow-y-auto border border-slate-200 rounded-xl">
          <table class="w-full text-xs text-left">
            <thead class="bg-slate-50 sticky top-0">
              <tr>
                <th class="px-3 py-2">Tên dịch vụ</th>
                <th class="px-3 py-2">Danh mục</th>
                <th class="px-3 py-2 text-right">Đơn giá</th>
                <th class="px-3 py-2 text-right">Tồn</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${parsed.map((x) => `
                <tr>
                  <td class="px-3 py-2 font-medium">${escapeHtml(x.name)}</td>
                  <td class="px-3 py-2">${escapeHtml(x.category)}</td>
                  <td class="px-3 py-2 text-right tabular-nums">${fmtMoney(x.price)}</td>
                  <td class="px-3 py-2 text-right font-semibold tabular-nums">${Number(x.stock)}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
        <label class="flex items-center gap-2 text-xs text-slate-600">
          <input id="excel-replace-all" type="checkbox" class="rounded border-slate-300" />
          Xóa toàn bộ thực đơn cũ trước khi nhập
        </label>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 rounded-xl">Hủy</button>
          <button type="button" id="btn-confirm-excel-import" class="px-5 py-2 bg-[#0876C9] hover:bg-[#065E9E] text-white rounded-xl font-semibold">Lưu lên Firebase</button>
        </div>
      </div>
    `);

    document.getElementById("btn-confirm-excel-import").onclick = async () => {
      const replaceAll = document.getElementById("excel-replace-all")?.checked;
      const payload = {};
      parsed.forEach((item, idx) => { payload[`S${Date.now()}_${idx}`] = item; });
      if (replaceAll) await set(ref(db, "pms/services"), payload);
      else await update(ref(db, "pms/services"), payload);
      closeModal();
      showToast(`Đã nhập ${parsed.length} món từ Excel`);
    };
  } catch (err) {
    showToast("Lỗi đọc file Excel: " + err.message, "error");
  }
};

// 5. GUESTS

// 6. REPORTS
function renderReports() {
  ensureReportToolbarDom();
  const tbody = document.getElementById("invoices-table-body");
  if (!tbody) return;

  const list = getFilteredInvoices();
  const totalRevenue = list.reduce((s, i) => s + Number(i.total || 0), 0);
  const totalRoom = list.reduce((s, i) => s + Number(i.roomTotal || 0), 0);
  const totalService = list.reduce((s, i) => s + Number(i.serviceTotal || 0), 0);
  const totalDeposit = list.reduce((s, i) => s + Number(i.deposit || 0), 0);

  const kpiWrap = document.getElementById("report-kpi-grid");
  if (kpiWrap) {
    kpiWrap.innerHTML = [
      ["Tổng doanh thu thực thu", fmtMoney(totalRevenue), `${list.length} hóa đơn`, "fa-sack-dollar", "bg-[#082C62] text-white"],
      ["Doanh thu tiền phòng", fmtMoney(totalRoom), "Trước cọc", "fa-bed", "bg-[#E6F3FC] text-[#0876C9]"],
      ["Doanh thu dịch vụ", fmtMoney(totalService), "Minibar & phụ thu", "fa-martini-glass", "bg-[#E6F3FC] text-[#0876C9]"],
      ["Đã cọc khấu trừ", fmtMoney(totalDeposit), "Đặt trước", "fa-shield-halved", "bg-[#E6F3FC] text-[#0876C9]"]
    ].map(([label, val, sub, icon, cls]) => `
      <div class="bg-white border border-[#DCE8F3] rounded-xl p-3.5 flex items-center gap-3">
        <span class="w-10 h-10 rounded-lg flex items-center justify-center ${cls}"><i class="fa-solid ${icon}"></i></span>
        <div class="min-w-0">
          <p class="text-lg font-extrabold leading-tight tabular-nums truncate">${val}</p>
          <p class="text-[11px] text-slate-500">${label} • ${sub}</p>
        </div>
      </div>
    `).join("");
  }

  const sumEl = document.getElementById("report-summary");
  if (sumEl) {
    sumEl.textContent = `Tổng cộng: ${list.length} hóa đơn | Thực thu: ${fmtMoney(totalRevenue)} | Phòng: ${fmtMoney(totalRoom)} | Dịch vụ: ${fmtMoney(totalService)}`;
  }

  const methodCanvas = document.getElementById("reportMethodChart");
  if (methodCanvas && typeof Chart !== "undefined") {
    const byMethod = { "Tiền mặt": 0, "Chuyển khoản": 0, "Thẻ POS": 0 };
    list.forEach((i) => {
      const m = i.payMethod || "Tiền mặt";
      byMethod[m] = (byMethod[m] || 0) + Number(i.total || 0);
    });
    if (state.reportMethodChart) state.reportMethodChart.destroy();
    state.reportMethodChart = new Chart(methodCanvas, {
      type: "doughnut",
      data: {
        labels: Object.keys(byMethod),
        datasets: [{ data: Object.values(byMethod), backgroundColor: ["#082C62", "#08AEEA", "#F5A300"] }]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "bottom" } } }
    });
  }

  tbody.innerHTML = list.length
    ? list.map((i) => `
        <tr class="hover:bg-slate-50">
          <td class="px-4 py-2.5 font-mono text-xs font-semibold text-slate-800">${escapeHtml(i.code || "-")}</td>
          <td class="px-4 py-2.5 font-semibold">P.${escapeHtml(i.roomNumber || "-")}</td>
          <td class="px-4 py-2.5">
            <button type="button" onclick='openInvoiceDetailByCode("${escapeHtml(i.code || "")}")' class="text-left hover:underline font-medium text-slate-900">
              ${escapeHtml(i.guestName || "-")}
            </button>
          </td>
          <td class="px-4 py-2.5 text-xs"><span class="px-2 py-0.5 rounded-full bg-slate-100">${escapeHtml(i.payMethod || "Tiền mặt")}</span></td>
          <td class="px-4 py-2.5 text-right tabular-nums">${fmtMoney(i.roomTotal)}</td>
          <td class="px-4 py-2.5 text-right tabular-nums">${fmtMoney(i.serviceTotal)}</td>
          <td class="px-4 py-2.5 text-right font-bold text-emerald-700 tabular-nums">${fmtMoney(i.total)}</td>
          <td class="px-4 py-2.5 text-xs text-slate-500 whitespace-nowrap">${fmtTime(i.checkoutAt)}</td>
          <td class="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">
            <button type="button" onclick='openInvoiceDetailByCode("${escapeHtml(i.code || "")}")' class="text-blue-600 hover:text-blue-800 text-xs font-semibold" title="Xem chi tiết">Chi tiết</button>
            <button type="button" onclick='printInvoiceByCode("${escapeHtml(i.code || "")}")' class="text-slate-600 hover:text-emerald-600" title="In hóa đơn"><i class="fa-solid fa-print"></i></button>
          </td>
        </tr>
      `).join("")
    : `<tr><td colspan="9" class="px-4 py-8 text-center text-slate-400">Không có hóa đơn nào khớp bộ lọc</td></tr>`;
}

window.printInvoiceByCode = (code) => {
  const inv = getScopedInvoicesList().find((x) => x.code === code);
  if (!inv || !canMutateFinanceRecord(inv)) return showToast("Không tìm thấy hóa đơn hoặc bạn không có quyền xem", "warning");
  printInvoiceObj(inv);
};

function printInvoiceObj(inv) {
  const area = document.getElementById("print-area");
  if (!area) return;
  const srvRows = (inv.services || []).map((s) =>
    `<div class="flex justify-between text-xs py-0.5"><span>${escapeHtml(s.name)} x${Number(s.qty)}</span><span>${fmtMoney(s.price * s.qty)}</span></div>`
  ).join("");
  area.innerHTML = `
    <div class="text-center border-b border-dashed border-slate-400 pb-3 mb-3">
      <h2 class="text-lg font-bold uppercase">${escapeHtml(state.settings.hotelName)}</h2>
      <p class="text-xs">${escapeHtml(state.settings.address)}</p>
      <p class="text-xs">Hotline: ${escapeHtml(state.settings.phone)}</p>
      <h3 class="font-bold mt-2">HÓA ĐƠN THANH TOÁN</h3>
      <p class="text-xs">Mã: ${escapeHtml(inv.code)} | Phòng: P.${escapeHtml(inv.roomNumber)}</p>
    </div>
    <div class="text-xs space-y-1 mb-3">
      <p><b>Khách hàng:</b> ${escapeHtml(inv.guestName)}</p>
      <p><b>Nhận phòng:</b> ${fmtTime(inv.checkInAt)}</p>
      <p><b>Trả phòng:</b> ${fmtTime(inv.checkoutAt)}</p>
      <p><b>Thanh toán:</b> ${escapeHtml(inv.payMethod)}</p>
      ${inv.createdByName ? `<p><b>Thu ngân:</b> ${escapeHtml(inv.createdByName)}</p>` : ""}
    </div>
    <div class="border-t border-b border-dashed border-slate-400 py-2 space-y-1">
      <div class="flex justify-between"><span>Tiền phòng:</span><span>${fmtMoney(inv.roomTotal)}</span></div>
      ${srvRows}
      <div class="flex justify-between text-xs text-slate-600"><span>Tổng dịch vụ:</span><span>${fmtMoney(inv.serviceTotal)}</span></div>
      <div class="text-xs">${adjustRowsHtml(inv)}</div>
      ${inv.deposit ? `<div class="flex justify-between text-xs text-slate-600"><span>Đã đặt cọc:</span><span>-${fmtMoney(inv.deposit)}</span></div>` : ""}
    </div>
    <div class="flex justify-between font-bold text-base py-3">
      <span>TỔNG CỘNG:</span><span>${fmtMoney(inv.total)}</span>
    </div>
    <p class="text-center text-xs italic mt-4">Cảm ơn quý khách và hẹn gặp lại!</p>
  `;
  setTimeout(() => window.print(), 200);
}

window.exportInvoicesCSV = () => {
  const list = getFilteredInvoices();
  if (!list.length) return showToast("Không có dữ liệu", "warning");
  const rows = [["MaHD", "Phong", "KhachHang", "SDT", "ThanhToan", "TienPhong", "TienDichVu", "DatCoc", "TongCong", "NgayTra"]];
  list.forEach((i) => rows.push([i.code, i.roomNumber, i.guestName, i.phone || "", i.payMethod, i.roomTotal || 0, i.serviceTotal || 0, i.deposit || 0, i.total || 0, fmtTime(i.checkoutAt)]));
  const blob = new Blob(["\uFEFF" + rows.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n")], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `bao-cao-khach-san-${toISODate(new Date())}.csv`;
  a.click();
};

// 7. SỔ QUỸ THU - CHI

function getFilteredCashflow() {
  const typeFilter = document.getElementById("cf-filter-type")?.value || "all";
  const fromVal = document.getElementById("cf-filter-from")?.value || "";
  const toVal = document.getElementById("cf-filter-to")?.value || "";
  const fromTs = fromVal ? new Date(fromVal + "T00:00:00").getTime() : 0;
  const toTs = toVal ? new Date(toVal + "T23:59:59").getTime() : Infinity;

  return getScopedCashflowEntries()
    .filter(([, item]) => {
      if (typeFilter !== "all" && item.type !== typeFilter) return false;
      const t = Number(item.createdAt || 0);
      return t >= fromTs && t <= toTs;
    })
    .sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0));
}

window.setCashflowPreset = (preset) => {
  const now = new Date();
  const f = document.getElementById("cf-filter-from");
  const t = document.getElementById("cf-filter-to");
  if (!f || !t) return;
  if (preset === "today") {
    const d = toISODate(now);
    f.value = d;
    t.value = d;
  } else if (preset === "month") {
    const first = toISODate(new Date(now.getFullYear(), now.getMonth(), 1));
    const last = toISODate(new Date(now.getFullYear(), now.getMonth() + 1, 0));
    f.value = first;
    t.value = last;
  }
  renderCashflow();
};

window.resetCashflowFilter = () => {
  const t = document.getElementById("cf-filter-type");
  const f = document.getElementById("cf-filter-from");
  const to = document.getElementById("cf-filter-to");
  if (t) t.value = "all";
  if (f) f.value = "";
  if (to) to.value = "";
  renderCashflow();
};

window.renderCashflow = () => {
  const tbody = document.getElementById("cashflow-table-body");
  if (!tbody) return;

  const elevated = isElevatedRole();
  const entries = getFilteredCashflow();
  let totalIn = 0, countIn = 0, totalOut = 0, countOut = 0;

  entries.forEach(([, item]) => {
    const amt = Number(item.amount || 0);
    if (item.type === "in") { totalIn += amt; countIn++; }
    else { totalOut += amt; countOut++; }
  });

  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setTxt("cf-total-in", fmtMoney(totalIn));
  setTxt("cf-count-in", `${countIn} phiếu thu`);
  setTxt("cf-total-out", fmtMoney(totalOut));
  setTxt("cf-count-out", `${countOut} phiếu chi`);
  setTxt("cf-balance", fmtMoney(totalIn - totalOut));

  if (!entries.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="px-4 py-8 text-center text-slate-400">${elevated ? "Chưa có phiếu thu / chi nào" : "Chưa có phiếu thu / chi nào do bạn tạo"}</td></tr>`;
    return;
  }

  tbody.innerHTML = entries.map(([id, item]) => {
    const isIn = item.type === "in";
    return `
      <tr class="hover:bg-slate-50">
        <td class="px-4 py-2.5 font-mono text-xs font-semibold">${escapeHtml(item.code || "-")}</td>
        <td class="px-4 py-2.5">
          <span class="px-2 py-0.5 rounded-full text-xs font-medium ${isIn ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"}">
            ${isIn ? "Phiếu Thu" : "Phiếu Chi"}
          </span>
        </td>
        <td class="px-4 py-2.5">
          <p class="font-medium text-slate-800">${escapeHtml(item.category || "-")}</p>
          ${item.note ? `<p class="text-xs text-slate-500">${escapeHtml(item.note)}</p>` : ""}
          ${elevated && item.createdByName ? `<p class="text-[11px] text-slate-400">Tạo bởi: ${escapeHtml(item.createdByName)}</p>` : ""}
        </td>
        <td class="px-4 py-2.5 text-slate-600">${escapeHtml(item.person || "-")}</td>
        <td class="px-4 py-2.5 text-xs">${escapeHtml(item.method || "Tiền mặt")}</td>
        <td class="px-4 py-2.5 text-right font-bold tabular-nums ${isIn ? "text-emerald-700" : "text-rose-600"}">
          ${isIn ? "+" : "-"}${fmtMoney(item.amount)}
        </td>
        <td class="px-4 py-2.5 text-xs text-slate-500">${fmtTime(item.createdAt)}</td>
        <td class="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">
          <button onclick="printCashflow('${escapeHtml(id)}')" class="text-slate-600 hover:text-emerald-600" title="In phiếu"><i class="fa-solid fa-print"></i></button>
          <button onclick="deleteCashflow('${escapeHtml(id)}')" class="text-rose-500 hover:text-rose-700" title="Xóa phiếu"><i class="fa-solid fa-trash"></i></button>
        </td>
      </tr>
    `;
  }).join("");
};

window.openCashflowModal = (type = "in") => {
  if (type === "out" && !canAccessTab("cashflow")) {
    return showToast("Bạn không có quyền tạo phiếu chi", "warning");
  }
  const isIn = type === "in";
  const categories = isIn
    ? ["Thu tiền phòng", "Thu đặt cọc", "Thu dịch vụ khác", "Thu khác"]
    : ["Nhập hàng Minibar", "Hoàn đặt cọc", "Tiền điện / nước / mạng", "Lương nhân viên", "Sửa chữa / bảo trì", "Vật tư buồng phòng", "Trả nợ nhà cung cấp", "Chi khác"];

  openModal(isIn ? "Tạo Phiếu Thu mới" : "Tạo Phiếu Chi mới", `
    <form onsubmit="submitCashflow(event, '${type}')" class="space-y-3 text-sm">
      <div>
        <label class="block text-slate-600 mb-1">Hạng mục *</label>
        <select name="category" class="w-full px-3 py-2 border border-slate-200 rounded-xl">
          ${categories.map((c) => `<option value="${c}">${c}</option>`).join("")}
        </select>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-slate-600 mb-1">Số tiền (đ) *</label>
          <input name="amount" type="number" min="1000" required placeholder="100000" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
        <div>
          <label class="block text-slate-600 mb-1">Hình thức</label>
          <select name="method" class="w-full px-3 py-2 border border-slate-200 rounded-xl">
            <option value="Tiền mặt">Tiền mặt</option>
            <option value="Chuyển khoản">Chuyển khoản</option>
            <option value="Thẻ POS">Thẻ POS</option>
          </select>
        </div>
      </div>
      <div>
        <label class="block text-slate-600 mb-1">${isIn ? "Người nộp tiền" : "Người nhận tiền"}</label>
        <input name="person" placeholder="VD: Anh Nam / Nhà cung cấp" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
      </div>
      <div>
        <label class="block text-slate-600 mb-1">Ghi chú chi tiết</label>
        <textarea name="note" rows="2" placeholder="Nội dung thu / chi..." class="w-full px-3 py-2 border border-slate-200 rounded-xl"></textarea>
      </div>
      <div class="pt-3 flex justify-end gap-2 border-t border-slate-100">
        <button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl">Hủy</button>
        <button type="submit" class="px-5 py-2 ${isIn ? "bg-[#0876C9] hover:bg-[#065E9E]" : "bg-rose-600 hover:bg-rose-700"} text-white rounded-xl font-semibold">
          Lưu ${isIn ? "Phiếu Thu" : "Phiếu Chi"}
        </button>
      </div>
    </form>
  `);
};

window.submitCashflow = async (e, type) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const isIn = type === "in";
  const code = (isIn ? "PT" : "PC") + Date.now().toString().slice(-6);

  try {
    await push(ref(db, "pms/cashflow"), {
      code,
      type,
      category: String(fd.get("category") || "").trim(),
      amount: Number(fd.get("amount") || 0),
      method: fd.get("method") || "Tiền mặt",
      person: String(fd.get("person") || "").trim(),
      note: String(fd.get("note") || "").trim(),
      createdAt: Date.now(),
      ...getActorMeta()
    });
    closeModal();
    showToast(`Đã tạo ${isIn ? "phiếu thu" : "phiếu chi"} ${code}`);
  } catch (err) {
    showToast("Lỗi lưu phiếu: " + err.message, "error");
  }
};

window.deleteCashflow = async (id) => {
  const item = state.cashflow[id];
  if (!item || !canMutateFinanceRecord(item)) {
    return showToast("Bạn không có quyền xóa phiếu này", "warning");
  }
  if (!confirm("Xóa phiếu thu/chi này?")) return;
  try {
    await remove(ref(db, `pms/cashflow/${id}`));
    showToast("Đã xóa phiếu");
  } catch (err) {
    showToast("Lỗi xóa phiếu: " + err.message, "error");
  }
};

window.printCashflow = (id) => {
  const item = state.cashflow[id];
  if (!item || !canMutateFinanceRecord(item)) {
    return showToast("Bạn không có quyền in phiếu này", "warning");
  }
  const isIn = item.type === "in";
  const area = document.getElementById("print-area");
  if (!area) return;
  area.innerHTML = `
    <div class="text-center border-b border-dashed border-slate-400 pb-3 mb-3">
      <h2 class="text-lg font-bold uppercase">${escapeHtml(state.settings.hotelName)}</h2>
      <p class="text-xs">${escapeHtml(state.settings.address)}</p>
      <h3 class="font-bold mt-2">${isIn ? "PHIẾU THU" : "PHIẾU CHI"}</h3>
      <p class="text-xs">Mã phiếu: ${escapeHtml(item.code || "-")} | Ngày: ${fmtTime(item.createdAt)}</p>
    </div>
    <div class="text-xs space-y-1.5 mb-3">
      <p><b>${isIn ? "Người nộp" : "Người nhận"}:</b> ${escapeHtml(item.person || "-")}</p>
      <p><b>Hạng mục:</b> ${escapeHtml(item.category || "-")}</p>
      <p><b>Nội dung:</b> ${escapeHtml(item.note || "-")}</p>
      <p><b>Hình thức:</b> ${escapeHtml(item.method || "Tiền mặt")}</p>
      ${item.createdByName ? `<p><b>Người lập:</b> ${escapeHtml(item.createdByName)}</p>` : ""}
    </div>
    <div class="flex justify-between font-bold text-base border-t border-dashed border-slate-400 py-3">
      <span>SỐ TIỀN:</span><span>${fmtMoney(item.amount)}</span>
    </div>
    <div class="grid grid-cols-2 text-center text-xs mt-6">
      <div><p class="font-semibold">Người lập phiếu</p><p class="text-slate-400 mt-10">(Ký tên)</p></div>
      <div><p class="font-semibold">${isIn ? "Người nộp tiền" : "Người nhận tiền"}</p><p class="text-slate-400 mt-10">(Ký tên)</p></div>
    </div>
  `;
  setTimeout(() => window.print(), 200);
};

window.exportCashflowCSV = () => {
  const entries = getFilteredCashflow();
  if (!entries.length) return showToast("Không có dữ liệu để xuất", "warning");
  const rows = [["MaPhieu", "Loai", "HangMuc", "GhiChu", "NguoiNopNhan", "HinhThuc", "SoTien", "ThoiGian", "NguoiTao"]];
  entries.forEach(([, i]) => {
    rows.push([i.code, i.type === "in" ? "Thu" : "Chi", i.category, i.note || "", i.person || "", i.method || "Tiền mặt", i.amount, fmtTime(i.createdAt), i.createdByName || ""]);
  });
  const csv = "\uFEFF" + rows.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `so-quy-thu-chi-${toISODate(new Date())}.csv`;
  a.click();
};

// 8. QUẢN LÝ TỒN KHO, NHẬP KHO NHIỀU MÓN, NHÀ CUNG CẤP & CÔNG NỢ
function getDefaultImportPrice(srv) {
  const cost = Number(srv?.costPrice ?? 0);
  if (cost > 0) return cost;
  return Number(srv?.price ?? 0);
}

window.recalcInventoryBatchTotal = () => {
  const rows = Array.from(document.querySelectorAll("#inv-batch-rows tr[data-row-id]"));
  let total = 0;
  rows.forEach((tr) => {
    const qty = Math.max(0, Number(tr.querySelector(".inv-row-qty")?.value || 0));
    const unitPrice = Math.max(0, Number(tr.querySelector(".inv-row-price")?.value || 0));
    const lineTotal = Math.round(qty * unitPrice);
    total += lineTotal;
    const lineEl = tr.querySelector(".inv-row-total");
    if (lineEl) lineEl.textContent = fmtMoney(lineTotal);
  });
  const totalEl = document.getElementById("inv-batch-total");
  if (totalEl) totalEl.textContent = fmtMoney(total);
  return total;
};

window.onInventoryRowServiceChange = (rowId) => {
  const tr = document.querySelector(`#inv-batch-rows tr[data-row-id="${rowId}"]`);
  if (!tr) return;
  const srvId = tr.querySelector(".inv-row-service")?.value || "";
  const srv = state.services?.[srvId];
  const priceInput = tr.querySelector(".inv-row-price");
  if (srv && priceInput) priceInput.value = getDefaultImportPrice(srv);
  window.recalcInventoryBatchTotal();
};

function updateInventoryBatchRemoveButtons() {
  const rows = Array.from(document.querySelectorAll("#inv-batch-rows tr[data-row-id]"));
  rows.forEach((tr) => {
    const btn = tr.querySelector("button[onclick^='removeInventoryBatchRow']");
    if (!btn) return;
    const disabled = rows.length <= 1;
    btn.disabled = disabled;
    btn.classList.toggle("opacity-30", disabled);
    btn.classList.toggle("cursor-not-allowed", disabled);
  });
}

window.addInventoryBatchRow = (presetId = "", presetQty = 10, presetPrice = null) => {
  const tbody = document.getElementById("inv-batch-rows");
  if (!tbody) return;
  const entries = Object.entries(state.services || {});
  if (!entries.length) return;
  const chosenId = presetId && state.services[presetId] ? presetId : entries[0][0];
  const chosenSrv = state.services[chosenId];
  const priceVal = presetPrice !== null ? Number(presetPrice) : getDefaultImportPrice(chosenSrv);
  const qtyVal = Number(presetQty || 1);
  const rowId = "r_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
  const opts = entries.map(([id, s]) =>
    `<option value="${escapeHtml(id)}" ${id === chosenId ? "selected" : ""}>${escapeHtml(s.name)} (Tồn: ${Number(s.stock ?? 0)})</option>`
  ).join("");
  const tr = document.createElement("tr");
  tr.dataset.rowId = rowId;
  tr.className = "border-t border-slate-100 align-middle";
  tr.innerHTML = `
    <td class="p-2"><select class="inv-row-service w-full px-2.5 py-2 border border-slate-200 rounded-lg bg-white text-xs" onchange="onInventoryRowServiceChange('${rowId}')">${opts}</select></td>
    <td class="p-2"><input type="number" min="1" required value="${qtyVal}" oninput="recalcInventoryBatchTotal()" class="inv-row-qty w-full px-2 py-2 border border-slate-200 rounded-lg text-xs text-right tabular-nums" /></td>
    <td class="p-2"><input type="number" min="0" step="500" required value="${priceVal}" oninput="recalcInventoryBatchTotal()" class="inv-row-price w-full px-2.5 py-2 border border-slate-200 rounded-lg text-xs text-right tabular-nums" /></td>
    <td class="p-2 text-right font-semibold text-emerald-700 tabular-nums whitespace-nowrap inv-row-total">${fmtMoney(qtyVal * priceVal)}</td>
    <td class="p-2 text-center"><button type="button" onclick="removeInventoryBatchRow('${rowId}')" class="text-rose-500 hover:text-rose-700 p-1" title="Xóa dòng"><i class="fa-solid fa-trash"></i></button></td>
  `;
  tbody.appendChild(tr);
  updateInventoryBatchRemoveButtons();
  window.recalcInventoryBatchTotal();
};

window.removeInventoryBatchRow = (rowId) => {
  document.querySelector(`#inv-batch-rows tr[data-row-id="${rowId}"]`)?.remove();
  updateInventoryBatchRemoveButtons();
  window.recalcInventoryBatchTotal();
};

window.toggleInventoryPaymentUI = (prefix = "inv") => {
  const method = document.getElementById(`${prefix}-pay-method`)?.value || "Tiền mặt";
  const hint = document.getElementById(`${prefix}-pay-hint`);
  const wrap = document.getElementById(`${prefix}-auto-cashflow-wrap`);
  const req = document.getElementById(`${prefix}-sup-req`);
  const supSelect = document.getElementById(`${prefix}-supplier-select`);
  if (method === "Công nợ") {
    if (hint) hint.textContent = "Ghi nợ toàn bộ Tổng tiền nhập vào Công nợ NCC (không tạo Phiếu Chi).";
    if (wrap) wrap.classList.add("hidden");
    if (req) { req.textContent = "*"; req.className = "text-rose-600 font-semibold"; }
    if (supSelect) supSelect.required = true;
  } else {
    const label = method === "Chuyển khoản" ? "chuyển khoản" : "tiền mặt";
    if (hint) hint.textContent = `Thanh toán đủ ${label} cho phiếu nhập kho.`;
    if (wrap) wrap.classList.remove("hidden");
    if (req) { req.textContent = "(tùy chọn)"; req.className = "text-slate-400"; }
    if (supSelect) supSelect.required = false;
  }
};

window.switchInvSubTab = (sub) => {
  state.invSubTab = sub;
  document.querySelectorAll(".inv-subpanel").forEach((el) => el.classList.add("hidden"));
  document.getElementById(`inv-panel-${sub}`)?.classList.remove("hidden");
  document.querySelectorAll(".inv-subtab-btn").forEach((btn) => {
    btn.className = btn.dataset.invTab === sub
      ? "inv-subtab-btn px-3.5 py-2 rounded-xl bg-[#0876C9] text-white"
      : "inv-subtab-btn px-3.5 py-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200";
  });
  renderInventory();
};

window.renderInventory = () => {
  const tbody = document.getElementById("inventory-table-body");
  const logsBody = document.getElementById("inventory-logs-body");
  if (!tbody || !logsBody) return;
  const catFilter = document.getElementById("inv-filter-cat")?.value || "all";
  const onlyLow = document.getElementById("inv-filter-low")?.checked || false;
  const allEntries = Object.entries(state.services);
  let lowCount = 0, totalValue = 0;
  allEntries.forEach(([, s]) => {
    const st = Number(s.stock ?? 0);
    if (st <= Number(s.minStock ?? 5)) lowCount++;
    totalValue += st * Number(s.costPrice || s.price || 0);
  });
  const supList = Object.values(state.suppliers || {});
  const totalDebt = supList.reduce((sum, x) => sum + Number(x.debt || 0), 0);
  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setTxt("inv-total-items", allEntries.length);
  setTxt("inv-low-items", lowCount);
  setTxt("inv-total-value", fmtMoney(totalValue));
  setTxt("inv-total-debt", fmtMoney(totalDebt));
  setTxt("inv-supplier-count", `${supList.length} nhà cung cấp`);
  const filtered = allEntries.filter(([, s]) => {
    if (catFilter !== "all" && (s.category || "Minibar") !== catFilter) return false;
    if (onlyLow && Number(s.stock ?? 0) > Number(s.minStock ?? 5)) return false;
    return true;
  });
  tbody.innerHTML = filtered.length ? filtered.map(([id, s]) => {
    const stock = Number(s.stock ?? 0);
    const minStock = Number(s.minStock ?? 5);
    const isOut = stock <= 0, isLow = stock > 0 && stock <= minStock;
    const statusBadge = isOut ? `<span class="px-2 py-0.5 rounded-full text-xs font-medium bg-rose-100 text-rose-700">Hết hàng</span>` : isLow ? `<span class="px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800">Sắp hết</span>` : `<span class="px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-700">Đủ hàng</span>`;
    return `<tr class="hover:bg-slate-50"><td class="px-4 py-2.5 font-medium text-slate-800">${escapeHtml(s.name)}</td><td class="px-4 py-2.5"><span class="px-2 py-0.5 rounded-full text-xs bg-slate-100">${escapeHtml(s.category || "Minibar")}</span></td><td class="px-4 py-2.5 text-slate-600">${escapeHtml(s.unit || "Lon/Chai")}</td><td class="px-4 py-2.5 text-right tabular-nums">${fmtMoney(s.price)}</td><td class="px-4 py-2.5 text-right font-bold tabular-nums ${isOut ? "text-rose-600" : isLow ? "text-amber-600" : "text-slate-800"}">${stock}</td><td class="px-4 py-2.5 text-center">${statusBadge}</td><td class="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap"><button onclick="openInventoryModal('in', '${escapeHtml(id)}')" class="px-2 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-lg text-xs font-semibold">+ Nhập</button><button onclick="openInventoryModal('adjust', '${escapeHtml(id)}')" class="px-2 py-1 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-lg text-xs font-medium">Kiểm kê</button></td></tr>`;
  }).join("") : `<tr><td colspan="7" class="px-4 py-8 text-center text-slate-400">Không có mặt hàng nào phù hợp</td></tr>`;
  const logs = Object.entries(state.inventoryLogs || {}).sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0)).slice(0, 50);
  logsBody.innerHTML = logs.length ? logs.map(([id, l]) => {
    const label = l.type === "in" ? "Nhập kho" : l.type === "out" ? "Xuất kho" : "Kiểm kê";
    const cls = l.type === "in" ? "bg-emerald-100 text-emerald-700" : l.type === "out" ? "bg-amber-100 text-amber-800" : "bg-blue-100 text-blue-700";
    const change = Number(l.qtyChange || 0);
    return `<tr class="hover:bg-slate-50"><td class="px-4 py-2.5 text-xs text-slate-500">${fmtTime(l.createdAt)}</td><td class="px-4 py-2.5"><span class="px-2 py-0.5 rounded-full text-xs font-medium ${cls}">${label}</span></td><td class="px-4 py-2.5 font-medium">${escapeHtml(l.serviceName || "-")}</td><td class="px-4 py-2.5 text-xs text-slate-600">${escapeHtml(l.supplierName || "-")}</td><td class="px-4 py-2.5 text-right font-bold tabular-nums ${change >= 0 ? "text-emerald-700" : "text-rose-600"}">${change > 0 ? "+" : ""}${change}</td><td class="px-4 py-2.5 text-right font-semibold tabular-nums">${Number(l.afterStock ?? 0)}</td><td class="px-4 py-2.5 text-xs text-slate-600">${escapeHtml(l.note || "-")}</td><td class="px-4 py-2.5 text-right space-x-2 whitespace-nowrap"><button onclick="openInventoryLogEditModal('${escapeHtml(id)}')" class="text-blue-600 hover:underline text-xs font-medium">Sửa</button><button onclick="deleteInventoryLog('${escapeHtml(id)}')" class="text-rose-500 hover:underline text-xs font-medium">Xóa</button></td></tr>`;
  }).join("") : `<tr><td colspan="8" class="px-4 py-8 text-center text-slate-400">Chưa có lịch sử xuất nhập kho</td></tr>`;
  renderSuppliers();
  renderSupplierPayments();
};

window.renderSuppliers = () => {
  const tbody = document.getElementById("suppliers-table-body");
  if (!tbody) return;
  const q = (document.getElementById("supplier-search")?.value || "").toLowerCase();
  const onlyDebt = document.getElementById("supplier-filter-debt")?.checked || false;
  const entries = Object.entries(state.suppliers || {}).filter(([, s]) => (!onlyDebt || Number(s.debt || 0) > 0) && (!q || String(s.name || "").toLowerCase().includes(q) || String(s.phone || "").toLowerCase().includes(q))).sort((a, b) => Number(b[1].debt || 0) - Number(a[1].debt || 0));
  tbody.innerHTML = entries.length ? entries.map(([id, s]) => {
    const debt = Number(s.debt || 0);
    return `<tr class="hover:bg-slate-50"><td class="px-4 py-2.5 font-semibold text-slate-800">${escapeHtml(s.name)}</td><td class="px-4 py-2.5 text-slate-600">${escapeHtml(s.phone || "-")}</td><td class="px-4 py-2.5 text-xs text-slate-500">${escapeHtml(s.address || "")}</td><td class="px-4 py-2.5 text-right font-bold tabular-nums ${debt > 0 ? "text-amber-600" : "text-emerald-700"}">${fmtMoney(debt)}</td><td class="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">${debt > 0 ? `<button onclick="openPaySupplierModal('${escapeHtml(id)}')" class="px-2.5 py-1 bg-[#0876C9] text-white rounded-lg text-xs font-semibold">Trả nợ</button>` : ""}<button onclick="openSupplierModal('${escapeHtml(id)}')" class="text-blue-600 hover:underline text-xs font-medium">Sửa</button><button onclick="deleteSupplier('${escapeHtml(id)}')" class="text-rose-500 hover:underline text-xs font-medium">Xóa</button></td></tr>`;
  }).join("") : `<tr><td colspan="5" class="px-4 py-8 text-center text-slate-400">Chưa có nhà cung cấp nào</td></tr>`;
};

window.renderSupplierPayments = () => {
  const tbody = document.getElementById("supplier-payments-body");
  if (!tbody) return;
  const list = Object.values(state.supplierPayments || {}).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  tbody.innerHTML = list.length ? list.map((p) => `<tr class="hover:bg-slate-50"><td class="px-4 py-2.5 text-xs text-slate-500">${fmtTime(p.createdAt)}</td><td class="px-4 py-2.5 font-medium text-slate-800">${escapeHtml(p.supplierName || "-")}</td><td class="px-4 py-2.5 text-xs">${escapeHtml(p.method || "Tiền mặt")}</td><td class="px-4 py-2.5 text-right font-bold text-rose-600 tabular-nums">-${fmtMoney(p.amount)}</td><td class="px-4 py-2.5 text-right font-semibold tabular-nums">${fmtMoney(p.afterDebt)}</td><td class="px-4 py-2.5 text-xs text-slate-600">${escapeHtml(p.note || "-")}</td><td class="px-4 py-2.5 text-xs text-slate-500">${escapeHtml(p.createdByName || "-")}</td></tr>`).join("") : `<tr><td colspan="7" class="px-4 py-8 text-center text-slate-400">Chưa có lịch sử trả nợ nào</td></tr>`;
};

window.openSupplierModal = (supId = null) => {
  const ex = supId ? state.suppliers[supId] : null;
  openModal(ex ? `Sửa NCC: ${ex.name}` : "Thêm Nhà cung cấp mới", `<form onsubmit="submitSupplier(event, ${ex ? `'${escapeHtml(supId)}'` : "null"})" class="space-y-3 text-sm"><div><label class="block text-slate-600 mb-1">Tên nhà cung cấp *</label><input name="name" required value="${ex ? escapeHtml(ex.name) : ""}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div><div class="grid grid-cols-2 gap-3"><div><label class="block text-slate-600 mb-1">SĐT</label><input name="phone" value="${ex ? escapeHtml(ex.phone || "") : ""}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div><div><label class="block text-slate-600 mb-1">Công nợ (đ)</label><input name="debt" type="number" min="0" value="${ex ? Number(ex.debt || 0) : 0}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div></div><div><label class="block text-slate-600 mb-1">Địa chỉ</label><input name="address" value="${ex ? escapeHtml(ex.address || "") : ""}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div><div><label class="block text-slate-600 mb-1">Ghi chú</label><textarea name="note" rows="2" class="w-full px-3 py-2 border border-slate-200 rounded-xl">${ex ? escapeHtml(ex.note || "") : ""}</textarea></div><div class="pt-3 flex justify-end gap-2"><button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 rounded-xl">Hủy</button><button type="submit" class="px-5 py-2 bg-[#0876C9] text-white rounded-xl font-semibold">Lưu</button></div></form>`);
};

window.submitSupplier = async (e, supId = null) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const data = { name: String(fd.get("name") || "").trim(), phone: String(fd.get("phone") || "").trim(), address: String(fd.get("address") || "").trim(), note: String(fd.get("note") || "").trim(), debt: Number(fd.get("debt") || 0) };
  if (supId) await update(ref(db, `pms/suppliers/${supId}`), data);
  else await push(ref(db, "pms/suppliers"), { ...data, createdAt: Date.now() });
  closeModal();
  showToast("Đã lưu nhà cung cấp");
};

window.deleteSupplier = async (id) => {
  if (!confirm("Xóa nhà cung cấp này?")) return;
  await remove(ref(db, `pms/suppliers/${id}`));
  showToast("Đã xóa nhà cung cấp");
};

window.openPaySupplierModal = (supId) => {
  const s = state.suppliers[supId];
  if (!s) return;
  const debt = Number(s.debt || 0);
  openModal(`Trả nợ NCC: ${s.name}`, `<form onsubmit="submitPaySupplier(event, '${escapeHtml(supId)}')" class="space-y-3 text-sm"><div class="bg-amber-50 border border-amber-200 rounded-xl p-3 flex justify-between"><span>Công nợ:</span><b>${fmtMoney(debt)}</b></div><div class="grid grid-cols-2 gap-3"><div><label class="block text-slate-600 mb-1">Số tiền trả (đ) *</label><input name="amount" type="number" min="1000" max="${debt}" required value="${debt}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div><div><label class="block text-slate-600 mb-1">Hình thức</label><select name="method" class="w-full px-3 py-2 border border-slate-200 rounded-xl"><option value="Chuyển khoản">Chuyển khoản</option><option value="Tiền mặt">Tiền mặt</option></select></div></div><div><label class="block text-slate-600 mb-1">Ghi chú</label><input name="note" class="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div><label class="flex items-center gap-2 text-xs text-slate-600"><input name="createCashflow" type="checkbox" checked class="rounded" />Tự động tạo Phiếu Chi</label><div class="pt-3 flex justify-end gap-2"><button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 rounded-xl">Hủy</button><button type="submit" class="px-5 py-2 bg-[#0876C9] text-white rounded-xl font-semibold">Xác nhận</button></div></form>`);
};

window.submitPaySupplier = async (e, supId) => {
  e.preventDefault();
  const s = state.suppliers[supId];
  if (!s) return;
  const fd = new FormData(e.target);
  const amount = Number(fd.get("amount") || 0);
  const method = String(fd.get("method") || "Chuyển khoản");
  const note = String(fd.get("note") || "").trim();
  const afterDebt = Math.max(0, Number(s.debt || 0) - amount);
  const now = Date.now();
  const actor = getActorMeta();
  await update(ref(db, `pms/suppliers/${supId}`), { debt: afterDebt });
  await push(ref(db, "pms/supplierPayments"), { supplierId: supId, supplierName: s.name, amount, afterDebt, method, note: note || "Trả nợ nhà cung cấp", createdAt: now, ...actor });
  if (fd.get("createCashflow") === "on") {
    await push(ref(db, "pms/cashflow"), { code: "PC" + String(now).slice(-6), type: "out", category: "Trả nợ nhà cung cấp", amount, method, person: s.name, note: `Trả nợ NCC ${s.name}${note ? " - " + note : ""}`, createdAt: now, ...actor });
  }
  closeModal();
  showToast(`Đã trả ${fmtMoney(amount)} cho ${s.name}`);
};

window.exportSuppliersCSV = () => {
  const list = Object.values(state.suppliers || {});
  if (!list.length) return showToast("Không có dữ liệu NCC để xuất", "warning");
  const rows = [["TenNCC", "SDT", "DiaChi", "CongNo", "GhiChu"]];
  list.forEach((s) => rows.push([s.name, s.phone || "", s.address || "", Number(s.debt || 0), s.note || ""]));
  const csv = "\uFEFF" + rows.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `cong-no-ncc-${toISODate(new Date())}.csv`;
  a.click();
};

window.openInventoryModal = (mode = "in", presetId = "") => {
  const entries = Object.entries(state.services);
  if (!entries.length) return showToast("Chưa có mặt hàng nào trong Dịch vụ & Minibar", "warning");
  if (mode !== "in") {
    const opts = entries.map(([id, s]) => `<option value="${escapeHtml(id)}" ${id === presetId ? "selected" : ""}>${escapeHtml(s.name)} (Tồn: ${Number(s.stock ?? 0)})</option>`).join("");
    openModal(mode === "out" ? "Xuất hủy / Xuất nội bộ" : "Kiểm kê điều chỉnh tồn", `<form onsubmit="submitInventory(event, '${mode}')" class="space-y-3 text-sm"><div><label class="block text-slate-600 mb-1">Mặt hàng *</label><select name="serviceId" required class="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white">${opts}</select></div><div class="grid grid-cols-2 gap-3"><div><label class="block text-slate-600 mb-1">Số lượng *</label><input name="qty" type="number" min="0" required value="0" class="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div><div><label class="block text-slate-600 mb-1">Ngưỡng cảnh báo</label><input name="minStock" type="number" min="0" class="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div></div><div><label class="block text-slate-600 mb-1">Ghi chú</label><input name="note" class="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div><div class="pt-3 flex justify-end gap-2"><button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 rounded-xl">Hủy</button><button type="submit" class="px-5 py-2 bg-[#0876C9] text-white rounded-xl font-semibold">Xác nhận</button></div></form>`);
    return;
  }
  const supOpts = Object.entries(state.suppliers || {}).map(([id, s]) => `<option value="${escapeHtml(id)}">${escapeHtml(s.name)}</option>`).join("");
  openModal("Nhập kho nhiều mặt hàng", `<form onsubmit="submitInventory(event, 'in')" class="space-y-3 text-sm"><div class="grid grid-cols-1 sm:grid-cols-2 gap-3"><div><label class="block text-slate-600 mb-1">NCC <span id="inv-sup-req" class="text-slate-400">(tùy chọn)</span></label><select id="inv-supplier-select" name="supplierId" class="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white"><option value="">-- Không chọn --</option>${supOpts}</select></div><div><label class="block text-slate-600 mb-1">Thanh toán *</label><select id="inv-pay-method" name="payMethod" onchange="toggleInventoryPaymentUI('inv')" class="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white"><option value="Tiền mặt">Tiền mặt</option><option value="Chuyển khoản">Chuyển khoản</option><option value="Công nợ">Công nợ</option></select></div></div><div class="border border-slate-200 rounded-xl overflow-hidden"><div class="bg-slate-50 px-3 py-2 flex justify-between border-b border-slate-200"><span class="text-xs font-bold text-slate-700 uppercase">Sản phẩm nhập</span><button type="button" onclick="addInventoryBatchRow()" class="px-2.5 py-1 bg-emerald-600 text-white rounded-lg text-xs font-semibold">+ Thêm dòng</button></div><div class="max-h-64 overflow-y-auto"><table class="w-full text-xs text-left"><thead class="bg-white text-slate-500 border-b border-slate-100"><tr><th class="px-2.5 py-2">Mặt hàng *</th><th class="px-2.5 py-2 w-20 text-right">SL *</th><th class="px-2.5 py-2 w-28 text-right">Đơn giá *</th><th class="px-2.5 py-2 w-28 text-right">Thành tiền</th><th class="px-2.5 py-2 w-10"></th></tr></thead><tbody id="inv-batch-rows"></tbody></table></div><div class="bg-slate-50 px-3 py-2.5 border-t border-slate-200 flex justify-between"><span class="text-xs text-slate-600">Tổng tiền:</span><span id="inv-batch-total" class="text-base font-bold text-emerald-700 tabular-nums">0 đ</span></div></div><p id="inv-pay-hint" class="text-[11px] text-slate-500"></p><label id="inv-auto-cashflow-wrap" class="flex items-center gap-2 text-xs text-slate-600"><input name="createCashflow" type="checkbox" checked class="rounded" />Tự động tạo Phiếu Chi</label><div><label class="block text-slate-600 mb-1">Ghi chú</label><input name="note" class="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div><div class="pt-3 flex justify-end gap-2"><button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 rounded-xl">Hủy</button><button type="submit" class="px-5 py-2 bg-[#0876C9] text-white rounded-xl font-semibold">Xác nhận nhập kho</button></div></form>`);
  window.addInventoryBatchRow(presetId, 10);
  toggleInventoryPaymentUI("inv");
};

window.submitInventory = async (e, mode) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const note = String(fd.get("note") || "").trim();
  const now = Date.now();
  const actor = getActorMeta();
  if (mode !== "in") {
    const serviceId = fd.get("serviceId");
    const srv = state.services[serviceId];
    if (!srv) return showToast("Không tìm thấy mặt hàng", "error");
    const qty = Number(fd.get("qty") || 0);
    const oldStock = Number(srv.stock ?? 0);
    const newStock = mode === "out" ? Math.max(0, oldStock - qty) : qty;
    const patch = { stock: newStock };
    if (String(fd.get("minStock") || "").trim() !== "") patch.minStock = Number(fd.get("minStock"));
    await update(ref(db, `pms/services/${serviceId}`), patch);
    await push(ref(db, "pms/inventoryLogs"), { type: mode, serviceId, serviceName: srv.name, qtyChange: newStock - oldStock, afterStock: newStock, note: note || (mode === "out" ? "Xuất hủy" : "Kiểm kê kho"), createdAt: now, ...actor });
    closeModal();
    return showToast(`Đã cập nhật tồn kho ${srv.name}: ${newStock}`);
  }
  const rowEls = Array.from(document.querySelectorAll("#inv-batch-rows tr[data-row-id]"));
  const items = [];
  for (const tr of rowEls) {
    const serviceId = tr.querySelector(".inv-row-service")?.value || "";
    const srv = state.services[serviceId];
    const qty = Math.max(0, Number(tr.querySelector(".inv-row-qty")?.value || 0));
    const unitPrice = Math.max(0, Number(tr.querySelector(".inv-row-price")?.value || 0));
    if (srv && qty > 0) items.push({ serviceId, srv, qty, unitPrice, lineTotal: Math.round(qty * unitPrice) });
  }
  if (!items.length) return showToast("Vui lòng chọn ít nhất 1 mặt hàng", "warning");
  const payMethod = String(fd.get("payMethod") || "Tiền mặt");
  const isDebt = payMethod === "Công nợ";
  const supplierId = String(fd.get("supplierId") || "");
  const supplier = supplierId ? state.suppliers?.[supplierId] : null;
  if (isDebt && !supplier) return showToast("Vui lòng chọn NCC khi nhập Công nợ", "error");
  const totalBatchCost = items.reduce((s, x) => s + x.lineTotal, 0);
  const updatesMap = {};
  const runningStock = new Map();
  for (const x of items) {
    const prev = runningStock.get(x.serviceId) ?? Number(x.srv.stock ?? 0);
    const next = prev + x.qty;
    runningStock.set(x.serviceId, next);
    updatesMap[`pms/services/${x.serviceId}/stock`] = next;
    if (x.lineTotal > 0) updatesMap[`pms/services/${x.serviceId}/costPrice`] = Math.round(x.lineTotal / x.qty);
  }
  if (supplier && isDebt) updatesMap[`pms/suppliers/${supplierId}/debt`] = Number(supplier.debt || 0) + totalBatchCost;
  let cashflowId = "";
  if (!isDebt && totalBatchCost > 0 && fd.get("createCashflow") === "on") {
    const cfRef = await push(ref(db, "pms/cashflow"), { code: "PC" + String(now).slice(-6), type: "out", category: "Nhập hàng Minibar", amount: totalBatchCost, method: payMethod, person: supplier ? supplier.name : "", note: `Nhập kho ${items.length} món${note ? " - " + note : ""}`, createdAt: now, ...actor });
    cashflowId = cfRef.key || "";
  }
  for (const x of items) {
    const logRef = push(ref(db, "pms/inventoryLogs"));
    updatesMap[`pms/inventoryLogs/${logRef.key}`] = { type: "in", serviceId: x.serviceId, serviceName: x.srv.name, supplierId: supplier ? supplierId : "", supplierName: supplier ? supplier.name : "", qtyChange: x.qty, unitPrice: x.unitPrice, afterStock: runningStock.get(x.serviceId), totalCost: x.lineTotal, paidAmount: isDebt ? 0 : x.lineTotal, payMethod, cashflowId, debtAdded: isDebt ? x.lineTotal : 0, note: note || `Nhập kho (${fmtMoney(x.unitPrice)}/đv)`, createdAt: now, ...actor };
  }
  await update(ref(db), updatesMap);
  closeModal();
  showToast(`Đã nhập ${items.length} dòng • Tổng: ${fmtMoney(totalBatchCost)}`);
};

window.openInventoryLogEditModal = (logId) => {
  const log = state.inventoryLogs?.[logId];
  if (!log) return;
  openModal(`Sửa ghi chú phiếu kho`, `<form onsubmit="submitInventoryLogEdit(event, '${escapeHtml(logId)}')" class="space-y-3 text-sm"><div><label class="block text-slate-600 mb-1">Biến động SL</label><input name="qtyChange" type="number" value="${Number(log.qtyChange || 0)}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div><div><label class="block text-slate-600 mb-1">Ghi chú</label><input name="note" value="${escapeHtml(log.note || "")}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div><div class="pt-3 flex justify-end gap-2"><button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 rounded-xl">Hủy</button><button type="submit" class="px-5 py-2 bg-[#0876C9] text-white rounded-xl font-semibold">Lưu</button></div></form>`);
};

window.submitInventoryLogEdit = async (e, logId) => {
  e.preventDefault();
  const log = state.inventoryLogs?.[logId];
  if (!log) return;
  const fd = new FormData(e.target);
  const nextQty = Number(fd.get("qtyChange") || 0);
  const delta = nextQty - Number(log.qtyChange || 0);
  const updates = { [`pms/inventoryLogs/${logId}/qtyChange`]: nextQty, [`pms/inventoryLogs/${logId}/note`]: String(fd.get("note") || "").trim() };
  if (log.serviceId && state.services?.[log.serviceId] && delta !== 0) {
    updates[`pms/services/${log.serviceId}/stock`] = Math.max(0, Number(state.services[log.serviceId].stock ?? 0) + delta);
  }
  await update(ref(db), updates);
  closeModal();
  showToast("Đã cập nhật phiếu kho");
};

window.deleteInventoryLog = async (logId) => {
  const log = state.inventoryLogs?.[logId];
  if (!log || !confirm("Xóa phiếu kho này?")) return;
  const updates = { [`pms/inventoryLogs/${logId}`]: null };
  if (log.serviceId && state.services?.[log.serviceId]) updates[`pms/services/${log.serviceId}/stock`] = Math.max(0, Number(state.services[log.serviceId].stock ?? 0) - Number(log.qtyChange || 0));
  await update(ref(db), updates);
  showToast("Đã xóa phiếu kho");
};

// 9. SETTINGS, ROOMS & SEED
function fillSettingsForm() {
  const n = document.getElementById("set-hotel-name");
  if (!n) return;
  n.value = state.settings.hotelName || "";
  document.getElementById("set-hotel-address").value = state.settings.address || "";
  document.getElementById("set-hotel-phone").value = state.settings.phone || "";
  const ci = document.getElementById("set-check-in-time");
  const co = document.getElementById("set-check-out-time");
  if (ci && state.settings.checkInTime) ci.value = state.settings.checkInTime;
  if (co && state.settings.checkOutTime) co.value = state.settings.checkOutTime;
}

window.saveHotelSettings = async () => {
  await set(ref(db, "pms/settings"), {
    ...state.settings,
    hotelName: document.getElementById("set-hotel-name").value.trim(),
    address: document.getElementById("set-hotel-address").value.trim(),
    phone: document.getElementById("set-hotel-phone").value.trim(),
    checkInTime: document.getElementById("set-check-in-time")?.value || "14:00",
    checkOutTime: document.getElementById("set-check-out-time")?.value || "12:00"
  });
  showToast("Đã lưu thông tin khách sạn");
};

function renderSettingsRooms() {
  const tbody = document.getElementById("settings-rooms-body");
  if (!tbody) return;
  const entries = Object.entries(state.rooms).sort((a, b) => String(a[1].number).localeCompare(String(b[1].number)));
  tbody.innerHTML = entries.map(([id, r]) => {
    const photoCount = getRoomPhotos(r).length;
    return `
      <tr class="hover:bg-slate-50">
        <td class="px-4 py-2.5 font-bold tabular-nums">P.${escapeHtml(r.number)}</td>
        <td class="px-4 py-2.5">Tầng ${escapeHtml(r.floor)}</td>
        <td class="px-4 py-2.5">${escapeHtml(r.type)}</td>
        <td class="px-4 py-2.5 text-right tabular-nums">${fmtMoney(r.priceHour)}</td>
        <td class="px-4 py-2.5 text-right tabular-nums">${fmtMoney(r.priceOvernight)}</td>
        <td class="px-4 py-2.5 text-right font-semibold tabular-nums">${fmtMoney(r.priceDay)}</td>
        <td class="px-4 py-2.5 text-right space-x-3 whitespace-nowrap">
          <button onclick="openAiRoomPhotosModal('${escapeHtml(id)}')" class="text-emerald-700 hover:underline text-xs font-medium">Ảnh (${photoCount})</button>
          <button onclick="openRoomEditModal('${escapeHtml(id)}')" class="text-blue-600 hover:underline text-xs font-medium">Sửa</button>
          <button onclick="deleteRoom('${escapeHtml(id)}')" class="text-rose-500 hover:underline text-xs font-medium">Xóa</button>
        </td>
      </tr>
    `;
  }).join("");
}

window.openRoomEditModal = (roomId = null) => {
  const existing = roomId ? state.rooms[roomId] : null;
  const isEdit = Boolean(existing);
  const photos = getRoomPhotos(existing);
  const photosStr = photos.join("\n");
  const previewHtml = photos.length
    ? `<div class="grid grid-cols-3 gap-1.5 mt-2">${photos.slice(0, 6).map((u) => `<img src="${escapeHtml(u)}" class="w-full h-14 object-cover rounded-lg border border-slate-200" />`).join("")}</div>`
    : "";

  openModal(isEdit ? `Sửa phòng P.${existing.number}` : "Thêm phòng mới", `
    <form onsubmit="submitSaveRoom(event, ${isEdit ? `'${escapeHtml(roomId)}'` : "null"})" class="space-y-3 text-sm">
      <div class="grid grid-cols-2 gap-3">
        <div><label class="block text-slate-600 mb-1">Số phòng *</label><input name="number" required value="${existing ? escapeHtml(existing.number) : ""}" ${isEdit ? "readonly" : ""} class="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div>
        <div><label class="block text-slate-600 mb-1">Tầng</label><input name="floor" type="number" value="${existing ? existing.floor : 1}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div>
      </div>
      <div><label class="block text-slate-600 mb-1">Hạng phòng</label><input name="type" value="${existing ? escapeHtml(existing.type) : "Standard Single"}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div>
      <div class="grid grid-cols-3 gap-2">
        <div><label class="block text-slate-600 mb-1 text-xs">Giá giờ</label><input name="priceHour" type="number" value="${existing ? existing.priceHour : 120000}" class="w-full px-2.5 py-2 border border-slate-200 rounded-xl" /></div>
        <div><label class="block text-slate-600 mb-1 text-xs">Giá đêm</label><input name="priceOvernight" type="number" value="${existing ? existing.priceOvernight : 350000}" class="w-full px-2.5 py-2 border border-slate-200 rounded-xl" /></div>
        <div><label class="block text-slate-600 mb-1 text-xs">Giá ngày</label><input name="priceDay" type="number" value="${existing ? existing.priceDay : 450000}" class="w-full px-2.5 py-2 border border-slate-200 rounded-xl" /></div>
      </div>
      <div>
        <label class="block text-slate-600 mb-1 text-xs">Danh sách link ảnh phòng (mỗi dòng 1 link để AI gửi nhiều ảnh)</label>
        <textarea name="photos" rows="4" placeholder="https://.../anh-1.jpg&#10;https://.../anh-2.jpg" class="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono">${escapeHtml(photosStr)}</textarea>
        ${previewHtml}
      </div>
      <div class="pt-3 flex justify-end gap-2"><button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 rounded-xl">Hủy</button><button type="submit" class="px-5 py-2 bg-[#0876C9] text-white rounded-xl font-semibold">Lưu</button></div>
    </form>
  `);
};

window.submitSaveRoom = async (e, roomId) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const num = fd.get("number").trim();
  const photos = String(fd.get("photos") || "").split(/\r?\n/).map((u) => u.trim()).filter(Boolean);
  const data = {
    number: num,
    floor: Number(fd.get("floor") || 1),
    type: fd.get("type").trim(),
    priceHour: Number(fd.get("priceHour") || 120000),
    priceOvernight: Number(fd.get("priceOvernight") || 350000),
    priceDay: Number(fd.get("priceDay") || 450000),
    photos,
    photoUrl: photos[0] || ""
  };
  if (roomId) await update(ref(db, `pms/rooms/${roomId}`), data);
  else await set(ref(db, `pms/rooms/P${num}`), { ...data, status: "available" });
  closeModal();
  showToast("Đã lưu phòng");
};

function parseRoomNumbersInput(raw) {
  const result = new Set();
  for (const part of String(raw || "").split(",").map((s) => s.trim()).filter(Boolean)) {
    const m = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (m) {
      const start = parseInt(m[1], 10), end = parseInt(m[2], 10), padLen = m[1].length;
      for (let n = start; n <= end; n++) result.add(String(n).padStart(padLen, "0"));
    } else result.add(part);
  }
  return Array.from(result);
}

window.openBulkRoomModal = () => {
  openModal("Tạo nhanh nhiều phòng", `<form onsubmit="submitBulkRooms(event)" class="space-y-3 text-sm"><div><label class="block text-slate-600 mb-1">Dải số phòng *</label><input name="roomsRange" required placeholder="101-108" class="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div><div class="grid grid-cols-2 gap-3"><div><label class="block text-slate-600 mb-1">Tầng</label><input name="floor" type="number" value="0" class="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div><div><label class="block text-slate-600 mb-1">Hạng phòng</label><input name="type" value="Standard Double" class="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div></div><div class="grid grid-cols-3 gap-2"><div><label class="block text-slate-600 mb-1 text-xs">Giá giờ</label><input name="priceHour" type="number" value="120000" class="w-full px-2.5 py-2 border border-slate-200 rounded-xl" /></div><div><label class="block text-slate-600 mb-1 text-xs">Giá đêm</label><input name="priceOvernight" type="number" value="350000" class="w-full px-2.5 py-2 border border-slate-200 rounded-xl" /></div><div><label class="block text-slate-600 mb-1 text-xs">Giá ngày</label><input name="priceDay" type="number" value="450000" class="w-full px-2.5 py-2 border border-slate-200 rounded-xl" /></div></div><div class="pt-3 flex justify-end gap-2"><button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 rounded-xl">Hủy</button><button type="submit" class="px-5 py-2 bg-blue-600 text-white rounded-xl font-semibold">Tạo</button></div></form>`);
};

window.submitBulkRooms = async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const numbers = parseRoomNumbersInput(fd.get("roomsRange"));
  const fixedFloor = Number(fd.get("floor") || 0);
  const updates = {};
  for (const num of numbers) {
    const key = `P${num}`;
    if (state.rooms[key]) continue;
    updates[`pms/rooms/${key}`] = { number: num, floor: fixedFloor > 0 ? fixedFloor : (parseInt(num[0], 10) || 1), type: fd.get("type").trim(), priceHour: Number(fd.get("priceHour") || 120000), priceOvernight: Number(fd.get("priceOvernight") || 350000), priceDay: Number(fd.get("priceDay") || 450000), photos: [], photoUrl: "", status: "available" };
  }
  await update(ref(db), updates);
  closeModal();
  showToast("Đã tạo phòng hàng loạt");
};

window.deleteRoom = async (id) => {
  if (!confirm("Xóa phòng này?")) return;
  await remove(ref(db, `pms/rooms/${id}`));
  showToast("Đã xóa phòng");
};

// Nút dữ liệu mẫu chỉ hiện khi máy chủ xác nhận chưa có phòng và dịch vụ
const seedExisting = {};
["rooms", "services"].forEach((name) => {
  onValue(ref(db, `pms/${name}`), (snap) => {
    seedExisting[name] = snap.exists();
    const empty = seedExisting.rooms === false && seedExisting.services === false;
    document.querySelectorAll('button[onclick="seedSampleData()"]').forEach((b) => b.classList.toggle("hidden", !empty));
  }, (err) => console.error(err));
});

window.seedSampleData = async () => {
  // Kiểm tra lại ngay trước khi ghi để không đè lên dữ liệu thật
  try {
    const found = await Promise.all(["pms/rooms", "pms/services"].map((path) => get(ref(db, path))));
    if (found.some((snap) => snap.exists())) return showToast("Đã có dữ liệu, không thể khởi tạo dữ liệu mẫu", "warning");
  } catch (err) {
    return showToast("Không kiểm tra được dữ liệu: " + err.message, "error");
  }
  if (!confirm("Khởi tạo 12 phòng mẫu và 8 dịch vụ minibar lên Firebase?")) return;
  const sampleRooms = {
    P101: { number: "101", floor: 1, type: "Standard Single", priceHour: 120000, priceOvernight: 350000, priceDay: 450000, photos: [], photoUrl: "", status: "available" },
    P102: { number: "102", floor: 1, type: "Standard Single", priceHour: 120000, priceOvernight: 350000, priceDay: 450000, photos: [], photoUrl: "", status: "available" },
    P103: { number: "103", floor: 1, type: "Standard Double", priceHour: 150000, priceOvernight: 420000, priceDay: 550000, photos: [], photoUrl: "", status: "available" },
    P104: { number: "104", floor: 1, type: "Standard Double", priceHour: 150000, priceOvernight: 420000, priceDay: 550000, photos: [], photoUrl: "", status: "dirty" },
    P201: { number: "201", floor: 2, type: "Superior Double", priceHour: 160000, priceOvernight: 480000, priceDay: 620000, photos: [], photoUrl: "", status: "available" },
    P202: { number: "202", floor: 2, type: "Superior Double", priceHour: 160000, priceOvernight: 480000, priceDay: 620000, photos: [], photoUrl: "", status: "available" },
    P203: { number: "203", floor: 2, type: "Superior Twin", priceHour: 170000, priceOvernight: 500000, priceDay: 650000, photos: [], photoUrl: "", status: "available" },
    P204: { number: "204", floor: 2, type: "Superior Twin", priceHour: 170000, priceOvernight: 500000, priceDay: 650000, photos: [], photoUrl: "", status: "available" },
    P301: { number: "301", floor: 3, type: "Family Room", priceHour: 220000, priceOvernight: 650000, priceDay: 850000, photos: [], photoUrl: "", status: "available" },
    P302: { number: "302", floor: 3, type: "Family Room", priceHour: 220000, priceOvernight: 650000, priceDay: 850000, photos: [], photoUrl: "", status: "available" },
    P303: { number: "303", floor: 3, type: "VIP Balcony", priceHour: 250000, priceOvernight: 750000, priceDay: 950000, photos: [], photoUrl: "", status: "available" },
    P304: { number: "304", floor: 3, type: "VIP Balcony", priceHour: 250000, priceOvernight: 750000, priceDay: 950000, photos: [], photoUrl: "", status: "maintenance" }
  };
  const sampleServices = {
    S1: { name: "Nước suối Aquafina", category: "Minibar", unit: "Chai", price: 15000, stock: 50, minStock: 10 },
    S2: { name: "Coca-Cola / Pepsi", category: "Minibar", unit: "Lon", price: 25000, stock: 36, minStock: 8 },
    S3: { name: "Bia Tiger / Heineken", category: "Minibar", unit: "Lon", price: 35000, stock: 24, minStock: 6 },
    S4: { name: "Mì ly Hảo Hảo", category: "Minibar", unit: "Ly", price: 25000, stock: 30, minStock: 8 },
    S5: { name: "Cà phê sữa đá", category: "Minibar", unit: "Ly", price: 30000, stock: 20, minStock: 5 },
    S6: { name: "Giặt ủi nhanh", category: "Giặt ủi", unit: "Kg", price: 45000, stock: 0, minStock: 0 },
    S7: { name: "Thuê xe máy tay ga", category: "Đưa đón", unit: "Ngày", price: 150000, stock: 5, minStock: 1 },
    S8: { name: "Đưa đón sân bay Liên Khương", category: "Đưa đón", unit: "Chuyến", price: 300000, stock: 0, minStock: 0 }
  };
  await set(ref(db, "pms/rooms"), sampleRooms);
  await set(ref(db, "pms/services"), sampleServices);
  showToast("Đã khởi tạo dữ liệu mẫu thành công lên Firebase!");
};

// 10. NHÂN VIÊN & PHÂN QUYỀN
async function ensureDefaultAdmin() {
  if (!TENANT && !Object.keys(state.staff).length) {
    try {
      await set(ref(db, "pms/staff/admin"), { name: "Quản trị viên", username: "admin", phone: state.settings.phone || "", role: "admin", active: true, permissions: ROLE_META.admin.tabs, createdAt: Date.now() });
    } catch {}
  }
}

function syncCurrentUserFromStaff() {
  const cur = state.currentUser;
  if (!cur?.id) return;
  const fresh = state.staff[cur.id] || Object.values(state.staff).find((s) => s.uid === cur.uid);
  if (!fresh) return;
  if (fresh.active === false) { window.logoutUser(); showToast("Tài khoản đã bị khóa", "error"); return; }
  const { password: _omit, ...safeFresh } = fresh;
  state.currentUser = { ...cur, ...safeFresh };
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(state.currentUser));
}

function applyMenuVisibility() {
  const nav = document.getElementById("main-nav");
  if (!nav) return;
  document.querySelectorAll(".nav-btn").forEach((btn) => btn.classList.toggle("hidden", !canAccessTab(btn.dataset.tab)));
  Object.entries(MENU_GROUPS).forEach(([groupKey, tabs]) => {
    const header = nav.querySelector(`p[data-group="${groupKey}"]`);
    if (header) header.classList.toggle("hidden", !tabs.some((t) => canAccessTab(t)));
  });
  const quickCashOutBtn = document.querySelector('header button[onclick*="openCashflowModal"]');
  if (quickCashOutBtn) quickCashOutBtn.classList.toggle("hidden", !canAccessTab("cashflow"));
}

function applyPermissions() {
  const overlay = document.getElementById("login-overlay");
  const label = document.getElementById("current-user-label");
  if (!state.currentUser) {
    overlay?.classList.remove("hidden");
    syncAiOpsFloatVisibility();
    return;
  }
  overlay?.classList.add("hidden");
  if (label) label.textContent = `${state.currentUser.name} (${ROLE_META[state.currentUser.role]?.label || state.currentUser.role})`;
  applyMenuVisibility();
  if (!canAccessTab(state.activeTab)) window.switchTab(getUserAllowedTabs(state.currentUser)[0] || "rooms");
  syncAiOpsFloatVisibility();
}

window.switchTenant = (value) => {
  const code = cleanTenant(value);
  if (code === TENANT) return false;
  localStorage.setItem("pms_tenant", code);
  const url = new URL(location.href);
  url.searchParams.set("kh", code);
  location.replace(url);
  return true;
};

window.createTenant = async (e) => {
  e.preventDefault();
  if (TENANT || state.currentUser?.role !== "admin") return showToast("Chỉ quản trị hệ thống được tạo khách hàng", "error");
  const fd = new FormData(e.target);
  const code = cleanTenant(fd.get("code"));
  const hotelName = String(fd.get("hotelName")).trim();
  const password = String(fd.get("password")).trim();
  if (code.length < 2 || !hotelName || password.length < 8) return showToast("Mã KH từ 2 ký tự, mật khẩu từ 8 ký tự", "warning");
  try {
    if ((await get(dbRef(db, `tenants/${code}/pms/staff`))).exists()) return showToast(`Mã ${code} đã tồn tại`, "warning");
    await update(dbRef(db, `tenants/${code}/pms`), {
      "settings/hotelName": hotelName,
      "staff/admin": { name: "Quản trị viên", username: "admin", password, role: "admin", active: true, permissions: ROLE_META.admin.tabs, createdAt: Date.now() }
    });
    e.target.reset();
    showToast(`Đã tạo ${code}. Đăng nhập bằng tài khoản admin`);
  } catch (err) {
    showToast(err.message || "Không tạo được", "error");
  }
};

window.submitLogin = async (e) => {
  e.preventDefault();
  if (window.switchTenant(e.target.elements.tenant?.value)) return;
  const now = Date.now();
  if (now < loginGuard.lockUntil) return showToast(`Thử lại sau ${Math.ceil((loginGuard.lockUntil - now) / 1000)}s`, "error");
  const fd = new FormData(e.target);
  const rawUser = String(fd.get("username") || "").trim().toLowerCase();
  const password = String(fd.get("password") || "").trim();
  try {
    const email = rawUser.includes("@") ? rawUser : `${rawUser}@${TENANT ? `${TENANT.toLowerCase()}.` : ""}dalatstar.local`;
    const cred = await signInWithEmailAndPassword(auth, email, password);
    const fbUid = cred.user.uid;
    const profileEntry = Object.entries(state.staff).find(([key, s]) => key === fbUid || s.uid === fbUid || String(s.username || "").toLowerCase() === rawUser);
    // Tài khoản không thuộc Mã KH này thì không được vào
    if (TENANT && !profileEntry) { await signOut(auth); throw new Error("wrong tenant"); }
    const profile = profileEntry ? { id: profileEntry[0], ...profileEntry[1] } : { id: fbUid, name: rawUser, username: rawUser, role: "receptionist", active: true };
    const { password: _omit, ...safeProfile } = profile;
    state.currentUser = { ...safeProfile, uid: fbUid, authMode: "firebase" };
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(state.currentUser));
    loginGuard.failures = 0;
    applyPermissions();
    attachScopedFinanceListeners((err) => console.error(err), true);
    window.switchTab(getUserAllowedTabs(state.currentUser)[0] || "rooms");
  } catch {
    const found = Object.entries(state.staff).find(([, s]) => String(s.username || "").toLowerCase() === rawUser && s.password && String(s.password) === password);
    if (found) {
      const [id, user] = found;
      const { password: _omit, ...safeUser } = user;
      state.currentUser = { id, ...safeUser, authMode: "legacy" };
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(state.currentUser));
      loginGuard.failures = 0;
      applyPermissions();
      attachScopedFinanceListeners((err) => console.error(err), true);
      window.switchTab(getUserAllowedTabs(state.currentUser)[0] || "rooms");
      return;
    }
    loginGuard.failures += 1;
    if (loginGuard.failures >= 5) { loginGuard.lockUntil = Date.now() + 60000; loginGuard.failures = 0; }
    showToast("Sai tài khoản hoặc mật khẩu", "error");
  }
};

window.openCurrentUserMenu = () => {
  const u = state.currentUser;
  if (!u) return;
  openModal("Tài khoản đang đăng nhập", `<div class="space-y-4 text-sm"><div class="bg-slate-50 p-4 rounded-xl"><p class="font-bold">${escapeHtml(u.name)}</p><p class="text-xs text-slate-500">${escapeHtml(u.username)}</p></div><div class="flex justify-end gap-2"><button onclick="closeModal()" class="px-4 py-2 bg-slate-100 rounded-xl">Đóng</button><button onclick="logoutUser()" class="px-4 py-2 bg-rose-600 text-white rounded-xl font-semibold">Đăng xuất</button></div></div>`);
};

window.logoutUser = async () => {
  financeUnsubscribers.forEach((fn) => { try { fn(); } catch {} });
  financeUnsubscribers = [];
  lastFinanceScopeKey = "";
  state.invoices = {}; state.cashflow = {}; state.currentUser = null;
  sessionStorage.removeItem(SESSION_KEY); localStorage.removeItem(SESSION_KEY);
  try { await signOut(auth); } catch {}
  closeModal(); applyPermissions(); renderAll();
};

window.renderStaff = () => {
  const tbody = document.getElementById("staff-table-body");
  if (!tbody) return;
  const roleFilter = document.getElementById("staff-filter-role")?.value || "all";
  const entries = Object.entries(state.staff);
  const filtered = entries.filter(([, s]) => roleFilter === "all" || s.role === roleFilter);
  tbody.innerHTML = filtered.length ? filtered.map(([id, s]) => {
    const meta = ROLE_META[s.role] || ROLE_META.receptionist;
    const isActive = s.active !== false;
    return `<tr class="hover:bg-slate-50"><td class="px-4 py-2.5 font-medium">${escapeHtml(s.name)}</td><td class="px-4 py-2.5 font-mono text-xs">${escapeHtml(s.username)}</td><td class="px-4 py-2.5">${escapeHtml(s.phone || "-")}</td><td class="px-4 py-2.5"><span class="px-2 py-0.5 rounded-full text-xs ${meta.badge}">${meta.label}</span></td><td class="px-4 py-2.5 text-xs">${s.role === "admin" ? "Toàn quyền" : `${(s.permissions || meta.tabs).length} module`}</td><td class="px-4 py-2.5 text-center">${isActive ? "Hoạt động" : "Khóa"}</td><td class="px-4 py-2.5 text-right space-x-2"><button onclick="openStaffModal('${escapeHtml(id)}')" class="text-blue-600 text-xs">Sửa</button>${s.username !== "admin" ? `<button onclick="deleteStaff('${escapeHtml(id)}')" class="text-rose-500 text-xs">Xóa</button>` : ""}</td></tr>`;
  }).join("") : `<tr><td colspan="7" class="px-4 py-8 text-center text-slate-400">Chưa có nhân viên</td></tr>`;
};

window.applyRoleDefaultPermissions = (role, force = false) => {
  const container = document.getElementById("staff-permissions-box");
  if (!container) return;
  if (!force && container.dataset.manualEdited === "1") return;

  const allowed = role === "admin"
    ? ROLE_META.admin.tabs
    : (ROLE_META[role]?.tabs || ["rooms"]);

  container.querySelectorAll('input[name="permissions"]').forEach((cb) => {
    cb.checked = allowed.includes(cb.value);
    cb.disabled = role === "admin";
  });
};

window.openStaffModal = (staffId = null) => {
  const ex = staffId ? state.staff[staffId] : null;
  const role = ex?.role || "receptionist";
  const currentPerms = role === "admin"
    ? ROLE_META.admin.tabs
    : (Array.isArray(ex?.permissions) ? ex.permissions : (ROLE_META[role]?.tabs || ["rooms"]));

  const permCheckboxes = PERMISSION_ITEMS.map((item) => {
    const checked = currentPerms.includes(item.key) ? "checked" : "";
    const disabled = role === "admin" ? "disabled" : "";
    return `
      <label class="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs cursor-pointer hover:bg-slate-50">
        <input type="checkbox" name="permissions" value="${escapeHtml(item.key)}" ${checked} ${disabled}
          onchange="document.getElementById('staff-permissions-box').dataset.manualEdited = '1'"
          class="rounded border-slate-300 text-emerald-600" />
        <span class="text-slate-700">${escapeHtml(item.label)}</span>
      </label>
    `;
  }).join("");

  openModal(ex ? `Sửa nhân viên • ${ex.name}` : "Thêm nhân viên", `
    <form onsubmit="submitStaff(event, ${ex ? `'${escapeHtml(staffId)}'` : "null"})" class="space-y-3 text-sm">
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-slate-600 mb-1">Họ tên *</label>
          <input name="name" required value="${ex ? escapeHtml(ex.name) : ""}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
        <div>
          <label class="block text-slate-600 mb-1">SĐT</label>
          <input name="phone" value="${ex ? escapeHtml(ex.phone || "") : ""}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-slate-600 mb-1">Tài khoản *</label>
          <input name="username" required value="${ex ? escapeHtml(ex.username) : ""}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
        <div>
          <label class="block text-slate-600 mb-1">Vai trò</label>
          <select name="role" onchange="window.applyRoleDefaultPermissions(this.value, false)" class="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white">
            ${Object.entries(ROLE_META).map(([k, m]) => `<option value="${k}" ${k === role ? "selected" : ""}>${m.label}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-slate-600 mb-1">${ex ? "Đổi mật khẩu (bỏ trống nếu giữ nguyên)" : "Mật khẩu"}</label>
          <input name="password" type="password" placeholder="••••••" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
        <div class="flex items-end pb-2">
          <label class="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input type="checkbox" name="active" ${ex?.active === false ? "" : "checked"} class="rounded border-slate-300" />
            Tài khoản đang hoạt động
          </label>
        </div>
      </div>
      <div class="border border-slate-200 rounded-xl p-3 bg-slate-50/70 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-bold text-slate-700 uppercase">Phân quyền truy cập module</span>
          <button type="button"
            onclick="const r = this.closest('form').elements.role.value; window.applyRoleDefaultPermissions(r, true); document.getElementById('staff-permissions-box').dataset.manualEdited = '0';"
            class="text-[11px] text-emerald-700 hover:underline font-medium">
            Mặc định theo vai trò
          </button>
        </div>
        <div id="staff-permissions-box" data-manual-edited="${Array.isArray(ex?.permissions) ? "1" : "0"}" class="grid grid-cols-2 gap-1.5">
          ${permCheckboxes}
        </div>
      </div>
      <div class="pt-3 flex justify-end gap-2 border-t border-slate-100">
        <button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 rounded-xl">Hủy</button>
        <button type="submit" class="px-5 py-2 bg-[#0876C9] hover:bg-[#065E9E] text-white rounded-xl font-semibold">Lưu</button>
      </div>
    </form>
  `);
};

window.submitStaff = async (e, staffId = null) => {
  e.preventDefault();
  const form = e.target;
  const fd = new FormData(form);
  const role = String(fd.get("role") || "receptionist");
  const checkedPerms = Array.from(form.querySelectorAll('input[name="permissions"]:checked')).map((el) => el.value);
  const permissions = role === "admin"
    ? ROLE_META.admin.tabs
    : (checkedPerms.length ? checkedPerms : ["rooms"]);

  const existing = staffId ? state.staff[staffId] : null;
  const rawPass = String(fd.get("password") || "").trim();

  const payload = {
    name: String(fd.get("name") || "").trim(),
    phone: String(fd.get("phone") || "").trim(),
    username: String(fd.get("username") || "").trim().toLowerCase(),
    role,
    permissions,
    active: fd.get("active") === "on"
  };
  if (rawPass) payload.password = rawPass;

  if (staffId) {
    await update(ref(db, `pms/staff/${staffId}`), payload);
  } else {
    await push(ref(db, "pms/staff"), {
      ...payload,
      password: rawPass || existing?.password || "",
      createdAt: Date.now()
    });
  }
  closeModal();
  showToast("Đã lưu nhân viên & phân quyền");
};

window.deleteStaff = async (id) => {
  if (!confirm("Xóa nhân viên này?")) return;
  await remove(ref(db, `pms/staff/${id}`)); showToast("Đã xóa nhân viên");
};

// 11. CHATBOX AI, CHỌN ĐÚNG PHÒNG GỬI NHIỀU ẢNH & VIETQR
function fillAiConfigForm() {
  const form = document.getElementById("ai-config-form");
  if (!form) return;
  const cfg = state.aiConfig || {};
  if (form.enabled) form.enabled.checked = cfg.enabled !== false;
  if (form.provider) form.provider.value = cfg.provider || "gemini";
  if (form.model) form.model.value = cfg.model || "gemini-2.5-flash";
  if (form.apiKey) form.apiKey.value = cfg.apiKey || "";
  if (form.depositPercent) form.depositPercent.value = Number(cfg.depositPercent ?? 30);
  if (form.bankId) form.bankId.value = cfg.bankId || "MB";
  if (form.accountNo) form.accountNo.value = cfg.accountNo || "";
  if (form.accountName) form.accountName.value = cfg.accountName || "";
  if (form.telegramToken) form.telegramToken.value = cfg.telegramToken || "";
  if (form.telegramChatId) form.telegramChatId.value = cfg.telegramChatId || "";
  if (form.autoSendPhotos) form.autoSendPhotos.checked = cfg.autoSendPhotos !== false;
  if (form.systemPrompt) form.systemPrompt.value = cfg.systemPrompt || DEFAULT_AI_SYSTEM_PROMPT;
}

window.saveAiConfig = async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const payload = {
    enabled: fd.get("enabled") === "on",
    provider: String(fd.get("provider") || "gemini"),
    model: String(fd.get("model") || "gemini-2.5-flash").trim(),
    apiKey: String(fd.get("apiKey") || "").trim(),
    depositPercent: Math.min(100, Math.max(0, Number(fd.get("depositPercent") || 30))),
    bankId: String(fd.get("bankId") || "MB").trim().toUpperCase(),
    accountNo: String(fd.get("accountNo") || "").trim(),
    accountName: String(fd.get("accountName") || "").trim().toUpperCase(),
    telegramToken: String(fd.get("telegramToken") || "").trim(),
    telegramChatId: String(fd.get("telegramChatId") || "").trim(),
    autoSendPhotos: fd.get("autoSendPhotos") === "on",
    systemPrompt: String(fd.get("systemPrompt") || "").trim() || DEFAULT_AI_SYSTEM_PROMPT,
    updatedAt: Date.now()
  };
  await set(ref(db, "pms/aiConfig"), payload);
  state.aiConfig = { ...state.aiConfig, ...payload };
  showToast("Đã lưu cấu hình Chatbox AI");
};

function getAvailableRoomsContext(checkInDate = "", checkOutDate = "") {
  return Object.entries(state.rooms || {})
    .map(([id, r]) => {
      const check = checkRoomAvailabilityForRange(r, checkInDate, checkOutDate);
      return {
        id,
        number: r.number,
        type: r.type,
        floor: r.floor || 1,
        status: r.status,
        priceHour: Number(r.priceHour || 0),
        priceOvernight: Number(r.priceOvernight || 0),
        priceDay: Number(r.priceDay || 0),
        photos: getRoomPhotos(r),
        available: check.available,
        conflictReason: check.reason
      };
    })
    .filter((r) => r.available);
}

function selectMatchingRoomsForPrompt(prompt, availRooms) {
  const q = String(prompt || "").toLowerCase();
  if (!availRooms.length) return [];

  const roomMatch = q.match(/\bp?\.?\s*(\d{3,4})\b/);
  if (roomMatch) {
    const exact = availRooms.filter((r) => String(r.number) === roomMatch[1]);
    if (exact.length) return exact.slice(0, 2);
  }

  let scored = availRooms.map((r) => {
    let score = 0;
    const type = String(r.type || "").toLowerCase();
    if ((q.includes("vip") || q.includes("ban công") || q.includes("view")) && (type.includes("vip") || type.includes("balcony"))) score += 5;
    if ((q.includes("gia đình") || q.includes("family") || q.includes("3 người") || q.includes("4 người")) && type.includes("family")) score += 5;
    if ((q.includes("đôi") || q.includes("double") || q.includes("2 người")) && (type.includes("double") || type.includes("superior"))) score += 4;
    if ((q.includes("twin") || q.includes("2 giường")) && type.includes("twin")) score += 4;
    if ((q.includes("đơn") || q.includes("single") || q.includes("1 người")) && type.includes("single")) score += 4;
    if ((q.includes("rẻ") || q.includes("tiết kiệm")) && r.priceDay <= 550000) score += 3;
    if (r.photos.length > 0) score += 1;
    return { room: r, score };
  });

  scored.sort((a, b) => b.score - a.score || a.room.priceDay - b.room.priceDay);
  return scored.slice(0, 2).map((x) => x.room);
}

function buildVietQrDepositUrl(amount, memo) {
  const cfg = state.aiConfig || {};
  if (!cfg.bankId || !cfg.accountNo) return "";
  const params = new URLSearchParams({ amount: String(Math.round(Number(amount || 0))), addInfo: memo, accountName: cfg.accountName || "" });
  return `https://img.vietqr.io/image/${encodeURIComponent(cfg.bankId)}-${encodeURIComponent(cfg.accountNo)}-compact2.png?${params.toString()}`;
}

async function sendTelegramAlert(text) {
  const cfg = state.aiConfig || {};
  if (!cfg.telegramToken || !cfg.telegramChatId) return;
  try {
    await fetch(`https://api.telegram.org/bot${cfg.telegramToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: cfg.telegramChatId, text })
    });
  } catch {}
}

window.testAiTelegramAlert = async () => {
  await sendTelegramAlert(`🔔 Test thông báo Chatbox AI - ${state.settings.hotelName}`);
  showToast("Đã gửi tin nhắn test Telegram");
};

window.aiLockRoomAndDeposit = async ({ roomNumber, guestName, phone, checkInDate, checkOutDate, nights = 1 }) => {
  const roomKey = findRoomKeyByNumber(roomNumber);
  const room = roomKey ? state.rooms[roomKey] : null;
  if (!room) return showToast(`Không tìm thấy phòng P.${roomNumber}`, "error");
  const startISO = checkInDate || toISODate(new Date());
  const endISO = checkOutDate || addDaysISO(startISO, Math.max(1, Number(nights || 1)));
  const check = checkRoomAvailabilityForRange(room, startISO, endISO);
  if (!check.available) {
    return showToast(`Phòng P.${room.number} không thể giữ: ${check.reason}`, "error");
  }
  const actualNights = Math.max(1, diffDaysISO(startISO, endISO) || Number(nights || 1));
  const deposit = Math.round(Number(room.priceDay || 0) * actualNights * (Number(state.aiConfig.depositPercent || 30) / 100));
  const bookingRef = await push(ref(db, "pms/bookings"), {
    guestName: guestName || "Khách Chatbox AI",
    phone: phone || "",
    roomNumber: String(room.number),
    checkInDate: startISO,
    checkOutDate: endISO,
    deposit,
    source: "ai_chatbot",
    depositStatus: "pending",
    depositCashflowId: "",
    status: "pending",
    createdAt: Date.now(),
    ...getActorMeta()
  });
  const qrUrl = buildVietQrDepositUrl(deposit, `COC P${room.number} ${bookingRef.key.slice(-5).toUpperCase()}`);
  await sendTelegramAlert(`🤖 AI chốt phòng P.${room.number} (${guestName || "Khách"}) • Cọc: ${fmtMoney(deposit)}`);
  state.aiPreviewMessages.push({
    role: "assistant",
    text: `Đã giữ phòng P.${room.number} (${startISO} → ${endISO}). Tiền cọc: ${fmtMoney(deposit)}.`,
    rooms: [room],
    allowLock: true,
    qrUrl,
    bookingId: bookingRef.key
  });
  renderAiPreviewChat();
  return { bookingId: bookingRef.key, deposit, qrUrl };
};

window.openAiQuickLockModal = (roomNumber = "") => {
  const avail = getAvailableRoomsContext();
  if (!avail.length) return showToast("Hiện không có phòng trống", "warning");
  const today = toISODate(new Date());
  openModal("Chốt phòng & tạo VietQR cọc từ AI", `<form onsubmit="submitAiQuickLock(event)" class="space-y-3 text-sm"><div class="grid grid-cols-2 gap-3"><div><label class="block text-slate-600 mb-1">Phòng *</label><select name="roomNumber" required class="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white">${avail.map((r) => `<option value="${escapeHtml(r.number)}" ${String(r.number) === String(roomNumber) ? "selected" : ""}>P.${escapeHtml(r.number)} (${fmtMoney(r.priceDay)}/ngày)</option>`).join("")}</select></div><div><label class="block text-slate-600 mb-1">Tên khách *</label><input name="guestName" required class="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div></div><div class="grid grid-cols-3 gap-2"><div><label class="block text-slate-600 mb-1 text-xs">SĐT</label><input name="phone" class="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div><div><label class="block text-slate-600 mb-1 text-xs">Ngày nhận</label><input name="checkInDate" type="date" value="${today}" required class="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div><div><label class="block text-slate-600 mb-1 text-xs">Ngày trả</label><input name="checkOutDate" type="date" value="${addDaysISO(today, 1)}" required class="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div></div><div class="pt-3 flex justify-end gap-2"><button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 rounded-xl">Hủy</button><button type="submit" class="px-5 py-2 bg-[#0876C9] text-white rounded-xl font-semibold">Chốt phòng & Xuất QR</button></div></form>`);
};

window.submitAiQuickLock = async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  await window.aiLockRoomAndDeposit({ roomNumber: fd.get("roomNumber"), guestName: fd.get("guestName").trim(), phone: fd.get("phone").trim(), checkInDate: fd.get("checkInDate"), checkOutDate: fd.get("checkOutDate") });
  closeModal();
};

window.sendAiTestMessage = async (e) => {
  e.preventDefault();
  const input = document.getElementById("ai-test-input");
  const prompt = String(input?.value || "").trim();
  if (!prompt) return;
  input.value = "";

  const { checkInDate, checkOutDate } = extractDateRangeFromPrompt(prompt);
  const avail = getAvailableRoomsContext(checkInDate, checkOutDate);
  state.aiPreviewMessages.push({ role: "user", text: prompt });
  renderAiPreviewChat();

  const roomMatch = prompt.toLowerCase().match(/\bp?\.?\s*(\d{3,4})\b/);
  const requestedRoom = roomMatch
    ? Object.values(state.rooms || {}).find((r) => String(r.number) === roomMatch[1])
    : null;

  let requestedCheck = null;
  let cardRooms = [];
  let allowLock = true;
  let reply = "";

  if (requestedRoom) {
    requestedCheck = checkRoomAvailabilityForRange(requestedRoom, checkInDate, checkOutDate);
    if (!requestedCheck.available) {
      allowLock = false;
      const alternatives = avail.slice(0, 2);
      cardRooms = alternatives;
      reply =
        `Dạ phòng P.${requestedRoom.number} hiện không thể nhận cho khoảng ${checkInDate || "yêu cầu"} → ${checkOutDate || ""} vì ${requestedCheck.reason}. ` +
        (alternatives.length
          ? `Em gợi ý phòng trống khớp lịch: ${alternatives.map((r) => `P.${r.number} (${r.type} - ${fmtMoney(r.priceDay)}/ngày)`).join(", ")}. Anh/chị đổi sang phòng nào giúp em nhé ạ?`
          : `Hiện các phòng khác cũng trùng lịch trong khoảng này, anh/chị đổi ngày nhận/trả giúp em nhé ạ.`);
    } else {
      cardRooms = [requestedRoom];
      reply = `Dạ P.${requestedRoom.number} (${requestedRoom.type}) trống từ ${checkInDate || "hôm nay"} → ${checkOutDate || "kế tiếp"}, giá ${fmtMoney(requestedRoom.priceDay)}/ngày. Anh/chị cho em xin Họ tên + SĐT để giữ phòng và xuất VietQR cọc ạ.`;
    }
  } else {
    cardRooms = selectMatchingRoomsForPrompt(prompt, avail);
    reply = cardRooms.length
      ? `Dạ hiện em có phòng trống phù hợp${checkInDate ? ` (${checkInDate} → ${checkOutDate})` : ""}: ${cardRooms.map((r) => `P.${r.number} (${r.type} - ${fmtMoney(r.priceDay)}/ngày)`).join(", ")}. Anh/chị ưng phòng nào để em giữ phòng & gửi mã VietQR cọc ạ?`
      : `Dạ hiện các phòng đều đang có khách hoặc trùng lịch${checkInDate ? ` (${checkInDate} → ${checkOutDate})` : ""}, anh/chị đổi ngày giúp em nhé ạ.`;
  }

  const cfg = state.aiConfig || {};
  if (cfg.enabled !== false && cfg.provider === "gemini" && cfg.apiKey) {
    try {
      const model = cfg.model || "gemini-2.5-flash";
      const statusNote = requestedRoom
        ? `Phòng khách hỏi P.${requestedRoom.number}: ${requestedCheck.available ? "TRỐNG" : "KHÔNG TRỐNG - " + requestedCheck.reason}. `
        : "";
      const roomCtx = avail.slice(0, 8).map((r) => `P.${r.number} (${r.type}, ${fmtMoney(r.priceDay)}/ngày, ${r.photos.length} ảnh)`).join("; ");
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: {
            parts: [{
              text: (cfg.systemPrompt || DEFAULT_AI_SYSTEM_PROMPT) +
                "\nBẮT BUỘC: Nếu phòng khách hỏi KHÔNG TRỐNG hoặc trùng lịch, tuyệt đối KHÔNG báo còn trống và KHÔNG mời đặt cọc phòng đó."
            }]
          },
          contents: [{
            role: "user",
            parts: [{
              text: `Khoảng ngày: ${checkInDate || "chưa rõ"} -> ${checkOutDate || "chưa rõ"}. ${statusNote}Phòng trống thực tế: ${roomCtx || "hết"}. Khách hỏi: ${prompt}`
            }]
          }]
        })
      });
      if (res.ok) {
        const data = await res.json();
        const aiText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (aiText) reply = aiText;
      }
    } catch {}
  }

  state.aiPreviewMessages.push({
    role: "assistant",
    text: reply,
    rooms: cfg.autoSendPhotos !== false ? cardRooms : [],
    conflictNotice: requestedRoom && !requestedCheck.available
      ? `P.${requestedRoom.number}: ${requestedCheck.reason}`
      : "",
    allowLock
  });
  renderAiPreviewChat();
};

function renderAiPreviewChat() {
  const box = document.getElementById("ai-preview-messages");
  if (!box) return;
  box.innerHTML = state.aiPreviewMessages.length
    ? state.aiPreviewMessages.map((m) => {
        const conflictHtml = m.conflictNotice
          ? `<div class="mt-2 px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-semibold">
               ⚠ Chặn chốt cọc: ${escapeHtml(m.conflictNotice)}
             </div>`
          : "";

        const roomsHtml = (m.rooms || []).length
          ? `<div class="mt-2 grid grid-cols-1 gap-2">
              ${m.rooms.map((r) => {
                const imgs = getRoomPhotos(r);
                const canLock = m.allowLock !== false;
                return `
                  <div class="bg-white border border-slate-200 rounded-xl p-2 text-slate-800 space-y-1.5">
                    <div class="flex items-center justify-between text-xs font-bold">
                      <span>P.${escapeHtml(r.number)} • ${escapeHtml(r.type)}</span>
                      <span class="text-emerald-700">${fmtMoney(r.priceDay)}/ngày</span>
                    </div>
                    ${imgs.length ? `
                      <div class="grid grid-cols-3 gap-1">
                        ${imgs.slice(0, 3).map((u) => `<img src="${escapeHtml(u)}" class="w-full h-14 object-cover rounded-lg border border-slate-100" />`).join("")}
                      </div>
                    ` : `<p class="text-[10px] text-amber-600">Chưa gắn ảnh cho phòng này</p>`}
                    ${canLock
                      ? `<button type="button" onclick="openAiQuickLockModal('${escapeHtml(r.number)}')"
                          class="w-full py-1 bg-emerald-600 hover:bg-[#065E9E] text-white rounded-lg text-[11px] font-semibold">
                          Chốt P.${escapeHtml(r.number)} & Xuất VietQR cọc
                        </button>`
                      : `<div class="text-[10px] text-rose-600 font-semibold">Phòng trống thay thế (đã lọc trùng lịch)</div>`}
                  </div>
                `;
              }).join("")}
            </div>`
          : "";

        const qrHtml = m.qrUrl
          ? `<img src="${escapeHtml(m.qrUrl)}" alt="VietQR cọc" class="mt-2 w-40 rounded-lg border border-slate-200 bg-white" />`
          : "";

        return `
          <div class="flex ${m.role === "user" ? "justify-end" : "justify-start"}">
            <div class="max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs ${m.role === "user" ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-800"}">
              <div>${escapeHtml(m.text)}</div>
              ${conflictHtml}
              ${roomsHtml}
              ${qrHtml}
            </div>
          </div>
        `;
      }).join("")
    : `<p class="text-xs text-slate-400 text-center py-6">Thử hỏi: "Còn phòng đôi trống tối nay không?" hoặc "Gửi mình xem ảnh phòng VIP"</p>`;
  box.scrollTop = box.scrollHeight;
}

function renderAiSessions() {
  const tbody = document.getElementById("ai-sessions-body");
  if (!tbody) return;
  const entries = Object.entries(state.aiSessions || {}).sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0)).slice(0, 20);
  tbody.innerHTML = entries.length ? entries.map(([id, s]) => `<tr class="hover:bg-slate-50"><td class="px-4 py-2.5 font-medium">${escapeHtml(s.guestName || "Khách")}</td><td class="px-4 py-2.5">${s.roomNumber ? `P.${escapeHtml(s.roomNumber)}` : "-"}</td><td class="px-4 py-2.5">${escapeHtml(s.stage || "consulting")}</td><td class="px-4 py-2.5 text-xs text-slate-500">${fmtTime(s.updatedAt)}</td><td class="px-4 py-2.5 text-right"><button onclick="deleteAiSession('${escapeHtml(id)}')" class="text-rose-500 text-xs">Xóa</button></td></tr>`).join("") : `<tr><td colspan="5" class="px-4 py-6 text-center text-slate-400">Chưa có phiên hội thoại</td></tr>`;
}

window.deleteAiSession = async (id) => {
  if (!confirm("Xóa phiên hội thoại này?")) return;
  await remove(ref(db, `pms/aiSessions/${id}`));
  showToast("Đã xóa phiên chat");
};

window.openAiRoomPhotosModal = (roomId) => {
  const room = state.rooms?.[roomId];
  if (!room) return;
  const photos = getRoomPhotos(room);

  const previewHtml = photos.length
    ? photos.map((url, idx) => `
        <div class="relative group rounded-lg overflow-hidden border border-slate-200 aspect-video bg-slate-100">
          <img src="${escapeHtml(url)}" alt="P.${escapeHtml(room.number)} ảnh ${idx + 1}" class="w-full h-full object-cover" />
          <span class="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/60 text-white text-[10px]">#${idx + 1}</span>
        </div>
      `).join("")
    : `<p class="col-span-3 text-xs text-slate-400 italic py-4 text-center">Phòng này chưa có ảnh nào</p>`;

  openModal(`Hình ảnh phòng P.${room.number} (${room.type})`, `
    <form onsubmit="saveAiRoomPhotos(event, '${escapeHtml(roomId)}')" class="space-y-3 text-sm">
      <div class="grid grid-cols-3 gap-2">${previewHtml}</div>
      <div>
        <label class="block text-slate-600 mb-1 text-xs font-medium">Danh sách link ảnh (mỗi dòng 1 link)</label>
        <textarea name="photos" rows="5" placeholder="https://.../anh-1.jpg&#10;https://.../anh-2.jpg"
          class="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono">${escapeHtml(photos.join("\n"))}</textarea>
      </div>
      <p class="text-[11px] text-slate-500">AI sẽ tự động lấy đúng bộ ảnh này để gửi khi khách hỏi hoặc được gợi ý phòng P.${escapeHtml(room.number)}.</p>
      <div class="flex justify-end gap-2 pt-2 border-t border-slate-100">
        <button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 rounded-xl">Đóng</button>
        <button type="submit" class="px-5 py-2 bg-[#0876C9] hover:bg-[#065E9E] text-white rounded-xl font-semibold">Lưu bộ ảnh</button>
      </div>
    </form>
  `);
};

window.saveAiRoomPhotos = async (e, roomId) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const photos = String(fd.get("photos") || "")
    .split(/\r?\n/)
    .map((u) => u.trim())
    .filter(Boolean);

  await update(ref(db, `pms/rooms/${roomId}`), {
    photos,
    photoUrl: photos[0] || ""
  });
  closeModal();
  showToast(`Đã lưu ${photos.length} ảnh cho phòng ${state.rooms[roomId]?.number || ""}`);
};

function renderAiChatbot() {
  fillAiConfigForm();
  renderAiPreviewChat();
  renderAiSessions();

  const photoGrid = document.getElementById("ai-room-photos-grid");
  if (photoGrid) {
    const rooms = Object.entries(state.rooms || {}).sort((a, b) => String(a[1].number).localeCompare(String(b[1].number)));
    photoGrid.innerHTML = rooms.length
      ? rooms.map(([id, r]) => {
          const photos = getRoomPhotos(r);
          const cover = photos[0] || "";
          return `
            <div onclick="openAiRoomPhotosModal('${escapeHtml(id)}')"
              class="cursor-pointer border border-slate-200 hover:border-emerald-400 rounded-xl p-2 bg-slate-50/70 transition space-y-1.5">
              <div class="relative aspect-video rounded-lg overflow-hidden bg-slate-200">
                ${cover
                  ? `<img src="${escapeHtml(cover)}" alt="P.${escapeHtml(r.number)}" class="w-full h-full object-cover" />`
                  : `<div class="w-full h-full flex items-center justify-center text-slate-400 text-xs"><i class="fa-regular fa-image mr-1"></i>Chưa có ảnh</div>`}
                <span class="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-slate-900/75 text-white text-[10px] font-semibold">${photos.length} ảnh</span>
              </div>
              <div class="flex items-center justify-between text-xs">
                <span class="font-bold text-slate-800">P.${escapeHtml(r.number)}</span>
                <span class="text-slate-500 truncate max-w-[100px]">${escapeHtml(r.type)}</span>
              </div>
            </div>
          `;
        }).join("")
      : `<p class="col-span-full text-xs text-slate-400 text-center py-4">Chưa có phòng nào</p>`;
  }
}

// ============================================================
// 12. TRỢ LÝ ẢO PMS NỔI (AI OPS FLOAT - MIC + ĐA LƯỢT)
// ============================================================
let aiOpsRecognition = null;
let aiOpsListening = false;
let aiOpsSpeakEnabled = false;

function speakAiOpsText(text) {
  if (!aiOpsSpeakEnabled || typeof window.speechSynthesis === "undefined") return;
  try {
    window.speechSynthesis.cancel();
    const clean = String(text || "").replace(/[*#•]/g, "").slice(0, 260);
    if (!clean) return;
    const utter = new SpeechSynthesisUtterance(clean);
    utter.lang = "vi-VN";
    utter.rate = 1.05;
    window.speechSynthesis.speak(utter);
  } catch {}
}

function updateAiOpsMicUI() {
  const btn = document.getElementById("ai-ops-mic-btn");
  const status = document.getElementById("ai-ops-mic-status");
  if (btn) {
    btn.className = aiOpsListening
      ? "px-2.5 py-2 bg-rose-600 text-white rounded-xl text-xs font-semibold shrink-0 animate-pulse"
      : "px-2.5 py-2 bg-slate-100 hover:bg-emerald-50 hover:text-emerald-700 text-slate-700 rounded-xl text-xs font-semibold shrink-0";
    btn.innerHTML = aiOpsListening
      ? `<i class="fa-solid fa-microphone-lines"></i>`
      : `<i class="fa-solid fa-microphone"></i>`;
  }
  if (status) {
    status.textContent = aiOpsListening ? "Đang nghe giọng nói (vi-VN)... bấm Mic để dừng" : "";
    status.classList.toggle("hidden", !aiOpsListening);
  }
}

window.toggleAiOpsSpeak = () => {
  aiOpsSpeakEnabled = !aiOpsSpeakEnabled;
  const btn = document.getElementById("ai-ops-speak-btn");
  if (btn) {
    btn.className = aiOpsSpeakEnabled
      ? "text-emerald-200 hover:text-white text-xs px-1.5 py-0.5 rounded"
      : "text-white/70 hover:text-white text-xs px-1.5 py-0.5 rounded";
  }
  if (!aiOpsSpeakEnabled && typeof window.speechSynthesis !== "undefined") {
    window.speechSynthesis.cancel();
  }
  showToast(aiOpsSpeakEnabled ? "Đã bật đọc phản hồi AI" : "Đã tắt đọc phản hồi AI", "info");
};

window.toggleAiOpsMic = () => {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    return showToast("Trình duyệt không hỗ trợ Mic (dùng Chrome/Edge HTTPS hoặc localhost)", "warning");
  }

  if (aiOpsListening && aiOpsRecognition) {
    try { aiOpsRecognition.stop(); } catch {}
    return;
  }

  const input = document.getElementById("ai-ops-input");
  const rec = new SpeechRec();
  aiOpsRecognition = rec;
  rec.lang = "vi-VN";
  rec.interimResults = true;
  rec.maxAlternatives = 1;

  let finalTranscript = "";

  rec.onstart = () => {
    aiOpsListening = true;
    updateAiOpsMicUI();
  };

  rec.onresult = (event) => {
    let interim = "";
    finalTranscript = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const t = event.results[i][0]?.transcript || "";
      if (event.results[i].isFinal) finalTranscript += t;
      else interim += t;
    }
    if (input) input.value = (finalTranscript || interim).trim();
  };

  rec.onerror = (event) => {
    aiOpsListening = false;
    updateAiOpsMicUI();
    const errCode = event?.error || "";
    if (errCode === "not-allowed") showToast("Vui lòng cấp quyền Microphone cho trình duyệt", "error");
    else if (errCode !== "aborted") showToast("Không nhận được giọng nói, thử lại nhé", "warning");
  };

  rec.onend = () => {
    aiOpsListening = false;
    updateAiOpsMicUI();
    const spoken = String(finalTranscript || input?.value || "").trim();
    if (spoken && input) {
      input.value = spoken;
      document.querySelector("#ai-ops-panel form")?.dispatchEvent(
        new Event("submit", { cancelable: true, bubbles: true })
      );
    }
  };

  try {
    rec.start();
  } catch (err) {
    aiOpsListening = false;
    updateAiOpsMicUI();
    showToast("Lỗi bật mic: " + err.message, "error");
  }
};

function ensureAiOpsFloatDom() {
  if (document.getElementById("ai-ops-float-root")) return;
  const root = document.createElement("div");
  root.id = "ai-ops-float-root";
  root.className = "fixed bottom-5 right-5 z-40 hidden";
  root.innerHTML = `
    <div id="ai-ops-panel" class="hidden w-[390px] max-w-[calc(100vw-2rem)] bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden mb-3">
      <div class="px-4 py-3 bg-gradient-to-r from-[#082C62] to-[#0876C9] text-white flex items-center justify-between">
        <div class="flex items-center gap-2 text-sm font-bold">
          <i class="fa-solid fa-robot"></i>
          <span>Trợ lý AI PMS</span>
        </div>
        <div class="flex items-center gap-1">
          <button id="ai-ops-speak-btn" type="button" onclick="toggleAiOpsSpeak()" title="Đọc phản hồi" class="text-white/70 hover:text-white text-xs px-1.5 py-0.5 rounded">
            <i class="fa-solid fa-volume-high"></i>
          </button>
          <button type="button" onclick="resetAiOpsDraft()" title="Làm mới hội thoại" class="text-white/80 hover:text-white text-xs px-1.5 py-0.5 rounded">
            <i class="fa-solid fa-rotate-right"></i>
          </button>
          <button type="button" onclick="toggleAiOpsFloat(false)" class="text-white/80 hover:text-white text-xs px-1.5 py-0.5 rounded">
            <i class="fa-solid fa-xmark text-sm"></i>
          </button>
        </div>
      </div>
      <div id="ai-ops-mic-status" class="hidden px-3 py-1 bg-rose-50 text-rose-700 text-[11px] font-medium border-b border-rose-100"></div>
      <div id="ai-ops-messages" class="p-3 h-80 overflow-y-auto space-y-2.5 bg-slate-50/70"></div>
      <div class="px-2.5 py-1.5 bg-white border-t border-slate-100 flex gap-1.5 overflow-x-auto">
        <button type="button" onclick="quickAiOpsPrompt('Kiểm tra phòng trống hôm nay')" class="shrink-0 px-2 py-1 rounded-lg bg-slate-100 hover:bg-emerald-50 hover:text-emerald-700 text-[10px] font-medium text-slate-600">Phòng trống?</button>
        <button type="button" onclick="quickAiOpsPrompt('Đặt phòng')" class="shrink-0 px-2 py-1 rounded-lg bg-slate-100 hover:bg-emerald-50 hover:text-emerald-700 text-[10px] font-medium text-slate-600">+ Đặt phòng</button>
        <button type="button" onclick="quickAiOpsPrompt('Tổng kết hôm nay')" class="shrink-0 px-2 py-1 rounded-lg bg-slate-100 hover:bg-emerald-50 hover:text-emerald-700 text-[10px] font-medium text-slate-600">Tổng kết</button>
      </div>
      <form onsubmit="submitAiOpsFloat(event)" class="p-2.5 border-t border-slate-200 bg-white flex gap-1.5">
        <button id="ai-ops-mic-btn" type="button" onclick="toggleAiOpsMic()" title="Nói bằng mic (vi-VN)"
          class="px-2.5 py-2 bg-slate-100 hover:bg-emerald-50 hover:text-emerald-700 text-slate-700 rounded-xl text-xs font-semibold shrink-0">
          <i class="fa-solid fa-microphone"></i>
        </button>
        <input id="ai-ops-input" type="text" placeholder="Nói hoặc gõ: đặt phòng, phòng trống..."
          class="flex-1 min-w-0 px-3 py-2 border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-emerald-500" />
        <button id="ai-ops-send-btn" type="submit" class="px-3.5 py-2 bg-[#0876C9] hover:bg-[#065E9E] text-white rounded-xl text-xs font-semibold shrink-0">
          Gửi
        </button>
      </form>
    </div>
    <div class="flex justify-end">
      <button type="button" onclick="toggleAiOpsFloat()"
        class="px-4 py-3 rounded-full bg-[#082C62] hover:bg-[#0876C9] text-white shadow-xl flex items-center gap-2 text-sm font-semibold transition">
        <i class="fa-solid fa-robot"></i>
        <span>Trợ lý AI</span>
      </button>
    </div>
  `;
  document.body.appendChild(root);
  document.getElementById("ai-ops-input")?.closest("form")?.insertAdjacentHTML("beforebegin", `<div class="flex gap-1.5 overflow-x-auto px-3 py-2 border-t border-slate-100">${AI_CHIPS.map((c) => `<button type="button" onclick="quickAiOpsPrompt('${c}')" class="shrink-0 px-2.5 py-1.5 rounded-full bg-[#E6F3FC] text-[#0876C9] text-[11px] font-semibold">${c}</button>`).join("")}</div>`);
  renderAiOpsFloatMessages();
}

window.resetAiOpsDraft = () => {
  if (aiOpsListening && aiOpsRecognition) {
    try { aiOpsRecognition.stop(); } catch {}
  }
  state.aiOpsDraft = null;
  state.aiOpsMessages = [
    {
      role: "assistant",
      text: "Đã làm mới! Anh/chị có thể bấm Mic để nói hoặc gõ: kiểm tra phòng trống, đặt phòng, tổng kết hôm nay."
    }
  ];
  renderAiOpsFloatMessages();
};

window.quickAiOpsPrompt = (text) => {
  const input = document.getElementById("ai-ops-input");
  if (!input) return;
  input.value = text;
  document.querySelector("#ai-ops-panel form")?.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
};

function syncAiOpsFloatVisibility() {
  let fab = document.getElementById("support-fab");
  if (!fab) {
    document.body.insertAdjacentHTML("beforeend", `<button type="button" id="support-fab" onclick="openSupportFab()" class="hidden fixed bottom-5 right-5 z-40 px-4 py-3 rounded-full bg-[#082C62] hover:bg-[#0876C9] text-white shadow-xl text-sm font-semibold"><i class="fa-solid fa-headset mr-2"></i>Hỗ trợ<span class="support-dot hidden absolute -top-1 -right-1 w-3 h-3 rounded-full bg-rose-500"></span></button>`);
    fab = document.getElementById("support-fab");
  }
  fab.classList.toggle("hidden", !state.currentUser);
}

// Khách hàng mở khung chat; hệ thống gốc mở trang trả lời hỗ trợ
window.openSupportFab = () => {
  if (TENANT) window.toggleSupport();
  else window.open("support.html", "_blank", "noopener");
};

window.toggleAiOpsFloat = (force = null) => {
  if (!state.currentUser) return;
  state.aiOpsOpen = typeof force === "boolean" ? force : !state.aiOpsOpen;
  syncAiOpsFloatVisibility();
  if (state.aiOpsOpen) {
    renderAiOpsFloatMessages();
    setTimeout(() => document.getElementById("ai-ops-input")?.focus(), 50);
  } else if (aiOpsListening && aiOpsRecognition) {
    try { aiOpsRecognition.stop(); } catch {}
  }
};

function parseVietnameseAmount(raw) {
  const m = String(raw || "").match(/(\d+(?:[.,]\d+)?)\s*(k|nghin|nghìn|tr|trieu|triệu|đ|vnd)?/i);
  if (!m) return 0;
  let num = Number(String(m[1]).replace(",", "."));
  const unit = String(m[2] || "").toLowerCase();
  if (unit === "k" || unit.startsWith("nghin")) num *= 1000;
  else if (unit.startsWith("tr")) num *= 1000000;
  return Math.round(num);
}

function extractSmartDateRange(prompt) {
  const text = String(prompt || "").trim();
  const base = extractDateRangeFromPrompt(text);
  if (base.checkInDate && base.checkOutDate) return base;

  const now = new Date();
  const curMonth = now.getMonth() + 1;
  const curYear = now.getFullYear();

  if (/hôm nay|tối nay/i.test(text)) {
    const startISO = toISODate(now);
    return { checkInDate: startISO, checkOutDate: addDaysISO(startISO, 1) };
  }
  if (/ngày mai|\bmai\b/i.test(text)) {
    const startISO = addDaysISO(toISODate(now), 1);
    return { checkInDate: startISO, checkOutDate: addDaysISO(startISO, 1) };
  }

  const dayOnlySpan = text.match(/(?:từ\s+|ngày\s+)?\b(\d{1,2})\s*(?:-|–|—|đến|tới)\s*(\d{1,2})\b(?![\/\-]\d)/i);
  if (dayOnlySpan) {
    const d1 = Number(dayOnlySpan[1]);
    const d2 = Number(dayOnlySpan[2]);
    if (d1 >= 1 && d1 <= 31 && d2 >= 1 && d2 <= 31 && d2 !== d1) {
      const m1 = curMonth;
      const m2 = d2 > d1 ? curMonth : (curMonth === 12 ? 1 : curMonth + 1);
      const y2 = m2 < m1 ? curYear + 1 : curYear;
      const startISO = normalizeYearDate(d1, m1, curYear, m1);
      const endISO = normalizeYearDate(d2, m2, y2, m2);
      if (startISO && endISO) return { checkInDate: startISO, checkOutDate: endISO };
    }
  }

  return { checkInDate: "", checkOutDate: "" };
}

function extractSmartGuestName(prompt, waitingForName = false) {
  const text = String(prompt || "").trim();
  const patterns = [
    /(?:không|ko|k)\s+phải\s+khách\s+lẻ\s*(?:mà\s+là|là|,)?\s*([^,\d]+)$/i,
    /(?:mà\s+là|tên\s+là|tên\s+khách\s*:?|tên\s*:)\s*([^,\d]+)$/i,
    /(?:cho\s+(?:khách\s+)?|khách\s+)([A-Za-zÀ-ỹ\s]{2,40})/i
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m && m[1]) {
      const cleaned = m[1].replace(/\b(từ|ngày|cọc|đặt|phòng|sđt|sdt|ở)\b.*$/i, "").trim();
      if (cleaned.length >= 2) return cleaned;
    }
  }
  if (waitingForName && !/\d{3,}/.test(text) && text.length >= 2 && text.length <= 45) {
    return text.replace(/^(tên|là|khách)\s+/i, "").trim();
  }
  return "";
}

function buildPmsSnapshotForAi() {
  const todayISO = toISODate(new Date());
  const rooms = Object.values(state.rooms || {});
  const available = rooms.filter((r) => r.status === "available").map((r) => r.number);
  const occupied = rooms.filter((r) => r.status === "occupied").map((r) => `${r.number} (${r.currentStay?.guestName || "Khách"})`);
  const dirty = rooms.filter((r) => r.status === "dirty").map((r) => r.number);

  const pendingBookings = Object.entries(state.bookings || {})
    .filter(([, b]) => b && b.status === "pending")
    .map(([id, b]) => ({ id, roomNumber: b.roomNumber, guestName: b.guestName, phone: b.phone, checkInDate: b.checkInDate, checkOutDate: b.checkOutDate, deposit: b.deposit || 0 }));

  let todayIncome = 0;
  let todayExpense = 0;
  Object.values(state.cashflow || {}).forEach((f) => {
    if (!f) return;
    const rawDate = f.date ? String(f.date) : (f.createdAt ? toISODate(new Date(Number(f.createdAt))) : "");
    if (!rawDate.startsWith(todayISO)) return;
    const amt = Number(f.amount || 0);
    if (f.type === "in" || f.type === "income" || f.type === "thu") todayIncome += amt;
    else if (f.type === "out" || f.type === "expense" || f.type === "chi") todayExpense += amt;
  });

  return { todayISO, availableCount: available.length, availableRooms: available, occupiedRooms: occupied, dirtyRooms: dirty, pendingBookings, todayIncome, todayExpense };
}

function describeAiProposal(p) {
  if (p.type === "check_in") return `Nhận phòng P.${p.roomNumber} • ${p.guestName || "Khách"}${p.deposit ? ` • Cọc ${fmtMoney(p.deposit)}` : ""}`;
  return `Đặt trước P.${p.roomNumber} • ${p.guestName || "Khách"}${p.phone ? ` (${p.phone})` : ""} • ${p.checkInDate} → ${p.checkOutDate}${p.deposit ? ` • Cọc ${fmtMoney(p.deposit)}` : ""}`;
}

function renderAiOpsFloatMessages() {
  const box = document.getElementById("ai-ops-messages");
  if (!box) return;
  box.innerHTML = state.aiOpsMessages.map((m, mIdx) => {
    const proposalsHtml = (m.proposals || []).map((p, pIdx) => {
      const key = `${mIdx}_${pIdx}`;
      const busy = state.aiOpsExecutingIdx === key;
      const done = Boolean(p._done);
      return `
        <div class="mt-2 p-2.5 rounded-xl border ${done ? "bg-emerald-50 border-emerald-200" : "bg-white border-slate-200"} text-slate-800 space-y-1.5">
          <div class="text-[11px] font-semibold">${escapeHtml(describeAiProposal(p))}</div>
          ${done
            ? `<div class="text-[10px] text-emerald-700 font-bold">✓ ${escapeHtml(p._resultText || "Đã thực thi")}</div>`
            : `<button type="button" ${busy ? "disabled" : ""} onclick="executeAiOpsProposal(${mIdx}, ${pIdx})"
                class="w-full py-1.5 bg-[#0876C9] hover:bg-[#065E9E] disabled:opacity-50 text-white rounded-lg text-[11px] font-semibold">
                ${busy ? "Đang thực thi..." : "Xác nhận thực thi"}
              </button>`}
        </div>
      `;
    }).join("");
    return `
      <div class="flex ${m.role === "user" ? "justify-end" : "justify-start"}">
        <div class="max-w-[90%] rounded-2xl px-3 py-2 text-xs whitespace-pre-line ${m.role === "user" ? "bg-[#0876C9] text-white" : "bg-white border border-slate-200 text-slate-800 shadow-2xs"}">
          <div>${escapeHtml(m.text)}</div>
          ${proposalsHtml}
        </div>
      </div>
    `;
  }).join("");
  box.scrollTop = box.scrollHeight;
}

function pushAiOpsAssistant(text, extra = {}) {
  state.aiOpsMessages.push({ role: "assistant", text, ...extra });
  speakAiOpsText(text);
}

// ============================================================
// TRỢ LÝ AI QUẢN TRỊ: số liệu tính tại chỗ, phân tích mở bằng Gemini
// ============================================================
const AI_CHIPS = ["Tổng quan hôm nay", "Việc cần xử lý", "Doanh thu tháng này", "Khách đến hôm nay", "Tồn kho sắp hết", "Gợi ý tăng doanh thu"];
const aiIsManager = () => ["admin", "manager"].includes(state.currentUser?.role);

function aiPeriod(q) {
  const now = new Date();
  const day = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const month = (n) => new Date(now.getFullYear(), now.getMonth() + n, 1).getTime();
  if (q.includes("thang truoc")) return { label: "tháng trước", from: month(-1), to: month(0), prev: month(-2) };
  if (q.includes("thang")) return { label: "tháng này", from: month(0), to: Date.now() + 1, prev: month(-1) };
  const today = day(now);
  if (q.includes("tuan") || q.includes("7 ngay")) return { label: "7 ngày qua", from: today - 6 * 86400000, to: Date.now() + 1, prev: today - 13 * 86400000 };
  if (q.includes("hom qua")) return { label: "hôm qua", from: today - 86400000, to: today, prev: today - 2 * 86400000 };
  return { label: "hôm nay", from: today, to: Date.now() + 1, prev: today - 86400000 };
}

function aiFinance(from, to) {
  const bills = Object.values(state.invoices || {}).filter((i) => i.checkoutAt >= from && i.checkoutAt < to);
  const sum = (list, f) => list.reduce((t, x) => t + Number(f(x) || 0), 0);
  const flows = Object.values(state.cashflow || {}).filter((f) => f.createdAt >= from && f.createdAt < to);
  const by = (key) => bills.reduce((m, i) => { const k = i[key] || "Khác"; m[k] = (m[k] || 0) + Number(i.total || 0) + Number(i.deposit || 0); return m; }, {});
  return {
    bills: bills.length, revenue: sum(bills, (i) => Number(i.total || 0) + Number(i.deposit || 0)),
    room: sum(bills, (i) => i.roomTotal), service: sum(bills, (i) => i.serviceTotal),
    discount: sum(bills, (i) => Number(i.discountAmount || 0) + Number(i.voucherAmount || 0)),
    cashIn: sum(flows.filter((f) => f.type === "in"), (f) => f.amount), cashOut: sum(flows.filter((f) => f.type === "out"), (f) => f.amount),
    byPayment: by("payMethod"), bySource: by("source")
  };
}

function aiStatus() {
  const today = toISODate(new Date());
  const rooms = Object.values(state.rooms || {});
  const of = (s) => rooms.filter((r) => r.status === s).map((r) => r.number);
  const pending = Object.values(state.bookings || {}).filter((b) => b.status === "pending");
  return {
    total: rooms.length, available: of("available"), occupied: of("occupied"), dirty: of("dirty"), maintenance: of("maintenance"),
    arrivals: pending.filter((b) => b.checkInDate === today),
    lateArrivals: pending.filter((b) => b.checkInDate < today),
    tomorrow: pending.filter((b) => b.checkInDate === addDaysISO(today, 1)),
    overdue: rooms.filter((r) => r.status === "occupied" && new Date(r.currentStay?.declaration?.[0]?.to || r.currentStay?.lockAccess?.endDate || 8.64e15) < Date.now()).map((r) => r.number),
    lowStock: Object.values(state.services || {}).filter((s) => s.stock !== undefined && Number(s.stock) <= Number(s.minStock ?? 5)).map((s) => `${s.name} (còn ${s.stock})`)
  };
}

const aiBookingLines = (list) => list.map((b) => `• P.${b.roomNumber} – ${b.guestName}${b.phone ? ` (${b.phone})` : ""}`).join("\n") || "• Không có";

function aiAlerts(s) {
  const items = [
    s.overdue.length && `• Quá giờ trả: P.${s.overdue.join(", P.")}`,
    s.lateArrivals.length && `• ${s.lateArrivals.length} booking quá ngày nhận chưa xử lý`,
    s.arrivals.length && `• ${s.arrivals.length} khách chờ nhận phòng hôm nay`,
    s.dirty.length && `• Cần dọn: P.${s.dirty.join(", P.")}`,
    s.maintenance.length && `• Đang bảo trì: P.${s.maintenance.join(", P.")}`,
    s.lowStock.length && `• Sắp hết hàng: ${s.lowStock.join(", ")}`
  ].filter(Boolean);
  return items.join("\n") || "• Không có việc tồn đọng";
}

function aiFinanceText(q) {
  if (!aiIsManager()) return "Số liệu tài chính chỉ dành cho quản trị viên và quản lý.";
  const p = aiPeriod(q);
  const a = aiFinance(p.from, p.to);
  // So với cùng độ dài thời gian của kỳ liền trước
  const b = aiFinance(p.prev, Math.min(p.from, p.prev + (p.to - p.from)));
  const change = b.revenue ? `${a.revenue >= b.revenue ? "▲" : "▼"} ${Math.abs(Math.round((a.revenue / b.revenue - 1) * 100))}% so với kỳ trước` : "kỳ trước chưa có doanh thu";
  const list = (m) => Object.entries(m).sort((x, y) => y[1] - x[1]).map(([k, v]) => `• ${k}: ${fmtMoney(v)}`).join("\n") || "• Chưa có";
  return `Tài chính ${p.label}\nDoanh thu: ${fmtMoney(a.revenue)} (${a.bills} hóa đơn)\n${change}\nTiền phòng ${fmtMoney(a.room)} • Dịch vụ ${fmtMoney(a.service)} • Giảm giá ${fmtMoney(a.discount)}\nThực thu ${fmtMoney(a.cashIn)} • Chi ${fmtMoney(a.cashOut)} • Chênh lệch ${fmtMoney(a.cashIn - a.cashOut)}\n\nTheo thanh toán:\n${list(a.byPayment)}\n\nTheo nguồn khách:\n${list(a.bySource)}`;
}

async function aiAsk(prompt) {
  const cfg = state.aiConfig || {};
  if (cfg.provider !== "gemini" || !cfg.apiKey || cfg.enabled === false) return "Để hỏi phân tích, tư vấn, anh/chị chọn Gemini và nhập API key ở menu “Cấu hình Chatbox AI”. Các nút hỏi nhanh bên dưới vẫn dùng được.";
  // Chỉ gửi số liệu tổng hợp, không gửi tên, SĐT hay giấy tờ của khách
  const s = aiStatus();
  const data = { ngay: toISODate(new Date()), phong: { tong: s.total, trong: s.available.length, dangO: s.occupied.length, canDon: s.dirty.length, baoTri: s.maintenance.length }, khachChoNhanHomNay: s.arrivals.length, hangSapHet: s.lowStock, bangGia: Object.values(state.rooms).map((r) => ({ hang: r.type, ngay: r.priceDay, gio: r.priceHour })) };
  if (aiIsManager()) {
    const now = Date.now();
    data.taiChinh30Ngay = aiFinance(now - 30 * 86400000, now);
    data.taiChinh30NgayTruoc = aiFinance(now - 60 * 86400000, now - 30 * 86400000);
  }
  const model = cfg.model || "gemini-2.5-flash";
  const contents = state.aiOpsMessages.slice(-5).map((m) => ({ role: m.role === "user" ? "user" : "model", parts: [{ text: m.text }] }));
  // Hiện chữ dần trong lúc chờ để không phải đợi cả câu trả lời
  const draft = { role: "assistant", text: "Đang phân tích..." };
  state.aiOpsMessages.push(draft);
  renderAiOpsFloatMessages();
  let answer = "";
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(cfg.apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(30000),
      body: JSON.stringify({
        system_instruction: { parts: [{ text: "Bạn là trợ lý quản trị khách sạn. Trả lời tiếng Việt, tối đa 8 dòng, không dùng markdown. Chỉ dựa trên dữ liệu JSON được cung cấp; thiếu dữ liệu thì nói rõ, không bịa số. Bạn không tự thực hiện được thao tác nào.\nDỮ LIỆU: " + JSON.stringify(data) }] },
        contents,
        // Tắt bước suy nghĩ của dòng 2.5 Flash để trả lời nhanh
        ...(/2\.5-flash/.test(model) ? { generationConfig: { thinkingConfig: { thinkingBudget: 0 } } } : {})
      })
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error?.message || res.status);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const parts = JSON.parse(line.slice(5)).candidates?.[0]?.content?.parts || [];
        answer += parts.map((p) => p.text || "").join("");
      }
      if (answer) { draft.text = answer; renderAiOpsFloatMessages(); }
    }
    return answer || "Gemini không trả lời, anh/chị thử hỏi lại.";
  } catch (err) {
    return answer ? `${answer}\n(Bị ngắt giữa chừng: ${err.message})` : `Không gọi được Gemini: ${err.message}`;
  } finally {
    state.aiOpsMessages.splice(state.aiOpsMessages.indexOf(draft), 1);
  }
}

async function aiAdminAnswer(prompt) {
  const q = plainText(prompt);
  // Đặt phòng và hỏi phòng trống để luồng sẵn có xử lý
  if (/dat (phong|p\b|\d)|giu phong|booking moi|phong trong|con phong|trong khong/.test(q)) return "";
  const s = aiStatus();
  if (/goi y|tu van|phan tich|vi sao|tai sao|lam sao|nen |du bao/.test(q)) return aiAsk(prompt);
  if (/tong quan|tong ket|bao cao ngay|tinh hinh/.test(q)) {
    const money = aiIsManager() ? `\nDoanh thu hôm nay: ${fmtMoney(aiFinance(aiPeriod("").from, Date.now() + 1).revenue)}` : "";
    return `Tổng quan ${toISODate(new Date()).split("-").reverse().join("/")}\nCông suất: ${s.total ? Math.round((s.occupied.length / s.total) * 100) : 0}% (${s.occupied.length}/${s.total}) • Trống ${s.available.length}${money}\n\nViệc cần xử lý:\n${aiAlerts(s)}`;
  }
  if (/can xu ly|canh bao|viec can lam|luu y/.test(q)) return `Việc cần xử lý:\n${aiAlerts(s)}`;
  if (/doanh thu|loi nhuan|tai chinh|thu chi|bao cao/.test(q)) return aiFinanceText(q);
  if (/khach den|sap den|lich den|cho nhan/.test(q)) return `Khách đến hôm nay:\n${aiBookingLines(s.arrivals)}\n\nNgày mai:\n${aiBookingLines(s.tomorrow)}`;
  if (/ton kho|sap het|het hang/.test(q)) return `Hàng sắp hết:\n${s.lowStock.map((x) => `• ${x}`).join("\n") || "• Không có"}`;
  if (/cham soc|hen lien he/.test(q)) return aiIsManager() ? `Khách đến hẹn chăm sóc:\n${customerList().filter((g) => g.due).map((g) => `• ${g.name} ${g.phone}`).join("\n") || "• Không có"}` : "Danh sách chăm sóc chỉ dành cho quản lý.";
  return aiAsk(prompt);
}

window.submitAiOpsFloat = async (e) => {
  e.preventDefault();
  if (state.aiOpsBusy) return;
  const input = document.getElementById("ai-ops-input");
  const prompt = String(input?.value || "").trim();
  if (!prompt) return;
  input.value = "";
  state.aiOpsMessages.push({ role: "user", text: prompt });
  state.aiOpsBusy = true;
  const btn = document.getElementById("ai-ops-send-btn");
  if (btn) btn.disabled = true;
  renderAiOpsFloatMessages();

  try {
    const lower = prompt.toLowerCase();
    const snap = buildPmsSnapshotForAi();

    if (lower === "hủy" || lower === "huy" || lower === "reset" || lower === "làm lại") {
      state.aiOpsDraft = null;
      pushAiOpsAssistant("Đã hủy bản nháp hiện tại. Anh/chị cần hỗ trợ gì tiếp ạ?");
      return;
    }

    if (!state.aiOpsDraft) {
      const answer = await aiAdminAnswer(prompt);
      if (answer) {
        pushAiOpsAssistant(answer);
        return;
      }
    }

    const roomMatch = prompt.match(/\b(?:phòng|p\.?)\s*(\d{3,4})\b/i) || (state.aiOpsDraft?.step === "room" ? prompt.match(/\b(\d{3,4})\b/) : null);
    const phoneMatch = prompt.match(/\b(0\d{8,10})\b/);
    const depositMatch = prompt.match(/(?:cọc|đặt cọc)\s*([0-9.,]+\s*(?:k|tr|trieu|triệu|nghìn|nghin|đ|vnd)?)/i);
    const dates = extractSmartDateRange(prompt);
    const guestName = extractSmartGuestName(prompt, state.aiOpsDraft?.step === "guestName");
    const skipPhone = state.aiOpsDraft?.step === "phone" && /bỏ qua|bo qua|không có|ko có|chưa có/i.test(lower);

    if (lower.includes("tổng kết") || lower.includes("báo cáo") || lower.includes("doanh thu")) {
      pushAiOpsAssistant(
        `Hôm nay (${snap.todayISO}):\n• Phòng trống: ${snap.availableCount} (${snap.availableRooms.join(", ") || "hết"})\n• Đang có khách: ${snap.occupiedRooms.length}\n• Chờ dọn: ${snap.dirtyRooms.length}\n• Đặt trước chờ nhận: ${snap.pendingBookings.length}\n• Thu / Chi hôm nay: ${fmtMoney(snap.todayIncome)} / ${fmtMoney(snap.todayExpense)}`
      );
      return;
    }

    const isCheckAvail = /kiểm tra|còn trống|trống không|phòng trống|còn phòng/i.test(lower) && !/đặt\s+(?:phòng|p)/i.test(lower);
    if (isCheckAvail) {
      const startISO = dates.checkInDate || snap.todayISO;
      const endISO = dates.checkOutDate || addDaysISO(startISO, 1);
      const avail = getAvailableRoomsContext(startISO, endISO);
      const roomList = avail.length
        ? avail.map((r) => `• P.${r.number} (${r.type}) - ${fmtMoney(r.priceDay)}/ngày`).join("\n")
        : "Không còn phòng trống nào trong khoảng ngày này.";
      pushAiOpsAssistant(
        `Kiểm tra phòng trống từ ${startISO} → ${endISO}:\n${avail.length ? `Còn ${avail.length} phòng trống:\n` : ""}${roomList}\n\nAnh/chị muốn đặt phòng nào thì nhắn số phòng (VD: "đặt P.${avail[0]?.number || "201"}") nhé ạ!`
      );
      return;
    }

    const isStartingBooking = /đặt\s*(?:phòng|p\.?|\d)|booking|giữ phòng/i.test(lower);
    const isCorrecting = /không phải|ko phải|sửa|đổi tên|tên là/i.test(lower);
    if (!state.aiOpsDraft && (isStartingBooking || isCorrecting)) {
      const lastProp = [...state.aiOpsMessages].reverse().find((m) => m.proposals?.length)?.proposals?.[0];
      if (isCorrecting && lastProp && !lastProp._done) {
        state.aiOpsDraft = { ...lastProp, step: "" };
      } else {
        state.aiOpsDraft = {
          type: "create_booking",
          roomNumber: "",
          guestName: "",
          phone: "",
          checkInDate: "",
          checkOutDate: "",
          deposit: 0,
          depositMethod: "Chuyển khoản",
          collectDepositNow: false,
          step: ""
        };
      }
    }

    if (state.aiOpsDraft) {
      const d = state.aiOpsDraft;
      if (roomMatch) d.roomNumber = roomMatch[1];
      if (guestName) d.guestName = guestName;
      if (phoneMatch) d.phone = phoneMatch[1];
      else if (skipPhone) d.phone = "Không có";
      if (dates.checkInDate) {
        d.checkInDate = dates.checkInDate;
        d.checkOutDate = dates.checkOutDate || addDaysISO(dates.checkInDate, 1);
      }
      if (depositMatch) {
        d.deposit = parseVietnameseAmount(depositMatch[1]);
        d.depositAsked = true;
        d.collectDepositNow = d.deposit > 0;
      } else if (d.step === "deposit") {
        if (/bỏ qua|bo qua|không cọc|ko cọc|chưa cọc|0\s*đ?$/i.test(lower)) {
          d.deposit = 0;
          d.depositAsked = true;
          d.collectDepositNow = false;
        } else {
          const amt = parseVietnameseAmount(prompt);
          if (amt > 0) {
            d.deposit = amt;
            d.depositAsked = true;
            d.collectDepositNow = true;
          }
        }
      }

      if (!d.checkInDate) {
        d.step = "dates";
        pushAiOpsAssistant(`Dạ${d.roomNumber ? ` đặt P.${d.roomNumber}` : ""}. Khách dự kiến ở từ ngày nào đến ngày nào ạ?`);
        return;
      }

      if (!d.roomNumber) {
        d.step = "room";
        const avail = getAvailableRoomsContext(d.checkInDate, d.checkOutDate);
        const list = avail.slice(0, 6).map((r) => `• P.${r.number} (${r.type}) - ${fmtMoney(r.priceDay)}/ngày`).join("\n");
        pushAiOpsAssistant(
          avail.length
            ? `Từ ${d.checkInDate} → ${d.checkOutDate} còn trống:\n${list}\nAnh/chị chọn phòng số mấy ạ?`
            : `Rất tiếc từ ${d.checkInDate} → ${d.checkOutDate} đã hết phòng trống. Anh/chị đổi ngày khác giúp em nhé!`
        );
        return;
      }

      const roomKey = findRoomKeyByNumber(d.roomNumber);
      const roomObj = roomKey ? state.rooms[roomKey] : null;
      if (!roomObj) {
        d.roomNumber = "";
        d.step = "room";
        pushAiOpsAssistant("Không tìm thấy phòng đó trong hệ thống. Anh/chị nhập lại số phòng (VD: 201) ạ.");
        return;
      }

      const check = checkRoomAvailabilityForRange(roomObj, d.checkInDate, d.checkOutDate);
      if (!check.available) {
        const oldRoom = d.roomNumber;
        d.roomNumber = "";
        d.step = "room";
        const alt = getAvailableRoomsContext(d.checkInDate, d.checkOutDate).slice(0, 4);
        pushAiOpsAssistant(
          `P.${oldRoom} không trống (${check.reason}).\nGợi ý phòng trống thay thế:\n${alt.map((r) => `• P.${r.number} (${r.type}) - ${fmtMoney(r.priceDay)}/ngày`).join("\n") || "Không còn phòng trống."}\nAnh/chị đổi sang phòng nào ạ?`
        );
        return;
      }

      if (!d.guestName) {
        d.step = "guestName";
        pushAiOpsAssistant(`Dạ P.${d.roomNumber} (${d.checkInDate} → ${d.checkOutDate}) còn trống! Cho em xin tên khách đặt phòng ạ?`);
        return;
      }

      if (!d.phone) {
        d.step = "phone";
        pushAiOpsAssistant(`Đã ghi nhận khách ${d.guestName}. Cho em xin số điện thoại hoặc nói "bỏ qua" ạ?`);
        return;
      }

      if (!d.depositAsked) {
        d.step = "deposit";
        pushAiOpsAssistant("Khách có đặt cọc trước không ạ? Nói số tiền (VD: 500k) hoặc nói \"bỏ qua\".");
        return;
      }

      const proposal = {
        type: "create_booking",
        roomNumber: d.roomNumber,
        guestName: d.guestName,
        phone: d.phone === "Không có" ? "" : d.phone,
        checkInDate: d.checkInDate,
        checkOutDate: d.checkOutDate,
        deposit: Number(d.deposit || 0),
        depositMethod: d.depositMethod || "Chuyển khoản",
        collectDepositNow: Boolean(d.collectDepositNow)
      };
      state.aiOpsDraft = null;
      pushAiOpsAssistant("Đã đủ thông tin! Anh/chị kiểm tra lại và bấm xác nhận đặt phòng nhé:", { proposals: [proposal] });
      return;
    }

    pushAiOpsAssistant(
      "Em có thể giúp anh/chị:\n• Kiểm tra phòng trống (VD: \"còn phòng trống 25-27 không?\")\n• Đặt phòng từng bước (bấm Mic hoặc gõ \"đặt phòng\")\n• Tổng kết hôm nay"
    );
  } finally {
    state.aiOpsBusy = false;
    if (btn) btn.disabled = false;
    renderAiOpsFloatMessages();
  }
};

window.executeAiOpsProposal = async (msgIdx, propIdx) => {
  const msg = state.aiOpsMessages[msgIdx];
  const p = msg?.proposals?.[propIdx];
  if (!p || p._done || state.aiOpsExecutingIdx !== null) return;
  const key = `${msgIdx}_${propIdx}`;
  state.aiOpsExecutingIdx = key;
  renderAiOpsFloatMessages();
  try {
    if (p.type === "check_in") {
      const roomKey = findRoomKeyByNumber(p.roomNumber);
      if (!roomKey) throw new Error(`Không tìm thấy phòng P.${p.roomNumber}`);
      const b = p.bookingId ? state.bookings[p.bookingId] : null;
      const room = await performCheckInRoom({
        roomId: roomKey,
        bookingId: b ? p.bookingId : null,
        guestName: p.guestName || b?.guestName || "Khách",
        phone: p.phone || b?.phone || "",
        cccd: b?.cccd || "",
        rentType: p.rentType || "day",
        deposit: Number(p.deposit ?? b?.deposit ?? 0),
        depositMethod: p.depositMethod || "Tiền mặt"
      });
      p._done = true;
      p._resultText = `Đã nhận phòng P.${room.number}`;
      showToast(p._resultText);
    } else {
      const created = await createBookingRecord({
        guestName: p.guestName || "Khách",
        phone: p.phone || "",
        roomNumber: p.roomNumber,
        checkInDate: p.checkInDate || toISODate(new Date()),
        checkOutDate: p.checkOutDate || addDaysISO(toISODate(new Date()), 1),
        deposit: Number(p.deposit || 0),
        depositMethod: p.depositMethod || "Chuyển khoản",
        collectDepositNow: Boolean(p.collectDepositNow && Number(p.deposit || 0) > 0),
        source: "ai_ops_assistant"
      });
      p._done = true;
      p._resultText = `Đã đặt P.${created.roomNumber} (${created.checkInDate} → ${created.checkOutDate})`;
      showToast(p._resultText);
    }
  } catch (err) {
    showToast("Lỗi thực thi: " + err.message, "error");
  } finally {
    state.aiOpsExecutingIdx = null;
    renderAiOpsFloatMessages();
  }
};

// Xuất biến & hàm dùng chung cho mobile.html
window.state = state;
window.renderAll = renderAll;

window.loginPms = async (email, password) => {
  const form = document.createElement("form");
  const u = document.createElement("input");
  u.name = "username";
  u.value = email;
  const p = document.createElement("input");
  p.name = "password";
  p.value = password;
  form.append(u, p);

  await window.submitLogin({
    preventDefault() {},
    target: form
  });

  if (!state.currentUser) {
    throw new Error("Sai tài khoản hoặc mật khẩu");
  }
  return state.currentUser;
};

window.logoutPms = window.logoutUser;

// Khởi chạy
function ensureIssueAlertBannerDom() {
  if (document.getElementById("hk-issue-alert-bar")) return;
  const firstTab = document.querySelector(".tab-panel");
  const host = firstTab?.parentElement;
  if (!host) return;
  const bar = document.createElement("div");
  bar.id = "hk-issue-alert-bar";
  bar.className = "hidden mb-3";
  host.insertBefore(bar, firstTab);
}
function renderIssueAlertBanner() {
  ensureIssueAlertBannerDom();
  const bar = document.getElementById("hk-issue-alert-bar");
  if (!bar) return;

  if (!state.currentUser) {
    bar.className = "hidden mb-3";
    bar.innerHTML = "";
    return;
  }

  const issues = Object.entries(state.rooms || {})
    .map(([id, r]) => ({ id, room: r, hk: getRoomHkMeta(id, r) }))
    .filter(({ room, hk }) => room.status === "maintenance" || hk.taskStatus === "issue");

  if (!issues.length) {
    bar.className = "hidden mb-3";
    bar.innerHTML = "";
    return;
  }

  const unackedCount = issues.filter(({ hk }) => !hk.ackedAt).length;
  const chips = issues.slice(0, 4).map(({ id, room, hk }) => {
    const ackTag = hk.ackedAt
      ? `<span class="px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-700 text-[10px]">Đã nhận</span>`
      : `<span class="px-1.5 py-0.2 rounded bg-rose-100 text-rose-700 text-[10px]">Mới</span>`;
    const doneBtn = room.status === "maintenance"
      ? `<button type="button" onclick="resolveHousekeepingIssue('${escapeHtml(id)}', 'dirty')" class="px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-semibold">Xong (Dọn)</button>`
      : `<button type="button" onclick="resolveHousekeepingIssue('${escapeHtml(id)}', 'available')" class="px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-semibold">Đã xử lý</button>`;
    return `
      <div class="inline-flex items-center gap-1 rounded-lg bg-white border border-rose-200 px-2 py-1 text-xs text-rose-900">
        <button type="button"
          onclick="switchTab('housekeeping'); setHousekeepingSubTab('detail'); openHousekeepingModal('${escapeHtml(id)}')"
          class="font-semibold hover:underline inline-flex items-center gap-1">
          <i class="fa-solid fa-wrench text-rose-600"></i>
          <span>P.${escapeHtml(room.number)}${hk.issueCategory ? ` • ${escapeHtml(hk.issueCategory)}` : ""}</span>
        </button>
        ${ackTag}
        ${!hk.ackedAt ? `<button type="button" onclick="ackHousekeepingIssue('${escapeHtml(id)}')" class="ml-1 px-1.5 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-semibold">Đã tiếp nhận</button>` : ""}
        ${doneBtn}
      </div>
    `;
  }).join("");

  const extra = issues.length > 4 ? `<span class="text-xs font-semibold text-rose-700">+${issues.length - 4} phòng</span>` : "";

  bar.className = "mb-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-2xs";
  bar.innerHTML = `
    <div class="flex flex-wrap items-center gap-2">
      <span class="inline-flex items-center gap-1.5 text-xs font-extrabold text-rose-700 uppercase">
        <i class="fa-solid fa-triangle-exclamation"></i>
        Sự cố cần lễ tân nắm (${issues.length}${unackedCount ? ` • ${unackedCount} chưa nhận` : ""}):
      </span>
      ${chips}
      ${extra}
    </div>
    <button type="button"
      onclick="setHousekeepingFilter('issue'); switchTab('housekeeping'); setHousekeepingSubTab('detail');"
      class="text-xs font-bold text-rose-700 hover:underline shrink-0">
      Xem tất cả →
    </button>
  `;
}
window.resolveHousekeepingIssue = async (roomId, nextRoomStatus = "available") => {
  const room = state.rooms?.[roomId];
  if (!room) return;
  const actor = getActorMeta();
  const now = Date.now();
  const prevHk = state.housekeeping?.[roomId] || {};

  const updates = {
    [`pms/housekeeping/${roomId}`]: {
      ...prevHk,
      roomNumber: room.number,
      taskStatus: "done",
      priority: "normal",
      issueCategory: "",
      note: "",
      requestedAt: null,
      reportedAt: null,
      ackedAt: now,
      ackedBy: actor.createdByName || "Lễ tân",
      resolvedAt: now,
      resolvedBy: actor.createdByName || "Lễ tân",
      updatedAt: now
    }
  };

  if (room.status === "maintenance") {
    updates[`pms/rooms/${roomId}/status`] =
      nextRoomStatus === "dirty" ? "dirty" : "available";
  }

  try {
    await update(ref(db), updates);
    renderIssueAlertBanner();
    showToast(`Đã xác nhận xử lý xong sự cố P.${room.number}`);
  } catch (err) {
    showToast("Lỗi đóng sự cố: " + err.message, "error");
  }
};
window.ackHousekeepingIssue = async (roomId) => {
  const room = state.rooms?.[roomId];
  if (!room) return;
  const actor = getActorMeta();
  const now = Date.now();
  const prevHk = state.housekeeping?.[roomId] || {};
  try {
    await update(ref(db, `pms/housekeeping/${roomId}`), {
      ...prevHk,
      roomNumber: room.number,
      ackedAt: now,
      ackedBy: actor.createdByName || "Lễ tân",
      updatedAt: now
    });
    showToast(`Lễ tân đã tiếp nhận sự cố P.${room.number}`);
  } catch (err) {
    showToast("Lỗi xác nhận sự cố: " + err.message, "error");
  }
};

// Đồng hồ header
const HK_CHECKLIST_ITEMS = [
  { key: "linen", label: "Thay ga, vỏ gối & khăn" },
  { key: "bathroom", label: "Vệ sinh nhà tắm & gương" },
  { key: "minibar", label: "Kiểm kê & bổ sung Minibar" },
  { key: "floor", label: "Hút bụi, lau sàn & đổ rác" }
];
const HK_ISSUE_CATEGORIES = [
  "Điện / Đèn / Ổ cắm",
  "Nước / Vòi sen / Thoát sàn",
  "Điều hòa / Quạt / Remote",
  "Khóa cửa / Thẻ từ / An ninh",
  "Nội thất / Giường / Rèm",
  "TV / Wi-Fi / Minibar",
  "Thiếu đồ / Vệ sinh phát sinh",
  "Khác"
];
function getHousekeepingStaffList() {
  return Object.entries(state.staff || {})
    .filter(([, s]) => s && s.active !== false && (s.role === "housekeeping" || s.role === "manager" || s.role === "admin"))
    .map(([id, s]) => ({ id, name: s.name || s.username || id, role: s.role }));
}
function getRoomHkMeta(roomId, room) {
  const raw = state.housekeeping?.[roomId] || {};
  let taskStatus = raw.taskStatus || "done";
  if (room?.status === "dirty" && taskStatus !== "in_progress" && taskStatus !== "issue") {
    taskStatus = "pending";
  } else if (room?.status === "maintenance" && taskStatus !== "issue") {
    taskStatus = "issue";
  } else if (room?.status === "available" && taskStatus === "pending") {
    taskStatus = "done";
  }

  return {
    taskStatus,
    priority: raw.priority || (room?.status === "dirty" ? "urgent" : "normal"),
    issueCategory: raw.issueCategory || "",
    assignedTo: raw.assignedTo || "",
    assignedName: raw.assignedName || "",
    note: raw.note || "",
    checklist: raw.checklist || {},
    startedAt: raw.startedAt || null,
    lastCleanedAt: raw.lastCleanedAt || null,
    cleanedBy: raw.cleanedBy || "",
    ackedAt: raw.ackedAt || null,
    ackedBy: raw.ackedBy || "",
    updatedAt: raw.updatedAt || null
  };
}
function getRoomShiftMeta(room, hk, schedule, now = new Date()) {
  const todayISO = toISODate(now);
  const cleanedISO = hk.lastCleanedAt ? toISODate(new Date(hk.lastCleanedAt)) : "";
  const isMorning = Number(room.floor || 1) <= 2;
  const windowStr = isMorning
    ? (schedule.morningWindow || "09:00 - 12:00")
    : (schedule.afternoonWindow || "13:30 - 16:00");

  const [startStr, endStr] = windowStr.split("-").map((s) => s.trim());
  const toMin = (t) => {
    const [h, m] = String(t || "0:0").split(":").map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const curMin = now.getHours() * 60 + now.getMinutes();
  const cleanedToday = cleanedISO === todayISO;

  if (room.status !== "occupied") return { windowStr, state: "ready", cleanedToday };
  if (hk.taskStatus === "pending" || hk.taskStatus === "in_progress") {
    return { windowStr, state: "requested", cleanedToday };
  }
  if (cleanedToday) return { windowStr, state: "done_today", cleanedToday };
  if (curMin >= toMin(endStr)) return { windowStr, state: "overdue", cleanedToday };
  if (curMin >= toMin(startStr)) return { windowStr, state: "due", cleanedToday };
  return { windowStr, state: "upcoming", cleanedToday };
}
window.setHousekeepingSubTab = (tab) => {
  state.housekeepingSubTab = ["schedule", "status", "detail"].includes(tab) ? tab : "schedule";
  renderHousekeeping();
};
window.requestRoomHousekeeping = (roomId) => {
  const room = state.rooms?.[roomId];
  if (!room) return;
  const hk = getRoomHkMeta(roomId, room);
  const isRequested = hk.taskStatus === "pending" || hk.taskStatus === "in_progress";

  if (isRequested) {
    openModal(`Hủy yêu cầu dọn • P.${room.number}`, `
      <div class="space-y-4 text-sm">
        <p class="text-slate-600">
          Phòng <b>P.${escapeHtml(room.number)}</b> đang ở trạng thái <b>${hk.taskStatus === "in_progress" ? "Đang dọn" : "Chờ dọn"}</b>. Bạn muốn hủy yêu cầu dọn phòng này (khách đổi ý hoặc bấm nhầm)?
        </p>
        <div class="flex justify-end gap-2 pt-2 border-t border-slate-100">
          <button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl">Không</button>
          <button type="button" onclick="cancelRoomHousekeeping('${escapeHtml(roomId)}')" class="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-semibold">
            Hủy yêu cầu dọn
          </button>
        </div>
      </div>
    `);
    return;
  }

  const isOccupied = room.status === "occupied";
  openModal(`Yêu cầu dọn phòng • P.${room.number}`, `
    <form onsubmit="submitRoomHousekeepingRequest(event, '${escapeHtml(roomId)}')" class="space-y-3 text-sm">
      <div>
        <label class="block text-slate-600 mb-1">Mức ưu tiên</label>
        <select name="priority" class="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white">
          <option value="normal" ${isOccupied ? "selected" : ""}>Thường</option>
          <option value="urgent" ${!isOccupied ? "selected" : ""}>Gấp (khách chờ)</option>
          <option value="vip">VIP</option>
        </select>
      </div>
      <div>
        <label class="block text-slate-600 mb-1">Ghi chú yêu cầu</label>
        <textarea name="note" rows="3" placeholder="VD: Khách nhờ thay khăn, dọn phòng trước 14:00..." class="w-full px-3 py-2 border border-slate-200 rounded-xl">${escapeHtml(isOccupied ? "Khách yêu cầu dọn phòng" : "Yêu cầu dọn phòng")}</textarea>
      </div>
      <div class="flex justify-end gap-2 pt-3 border-t border-slate-100">
        <button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl">Đóng</button>
        <button type="submit" class="px-5 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-semibold">
          Gửi yêu cầu dọn
        </button>
      </div>
    </form>
  `);
};
window.submitRoomHousekeepingRequest = async (e, roomId) => {
  e.preventDefault();
  const room = state.rooms?.[roomId];
  if (!room) return;
  const fd = new FormData(e.target);
  const priority = String(fd.get("priority") || "normal");
  const note = String(fd.get("note") || "").trim() || "Yêu cầu dọn phòng";
  const actor = getActorMeta();
  const now = Date.now();
  const prevHk = state.housekeeping?.[roomId] || {};

  try {
    await update(ref(db, `pms/housekeeping/${roomId}`), {
      ...prevHk,
      roomNumber: room.number,
      taskStatus: "pending",
      priority,
      note,
      requestedAt: now,
      requestedBy: actor.createdByName || "Lễ tân",
      updatedAt: now
    });
    await sendTelegramAlert(`🧹 Yêu cầu buồng phòng P.${room.number} (${priority}): ${note}`);
    closeModal();
    showToast(`Đã gửi yêu cầu dọn P.${room.number}`);
  } catch (err) {
    showToast("Lỗi gửi yêu cầu dọn phòng: " + err.message, "error");
  }
};
window.cancelRoomHousekeeping = async (roomId) => {
  const room = state.rooms?.[roomId];
  if (!room) return;
  const now = Date.now();
  const prevHk = state.housekeeping?.[roomId] || {};

  try {
    await update(ref(db, `pms/housekeeping/${roomId}`), {
      ...prevHk,
      roomNumber: room.number,
      taskStatus: "done",
      priority: "normal",
      note: "",
      requestedAt: null,
      updatedAt: now
    });
    closeModal();
    showToast(`Đã hủy yêu cầu dọn P.${room.number}`);
  } catch (err) {
    showToast("Lỗi hủy yêu cầu dọn: " + err.message, "error");
  }
};
window.setHousekeepingFilter = (filter) => {
  state.housekeepingFilter = filter;
  document.querySelectorAll(".hk-filter-btn").forEach((btn) => {
    const active = btn.dataset.hkFilter === filter;
    btn.classList.toggle("ring-2", active);
    btn.classList.toggle("ring-slate-400", active);
  });
  renderHousekeeping();
};
window.setHousekeepingFloor = (floor) => {
  state.housekeepingFloor = floor || "all";
  renderHousekeeping();
};
function renderHousekeeping() {
  const summaryEl = document.getElementById("housekeeping-summary");
  const listEl = document.getElementById("housekeeping-grid");
  const floorSelect = document.getElementById("hk-floor-filter");

  const activeSubTab = state.housekeepingSubTab || "schedule";
  const schedule = state.settings?.housekeepingSchedule || {
    morningWindow: "09:00 - 12:00",
    afternoonWindow: "13:30 - 16:00"
  };

  const roomEntries = Object.entries(state.rooms || {})
    .sort((a, b) => String(a[1].number).localeCompare(String(b[1].number)));

  if (floorSelect) {
    const floors = Array.from(new Set(roomEntries.map(([, r]) => String(r.floor || 1)))).sort((a, b) => a - b);
    const current = state.housekeepingFloor || "all";
    floorSelect.innerHTML = `<option value="all">Tất cả tầng</option>` + floors.map((f) =>
      `<option value="${escapeHtml(f)}" ${current === f ? "selected" : ""}>Tầng ${escapeHtml(f)}</option>`
    ).join("");
  }

  let dirtyCount = 0;
  let inProgressCount = 0;
  let occupiedCount = 0;
  let issueCount = 0;
  let readyCount = 0;

  const enriched = roomEntries.map(([id, r]) => {
    const hk = getRoomHkMeta(id, r);
    const shift = getRoomShiftMeta(r, hk, schedule);
    const isGuestRequested = r.status === "occupied" && hk.taskStatus === "pending";
    const isDirtyQueue = (r.status === "dirty" && hk.taskStatus === "pending") || isGuestRequested;
    const isInProgress = hk.taskStatus === "in_progress";
    const isIssue = r.status === "maintenance" || hk.taskStatus === "issue";
    const isReady = r.status === "available" && !isInProgress && !isIssue;

    if (isDirtyQueue) dirtyCount++;
    if (isInProgress) inProgressCount++;
    if (r.status === "occupied") occupiedCount++;
    if (isIssue) issueCount++;
    if (isReady) readyCount++;

    return { id, room: r, hk, shift, isGuestRequested, isDirtyQueue, isInProgress, isIssue, isReady };
  });

  if (summaryEl) {
    summaryEl.innerHTML = [
      ["Yêu cầu / Chờ dọn", dirtyCount, "fa-broom", "bg-amber-50 text-amber-700"],
      ["Đang dọn", inProgressCount, "fa-spinner", "bg-sky-50 text-sky-700"],
      ["Đang ở / Lịch ca", occupiedCount, "fa-bed", "bg-blue-50 text-blue-700"],
      ["Sự cố / Bảo trì", issueCount, "fa-triangle-exclamation", "bg-rose-50 text-rose-700"],
      ["Sẵn sàng đón khách", readyCount, "fa-circle-check", "bg-emerald-50 text-emerald-700"]
    ].map(([label, n, icon, cls]) => `
      <div class="bg-white border border-[#DCE8F3] rounded-xl p-3.5 flex items-center gap-3">
        <span class="w-10 h-10 rounded-lg flex items-center justify-center ${cls}"><i class="fa-solid ${icon}"></i></span>
        <div>
          <p class="text-2xl font-extrabold leading-none tabular-nums">${n}</p>
          <p class="text-xs text-slate-500 mt-1">${label}</p>
        </div>
      </div>
    `).join("");
  }

  if (!listEl) return;

  const filtered = enriched.filter(({ room, isDirtyQueue, isInProgress, isIssue, isReady }) => {
    if (state.housekeepingFloor !== "all" && String(room.floor || 1) !== String(state.housekeepingFloor)) {
      return false;
    }
    switch (state.housekeepingFilter) {
      case "dirty": return isDirtyQueue;
      case "in_progress": return isInProgress;
      case "occupied": return room.status === "occupied";
      case "issue": return isIssue;
      case "ready": return isReady;
      default: return true;
    }
  });

  const subTabsHtml = `
    <div class="flex flex-wrap items-center gap-2 border-b border-[#DCE8F3] pb-3">
      ${[
        ["schedule", "Lịch dọn", "fa-regular fa-calendar-check"],
        ["status", "Tình trạng buồng", "fa-solid fa-table-cells-large"],
        ["detail", "Chi tiết dọn phòng", "fa-solid fa-clipboard-list"]
      ].map(([key, label, icon]) => {
        const active = activeSubTab === key;
        return `
          <button type="button" onclick="setHousekeepingSubTab('${key}')"
            class="px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition ${active ? "bg-[#082C62] text-white shadow-sm" : "bg-white text-slate-600 border border-[#DCE8F3] hover:bg-slate-50"}">
            <i class="${icon}"></i><span>${label}</span>
          </button>
        `;
      }).join("")}
      <span class="ml-auto text-[11px] text-slate-500 hidden sm:inline">
        Ca sáng: ${escapeHtml(schedule.morningWindow)} • Ca chiều: ${escapeHtml(schedule.afternoonWindow)}
      </span>
    </div>
  `;

  if (!filtered.length) {
    listEl.innerHTML = `<div class="col-span-full space-y-4">${subTabsHtml}<div class="bg-white border border-dashed border-slate-300 rounded-2xl p-10 text-center text-slate-500 text-sm">Không có phòng nào khớp bộ lọc buồng phòng hiện tại.</div></div>`;
    return;
  }

  let bodyHtml = "";

  if (activeSubTab === "schedule") {
    const actionQueue = filtered.filter((x) => x.isDirtyQueue || x.isInProgress || x.isIssue);
    const dueOccupied = filtered.filter((x) => !actionQueue.includes(x) && x.room.status === "occupied");

    const shiftBadgeMap = {
      upcoming: `<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600">Sắp tới ca</span>`,
      due: `<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800">Tới ca dọn</span>`,
      overdue: `<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-100 text-rose-700">Quá ca</span>`,
      done_today: `<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-700">Đã dọn ca</span>`,
      requested: `<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800">Đang xử lý</span>`
    };

    const queueCards = actionQueue.map(({ id, room, hk, isGuestRequested, isInProgress, isIssue }) => `
      <div class="bg-white border ${isIssue ? "border-rose-200" : "border-amber-200"} rounded-2xl p-4 flex flex-col gap-3">
        <div class="flex items-start justify-between gap-2">
          <div>
            <span class="text-lg font-extrabold text-[#082C62] tabular-nums">P.${escapeHtml(room.number)}</span>
            <p class="text-xs text-slate-500">Tầng ${escapeHtml(room.floor || 1)} • ${escapeHtml(room.type || "Standard")}</p>
          </div>
          <span class="px-2 py-0.5 rounded-full text-xs font-semibold ${isIssue ? "bg-rose-100 text-rose-700" : isInProgress ? "bg-sky-100 text-sky-800" : "bg-amber-100 text-amber-800"}">
            ${isIssue ? "Sự cố" : isInProgress ? "Đang dọn" : isGuestRequested ? "Khách yêu cầu" : "Dirty (Checkout)"}
          </span>
        </div>
        ${hk.note ? `<p class="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">${escapeHtml(hk.note)}</p>` : ""}
        <div class="flex gap-1.5 pt-1">
          ${!isInProgress && !isIssue
            ? `<button type="button" onclick="startHousekeeping('${escapeHtml(id)}')" class="flex-1 py-1.5 bg-sky-600 hover:bg-sky-700 text-white rounded-lg text-xs font-semibold">Nhận dọn</button>`
            : ""}
          <button type="button" onclick="completeHousekeeping('${escapeHtml(id)}')" class="flex-1 py-1.5 bg-[#059669] hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold">Xong</button>
          <button type="button" onclick="openHousekeepingModal('${escapeHtml(id)}')" class="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold">Checklist</button>
        </div>
      </div>
    `).join("");

    const occRows = dueOccupied.map(({ id, room, hk, shift }) => `
      <div class="bg-white border border-[#DCE8F3] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div class="flex items-center gap-2">
            <span class="font-extrabold text-sm text-[#082C62] tabular-nums">P.${escapeHtml(room.number)}</span>
            ${shiftBadgeMap[shift.state] || ""}
            <span class="text-[11px] text-slate-500">Ca ${escapeHtml(shift.windowStr)}</span>
          </div>
          <p class="text-[11px] text-slate-500 mt-0.5">Tầng ${escapeHtml(room.floor || 1)} • ${escapeHtml(hk.assignedName || "Buồng phòng")}${hk.lastCleanedAt ? ` • Xong ${fmtTime(hk.lastCleanedAt).slice(0, 5)}` : ""}</p>
        </div>
        <div class="flex items-center gap-1.5">
          ${shift.state === "done_today"
            ? `<button type="button" onclick="requestRoomHousekeeping('${escapeHtml(id)}')" class="px-2.5 py-1 bg-slate-100 hover:bg-amber-50 text-slate-700 hover:text-amber-800 rounded-lg text-xs font-semibold">Dọn thêm</button>`
            : `<button type="button" onclick="requestRoomHousekeeping('${escapeHtml(id)}')" class="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-lg text-xs font-semibold">Đưa vào hàng chờ</button>`}
          <button type="button" onclick="completeHousekeeping('${escapeHtml(id)}')" class="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg text-xs font-semibold">Đánh dấu xong</button>
        </div>
      </div>
    `).join("");

    bodyHtml = `
      <section class="space-y-2.5">
        <h3 class="text-xs font-bold uppercase tracking-wider text-amber-800"><i class="fa-solid fa-bolt mr-1.5"></i>Cần xử lý ngay (${actionQueue.length})</h3>
        ${actionQueue.length
          ? `<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">${queueCards}</div>`
          : `<div class="bg-emerald-50/60 border border-emerald-200/80 rounded-xl px-4 py-3 text-xs text-emerald-800">Không có phòng nào chờ dọn gấp hoặc báo sự cố.</div>`}
      </section>
      <section class="space-y-2.5">
        <h3 class="text-xs font-bold uppercase tracking-wider text-slate-600"><i class="fa-regular fa-clock mr-1.5"></i>Lịch dọn cố định phòng đang ở (${dueOccupied.length})</h3>
        ${dueOccupied.length
          ? `<div class="space-y-2">${occRows}</div>`
          : `<div class="bg-white border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-500">Hiện không có phòng đang có khách trong bộ lọc này.</div>`}
      </section>
    `;
  }

  if (activeSubTab === "status") {
    const statusGrid = filtered.map(({ id, room, hk, isGuestRequested, isInProgress, isIssue }) => {
      const style = isIssue
        ? { bg: "bg-rose-50 border-rose-200", badge: "bg-rose-100 text-rose-700", label: "Sự cố / Bảo trì" }
        : isInProgress
          ? { bg: "bg-sky-50 border-sky-200", badge: "bg-sky-100 text-sky-800", label: "Đang dọn" }
          : room.status === "dirty" || isGuestRequested
            ? { bg: "bg-amber-50 border-amber-200", badge: "bg-amber-100 text-amber-800", label: isGuestRequested ? "Yêu cầu dọn" : "Chờ dọn" }
            : room.status === "occupied"
              ? { bg: "bg-blue-50 border-blue-200", badge: "bg-blue-100 text-blue-800", label: "Đang ở" }
              : { bg: "bg-emerald-50 border-emerald-200", badge: "bg-emerald-100 text-emerald-700", label: "Sẵn sàng" };

      return `
        <div class="rounded-xl border p-3 ${style.bg} flex flex-col justify-between gap-2">
          <div class="flex items-start justify-between gap-2">
            <div>
              <p class="text-base font-extrabold text-[#082C62] tabular-nums">P.${escapeHtml(room.number)}</p>
              <p class="text-[11px] text-slate-600">Tầng ${escapeHtml(room.floor || 1)} • ${escapeHtml(room.type || "Standard")}</p>
            </div>
            <span class="px-2 py-0.5 rounded-full text-[11px] font-semibold ${style.badge}">${style.label}</span>
          </div>
          <div class="flex items-center justify-between text-[11px] text-slate-600 pt-1 border-t border-black/5">
            <span>${hk.lastCleanedAt ? `Xong ${fmtTime(hk.lastCleanedAt).slice(0, 5)}` : "Chưa có log"}</span>
            <div class="flex items-center gap-1">
              <button type="button" onclick="openHousekeepingModal('${escapeHtml(id)}')" class="p-1 hover:bg-white/70 rounded" title="Checklist"><i class="fa-solid fa-list-check"></i></button>
              <button type="button" onclick="reportHousekeepingIssue('${escapeHtml(id)}')" class="p-1 text-rose-600 hover:bg-white/70 rounded" title="Báo sự cố"><i class="fa-solid fa-wrench"></i></button>
            </div>
          </div>
        </div>
      `;
    }).join("");

    bodyHtml = `<div class="grid gap-2.5 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">${statusGrid}</div>`;
  }

  if (activeSubTab === "detail") {
    const rows = filtered.map(({ id, room, hk, isGuestRequested, isInProgress, isIssue }) => {
      const doneChecks = HK_CHECKLIST_ITEMS.filter((c) => Boolean(hk.checklist?.[c.key])).length;
      const stText = isIssue ? "Sự cố" : isInProgress ? "Đang dọn" : (room.status === "dirty" || isGuestRequested) ? "Chờ dọn" : room.status === "occupied" ? "Đang ở" : "Sẵn sàng";
      return `
        <tr class="border-t border-slate-100 hover:bg-slate-50/70">
          <td class="px-3.5 py-2.5 font-bold text-[#082C62] tabular-nums">P.${escapeHtml(room.number)}</td>
          <td class="px-3.5 py-2.5 text-slate-600">Tầng ${escapeHtml(room.floor || 1)}</td>
          <td class="px-3.5 py-2.5 text-slate-700">${stText}</td>
          <td class="px-3.5 py-2.5 text-slate-700">${escapeHtml(hk.cleanedBy || hk.assignedName || "Chưa phân công")}</td>
          <td class="px-3.5 py-2.5 tabular-nums font-semibold">${doneChecks}/${HK_CHECKLIST_ITEMS.length}</td>
          <td class="px-3.5 py-2.5 text-slate-600 whitespace-nowrap">${hk.lastCleanedAt ? fmtTime(hk.lastCleanedAt) : "--"}</td>
          <td class="px-3.5 py-2.5 text-slate-600 max-w-[220px] truncate">${escapeHtml(hk.note || "-")}</td>
          <td class="px-3.5 py-2.5 text-right whitespace-nowrap">
            <button type="button" onclick="openHousekeepingModal('${escapeHtml(id)}')" class="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-xs font-semibold mr-1">Checklist</button>
            <button type="button" onclick="reportHousekeepingIssue('${escapeHtml(id)}')" class="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded text-xs font-semibold" title="Báo sự cố"><i class="fa-solid fa-wrench"></i></button>
          </td>
        </tr>
      `;
    }).join("");

    bodyHtml = `
      <div class="bg-white border border-[#DCE8F3] rounded-2xl overflow-x-auto">
        <table class="w-full text-xs text-left">
          <thead class="bg-slate-50 text-slate-500 uppercase text-[11px]">
            <tr>
              <th class="px-3.5 py-2.5">Phòng</th>
              <th class="px-3.5 py-2.5">Tầng</th>
              <th class="px-3.5 py-2.5">Trạng thái</th>
              <th class="px-3.5 py-2.5">Nhân viên</th>
              <th class="px-3.5 py-2.5">Checklist</th>
              <th class="px-3.5 py-2.5">Dọn xong lúc</th>
              <th class="px-3.5 py-2.5">Ghi chú</th>
              <th class="px-3.5 py-2.5 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }

  listEl.innerHTML = `<div class="col-span-full space-y-4">${subTabsHtml}${bodyHtml}</div>`;
}
window.startHousekeeping = async (roomId) => {
  const room = state.rooms?.[roomId];
  if (!room) return;
  const actor = getActorMeta();
  const now = Date.now();
  const prevHk = state.housekeeping?.[roomId] || {};
  try {
    await update(ref(db, `pms/housekeeping/${roomId}`), {
      roomNumber: room.number,
      taskStatus: "in_progress",
      assignedTo: prevHk.assignedTo || actor.createdById || "",
      assignedName: prevHk.assignedName || actor.createdByName || "Nhân viên buồng",
      startedAt: now,
      updatedAt: now
    });
    showToast(`Đã nhận dọn P.${room.number}`);
  } catch (err) {
    showToast("Lỗi cập nhật buồng phòng: " + err.message, "error");
  }
};
window.completeHousekeeping = async (roomId) => {
  const room = state.rooms?.[roomId];
  if (!room) return;
  const actor = getActorMeta();
  const now = Date.now();
  const prevHk = state.housekeeping?.[roomId] || {};
  const allChecked = Object.fromEntries(HK_CHECKLIST_ITEMS.map((c) => [c.key, true]));

  try {
    const updates = {
      [`pms/housekeeping/${roomId}`]: {
        ...prevHk,
        roomNumber: room.number,
        taskStatus: "done",
        priority: "normal",
        note: "",
        requestedAt: null,
        ackedAt: null,
        ackedBy: "",
        checklist: allChecked,
        lastCleanedAt: now,
        cleanedBy: actor.createdByName || "Buồng phòng",
        updatedAt: now
      }
    };
    if (room.status === "dirty" || room.status === "maintenance") {
      updates[`pms/rooms/${roomId}/status`] = "available";
    }
    await update(ref(db), updates);
    showToast(`P.${room.number} đã hoàn tất dọn phòng`);
  } catch (err) {
    showToast("Lỗi hoàn tất dọn phòng: " + err.message, "error");
  }
};
window.openHousekeepingModal = (roomId) => {
  const room = state.rooms?.[roomId];
  if (!room) return;
  const hk = getRoomHkMeta(roomId, room);
  const staffList = getHousekeepingStaffList();

  const staffOpts = `<option value="">-- Chưa phân công --</option>` + staffList.map((s) =>
    `<option value="${escapeHtml(s.id)}" data-name="${escapeHtml(s.name)}" ${hk.assignedTo === s.id ? "selected" : ""}>${escapeHtml(s.name)}</option>`
  ).join("");

  const checklistHtml = HK_CHECKLIST_ITEMS.map((c) => `
    <label class="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs cursor-pointer">
      <input type="checkbox" name="check_${c.key}" ${hk.checklist?.[c.key] ? "checked" : ""} class="rounded border-slate-300 text-emerald-600" />
      <span class="font-medium text-slate-700">${escapeHtml(c.label)}</span>
    </label>
  `).join("");

  openModal(`Nghiệp vụ buồng • P.${room.number}`, `
    <form onsubmit="submitHousekeepingModal(event, '${escapeHtml(roomId)}')" class="space-y-3 text-sm">
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-slate-600 mb-1">Nhân viên phụ trách</label>
          <select name="assignedTo" class="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white">${staffOpts}</select>
        </div>
        <div>
          <label class="block text-slate-600 mb-1">Mức ưu tiên</label>
          <select name="priority" class="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white">
            <option value="normal" ${hk.priority === "normal" ? "selected" : ""}>Thường</option>
            <option value="urgent" ${hk.priority === "urgent" ? "selected" : ""}>Gấp (khách chờ)</option>
            <option value="vip" ${hk.priority === "vip" ? "selected" : ""}>VIP</option>
          </select>
        </div>
      </div>

      <div>
        <label class="block text-slate-600 mb-1">Trạng thái dọn</label>
        <select name="taskStatus" class="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white">
          <option value="pending" ${hk.taskStatus === "pending" ? "selected" : ""}>Chờ dọn</option>
          <option value="in_progress" ${hk.taskStatus === "in_progress" ? "selected" : ""}>Đang dọn</option>
          <option value="done" ${hk.taskStatus === "done" ? "selected" : ""}>Đã dọn xong</option>
          <option value="issue" ${hk.taskStatus === "issue" ? "selected" : ""}>Có sự cố / Cần sửa</option>
        </select>
      </div>

      <div class="grid grid-cols-2 gap-2">${checklistHtml}</div>

      <div>
        <label class="block text-slate-600 mb-1">Ghi chú / Hỏng hóc / Thiếu đồ</label>
        <textarea name="note" rows="2" placeholder="VD: Hỏng vòi sen, thiếu 1 khăn tắm..." class="w-full px-3 py-2 border border-slate-200 rounded-xl">${escapeHtml(hk.note || "")}</textarea>
      </div>

      <label class="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
        <input type="checkbox" name="syncAvailable" class="rounded border-slate-300" />
        Chuyển phòng sang <b>Trống sạch</b> nếu chọn "Đã dọn xong"
      </label>

      <div class="pt-3 flex justify-end gap-2 border-t border-slate-100">
        <button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 rounded-xl">Hủy</button>
        <button type="submit" class="px-5 py-2 bg-[#0876C9] hover:bg-[#065E9E] text-white rounded-xl font-semibold">Lưu phiếu buồng</button>
      </div>
    </form>
  `);
};
window.submitHousekeepingModal = async (e, roomId) => {
  e.preventDefault();
  const room = state.rooms?.[roomId];
  if (!room) return;
  const form = e.target;
  const fd = new FormData(form);
  const sel = form.elements.assignedTo;
  const assignedTo = String(fd.get("assignedTo") || "");
  const assignedName = sel?.selectedOptions?.[0]?.dataset?.name || "";
  const taskStatus = String(fd.get("taskStatus") || "pending");
  const priority = String(fd.get("priority") || "normal");
  const note = String(fd.get("note") || "").trim();
  const syncAvailable = fd.get("syncAvailable") === "on";
  const now = Date.now();
  const actor = getActorMeta();

  const checklist = {};
  HK_CHECKLIST_ITEMS.forEach((c) => {
    checklist[c.key] = fd.get(`check_${c.key}`) === "on";
  });

  const updates = {
    [`pms/housekeeping/${roomId}`]: {
      ...(state.housekeeping?.[roomId] || {}),
      roomNumber: room.number,
      assignedTo,
      assignedName,
      priority,
      taskStatus,
      checklist,
      note,
      updatedAt: now,
      updatedBy: actor.createdByName || "",
      ...(taskStatus === "done" ? { requestedAt: null, ackedAt: null, ackedBy: "", lastCleanedAt: now, cleanedBy: actor.createdByName || "Buồng phòng" } : {})
    }
  };

  if (taskStatus === "issue" && room.status !== "occupied") {
    updates[`pms/rooms/${roomId}/status`] = "maintenance";
  } else if (taskStatus === "done" && syncAvailable && room.status !== "occupied") {
    updates[`pms/rooms/${roomId}/status`] = "available";
  }

  try {
    await update(ref(db), updates);
    closeModal();
    showToast(`Đã lưu phiếu buồng P.${room.number}`);
  } catch (err) {
    showToast("Lỗi lưu phiếu buồng: " + err.message, "error");
  }
};
window.reportHousekeepingIssue = (roomId) => {
  const room = state.rooms?.[roomId];
  if (!room) return;
  const hk = getRoomHkMeta(roomId, room);
  const currentNote = hk.taskStatus === "issue" ? (hk.note || "") : "";
  const isOccupied = room.status === "occupied";

  const categoryOpts = HK_ISSUE_CATEGORIES.map((cat) =>
    `<option value="${escapeHtml(cat)}" ${hk.issueCategory === cat ? "selected" : ""}>${escapeHtml(cat)}</option>`
  ).join("");

  openModal(`Báo sự cố buồng phòng • P.${escapeHtml(room.number)}`, `
    <form onsubmit="submitHousekeepingIssue(event, '${escapeHtml(roomId)}')" class="space-y-3.5 text-sm">
      <div class="bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5 text-xs text-rose-900 flex flex-wrap items-center justify-between gap-2">
        <span><b>Phòng P.${escapeHtml(room.number)}</b> • Tầng ${escapeHtml(room.floor || 1)} • ${escapeHtml(room.type || "Standard")}</span>
        <span class="font-semibold">${isOccupied ? "Đang có khách ở" : "Không có khách"}</span>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label class="block text-slate-600 mb-1">Nhóm sự cố *</label>
          <select name="category" required class="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white">
            ${categoryOpts}
          </select>
        </div>
        <div>
          <label class="block text-slate-600 mb-1">Mức độ ưu tiên</label>
          <select name="priority" class="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white">
            <option value="urgent" ${(hk.priority || "urgent") === "urgent" ? "selected" : ""}>Gấp (cần xử lý ngay)</option>
            <option value="normal" ${hk.priority === "normal" ? "selected" : ""}>Thường</option>
            <option value="vip" ${hk.priority === "vip" ? "selected" : ""}>VIP</option>
          </select>
        </div>
      </div>

      <div>
        <label class="block text-slate-600 mb-1">Mô tả chi tiết sự cố / hạng mục cần sửa *</label>
        <textarea name="note" rows="3" required placeholder="VD: Rò nước vòi sen, điều hòa không lạnh, hỏng ổ cắm đầu giường..." class="w-full px-3 py-2 border border-slate-200 rounded-xl">${escapeHtml(currentNote)}</textarea>
      </div>

      <label class="flex items-center gap-2 text-xs text-slate-700 cursor-pointer ${isOccupied ? "opacity-60" : ""}">
        <input type="checkbox" name="setMaintenance" ${!isOccupied ? "checked" : "disabled"} class="rounded border-slate-300 text-rose-600" />
        <span>Chuyển phòng sang <b>Bảo trì</b> (tạm khóa nhận khách mới${isOccupied ? " — chỉ áp dụng khi phòng không có khách" : ""})</span>
      </label>

      <div class="pt-3 flex justify-end gap-2 border-t border-slate-100">
        <button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl">Hủy</button>
        <button type="submit" class="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-semibold">
          <i class="fa-solid fa-triangle-exclamation mr-1.5"></i>Gửi báo sự cố
        </button>
      </div>
    </form>
  `);
};
window.submitHousekeepingIssue = async (e, roomId) => {
  e.preventDefault();
  const room = state.rooms?.[roomId];
  if (!room) return;
  const fd = new FormData(e.target);
  const category = String(fd.get("category") || "Khác").trim();
  const priority = String(fd.get("priority") || "urgent");
  const detail = String(fd.get("note") || "").trim();
  if (!detail) return showToast("Vui lòng nhập mô tả sự cố", "warning");

  const setMaintenance = fd.get("setMaintenance") === "on" && room.status !== "occupied";
  const now = Date.now();
  const actor = getActorMeta();
  const prevHk = state.housekeeping?.[roomId] || {};
  const formattedNote = `[${category}] ${detail}`;

  const updates = {
    [`pms/housekeeping/${roomId}`]: {
      ...prevHk,
      roomNumber: room.number,
      taskStatus: "issue",
      priority,
      issueCategory: category,
      note: formattedNote,
      reportedAt: now,
      reportedBy: actor.createdByName || "Buồng phòng",
      ackedAt: null,
      ackedBy: "",
      updatedAt: now
    }
  };
  if (setMaintenance) {
    updates[`pms/rooms/${roomId}/status`] = "maintenance";
  }

  try {
    await update(ref(db), updates);
    await sendTelegramAlert(`🔧 Sự cố P.${room.number} (${priority}): ${formattedNote}`);
    closeModal();
    renderIssueAlertBanner();
    showToast(`Đã ghi nhận sự cố P.${room.number} — đã hiện cảnh báo cho lễ tân`);
  } catch (err) {
    showToast("Lỗi gửi báo sự cố: " + err.message, "error");
  }
};

// 1. DASHBOARD
function ensureReportToolbarDom() {
  const sumEl = document.getElementById("report-summary");
  if (!sumEl) return;
  const parent = sumEl.parentElement;
  if (!parent || document.getElementById("report-filter-bar")) return;

  const kpiWrap = document.createElement("div");
  kpiWrap.id = "report-kpi-grid";
  kpiWrap.className = "grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 mb-4";

  const filterBar = document.createElement("div");
  filterBar.id = "report-filter-bar";
  filterBar.className = "bg-white border border-[#DCE8F3] rounded-xl p-3 mb-4 flex flex-wrap items-center gap-2 text-xs";
  filterBar.innerHTML = `
    <div class="relative flex-1 min-w-[180px]">
      <i class="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"></i>
      <input id="rep-filter-query" type="text" placeholder="Tìm mã HĐ, phòng, tên khách, SĐT..." class="w-full pl-8 pr-3 py-2 border border-slate-200 rounded-lg bg-slate-50/60 focus:bg-white focus:outline-none focus:border-[#0876C9]" />
    </div>
    <select id="rep-filter-method" class="px-3 py-2 border border-slate-200 rounded-lg bg-white">
      <option value="all">Tất cả thanh toán</option>
      <option value="Tiền mặt">Tiền mặt</option>
      <option value="Chuyển khoản">Chuyển khoản (VietQR)</option>
      <option value="Thẻ POS">Thẻ POS</option>
    </select>
    <input id="rep-filter-from" type="date" class="px-2.5 py-2 border border-slate-200 rounded-lg bg-white" />
    <span class="text-slate-400">→</span>
    <input id="rep-filter-to" type="date" class="px-2.5 py-2 border border-slate-200 rounded-lg bg-white" />
    <button type="button" onclick="setReportPreset('today')" class="px-2.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 font-semibold text-slate-700">Hôm nay</button>
    <button type="button" onclick="setReportPreset('month')" class="px-2.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 font-semibold text-slate-700">Tháng này</button>
    <button type="button" onclick="resetReportFilter()" class="px-2.5 py-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100">Đặt lại</button>
  `;

  parent.insertBefore(kpiWrap, sumEl);
  parent.insertBefore(filterBar, sumEl);

  const bind = (id, key, ev = "input") => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener(ev, () => {
      state.reportFilter[key] = el.value;
      renderReports();
    });
  };
  bind("rep-filter-query", "query", "input");
  bind("rep-filter-method", "method", "change");
  bind("rep-filter-from", "from", "change");
  bind("rep-filter-to", "to", "change");
}
window.setReportPreset = (preset) => {
  const now = new Date();
  if (preset === "today") {
    state.reportFilter.from = toISODate(now);
    state.reportFilter.to = toISODate(now);
  } else if (preset === "month") {
    state.reportFilter.from = toISODate(new Date(now.getFullYear(), now.getMonth(), 1));
    state.reportFilter.to = toISODate(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  }
  const f = document.getElementById("rep-filter-from");
  const t = document.getElementById("rep-filter-to");
  if (f) f.value = state.reportFilter.from;
  if (t) t.value = state.reportFilter.to;
  renderReports();
};
window.resetReportFilter = () => {
  state.reportFilter = { query: "", method: "all", from: "", to: "" };
  const q = document.getElementById("rep-filter-query");
  const m = document.getElementById("rep-filter-method");
  const f = document.getElementById("rep-filter-from");
  const t = document.getElementById("rep-filter-to");
  if (q) q.value = "";
  if (m) m.value = "all";
  if (f) f.value = "";
  if (t) t.value = "";
  renderReports();
};
function getFilteredInvoices() {
  const rf = state.reportFilter || {};
  const q = String(rf.query || "").trim().toLowerCase();
  const method = rf.method || "all";
  const fromTs = rf.from ? new Date(rf.from + "T00:00:00").getTime() : 0;
  const toTs = rf.to ? new Date(rf.to + "T23:59:59").getTime() : Infinity;

  return getScopedInvoicesList()
    .filter((inv) => {
      if (method !== "all" && (inv.payMethod || "Tiền mặt") !== method) return false;
      const ts = Number(inv.checkoutAt || 0);
      if (ts < fromTs || ts > toTs) return false;
      if (!q) return true;
      const hay = `${inv.code || ""} ${inv.roomNumber || ""} ${inv.guestName || ""} ${inv.phone || ""}`.toLowerCase();
      return hay.includes(q);
    })
    .sort((a, b) => (b.checkoutAt || 0) - (a.checkoutAt || 0));
}
window.openInvoiceDetailByCode = (code) => {
  const inv = getScopedInvoicesList().find((x) => x.code === code);
  if (!inv) return;
  const srvRows = (inv.services || []).length
    ? (inv.services || []).map((s) => `
        <div class="flex justify-between text-xs py-1 border-b border-slate-100">
          <span>${escapeHtml(s.name)} x${Number(s.qty || 1)}</span>
          <span class="font-semibold tabular-nums">${fmtMoney(Number(s.price || 0) * Number(s.qty || 1))}</span>
        </div>
      `).join("")
    : `<p class="text-xs text-slate-400 italic">Không có dịch vụ phát sinh</p>`;

  openModal(`Hóa đơn ${inv.code} • P.${inv.roomNumber}`, `
    <div class="space-y-3 text-sm">
      <div class="bg-slate-50 rounded-xl p-3 text-xs space-y-1 border border-slate-200/80">
        <p><b>Khách hàng:</b> ${escapeHtml(inv.guestName || "-")} • <b>SĐT:</b> ${escapeHtml(inv.phone || "-")}</p>
        <p><b>CCCD:</b> ${escapeHtml(inv.cccd || "-")}</p>
        <p><b>Nhận phòng:</b> ${fmtTime(inv.checkInAt)} → <b>Trả phòng:</b> ${fmtTime(inv.checkoutAt)}</p>
        <p><b>Thanh toán:</b> ${escapeHtml(inv.payMethod || "Tiền mặt")}</p>
      </div>
      <div class="border border-slate-200 rounded-xl p-3 space-y-1.5">
        <p class="text-xs font-bold text-slate-600 uppercase">Chi tiết dịch vụ / Minibar</p>
        ${srvRows}
      </div>
      <div class="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 space-y-1 text-xs tabular-nums">
        <div class="flex justify-between"><span>Tiền phòng:</span><b>${fmtMoney(inv.roomTotal)}</b></div>
        <div class="flex justify-between"><span>Tiền dịch vụ:</span><b>${fmtMoney(inv.serviceTotal)}</b></div>
        ${adjustRowsHtml(inv)}
        <div class="flex justify-between text-slate-600"><span>Đã đặt cọc:</span><span>-${fmtMoney(inv.deposit || 0)}</span></div>
        <div class="flex justify-between text-sm font-extrabold text-emerald-800 pt-1.5 border-t border-emerald-200">
          <span>Thực thu:</span><span>${fmtMoney(inv.total)}</span>
        </div>
      </div>
      <div class="flex justify-end gap-2 pt-2 border-t border-slate-100">
        <button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 rounded-xl">Đóng</button>
        <button type="button" onclick='printInvoiceByCode("${escapeHtml(inv.code)}")' class="px-5 py-2 bg-[#0876C9] hover:bg-[#065E9E] text-white rounded-xl font-semibold">
          <i class="fa-solid fa-print mr-1.5"></i>In hóa đơn
        </button>
      </div>
    </div>
  `);
};

// ---- Cảnh báo sắp hết hạn bản quyền ----
const LICENSE_WARN_DAYS = 7;
let licenseData = null;

function renderLicenseWarning() {
  document.getElementById("license-warning")?.remove();
  if (!licenseData || licenseData.locked) return;
  const left = Math.ceil((licenseData.expiresAt - Date.now()) / 86400000);
  if (left <= 0 || left > LICENSE_WARN_DAYS) return;
  // Còn trên 3 ngày thì được ẩn đến hôm sau
  if (left > 3 && localStorage.getItem(`pms_license_snooze_${TENANT}`) === toISODate(new Date())) return;
  const host = document.querySelector(".tab-panel")?.parentElement;
  host?.insertAdjacentHTML("afterbegin", `<div id="license-warning" role="alert" class="mb-3 flex flex-wrap items-center gap-2 rounded-xl border px-4 py-3 text-sm ${left <= 3 ? "bg-rose-50 border-rose-300 text-rose-800" : "bg-amber-50 border-amber-300 text-amber-900"}">
    <span class="flex-1 min-w-[200px]"><i class="fa-solid fa-triangle-exclamation mr-2"></i><b>Bản quyền còn ${left} ngày</b> (đến ${new Date(licenseData.expiresAt).toLocaleDateString("vi-VN")}). Gia hạn để không bị gián đoạn.</span>
    <button type="button" onclick="openRenew()" class="px-3 py-1.5 rounded-lg bg-[#0876C9] text-white text-xs font-bold">Gia hạn ngay</button>
    ${left > 3 ? `<button type="button" onclick="snoozeLicense()" class="text-xs font-bold">Để sau</button>` : ""}
  </div>`);
}

window.openRenew = () => {
  // Người không có quyền cấu hình thì nhắn thẳng cho nhà cung cấp
  const tab = document.querySelector('.nav-btn[data-tab="staff"]:not(.hidden)');
  if (!tab) return window.toggleSupport();
  window.switchTab("staff");
  window.cfgTab("license");
};

window.snoozeLicense = () => {
  localStorage.setItem(`pms_license_snooze_${TENANT}`, toISODate(new Date()));
  renderLicenseWarning();
};
if (TENANT) setInterval(renderLicenseWarning, 3600000);

// ---- Bản quyền: khóa khi hết hạn, khách tự gia hạn bằng key ----
if (TENANT) {
  onValue(dbRef(db, `licenses/${TENANT}`), (snap) => {
    const lic = snap.val();
    licenseData = lic;
    renderLicenseWarning();
    document.getElementById("license-lock")?.remove();
    const info = document.getElementById("license-info");
    if (info) info.textContent = lic ? `Mã ${TENANT} • Hạn dùng đến ${new Date(lic.expiresAt).toLocaleDateString("vi-VN")}` : `Mã ${TENANT}`;
    if (!lic || (!lic.locked && lic.expiresAt > Date.now())) return;
    document.body.insertAdjacentHTML("beforeend", `<div id="license-lock" class="fixed inset-0 z-[90] bg-[#082C62] flex items-center justify-center p-6"><form onsubmit="redeemKey(event)" class="bg-white rounded-2xl p-6 w-full max-w-sm text-center space-y-3"><p class="text-xl font-extrabold text-[#082C62]">${lic.locked ? "Tài khoản đã bị khóa" : "Bản quyền đã hết hạn"}</p><p class="text-sm text-slate-500">Mã khách hàng ${TENANT}. Liên hệ nhà cung cấp${lic.locked ? "." : " hoặc nhập key gia hạn."}</p>${lic.locked ? "" : `<input name="key" required placeholder="HT-XXXX-XXXX-XXXX-XXXX" class="w-full px-3 py-2 border rounded-lg uppercase text-center" /><button class="w-full py-2 rounded-lg bg-[#0876C9] text-white font-bold">Gia hạn</button>`}<button type="button" onclick="toggleSupport()" class="text-[#0876C9] text-sm font-bold">Chat với quản trị</button></form></div>`);
  }, (err) => console.error(err));
}

window.redeemKey = async (e) => {
  e.preventDefault();
  const form = e.target;
  const key = String(new FormData(form).get("key")).trim().toUpperCase();
  if (!/^HT(-[A-Z0-9]{4}){4}$/.test(key)) return showToast("Key không đúng định dạng", "warning");
  try {
    const data = (await get(dbRef(db, `licenseKeys/${key}`))).val();
    if (!data || data.usedBy) return showToast("Key không tồn tại hoặc đã được dùng", "error");
    // Giữ chỗ key trước để không bị dùng hai lần
    const claim = await runTransaction(dbRef(db, `licenseKeys/${key}/usedBy`), (used) => (used ? undefined : TENANT));
    if (!claim.committed) return showToast("Key đã được dùng", "error");
    const current = (await get(dbRef(db, `licenses/${TENANT}/expiresAt`))).val() || 0;
    await update(dbRef(db), {
      [`licenses/${TENANT}/expiresAt`]: Math.max(Date.now(), current) + Number(data.days) * 86400000,
      [`licenses/${TENANT}/plan`]: "paid",
      [`licenseKeys/${key}/usedAt`]: Date.now()
    });
    form.reset();
    showToast(`Đã gia hạn thêm ${data.days} ngày`);
  } catch (err) {
    showToast(err.message || "Không gia hạn được", "error");
  }
};

// ---- Chat hỗ trợ với quản trị: support/{MÃ KH} ----
function initSupportChat() {
  if (!TENANT) return;
  const bar = document.getElementById("tenant-bar");
  bar?.classList.remove("hidden");
  document.getElementById("tenant-code").textContent = TENANT;
  document.body.insertAdjacentHTML("beforeend", `
    <div id="support-panel" class="hidden fixed bottom-4 right-4 z-[95] w-[min(360px,calc(100vw-2rem))] h-[min(480px,calc(100vh-2rem))] bg-white rounded-2xl shadow-2xl border border-[#D4E2F0] flex-col overflow-hidden text-[#082C62]">
      <div class="px-4 py-3 bg-[#082C62] text-white flex items-center justify-between border-b-4 border-[#F5A300]">
        <b><i class="fa-solid fa-headset mr-2"></i>Hỗ trợ trực tuyến</b>
        <button type="button" onclick="toggleSupport(false)" aria-label="Đóng"><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div id="support-messages" class="flex-1 overflow-y-auto p-3 space-y-2 bg-[#F2F7FC] text-sm"></div>
      <form onsubmit="sendSupport(event)" class="p-2 flex gap-2 border-t border-[#DCE8F3]">
        <input name="text" autocomplete="off" maxlength="1000" required placeholder="Nhập nội dung cần hỗ trợ..." class="flex-1 min-w-0 px-3 py-2 border border-[#D4E2F0] rounded-lg text-sm" />
        <button class="px-4 rounded-lg bg-[#0876C9] text-white" aria-label="Gửi"><i class="fa-solid fa-paper-plane"></i></button>
      </form>
    </div>`);

  onValue(dbRef(db, `support/${TENANT}/messages`), (snap) => {
    const box = document.getElementById("support-messages");
    const today = new Date().setHours(0, 0, 0, 0);
    const all = Object.entries(snap.val() || {});
    const old = all.filter(([, m]) => m.at < today);
    if (old.length) update(dbRef(db, `support/${TENANT}/messages`), Object.fromEntries(old.map(([id]) => [id, null]))).catch((err) => console.error(err));
    const list = all.map(([, m]) => m).filter((m) => m.at >= today).sort((a, b) => a.at - b.at);
    box.innerHTML = list.map((m) => {
      const mine = m.from === "customer";
      return `<div class="flex ${mine ? "justify-end" : "justify-start"}"><div class="max-w-[80%] px-3 py-2 rounded-xl whitespace-pre-wrap break-words ${mine ? "bg-[#0876C9] text-white" : "bg-white border border-[#DCE8F3]"}">${escapeHtml(m.text)}<span class="block text-[10px] opacity-70 mt-1">${escapeHtml(mine ? m.name || "" : "Quản trị viên")} • ${fmtTime(m.at)}</span></div></div>`;
    }).join("") || `<p class="text-center text-slate-500 mt-6">Hãy gửi nội dung cần hỗ trợ, quản trị viên sẽ trả lời tại đây.</p>`;
    box.scrollTop = box.scrollHeight;
  }, (err) => console.error(err));

  onValue(dbRef(db, `support/${TENANT}/meta/unreadCustomer`), (snap) => {
    const open = !document.getElementById("support-panel").classList.contains("hidden");
    if (snap.val() && open) return update(dbRef(db, `support/${TENANT}/meta`), { unreadCustomer: false });
    document.querySelectorAll("#support-dot, .support-dot").forEach((d) => d.classList.toggle("hidden", !snap.val()));
  }, (err) => console.error(err));
}

window.toggleSupport = (show = true) => {
  const panel = document.getElementById("support-panel");
  if (!panel) return;
  panel.classList.toggle("hidden", !show);
  panel.classList.toggle("flex", show);
  if (!show) return;
  document.querySelectorAll("#support-dot, .support-dot").forEach((d) => d.classList.add("hidden"));
  update(dbRef(db, `support/${TENANT}/meta`), { unreadCustomer: false }).catch((err) => console.error(err));
  const box = document.getElementById("support-messages");
  box.scrollTop = box.scrollHeight;
  panel.querySelector("input").focus();
};

window.sendSupport = async (e) => {
  e.preventDefault();
  const form = e.target;
  const text = form.elements.text.value.trim();
  if (!text) return;
  const at = Date.now();
  form.reset();
  try {
    await push(dbRef(db, `support/${TENANT}/messages`), { from: "customer", name: state.currentUser?.name || "Khách hàng", text, at });
    await update(dbRef(db, `support/${TENANT}/meta`), { hotelName: state.settings.hotelName || "", lastText: text.slice(0, 120), lastAt: at, unreadAdmin: true });
  } catch (err) {
    form.elements.text.value = text;
    showToast("Chưa gửi được: " + err.message, "error");
  }
};

initSupportChat();
// ============================================================
// KHÁCH HÀNG & CHĂM SÓC (CRM): pms/customers
// ============================================================
// Lịch sử lưu trú lấy từ hóa đơn (không sửa); hồ sơ chỉnh tay và nhật ký chăm sóc lưu riêng
let customers = {};
let crmFilter = "all";
const CARE_TYPES = ["Gọi điện", "Zalo / SMS", "Email", "Gặp trực tiếp", "Phản hồi / khiếu nại"];
const TAGS = ["Thường", "VIP", "Đoàn / công ty", "Cần lưu ý"];
const digits = (v) => String(v || "").replace(/\D/g, "");
const guestKey = (name, phone) => digits(phone) || plainText(name).replace(/[^a-z0-9]+/g, "-").slice(0, 60);

function customerList() {
  const map = {};
  const byPhone = Object.fromEntries(Object.entries(customers).filter(([, c]) => digits(c.phone)).map(([k, c]) => [digits(c.phone), k]));
  const entry = (key) => (map[key] ||= { key, name: "", phone: "", cccd: "", stays: [], spent: 0, last: 0 });
  getScopedInvoicesList().forEach((inv) => {
    const phone = digits(inv.phone);
    const key = byPhone[phone] || guestKey(inv.guestName, inv.phone);
    if (!key) return;
    const g = entry(key);
    g.name ||= inv.guestName || "";
    g.phone ||= inv.phone || "";
    g.cccd ||= inv.cccd || "";
    g.stays.push(inv);
    g.spent += Number(inv.total || 0);
    g.last = Math.max(g.last, inv.checkoutAt || 0);
  });
  Object.keys(customers).forEach(entry);
  return Object.values(map).map((g) => {
    const c = customers[g.key] || {};
    for (const k of ["name", "phone", "cccd"]) if (c[k]) g[k] = c[k];
    const logs = Object.entries(c.logs || {}).map(([id, l]) => ({ id, ...l })).sort((a, b) => b.at - a.at);
    return { ...c, ...g, logs, tag: c.tag || "Thường", due: logs.some((l) => l.followUp && !l.done && l.followUp <= toISODate(new Date())) };
  }).filter((g) => !g.deletedAt || g.last > g.deletedAt);
}

const CRM_FILTERS = {
  all: ["Tất cả", () => true],
  due: ["Cần chăm sóc", (g) => g.due],
  vip: ["VIP", (g) => g.tag === "VIP"],
  birthday: ["Sinh nhật tháng này", (g) => g.birthday && Number(g.birthday.slice(5, 7)) === new Date().getMonth() + 1],
  away: ["Trên 90 ngày chưa quay lại", (g) => g.last && Date.now() - g.last > 90 * 86400000]
};

function filteredCustomers() {
  const q = plainText(document.getElementById("guest-search")?.value);
  return customerList().filter((g) => CRM_FILTERS[crmFilter][1](g) && plainText(`${g.name} ${g.phone} ${g.cccd} ${g.email || ""}`).includes(q))
    .sort((a, b) => Number(b.due) - Number(a.due) || b.last - a.last);
}

window.setCrmFilter = (key) => { crmFilter = key; window.renderGuests(); };

window.renderGuests = () => {
  const tbody = document.getElementById("guests-table-body");
  if (!tbody) return;
  const table = tbody.closest("table");
  table.tHead.rows[0].innerHTML = ["Họ tên", "Số điện thoại", "CCCD / Passport", "Số lần lưu trú", "Tổng chi tiêu", "Phân loại", "Thao tác"].map((t) => `<th class="px-4 py-2.5">${t}</th>`).join("");
  let bar = document.getElementById("crm-bar");
  if (!bar) {
    table.parentElement.parentElement.insertAdjacentHTML("beforebegin", `<div id="crm-bar" class="flex flex-wrap items-center gap-2 text-xs font-bold"></div>`);
    bar = document.getElementById("crm-bar");
  }
  const all = customerList();
  bar.innerHTML = Object.entries(CRM_FILTERS).map(([k, [label, test]]) => `<button type="button" onclick="setCrmFilter('${k}')" class="px-3 py-2 rounded-lg border ${k === crmFilter ? "bg-[#082C62] text-white border-[#082C62]" : "bg-white border-[#DCE8F3]"}">${label} (${all.filter(test).length})</button>`).join("") +
    `<span class="flex-1"></span><button type="button" onclick="exportCustomers()" class="px-3 py-2 rounded-lg bg-white border border-[#DCE8F3]">Xuất CSV</button><button type="button" onclick="openCustomer('')" class="px-3 py-2 rounded-lg bg-[#0876C9] text-white">+ Thêm khách</button>`;
  const canDelete = state.currentUser?.role === "admin";
  tbody.innerHTML = filteredCustomers().map((g) => {
    const key = escapeHtml(g.key);
    return `<tr class="hover:bg-slate-50">
      <td class="px-4 py-2.5 font-medium">${escapeHtml(g.name || "-")}</td>
      <td class="px-4 py-2.5">${escapeHtml(g.phone || "-")}</td>
      <td class="px-4 py-2.5 font-mono text-xs">${escapeHtml(g.cccd || "-")}</td>
      <td class="px-4 py-2.5 tabular-nums">${g.stays.length}</td>
      <td class="px-4 py-2.5 font-semibold tabular-nums">${fmtMoney(g.spent)}</td>
      <td class="px-4 py-2.5 text-xs"><span class="px-2 py-0.5 rounded-full bg-[#E6F3FC] font-semibold">${escapeHtml(g.tag)}</span>${g.due ? ` <span class="text-rose-600 font-bold">● Đến hẹn</span>` : ""}</td>
      <td class="px-4 py-2.5 whitespace-nowrap text-xs font-bold"><button type="button" data-key="${key}" onclick="openCustomer(this.dataset.key)" class="text-[#0876C9]">Sửa / Chăm sóc</button>${canDelete ? ` <button type="button" data-key="${key}" onclick="deleteCustomer(this.dataset.key)" class="text-rose-600 ml-3">Xóa</button>` : ""}</td>
    </tr>`;
  }).join("") || `<tr><td colspan="7" class="px-4 py-8 text-center text-slate-400">Chưa có khách hàng phù hợp</td></tr>`;
};

window.openCustomer = (key) => {
  const g = customerList().find((x) => x.key === key) || { key: "", name: "", phone: "", cccd: "", tag: "Thường", stays: [], logs: [], spent: 0 };
  const inp = "w-full mt-1 px-3 py-2 border border-[#D4E2F0] rounded-lg";
  const field = (n, label, type = "text") => `<label class="text-xs font-semibold text-slate-600">${label}<input name="${n}" type="${type}" value="${escapeHtml(g[n] || "")}" ${n === "name" ? "required" : ""} class="${inp}" /></label>`;
  const link = (href, label) => `<a href="${href}" target="_blank" rel="noopener" class="px-3 py-1.5 rounded-lg bg-[#E6F3FC] text-[#0876C9]">${label}</a>`;
  const tel = digits(g.phone);
  openModal(g.key ? "Hồ sơ khách hàng" : "Thêm khách hàng", `
    <div class="space-y-3 text-sm max-h-[70vh] overflow-y-auto">
      <div class="flex flex-wrap gap-2 text-xs font-bold">${tel ? link(`tel:${tel}`, "Gọi") + link(`https://zalo.me/${tel}`, "Zalo") + link(`sms:${tel}`, "SMS") : ""}${g.email ? link(`mailto:${escapeHtml(g.email)}`, "Email") : ""}</div>
      <form id="crm-form" class="grid grid-cols-2 gap-2">
        ${field("name", "Họ tên *")}${field("phone", "Số điện thoại", "tel")}${field("cccd", "CCCD / Passport")}${field("email", "Email", "email")}${field("birthday", "Ngày sinh", "date")}
        <label class="text-xs font-semibold text-slate-600">Phân loại<select name="tag" class="${inp}">${TAGS.map((t) => `<option ${t === g.tag ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label class="col-span-2 text-xs font-semibold text-slate-600">Sở thích / lưu ý<textarea name="note" rows="2" class="${inp}">${escapeHtml(g.note || "")}</textarea></label>
        <button class="col-span-2 py-2 rounded-lg bg-[#0876C9] text-white font-bold">Lưu hồ sơ</button>
      </form>
      ${g.key ? `<div class="border-t border-[#DCE8F3] pt-3 space-y-2">
        <p class="font-bold">Chăm sóc khách hàng</p>
        <form id="care-form" class="grid grid-cols-2 gap-2">
          <select name="type" class="${inp}">${CARE_TYPES.map((t) => `<option>${t}</option>`).join("")}</select>
          <label class="text-xs font-semibold text-slate-600">Hẹn liên hệ lại<input name="followUp" type="date" class="${inp}" /></label>
          <textarea name="content" required rows="2" placeholder="Nội dung trao đổi..." class="${inp} col-span-2"></textarea>
          <button class="col-span-2 py-2 rounded-lg bg-[#082C62] text-white font-bold">+ Ghi nhật ký</button>
        </form>
        ${g.logs.map((l) => `<div class="border border-[#DCE8F3] rounded-lg p-2 text-xs"><p class="font-bold">${escapeHtml(l.type)} <span class="font-normal text-slate-500">• ${fmtTime(l.at)} • ${escapeHtml(l.by || "")}</span></p><p class="whitespace-pre-wrap">${escapeHtml(l.content)}</p>${l.followUp ? `<p class="${l.done ? "text-slate-400 line-through" : "text-amber-700"} font-semibold">Hẹn ${l.followUp.split("-").reverse().join("/")} ${l.done ? "" : `<button type="button" data-log="${escapeHtml(l.id)}" class="care-done text-[#0876C9] ml-2">Đã xong</button>`}</p>` : ""}</div>`).join("")}
      </div>
      <div class="border-t border-[#DCE8F3] pt-3 text-xs"><p class="font-bold text-sm mb-1">Lịch sử lưu trú • ${fmtMoney(g.spent)}</p>${g.stays.sort((a, b) => b.checkoutAt - a.checkoutAt).map((i) => `<p class="flex justify-between py-1"><span>P.${escapeHtml(i.roomNumber)} • ${fmtTime(i.checkoutAt)}</span><b>${fmtMoney(i.total)}</b></p>`).join("") || "Chưa có lượt lưu trú"}</div>` : ""}
    </div>`);

  const save = async (task, done) => {
    try { await task(); showToast(done); } catch (err) { showToast(err.message || "Không lưu được", "error"); }
  };
  const newKey = g.key || null;
  document.getElementById("crm-form").onsubmit = (e) => {
    e.preventDefault();
    const data = Object.fromEntries([...new FormData(e.target)].map(([k, v]) => [k, v.trim()]));
    const id = newKey || guestKey(data.name, data.phone);
    if (!id) return showToast("Nhập họ tên hoặc số điện thoại", "warning");
    if (!newKey && customerList().some((x) => x.key === id)) return showToast("Khách này đã có trong danh sách", "warning");
    save(async () => { await update(ref(db, `pms/customers/${id}`), { ...data, deletedAt: null }); closeModal(); }, "Đã lưu hồ sơ khách");
  };
  if (!g.key) return;
  document.getElementById("care-form").onsubmit = (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));
    save(async () => {
      await push(ref(db, `pms/customers/${g.key}/logs`), { ...data, at: Date.now(), by: state.currentUser?.name || "" });
      window.openCustomer(g.key);
    }, "Đã ghi nhật ký chăm sóc");
  };
  document.querySelectorAll(".care-done").forEach((b) => {
    b.onclick = () => save(async () => { await update(ref(db, `pms/customers/${g.key}/logs/${b.dataset.log}`), { done: true }); window.openCustomer(g.key); }, "Đã hoàn thành lịch hẹn");
  });
};

window.deleteCustomer = async (key) => {
  const g = customerList().find((x) => x.key === key);
  if (!g || state.currentUser?.role !== "admin" || !confirm(`Xóa khách "${g.name}" khỏi danh sách?\nHóa đơn đã lập vẫn được giữ lại.`)) return;
  try {
    // Xóa hồ sơ và nhật ký, chỉ giữ mốc xóa để khách không hiện lại từ hóa đơn cũ
    await set(ref(db, `pms/customers/${key}`), { deletedAt: Date.now() });
    showToast("Đã xóa khách hàng");
  } catch (err) {
    showToast(err.message || "Không xóa được", "error");
  }
};

window.exportCustomers = () => {
  // Chặn ô bắt đầu bằng ký tự công thức khi mở bằng Excel
  const cell = (v) => `"${String(v ?? "").replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`;
  const rows = [["Họ tên", "SĐT", "CCCD", "Email", "Ngày sinh", "Phân loại", "Số lần", "Chi tiêu", "Ghi chú"], ...filteredCustomers().map((g) => [g.name, g.phone, g.cccd, g.email, g.birthday, g.tag, g.stays.length, g.spent, g.note])];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + rows.map((r) => r.map(cell).join(",")).join("\n")], { type: "text/csv;charset=utf-8" }));
  a.download = "khach-hang.csv";
  a.click();
  URL.revokeObjectURL(a.href);
};

onValue(ref(db, "pms/customers"), (snap) => {
  customers = snap.val() || {};
  window.renderGuests();
}, (err) => console.error(err));

ensureIssueAlertBannerDom();
const tenantInput = document.querySelector('input[name="tenant"]');
if (tenantInput) tenantInput.value = TENANT;
// Tab quản lý khách hàng chỉ dành cho hệ thống gốc (không có Mã KH)
if (TENANT) document.querySelector('[data-cfg="tenants"]')?.remove();
else document.querySelector('[data-cfg="license"]')?.remove();
setBookingViewMode("table");
applyPermissions();
initFirebaseListeners();
renderAll();