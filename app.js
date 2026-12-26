import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-analytics.js";
import {
  getDatabase,
  ref,
  onValue,
  set,
  update,
  push,
  remove
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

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
const db = getDatabase(app);

// State toàn cục
const state = {
  rooms: {},
  bookings: {},
  services: {},
  invoices: {},
  cashflow: {},
  inventoryLogs: {},
  settings: {
    hotelName: "Dalat Star Hotel",
    address: "Đà Lạt, Lâm Đồng",
    phone: "0972.023.222"
  },
  roomFilter: "all",
  activeTab: "dashboard",
  revenueChart: null,
  statusChart: null,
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

function showToast(msg, type = "success") {
  const container = document.getElementById("toast-container");
  const colors = {
    success: "bg-emerald-600 text-white",
    error: "bg-rose-600 text-white",
    warning: "bg-amber-500 text-white",
    info: "bg-slate-800 text-white"
  };
  const el = document.createElement("div");
  el.className = `px-4 py-2.5 rounded-xl shadow-lg text-sm font-medium flex items-center gap-2 transition-all ${colors[type] || colors.info}`;
  el.innerHTML = `<i class="fa-solid ${type === "error" ? "fa-circle-exclamation" : "fa-circle-check"}"></i><span>${msg}</span>`;
  container.appendChild(el);
  setTimeout(() => { el.remove(); }, 3500);
}

function updateConnectionBadge(ok, text) {
  state.connected = ok;
  const badge = document.getElementById("fb-badge");
  const dot = document.getElementById("sidebar-status-dot");
  const stext = document.getElementById("sidebar-status-text");
  if (ok) {
    badge.className = "hidden xl:flex items-center gap-2 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200";
    badge.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-500"></span><span>${text || "Realtime"}</span>`;
    dot.className = "w-2 h-2 rounded-full bg-emerald-400";
    stext.textContent = "Đã đồng bộ Realtime";
  } else {
    badge.className = "hidden xl:flex items-center gap-2 px-2.5 py-1 rounded-full text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200";
    badge.innerHTML = `<span class="w-2 h-2 rounded-full bg-rose-500"></span><span>${text || "Lỗi kết nối"}</span>`;
    dot.className = "w-2 h-2 rounded-full bg-rose-400";
    stext.textContent = "Chưa kết nối DB";
  }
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
  document.getElementById("sidebar").classList.toggle("-translate-x-full");
};

const tabTitles = {
  dashboard: "Tổng quan",
  rooms: "Sơ đồ phòng",
  bookings: "Đặt phòng trước",
  services: "Dịch vụ & Minibar",
  guests: "Khách hàng",
  reports: "Hóa đơn & Báo cáo",
  cashflow: "Sổ quỹ Thu - Chi",
  inventory: "Quản lý tồn kho",
  settings: "Phòng & Cài đặt"
};

window.switchTab = (tab) => {
  state.activeTab = tab;
  document.querySelectorAll(".tab-panel").forEach((el) => el.classList.add("hidden"));
  const target = document.getElementById(`tab-${tab}`);
  if (target) target.classList.remove("hidden");
  document.getElementById("page-title").textContent = tabTitles[tab] || tab;
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    if (btn.dataset.tab === tab) {
      btn.className = "nav-btn w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium transition-colors bg-emerald-700/80 text-white";
    } else {
      btn.className = "nav-btn w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium transition-colors text-emerald-100 hover:bg-emerald-800/60";
    }
  });
  if (window.innerWidth < 1024) {
    document.getElementById("sidebar").classList.add("-translate-x-full");
  }
  renderAll();
};

document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

// Modal helpers
window.openModal = (title, html) => {
  document.getElementById("modal-title").textContent = title;
  document.getElementById("modal-body").innerHTML = html;
  const ov = document.getElementById("modal-overlay");
  ov.classList.remove("hidden");
  ov.classList.add("flex");
};

window.closeModal = () => {
  const ov = document.getElementById("modal-overlay");
  ov.classList.add("hidden");
  ov.classList.remove("flex");
};

// Lắng nghe dữ liệu Firebase
function initFirebaseListeners() {
  const onErr = (err) => {
    console.error("Firebase error:", err);
    updateConnectionBadge(false, err.code === "PERMISSION_DENIED" ? "Thiếu quyền" : "Lỗi kết nối");
  };

  onValue(ref(db, ".info/connected"), (snap) => {
    if (snap.val() === true) updateConnectionBadge(true);
  });

  onValue(ref(db, "pms/settings"), (snap) => {
    if (snap.exists()) state.settings = { ...state.settings, ...snap.val() };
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

  onValue(ref(db, "pms/invoices"), (snap) => {
    state.invoices = snap.val() || {};
    renderAll();
  }, onErr);

  onValue(ref(db, "pms/cashflow"), (snap) => {
    state.cashflow = snap.val() || {};
    renderAll();
  }, onErr);

  onValue(ref(db, "pms/inventoryLogs"), (snap) => {
    state.inventoryLogs = snap.val() || {};
    renderAll();
  }, onErr);
}

// Render tổng
function renderAll() {
  updateSidebarBadges();
  renderDashboard();
  renderRooms();
  renderBookings();
  renderServices();
  renderGuests();
  renderReports();
  renderCashflow();
  renderInventory();
  renderSettingsRooms();
}

function updateSidebarBadges() {
  const lowCount = Object.values(state.services).filter(
    (s) => Number(s.stock ?? 0) <= Number(s.minStock ?? 5)
  ).length;
  const badge = document.getElementById("nav-inv-badge");
  if (!badge) return;
  if (lowCount > 0) {
    badge.textContent = lowCount;
    badge.classList.remove("hidden");
  } else {
    badge.classList.add("hidden");
  }
}

// 1. DASHBOARD
function renderDashboard() {
  const roomList = Object.values(state.rooms);
  const invList = Object.values(state.invoices);
  const bookList = Object.values(state.bookings);
  const cfList = Object.values(state.cashflow);

  const todayStr = new Date().toISOString().slice(0, 10);
  const todayInvs = invList.filter((i) => new Date(i.checkoutAt || 0).toISOString().slice(0, 10) === todayStr);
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

  document.getElementById("kpi-today-rev").textContent = fmtMoney(todayRev);
  document.getElementById("kpi-today-inv").textContent = `${todayInvs.length} hóa đơn đã thanh toán`;
  document.getElementById("kpi-occupancy").textContent = `${occRate}%`;
  document.getElementById("kpi-occupancy-sub").textContent = `${occupiedCount} / ${roomList.length} phòng đang có khách`;
  document.getElementById("kpi-cash-balance").textContent = fmtMoney(cfBalance);
  document.getElementById("kpi-available-sub").textContent = `${availCount} trống • ${dirtyCount} chờ dọn`;
  document.getElementById("kpi-pending-bookings").textContent = bookList.filter((b) => b.status === "pending").length;
  const lowEl = document.getElementById("kpi-low-stock-sub");
  lowEl.textContent = lowStockCount ? `${lowStockCount} mặt hàng sắp hết` : "Tồn kho ổn định";
  lowEl.className = `text-xs mt-1 ${lowStockCount ? "text-rose-600 font-medium" : "text-emerald-600"}`;

  const recent = [...invList].sort((a, b) => (b.checkoutAt || 0) - (a.checkoutAt || 0)).slice(0, 5);
  document.getElementById("recent-invoices-body").innerHTML = recent.length
    ? recent.map((i) => `
      <tr class="hover:bg-slate-50">
        <td class="px-4 py-2.5 font-mono text-xs font-semibold text-slate-700">${i.code || "-"}</td>
        <td class="px-4 py-2.5 font-semibold">P.${i.roomNumber || "-"}</td>
        <td class="px-4 py-2.5">${i.guestName || "-"}</td>
        <td class="px-4 py-2.5"><span class="px-2 py-0.5 rounded-full text-xs bg-slate-100">${i.payMethod || "Tiền mặt"}</span></td>
        <td class="px-4 py-2.5 text-right font-semibold text-emerald-700 tabular-nums">${fmtMoney(i.total)}</td>
        <td class="px-4 py-2.5 text-xs text-slate-500">${fmtTime(i.checkoutAt)}</td>
      </tr>
    `).join("")
    : `<tr><td colspan="6" class="px-4 py-6 text-center text-slate-400">Chưa có hóa đơn nào</td></tr>`;

  const labels = [];
  const dataRev = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    labels.push(d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" }));
    const sum = invList
      .filter((x) => new Date(x.checkoutAt || 0).toISOString().slice(0, 10) === key)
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
        datasets: [{ label: "Doanh thu (VNĐ)", data: dataRev, backgroundColor: "#059669", borderRadius: 6 }]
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
    available: { label: "Trống sạch", bg: "bg-emerald-50/80 border-emerald-200 hover:border-emerald-400", badge: "bg-emerald-600 text-white" },
    occupied: { label: "Đang ở", bg: "bg-blue-50/80 border-blue-200 hover:border-blue-400", badge: "bg-blue-600 text-white" },
    dirty: { label: "Cần dọn", bg: "bg-amber-50/80 border-amber-200 hover:border-amber-400", badge: "bg-amber-500 text-white" },
    maintenance: { label: "Bảo trì", bg: "bg-slate-100 border-slate-300 hover:border-slate-400", badge: "bg-slate-600 text-white" }
  };

  container.innerHTML = Object.keys(floors).sort((a, b) => a - b).map((f) => {
    const cards = floors[f].sort((a, b) => String(a.number).localeCompare(String(b.number))).map((r) => {
      const m = statusMeta[r.status] || statusMeta.available;
      const srvCount = (r.currentStay?.services || []).reduce((s, x) => s + Number(x.qty || 1), 0);
      const guestLine = r.status === "occupied" && r.currentStay
        ? `<div class="mt-2.5 pt-2 border-t border-blue-200/70 text-xs text-blue-900 space-y-0.5">
             <p class="font-semibold truncate"><i class="fa-solid fa-user mr-1"></i>${r.currentStay.guestName}</p>
             <p class="text-[11px] text-blue-700 flex items-center justify-between">
               <span>${r.currentStay.rentType === "hour" ? "Giờ" : r.currentStay.rentType === "overnight" ? "Đêm" : "Ngày"} • ${fmtTime(r.currentStay.checkInAt).slice(0, 5)}</span>
               ${srvCount ? `<span class="font-semibold">${srvCount} món</span>` : ""}
             </p>
           </div>`
        : `<div class="mt-2.5 pt-2 border-t border-slate-200/60 text-[11px] text-slate-600 flex justify-between tabular-nums">
             <span>Ngày: <b>${fmtMoney(r.priceDay)}</b></span>
             <span>Giờ: <b>${fmtMoney(r.priceHour)}</b></span>
           </div>`;

      return `
        <div onclick="openRoomAction('${r.id}')" class="cursor-pointer rounded-2xl border p-4 transition-all shadow-2xs ${m.bg}">
          <div class="flex items-start justify-between gap-2">
            <div>
              <h4 class="text-lg font-bold text-slate-900 tabular-nums">P.${r.number}</h4>
              <p class="text-xs text-slate-500 truncate">${r.type || "Standard"}</p>
            </div>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap ${m.badge}">${m.label}</span>
          </div>
          ${guestLine}
        </div>
      `;
    }).join("");

    return `
      <div>
        <h3 class="text-xs font-bold text-slate-600 uppercase tracking-wider mb-2.5 flex items-center gap-2">
          <i class="fa-solid fa-layer-group text-emerald-600"></i> Tầng ${f}
        </h3>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">${cards}</div>
      </div>
    `;
  }).join("");
}

function calcStayBill(room) {
  const stay = room.currentStay;
  if (!stay) return { roomTotal: 0, serviceTotal: 0, hours: 0, days: 0 };
  const ms = Math.max(0, Date.now() - (stay.checkInAt || Date.now()));
  const hours = Math.max(1, Math.ceil(ms / 3600000));
  const days = Math.max(1, Math.ceil(ms / 86400000));

  let roomTotal = 0;
  if (stay.rentType === "hour") {
    roomTotal = Number(room.priceHour || 0) + Math.max(0, hours - 1) * Math.round(Number(room.priceHour || 0) * 0.4);
  } else if (stay.rentType === "overnight") {
    roomTotal = Number(room.priceOvernight || 0);
  } else {
    roomTotal = days * Number(room.priceDay || 0);
  }

  const serviceTotal = (stay.services || []).reduce((s, x) => s + Number(x.price || 0) * Number(x.qty || 1), 0);
  return { roomTotal, serviceTotal, hours, days };
}

window.openRoomAction = (roomId) => {
  const room = state.rooms[roomId];
  if (!room) return;

  if (room.status === "available") {
    openModal(`Nhận phòng P.${room.number} (${room.type})`, `
      <form onsubmit="submitCheckIn(event, '${roomId}')" class="space-y-4 text-sm">
        <div>
          <label class="block text-slate-600 mb-1">Họ tên khách hàng *</label>
          <input name="guestName" required class="w-full px-3 py-2 border border-slate-200 rounded-xl" placeholder="Nguyễn Văn A" />
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-slate-600 mb-1">Số điện thoại</label>
            <input name="phone" class="w-full px-3 py-2 border border-slate-200 rounded-xl" placeholder="09xx..." />
          </div>
          <div>
            <label class="block text-slate-600 mb-1">CCCD / Passport</label>
            <input name="cccd" class="w-full px-3 py-2 border border-slate-200 rounded-xl" placeholder="0680..." />
          </div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-slate-600 mb-1">Hình thức thuê</label>
            <select name="rentType" class="w-full px-3 py-2 border border-slate-200 rounded-xl">
              <option value="day">Theo ngày (${fmtMoney(room.priceDay)})</option>
              <option value="overnight">Qua đêm (${fmtMoney(room.priceOvernight)})</option>
              <option value="hour">Theo giờ (${fmtMoney(room.priceHour)}/giờ đầu)</option>
            </select>
          </div>
          <div>
            <label class="block text-slate-600 mb-1">Đặt trước / Trả trước (đ)</label>
            <input name="deposit" type="number" value="0" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
          </div>
        </div>
        <div class="flex items-center justify-between pt-3 border-t border-slate-100">
          <button type="button" onclick="setRoomStatus('${roomId}', 'maintenance')" class="text-xs text-slate-500 hover:text-slate-800 underline">Chuyển bảo trì</button>
          <button type="submit" class="px-5 py-2 bg-[#059669] hover:bg-emerald-700 text-white rounded-xl font-semibold">Check-in</button>
        </div>
      </form>
    `);
  } else if (room.status === "occupied") {
    const stay = room.currentStay || {};
    const bill = calcStayBill(room);
    const deposit = Number(stay.deposit || 0);
    const finalTotal = Math.max(0, bill.roomTotal + bill.serviceTotal - deposit);
    const srvOptions = Object.entries(state.services)
      .map(([id, s]) => {
        const stockTxt = s.stock !== undefined ? ` [Tồn: ${s.stock}]` : "";
        return `<option value="${id}">${s.name} - ${fmtMoney(s.price)}${stockTxt}</option>`;
      }).join("");

    const usedSrvHtml = (stay.services || []).length
      ? (stay.services || []).map((s, idx) => `
          <div class="flex items-center justify-between py-1 text-xs">
            <span>${s.name} x${s.qty}</span>
            <div class="flex items-center gap-2">
              <span class="font-medium tabular-nums">${fmtMoney(s.price * s.qty)}</span>
              <button type="button" onclick="removeRoomService('${roomId}', ${idx})" class="text-rose-500 hover:text-rose-700"><i class="fa-solid fa-trash"></i></button>
            </div>
          </div>`).join("")
      : `<p class="text-xs text-slate-400 italic">Chưa sử dụng dịch vụ</p>`;

    openModal(`Phòng P.${room.number} • ${stay.guestName || ""}`, `
      <div class="space-y-4 text-sm">
        <div class="bg-blue-50 p-3 rounded-xl text-xs text-blue-900 flex flex-wrap justify-between gap-2">
          <span><b>SĐT:</b> ${stay.phone || "-"} • <b>CCCD:</b> ${stay.cccd || "-"}</span>
          <span><b>Nhận:</b> ${fmtTime(stay.checkInAt)} (${bill.hours}h)</span>
        </div>

        <div class="border border-slate-200 rounded-xl p-3 space-y-2">
          <p class="font-semibold text-xs text-slate-700 uppercase">Thêm Dịch vụ / Minibar</p>
          <div class="flex gap-2">
            <select id="add-srv-id" class="flex-1 px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs">${srvOptions || `<option value="">Chưa có dịch vụ</option>`}</select>
            <input id="add-srv-qty" type="number" min="1" value="1" class="w-16 px-2 py-1.5 border border-slate-200 rounded-lg text-xs text-center" />
            <button type="button" onclick="addServiceToRoom('${roomId}')" class="px-3 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-semibold">Thêm</button>
          </div>
          <div class="pt-2 border-t border-slate-100">${usedSrvHtml}</div>
        </div>

        <div class="bg-slate-50 p-3 rounded-xl space-y-1.5 text-sm tabular-nums">
          <div class="flex justify-between"><span>Tiền phòng tạm tính:</span><b>${fmtMoney(bill.roomTotal)}</b></div>
          <div class="flex justify-between"><span>Tiền dịch vụ:</span><b>${fmtMoney(bill.serviceTotal)}</b></div>
          <div class="flex justify-between text-slate-500"><span>Đã đặt cọc:</span><span>-${fmtMoney(deposit)}</span></div>
          <div class="flex justify-between text-base font-bold text-emerald-700 pt-2 border-t border-slate-200">
            <span>Cần thanh toán:</span><span>${fmtMoney(finalTotal)}</span>
          </div>
        </div>

        <div class="flex items-center gap-2">
          <select id="checkout-method" class="flex-1 px-3 py-2 border border-slate-200 rounded-xl text-sm">
            <option value="Tiền mặt">Tiền mặt</option>
            <option value="Chuyển khoản">Chuyển khoản (VietQR)</option>
            <option value="Thẻ POS">Thẻ POS</option>
          </select>
          <button onclick="submitCheckOut('${roomId}')" class="px-5 py-2 bg-[#059669] hover:bg-emerald-700 text-white rounded-xl font-semibold">
            Trả phòng & In HĐ
          </button>
        </div>
      </div>
    `);
  } else if (room.status === "dirty") {
    openModal(`Phòng P.${room.number} đang chờ dọn`, `
      <div class="space-y-4 text-sm text-center py-4">
        <i class="fa-solid fa-broom text-4xl text-amber-500"></i>
        <p class="text-slate-600">Xác nhận phòng <b>P.${room.number}</b> đã dọn xong?</p>
        <button onclick="setRoomStatus('${roomId}', 'available')" class="px-6 py-2.5 bg-[#059669] hover:bg-emerald-700 text-white rounded-xl font-semibold">
          Đã dọn xong (Trống sạch)
        </button>
      </div>
    `);
  } else {
    openModal(`Phòng P.${room.number} đang bảo trì`, `
      <div class="space-y-4 text-sm text-center py-4">
        <i class="fa-solid fa-screwdriver-wrench text-4xl text-slate-400"></i>
        <p class="text-slate-600">Hoàn tất bảo trì phòng <b>P.${room.number}</b>?</p>
        <button onclick="setRoomStatus('${roomId}', 'available')" class="px-6 py-2.5 bg-[#059669] hover:bg-emerald-700 text-white rounded-xl font-semibold">
          Mở lại phòng
        </button>
      </div>
    `);
  }
};

window.submitCheckIn = async (e, roomId) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    await update(ref(db, `pms/rooms/${roomId}`), {
      status: "occupied",
      currentStay: {
        guestName: fd.get("guestName").trim(),
        phone: fd.get("phone").trim(),
        cccd: fd.get("cccd").trim(),
        rentType: fd.get("rentType"),
        deposit: Number(fd.get("deposit") || 0),
        checkInAt: Date.now(),
        services: []
      }
    });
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
      createdAt: Date.now()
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
  await update(ref(db, `pms/rooms/${roomId}/currentStay`), { services: list });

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
      createdAt: Date.now()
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
  const total = Math.max(0, bill.roomTotal + bill.serviceTotal);
  const finalCollect = Math.max(0, total - deposit);
  const payMethod = document.getElementById("checkout-method").value;
  const now = Date.now();
  const code = "HD" + String(now).slice(-6);

  const invData = {
    code,
    roomNumber: room.number,
    guestName: stay.guestName,
    phone: stay.phone || "",
    cccd: stay.cccd || "",
    checkInAt: stay.checkInAt,
    checkoutAt: now,
    roomTotal: bill.roomTotal,
    serviceTotal: bill.serviceTotal,
    deposit,
    total: finalCollect,
    payMethod,
    services: stay.services || []
  };

  try {
    await push(ref(db, "pms/invoices"), invData);
    await push(ref(db, "pms/cashflow"), {
      code: "PT" + String(now).slice(-6),
      type: "in",
      category: "Thu tiền phòng",
      amount: finalCollect,
      method: payMethod,
      person: stay.guestName || "",
      note: `Thanh toán HĐ ${code} - P.${room.number}`,
      createdAt: now,
      autoRef: code
    });
    await update(ref(db, `pms/rooms/${roomId}`), { status: "dirty", currentStay: null });
    closeModal();
    showToast("Đã thanh toán & tạo hóa đơn " + code);
    printInvoiceObj(invData);
  } catch (err) {
    showToast("Lỗi thanh toán: " + err.message, "error");
  }
};

// 3. BOOKINGS & NHẬN PHÒNG TỪ ĐẶT TRƯỚC
function findRoomKeyByNumber(roomNumber) {
  const target = String(roomNumber || "").trim();
  if (!target) return null;
  if (state.rooms[`P${target}`]) return `P${target}`;
  const found = Object.entries(state.rooms).find(
    ([, r]) => String(r.number || "").trim() === target
  );
  return found ? found[0] : null;
}

function renderBookings() {
  const tbody = document.getElementById("bookings-table-body");
  const entries = Object.entries(state.bookings).sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0));
  if (!entries.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="px-4 py-8 text-center text-slate-400">Chưa có đặt phòng trước nào</td></tr>`;
    return;
  }
  tbody.innerHTML = entries.map(([id, b]) => {
    const isPending = b.status === "pending";
    const isCheckedIn = b.status === "checked_in";
    const badgeClass = isPending
      ? "bg-amber-100 text-amber-800"
      : isCheckedIn
        ? "bg-blue-100 text-blue-800"
        : "bg-slate-100 text-slate-600";
    const badgeLabel = isPending ? "Chờ nhận" : isCheckedIn ? "Đã nhận phòng" : "Đã hủy";

    return `
      <tr class="hover:bg-slate-50">
        <td class="px-4 py-2.5 font-medium">${b.guestName}</td>
        <td class="px-4 py-2.5 text-xs text-slate-600">${b.phone || "-"}<br>${b.cccd || ""}</td>
        <td class="px-4 py-2.5 font-semibold">P.${b.roomNumber || "?"}</td>
        <td class="px-4 py-2.5 text-xs">${b.checkInDate || ""} → ${b.checkOutDate || ""}</td>
        <td class="px-4 py-2.5 text-right tabular-nums">${fmtMoney(b.deposit)}</td>
        <td class="px-4 py-2.5"><span class="px-2 py-0.5 rounded-full text-xs ${badgeClass}">${badgeLabel}</span></td>
        <td class="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">
          ${isPending ? `
            <button onclick="openBookingCheckInModal('${id}')" class="px-2.5 py-1 bg-[#059669] hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold">
              <i class="fa-solid fa-right-to-bracket mr-1"></i>Nhận phòng
            </button>
            <button onclick="deleteBooking('${id}')" class="text-rose-500 hover:underline text-xs">Hủy</button>
          ` : `<span class="text-xs text-slate-400">-</span>`}
        </td>
      </tr>
    `;
  }).join("");
}

window.openBookingModal = () => {
  const roomOpts = Object.values(state.rooms).map((r) => `<option value="${r.number}">P.${r.number} (${r.type})</option>`).join("");
  openModal("Tạo đặt phòng trước", `
    <form onsubmit="submitBooking(event)" class="space-y-3 text-sm">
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
          <input name="checkInDate" type="date" required class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
        <div>
          <label class="block text-slate-600 mb-1">Ngày trả</label>
          <input name="checkOutDate" type="date" required class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
      </div>
      <div>
        <label class="block text-slate-600 mb-1">Tiền đặt cọc (đ)</label>
        <input name="deposit" type="number" value="0" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
      </div>
      <div class="pt-3 flex justify-end">
        <button type="submit" class="px-5 py-2 bg-[#059669] text-white rounded-xl font-semibold">Lưu đặt phòng</button>
      </div>
    </form>
  `);
};

window.submitBooking = async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  await push(ref(db, "pms/bookings"), {
    guestName: fd.get("guestName").trim(),
    phone: fd.get("phone").trim(),
    roomNumber: fd.get("roomNumber"),
    checkInDate: fd.get("checkInDate"),
    checkOutDate: fd.get("checkOutDate"),
    deposit: Number(fd.get("deposit") || 0),
    status: "pending",
    createdAt: Date.now()
  });
  closeModal();
  showToast("Đã tạo đặt phòng mới");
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
    <option value="${k}" ${k === selectedKey ? "selected" : ""}>
      P.${r.number} - ${r.type} (Ngày: ${fmtMoney(r.priceDay)} | Giờ: ${fmtMoney(r.priceHour)})
    </option>
  `).join("");

  const warningNote = preferredKey && state.rooms[preferredKey]?.status !== "available"
    ? `<p class="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
         Phòng đặt trước <b>P.${b.roomNumber}</b> hiện không trống. Vui lòng chọn phòng trống thay thế.
       </p>`
    : "";

  openModal(`Nhận phòng cho ${b.guestName}`, `
    <form onsubmit="submitBookingCheckIn(event, '${bookingId}')" class="space-y-3 text-sm">
      ${warningNote}
      <div>
        <label class="block text-slate-600 mb-1">Phòng nhận *</label>
        <select name="roomId" required class="w-full px-3 py-2 border border-slate-200 rounded-xl">${roomOptions}</select>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-slate-600 mb-1">Họ tên khách *</label>
          <input name="guestName" required value="${b.guestName || ""}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
        <div>
          <label class="block text-slate-600 mb-1">Số điện thoại</label>
          <input name="phone" value="${b.phone || ""}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
      </div>
      <div class="grid grid-cols-3 gap-3">
        <div>
          <label class="block text-slate-600 mb-1">CCCD / Passport</label>
          <input name="cccd" value="${b.cccd || ""}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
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
        <button type="submit" class="px-5 py-2 bg-[#059669] hover:bg-emerald-700 text-white rounded-xl font-semibold">Xác nhận nhận phòng</button>
      </div>
    </form>
  `);
};

window.submitBookingCheckIn = async (e, bookingId) => {
  e.preventDefault();
  const b = state.bookings[bookingId];
  if (!b) return;

  const fd = new FormData(e.target);
  const roomId = fd.get("roomId");
  const room = state.rooms[roomId];
  if (!room) return showToast("Không tìm thấy phòng đã chọn", "error");
  if (room.status !== "available") return showToast(`Phòng P.${room.number} hiện không trống`, "warning");

  const guestName = String(fd.get("guestName") || "").trim();
  const phone = String(fd.get("phone") || "").trim();
  const cccd = String(fd.get("cccd") || "").trim();
  const rentType = fd.get("rentType") || "day";
  const deposit = Number(fd.get("deposit") || 0);
  const now = Date.now();

  try {
    await update(ref(db), {
      [`pms/rooms/${roomId}/status`]: "occupied",
      [`pms/rooms/${roomId}/currentStay`]: {
        bookingId,
        guestName,
        phone,
        cccd,
        rentType,
        deposit,
        checkInAt: now,
        services: []
      },
      [`pms/bookings/${bookingId}/status`]: "checked_in",
      [`pms/bookings/${bookingId}/checkedInRoom`]: room.number,
      [`pms/bookings/${bookingId}/checkedInAt`]: now
    });

    closeModal();
    showToast(`Đã nhận phòng P.${room.number} cho khách ${guestName}`);
    switchTab("rooms");
  } catch (err) {
    showToast("Lỗi nhận phòng: " + err.message, "error");
  }
};

window.deleteBooking = async (id) => {
  if (!confirm("Hủy đặt phòng này?")) return;
  await remove(ref(db, `pms/bookings/${id}`));
  showToast("Đã hủy đặt phòng");
};

// 4. SERVICES & MINIBAR EXCEL
function renderServices() {
  const tbody = document.getElementById("services-table-body");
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
        <td class="px-4 py-2.5 font-medium">${s.name}</td>
        <td class="px-4 py-2.5"><span class="px-2 py-0.5 rounded-full text-xs bg-slate-100">${s.category || "Minibar"}</span></td>
        <td class="px-4 py-2.5 text-slate-600">${s.unit || "Lon/Chai"}</td>
        <td class="px-4 py-2.5 text-right font-semibold text-emerald-700 tabular-nums">${fmtMoney(s.price)}</td>
        <td class="px-4 py-2.5 text-right font-bold tabular-nums ${isLow ? "text-rose-600" : "text-slate-700"}">${hasStock ? stockNum : "0"}</td>
        <td class="px-4 py-2.5 text-right space-x-3 whitespace-nowrap">
          <button onclick="openServiceModal('${id}')" class="text-blue-600 hover:underline text-xs font-medium">
            <i class="fa-solid fa-pen-to-square mr-0.5"></i> Sửa
          </button>
          <button onclick="deleteService('${id}')" class="text-rose-500 hover:underline text-xs font-medium">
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
    <form onsubmit="submitService(event, ${isEdit ? `'${serviceId}'` : "null"})" class="space-y-3 text-sm">
      <div>
        <label class="block text-slate-600 mb-1">Tên dịch vụ *</label>
        <input name="name" required value="${existing ? existing.name : ""}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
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
          <input name="unit" value="${existing ? existing.unit || "Lon/Chai" : "Lon/Chai"}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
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
        <button type="submit" class="px-5 py-2 bg-[#059669] hover:bg-emerald-700 text-white rounded-xl font-semibold">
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

  try {
    if (serviceId && state.services[serviceId]) {
      const oldStock = Number(state.services[serviceId].stock ?? 0);
      await update(ref(db, `pms/services/${serviceId}`), {
        name,
        category,
        unit,
        price,
        stock,
        minStock
      });

      if (stock !== oldStock) {
        await push(ref(db, "pms/inventoryLogs"), {
          type: "adjust",
          serviceId,
          serviceName: name,
          qtyChange: stock - oldStock,
          afterStock: stock,
          note: "Điều chỉnh khi sửa dịch vụ",
          createdAt: now
        });
      }
      closeModal();
      showToast(`Đã cập nhật dịch vụ "${name}"`);
    } else {
      const newRef = await push(ref(db, "pms/services"), {
        name,
        category,
        unit,
        price,
        stock,
        minStock
      });
      if (stock > 0) {
        await push(ref(db, "pms/inventoryLogs"), {
          type: "in",
          serviceId: newRef.key,
          serviceName: name,
          qtyChange: stock,
          afterStock: stock,
          note: "Tồn đầu khi tạo dịch vụ",
          createdAt: now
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
                  <td class="px-3 py-2 font-medium">${x.name}</td>
                  <td class="px-3 py-2">${x.category}</td>
                  <td class="px-3 py-2 text-right tabular-nums">${fmtMoney(x.price)}</td>
                  <td class="px-3 py-2 text-right font-semibold tabular-nums">${x.stock}</td>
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
          <button type="button" id="btn-confirm-excel-import" class="px-5 py-2 bg-[#059669] hover:bg-emerald-700 text-white rounded-xl font-semibold">Lưu lên Firebase</button>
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
window.renderGuests = () => {
  const q = (document.getElementById("guest-search")?.value || "").toLowerCase();
  const map = {};
  Object.values(state.invoices).forEach((inv) => {
    const key = (inv.phone || inv.guestName || "").toLowerCase();
    if (!key) return;
    if (!map[key]) map[key] = { name: inv.guestName, phone: inv.phone || "-", cccd: inv.cccd || "-", visits: 0, spent: 0 };
    map[key].visits += 1;
    map[key].spent += Number(inv.total || 0);
  });

  const list = Object.values(map).filter((g) =>
    g.name.toLowerCase().includes(q) || g.phone.toLowerCase().includes(q) || g.cccd.toLowerCase().includes(q)
  );

  const tbody = document.getElementById("guests-table-body");
  tbody.innerHTML = list.length
    ? list.map((g) => `
      <tr class="hover:bg-slate-50">
        <td class="px-4 py-2.5 font-medium">${g.name}</td>
        <td class="px-4 py-2.5">${g.phone}</td>
        <td class="px-4 py-2.5 font-mono text-xs">${g.cccd}</td>
        <td class="px-4 py-2.5 text-center"><span class="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-xs font-semibold tabular-nums">${g.visits}</span></td>
        <td class="px-4 py-2.5 text-right font-semibold text-emerald-700 tabular-nums">${fmtMoney(g.spent)}</td>
      </tr>
    `).join("")
    : `<tr><td colspan="5" class="px-4 py-8 text-center text-slate-400">Chưa có dữ liệu khách hàng</td></tr>`;
};

// 6. REPORTS
function renderReports() {
  const list = Object.values(state.invoices).sort((a, b) => (b.checkoutAt || 0) - (a.checkoutAt || 0));
  const totalRev = list.reduce((s, i) => s + Number(i.total || 0), 0);
  document.getElementById("report-summary").textContent = `Tổng cộng: ${list.length} hóa đơn | ${fmtMoney(totalRev)}`;

  const tbody = document.getElementById("invoices-table-body");
  tbody.innerHTML = list.length
    ? list.map((i) => `
      <tr class="hover:bg-slate-50">
        <td class="px-4 py-2.5 font-mono text-xs font-semibold">${i.code || "-"}</td>
        <td class="px-4 py-2.5 font-semibold">P.${i.roomNumber}</td>
        <td class="px-4 py-2.5">${i.guestName}</td>
        <td class="px-4 py-2.5 text-xs">${i.payMethod || "Tiền mặt"}</td>
        <td class="px-4 py-2.5 text-right tabular-nums">${fmtMoney(i.roomTotal)}</td>
        <td class="px-4 py-2.5 text-right tabular-nums">${fmtMoney(i.serviceTotal)}</td>
        <td class="px-4 py-2.5 text-right font-bold text-emerald-700 tabular-nums">${fmtMoney(i.total)}</td>
        <td class="px-4 py-2.5 text-xs text-slate-500">${fmtTime(i.checkoutAt)}</td>
        <td class="px-4 py-2.5 text-right">
          <button onclick='printInvoiceByCode("${i.code}")' class="text-slate-600 hover:text-emerald-600"><i class="fa-solid fa-print"></i></button>
        </td>
      </tr>
    `).join("")
    : `<tr><td colspan="9" class="px-4 py-8 text-center text-slate-400">Chưa có hóa đơn</td></tr>`;
}

window.printInvoiceByCode = (code) => {
  const inv = Object.values(state.invoices).find((x) => x.code === code);
  if (inv) printInvoiceObj(inv);
};

function printInvoiceObj(inv) {
  const area = document.getElementById("print-area");
  const srvRows = (inv.services || []).map((s) =>
    `<div class="flex justify-between text-xs py-0.5"><span>${s.name} x${s.qty}</span><span>${fmtMoney(s.price * s.qty)}</span></div>`
  ).join("");
  area.innerHTML = `
    <div class="text-center border-b border-dashed border-slate-400 pb-3 mb-3">
      <h2 class="text-lg font-bold uppercase">${state.settings.hotelName}</h2>
      <p class="text-xs">${state.settings.address}</p>
      <p class="text-xs">Hotline: ${state.settings.phone}</p>
      <h3 class="font-bold mt-2">HÓA ĐƠN THANH TOÁN</h3>
      <p class="text-xs">Mã: ${inv.code} | Phòng: P.${inv.roomNumber}</p>
    </div>
    <div class="text-xs space-y-1 mb-3">
      <p><b>Khách hàng:</b> ${inv.guestName}</p>
      <p><b>Nhận phòng:</b> ${fmtTime(inv.checkInAt)}</p>
      <p><b>Trả phòng:</b> ${fmtTime(inv.checkoutAt)}</p>
      <p><b>Thanh toán:</b> ${inv.payMethod}</p>
    </div>
    <div class="border-t border-b border-dashed border-slate-400 py-2 space-y-1">
      <div class="flex justify-between"><span>Tiền phòng:</span><span>${fmtMoney(inv.roomTotal)}</span></div>
      ${srvRows}
      <div class="flex justify-between text-xs text-slate-600"><span>Tổng dịch vụ:</span><span>${fmtMoney(inv.serviceTotal)}</span></div>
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
  const list = Object.values(state.invoices);
  if (!list.length) return showToast("Không có dữ liệu để xuất", "warning");
  const rows = [["MaHD", "Phong", "KhachHang", "SDT", "ThanhToan", "TienPhong", "DichVu", "TongCong", "NgayTra"]];
  list.forEach((i) => rows.push([i.code, i.roomNumber, i.guestName, i.phone, i.payMethod, i.roomTotal, i.serviceTotal, i.total, fmtTime(i.checkoutAt)]));
  const csv = "\uFEFF" + rows.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `bao-cao-khach-san-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
};

// 7. SỔ QUỸ THU - CHI
function getFilteredCashflow() {
  const typeFilter = document.getElementById("cf-filter-type")?.value || "all";
  const fromVal = document.getElementById("cf-filter-from")?.value || "";
  const toVal = document.getElementById("cf-filter-to")?.value || "";
  const fromTs = fromVal ? new Date(fromVal + "T00:00:00").getTime() : 0;
  const toTs = toVal ? new Date(toVal + "T23:59:59").getTime() : Infinity;

  return Object.entries(state.cashflow)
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
    const d = now.toISOString().slice(0, 10);
    f.value = d;
    t.value = d;
  } else if (preset === "month") {
    const first = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
    const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().slice(0, 10);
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

  const entries = getFilteredCashflow();
  let totalIn = 0, countIn = 0, totalOut = 0, countOut = 0;

  entries.forEach(([, item]) => {
    const amt = Number(item.amount || 0);
    if (item.type === "in") { totalIn += amt; countIn++; }
    else { totalOut += amt; countOut++; }
  });

  document.getElementById("cf-total-in").textContent = fmtMoney(totalIn);
  document.getElementById("cf-count-in").textContent = `${countIn} phiếu thu`;
  document.getElementById("cf-total-out").textContent = fmtMoney(totalOut);
  document.getElementById("cf-count-out").textContent = `${countOut} phiếu chi`;
  document.getElementById("cf-balance").textContent = fmtMoney(totalIn - totalOut);

  if (!entries.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="px-4 py-8 text-center text-slate-400">Chưa có phiếu thu / chi nào</td></tr>`;
    return;
  }

  tbody.innerHTML = entries.map(([id, item]) => {
    const isIn = item.type === "in";
    return `
      <tr class="hover:bg-slate-50">
        <td class="px-4 py-2.5 font-mono text-xs font-semibold">${item.code || "-"}</td>
        <td class="px-4 py-2.5">
          <span class="px-2 py-0.5 rounded-full text-xs font-medium ${isIn ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"}">
            ${isIn ? "Phiếu Thu" : "Phiếu Chi"}
          </span>
        </td>
        <td class="px-4 py-2.5">
          <p class="font-medium text-slate-800">${item.category || "-"}</p>
          ${item.note ? `<p class="text-xs text-slate-500">${item.note}</p>` : ""}
        </td>
        <td class="px-4 py-2.5 text-slate-600">${item.person || "-"}</td>
        <td class="px-4 py-2.5 text-xs">${item.method || "Tiền mặt"}</td>
        <td class="px-4 py-2.5 text-right font-bold tabular-nums ${isIn ? "text-emerald-700" : "text-rose-600"}">
          ${isIn ? "+" : "-"}${fmtMoney(item.amount)}
        </td>
        <td class="px-4 py-2.5 text-xs text-slate-500">${fmtTime(item.createdAt)}</td>
        <td class="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">
          <button onclick="printCashflow('${id}')" class="text-slate-600 hover:text-emerald-600" title="In phiếu"><i class="fa-solid fa-print"></i></button>
          <button onclick="deleteCashflow('${id}')" class="text-rose-500 hover:text-rose-700" title="Xóa phiếu"><i class="fa-solid fa-trash"></i></button>
        </td>
      </tr>
    `;
  }).join("");
};

window.openCashflowModal = (type = "in") => {
  const isIn = type === "in";
  const categories = isIn
    ? ["Thu tiền phòng", "Thu đặt cọc", "Thu dịch vụ khác", "Thu khác"]
    : ["Nhập hàng Minibar", "Tiền điện / nước / mạng", "Lương nhân viên", "Sửa chữa / bảo trì", "Vật tư buồng phòng", "Chi khác"];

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
        <button type="submit" class="px-5 py-2 ${isIn ? "bg-[#059669] hover:bg-emerald-700" : "bg-rose-600 hover:bg-rose-700"} text-white rounded-xl font-semibold">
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
      createdAt: Date.now()
    });
    closeModal();
    showToast(`Đã tạo ${isIn ? "phiếu thu" : "phiếu chi"} ${code}`);
  } catch (err) {
    showToast("Lỗi lưu phiếu: " + err.message, "error");
  }
};

window.deleteCashflow = async (id) => {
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
  if (!item) return;
  const isIn = item.type === "in";
  const area = document.getElementById("print-area");
  area.innerHTML = `
    <div class="text-center border-b border-dashed border-slate-400 pb-3 mb-3">
      <h2 class="text-lg font-bold uppercase">${state.settings.hotelName}</h2>
      <p class="text-xs">${state.settings.address}</p>
      <h3 class="font-bold mt-2">${isIn ? "PHIẾU THU" : "PHIẾU CHI"}</h3>
      <p class="text-xs">Mã phiếu: ${item.code || "-"} | Ngày: ${fmtTime(item.createdAt)}</p>
    </div>
    <div class="text-xs space-y-1.5 mb-3">
      <p><b>${isIn ? "Người nộp" : "Người nhận"}:</b> ${item.person || "-"}</p>
      <p><b>Hạng mục:</b> ${item.category || "-"}</p>
      <p><b>Nội dung:</b> ${item.note || "-"}</p>
      <p><b>Hình thức:</b> ${item.method || "Tiền mặt"}</p>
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
  const rows = [["MaPhieu", "Loai", "HangMuc", "GhiChu", "NguoiNopNhan", "HinhThuc", "SoTien", "ThoiGian"]];
  entries.forEach(([, i]) => {
    rows.push([i.code, i.type === "in" ? "Thu" : "Chi", i.category, i.note || "", i.person || "", i.method || "Tiền mặt", i.amount, fmtTime(i.createdAt)]);
  });
  const csv = "\uFEFF" + rows.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `so-quy-thu-chi-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
};

// 8. QUẢN LÝ TỒN KHO HÀNG HÓA
window.renderInventory = () => {
  const tbody = document.getElementById("inventory-table-body");
  const logsBody = document.getElementById("inventory-logs-body");
  if (!tbody || !logsBody) return;

  const catFilter = document.getElementById("inv-filter-cat")?.value || "all";
  const onlyLow = document.getElementById("inv-filter-low")?.checked || false;

  const allEntries = Object.entries(state.services);
  let lowCount = 0;
  let totalValue = 0;

  allEntries.forEach(([, s]) => {
    const st = Number(s.stock ?? 0);
    const minSt = Number(s.minStock ?? 5);
    if (st <= minSt) lowCount++;
    totalValue += st * Number(s.costPrice || s.price || 0);
  });

  document.getElementById("inv-total-items").textContent = allEntries.length;
  document.getElementById("inv-low-items").textContent = lowCount;
  document.getElementById("inv-total-value").textContent = fmtMoney(totalValue);

  const filtered = allEntries.filter(([, s]) => {
    if (catFilter !== "all" && (s.category || "Minibar") !== catFilter) return false;
    if (onlyLow && Number(s.stock ?? 0) > Number(s.minStock ?? 5)) return false;
    return true;
  });

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="px-4 py-8 text-center text-slate-400">Không có mặt hàng nào phù hợp</td></tr>`;
  } else {
    tbody.innerHTML = filtered.map(([id, s]) => {
      const stock = Number(s.stock ?? 0);
      const minStock = Number(s.minStock ?? 5);
      const isOut = stock <= 0;
      const isLow = stock > 0 && stock <= minStock;
      const statusBadge = isOut
        ? `<span class="px-2 py-0.5 rounded-full text-xs font-medium bg-rose-100 text-rose-700">Hết hàng</span>`
        : isLow
          ? `<span class="px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800">Sắp hết</span>`
          : `<span class="px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-700">Đủ hàng</span>`;

      return `
        <tr class="hover:bg-slate-50">
          <td class="px-4 py-2.5 font-medium text-slate-800">${s.name}</td>
          <td class="px-4 py-2.5"><span class="px-2 py-0.5 rounded-full text-xs bg-slate-100">${s.category || "Minibar"}</span></td>
          <td class="px-4 py-2.5 text-slate-600">${s.unit || "Lon/Chai"}</td>
          <td class="px-4 py-2.5 text-right tabular-nums">${fmtMoney(s.price)}</td>
          <td class="px-4 py-2.5 text-right font-bold tabular-nums ${isOut ? "text-rose-600" : isLow ? "text-amber-600" : "text-slate-800"}">${stock}</td>
          <td class="px-4 py-2.5 text-center">${statusBadge}</td>
          <td class="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
            <button onclick="openInventoryModal('in', '${id}')" class="px-2 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-lg text-xs font-semibold">+ Nhập</button>
            <button onclick="openInventoryModal('adjust', '${id}')" class="px-2 py-1 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-lg text-xs font-medium">Kiểm kê</button>
          </td>
        </tr>
      `;
    }).join("");
  }

  const logs = Object.values(state.inventoryLogs)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, 50);

  if (!logs.length) {
    logsBody.innerHTML = `<tr><td colspan="6" class="px-4 py-8 text-center text-slate-400">Chưa có lịch sử xuất nhập kho</td></tr>`;
  } else {
    logsBody.innerHTML = logs.map((l) => {
      const label = l.type === "in" ? "Nhập kho" : l.type === "out" ? "Xuất kho" : "Kiểm kê";
      const cls = l.type === "in" ? "bg-emerald-100 text-emerald-700" : l.type === "out" ? "bg-amber-100 text-amber-800" : "bg-blue-100 text-blue-700";
      const change = Number(l.qtyChange || 0);
      return `
        <tr class="hover:bg-slate-50">
          <td class="px-4 py-2.5 text-xs text-slate-500">${fmtTime(l.createdAt)}</td>
          <td class="px-4 py-2.5"><span class="px-2 py-0.5 rounded-full text-xs font-medium ${cls}">${label}</span></td>
          <td class="px-4 py-2.5 font-medium">${l.serviceName || "-"}</td>
          <td class="px-4 py-2.5 text-right font-bold tabular-nums ${change >= 0 ? "text-emerald-700" : "text-rose-600"}">${change > 0 ? "+" : ""}${change}</td>
          <td class="px-4 py-2.5 text-right font-semibold tabular-nums">${l.afterStock ?? "-"}</td>
          <td class="px-4 py-2.5 text-xs text-slate-600">${l.note || "-"}</td>
        </tr>
      `;
    }).join("");
  }
};

window.openInventoryModal = (mode = "in", presetId = "") => {
  const entries = Object.entries(state.services);
  if (!entries.length) return showToast("Chưa có mặt hàng nào trong Dịch vụ & Minibar", "warning");

  const titles = { in: "Nhập kho hàng hóa", out: "Xuất hủy / Xuất nội bộ", adjust: "Kiểm kê điều chỉnh tồn" };
  const opts = entries.map(([id, s]) =>
    `<option value="${id}" ${id === presetId ? "selected" : ""}>${s.name} (Tồn: ${Number(s.stock ?? 0)})</option>`
  ).join("");

  openModal(titles[mode], `
    <form onsubmit="submitInventory(event, '${mode}')" class="space-y-3 text-sm">
      <div>
        <label class="block text-slate-600 mb-1">Chọn mặt hàng *</label>
        <select name="serviceId" required class="w-full px-3 py-2 border border-slate-200 rounded-xl">${opts}</select>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-slate-600 mb-1">${mode === "adjust" ? "Số lượng thực tế *" : "Số lượng *"}</label>
          <input name="qty" type="number" min="${mode === "adjust" ? 0 : 1}" required value="${mode === "adjust" ? 0 : 10}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
        ${mode === "in" ? `
        <div>
          <label class="block text-slate-600 mb-1">Tổng tiền nhập (đ)</label>
          <input name="totalCost" type="number" min="0" value="0" placeholder="0" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>` : `
        <div>
          <label class="block text-slate-600 mb-1">Ngưỡng cảnh báo mới</label>
          <input name="minStock" type="number" min="0" placeholder="Giữ nguyên" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>`}
      </div>
      ${mode === "in" ? `
      <label class="flex items-center gap-2 text-xs text-slate-600">
        <input name="createCashflow" type="checkbox" checked class="rounded border-slate-300" />
        Tự động tạo <b>Phiếu Chi</b> bên Sổ quỹ nếu có nhập tổng tiền
      </label>` : ""}
      <div>
        <label class="block text-slate-600 mb-1">Ghi chú</label>
        <input name="note" placeholder="VD: Nhập từ đại lý..." class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
      </div>
      <div class="pt-3 flex justify-end gap-2 border-t border-slate-100">
        <button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl">Hủy</button>
        <button type="submit" class="px-5 py-2 bg-[#059669] hover:bg-emerald-700 text-white rounded-xl font-semibold">Xác nhận</button>
      </div>
    </form>
  `);
};

window.submitInventory = async (e, mode) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const serviceId = fd.get("serviceId");
  const srv = state.services[serviceId];
  if (!srv) return showToast("Không tìm thấy mặt hàng", "error");

  const qty = Number(fd.get("qty") || 0);
  const oldStock = Number(srv.stock ?? 0);
  const note = String(fd.get("note") || "").trim();
  const now = Date.now();

  let newStock = oldStock;
  let qtyChange = 0;
  if (mode === "in") { newStock = oldStock + qty; qtyChange = qty; }
  else if (mode === "out") { newStock = Math.max(0, oldStock - qty); qtyChange = -qty; }
  else { newStock = qty; qtyChange = newStock - oldStock; }

  const patch = { stock: newStock };
  const minStockVal = fd.get("minStock");
  if (minStockVal !== null && String(minStockVal).trim() !== "") patch.minStock = Number(minStockVal);
  const totalCost = Number(fd.get("totalCost") || 0);
  if (mode === "in" && totalCost > 0 && qty > 0) patch.costPrice = Math.round(totalCost / qty);

  try {
    await update(ref(db, `pms/services/${serviceId}`), patch);
    await push(ref(db, "pms/inventoryLogs"), {
      type: mode,
      serviceId,
      serviceName: srv.name,
      qtyChange,
      afterStock: newStock,
      note: note || (mode === "in" ? "Nhập kho" : mode === "out" ? "Xuất hủy / nội bộ" : "Kiểm kê kho"),
      createdAt: now
    });

    if (mode === "in" && totalCost > 0 && fd.get("createCashflow") === "on") {
      await push(ref(db, "pms/cashflow"), {
        code: "PC" + String(now).slice(-6),
        type: "out",
        category: "Nhập hàng Minibar",
        amount: totalCost,
        method: "Tiền mặt",
        person: "",
        note: `Nhập ${qty} ${srv.unit || ""} ${srv.name}${note ? " - " + note : ""}`,
        createdAt: now
      });
    }

    closeModal();
    showToast(`Đã cập nhật tồn kho ${srv.name}: ${newStock}`);
  } catch (err) {
    showToast("Lỗi cập nhật kho: " + err.message, "error");
  }
};

// 9. SETTINGS, SỬA PHÒNG & TẠO NHANH NHIỀU PHÒNG
function fillSettingsForm() {
  const n = document.getElementById("set-hotel-name");
  if (!n) return;
  n.value = state.settings.hotelName || "";
  document.getElementById("set-hotel-address").value = state.settings.address || "";
  document.getElementById("set-hotel-phone").value = state.settings.phone || "";
}

window.saveHotelSettings = async () => {
  await set(ref(db, "pms/settings"), {
    hotelName: document.getElementById("set-hotel-name").value.trim(),
    address: document.getElementById("set-hotel-address").value.trim(),
    phone: document.getElementById("set-hotel-phone").value.trim()
  });
  showToast("Đã lưu thông tin khách sạn");
};

function renderSettingsRooms() {
  const tbody = document.getElementById("settings-rooms-body");
  if (!tbody) return;
  const entries = Object.entries(state.rooms).sort((a, b) => String(a[1].number).localeCompare(String(b[1].number)));
  tbody.innerHTML = entries.map(([id, r]) => `
    <tr class="hover:bg-slate-50">
      <td class="px-4 py-2.5 font-bold tabular-nums">P.${r.number}</td>
      <td class="px-4 py-2.5">Tầng ${r.floor}</td>
      <td class="px-4 py-2.5">${r.type}</td>
      <td class="px-4 py-2.5 text-right tabular-nums">${fmtMoney(r.priceHour)}</td>
      <td class="px-4 py-2.5 text-right tabular-nums">${fmtMoney(r.priceOvernight)}</td>
      <td class="px-4 py-2.5 text-right font-semibold tabular-nums">${fmtMoney(r.priceDay)}</td>
      <td class="px-4 py-2.5 text-right space-x-3 whitespace-nowrap">
        <button onclick="openRoomEditModal('${id}')" class="text-blue-600 hover:underline text-xs font-medium"><i class="fa-solid fa-pen-to-square mr-0.5"></i> Sửa</button>
        <button onclick="deleteRoom('${id}')" class="text-rose-500 hover:underline text-xs font-medium"><i class="fa-solid fa-trash mr-0.5"></i> Xóa</button>
      </td>
    </tr>
  `).join("");
}

window.openRoomEditModal = (roomId = null) => {
  const existing = roomId ? state.rooms[roomId] : null;
  const isEdit = Boolean(existing);

  openModal(isEdit ? `Sửa phòng P.${existing.number}` : "Thêm phòng mới", `
    <form onsubmit="submitSaveRoom(event, ${isEdit ? `'${roomId}'` : "null"})" class="space-y-3 text-sm">
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-slate-600 mb-1">Số phòng *</label>
          <input name="number" required value="${existing ? existing.number : ""}" ${isEdit ? "readonly" : ""} placeholder="401" class="w-full px-3 py-2 border border-slate-200 rounded-xl ${isEdit ? "bg-slate-100 text-slate-500 cursor-not-allowed" : ""}" />
        </div>
        <div>
          <label class="block text-slate-600 mb-1">Tầng</label>
          <input name="floor" type="number" value="${existing ? existing.floor : 1}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
      </div>
      <div>
        <label class="block text-slate-600 mb-1">Hạng phòng</label>
        <input name="type" value="${existing ? existing.type : "Standard Single"}" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
      </div>
      <div class="grid grid-cols-3 gap-2">
        <div>
          <label class="block text-slate-600 mb-1 text-xs">Giá giờ đầu</label>
          <input name="priceHour" type="number" value="${existing ? existing.priceHour : 120000}" class="w-full px-2 py-2 border border-slate-200 rounded-xl" />
        </div>
        <div>
          <label class="block text-slate-600 mb-1 text-xs">Giá qua đêm</label>
          <input name="priceOvernight" type="number" value="${existing ? existing.priceOvernight : 350000}" class="w-full px-2 py-2 border border-slate-200 rounded-xl" />
        </div>
        <div>
          <label class="block text-slate-600 mb-1 text-xs">Giá ngày</label>
          <input name="priceDay" type="number" value="${existing ? existing.priceDay : 450000}" class="w-full px-2 py-2 border border-slate-200 rounded-xl" />
        </div>
      </div>
      <div class="pt-3 flex justify-end gap-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl">Hủy</button>
        <button type="submit" class="px-5 py-2 bg-[#059669] hover:bg-emerald-700 text-white rounded-xl font-semibold">${isEdit ? "Lưu thay đổi" : "Thêm phòng"}</button>
      </div>
    </form>
  `);
};

window.submitSaveRoom = async (e, roomId) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const num = fd.get("number").trim();
  const data = {
    number: num,
    floor: Number(fd.get("floor") || 1),
    type: fd.get("type").trim(),
    priceHour: Number(fd.get("priceHour") || 120000),
    priceOvernight: Number(fd.get("priceOvernight") || 350000),
    priceDay: Number(fd.get("priceDay") || 450000)
  };

  try {
    if (roomId) {
      await update(ref(db, `pms/rooms/${roomId}`), data);
      showToast(`Đã cập nhật phòng P.${num}`);
    } else {
      await set(ref(db, `pms/rooms/P${num}`), { ...data, status: "available" });
      showToast(`Đã thêm phòng P.${num}`);
    }
    closeModal();
  } catch (err) {
    showToast("Lỗi lưu phòng: " + err.message, "error");
  }
};

function parseRoomNumbersInput(raw) {
  const result = new Set();
  const parts = String(raw || "").split(",").map((s) => s.trim()).filter(Boolean);
  for (const part of parts) {
    const rangeMatch = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      const start = parseInt(rangeMatch[1], 10);
      const end = parseInt(rangeMatch[2], 10);
      const padLen = rangeMatch[1].length;
      if (end < start || end - start > 100) throw new Error(`Dải phòng "${part}" không hợp lệ.`);
      for (let n = start; n <= end; n++) result.add(String(n).padStart(padLen, "0"));
    } else {
      result.add(part);
    }
  }
  return Array.from(result);
}

window.openBulkRoomModal = () => {
  openModal("Tạo nhanh nhiều phòng", `
    <form onsubmit="submitBulkRooms(event)" class="space-y-3 text-sm">
      <div>
        <label class="block text-slate-600 mb-1">Dải số hoặc danh sách phòng *</label>
        <input name="roomsRange" required placeholder="VD: 101-108 hoặc 101, 102, 201, 202" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        <p class="text-[11px] text-slate-500 mt-1">Hỗ trợ dải <code>start-end</code> và dấu phẩy. Tầng = 0 sẽ tự lấy chữ số đầu.</p>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-slate-600 mb-1">Tầng (0 = tự động)</label>
          <input name="floor" type="number" min="0" value="0" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
        <div>
          <label class="block text-slate-600 mb-1">Hạng phòng</label>
          <input name="type" value="Standard Double" class="w-full px-3 py-2 border border-slate-200 rounded-xl" />
        </div>
      </div>
      <div class="grid grid-cols-3 gap-2">
        <div>
          <label class="block text-slate-600 mb-1 text-xs">Giá giờ đầu</label>
          <input name="priceHour" type="number" value="120000" class="w-full px-2 py-2 border border-slate-200 rounded-xl" />
        </div>
        <div>
          <label class="block text-slate-600 mb-1 text-xs">Giá qua đêm</label>
          <input name="priceOvernight" type="number" value="350000" class="w-full px-2 py-2 border border-slate-200 rounded-xl" />
        </div>
        <div>
          <label class="block text-slate-600 mb-1 text-xs">Giá ngày</label>
          <input name="priceDay" type="number" value="450000" class="w-full px-2 py-2 border border-slate-200 rounded-xl" />
        </div>
      </div>
      <label class="flex items-center gap-2 text-xs text-slate-600 pt-1">
        <input type="checkbox" name="overwrite" class="rounded border-slate-300" />
        Ghi đè nếu số phòng đã tồn tại
      </label>
      <div class="pt-3 flex justify-end gap-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl">Hủy</button>
        <button type="submit" class="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-semibold">Tạo hàng loạt</button>
      </div>
    </form>
  `);
};

window.submitBulkRooms = async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  let numbers = [];
  try { numbers = parseRoomNumbersInput(fd.get("roomsRange")); } catch (err) { return showToast(err.message, "error"); }
  if (!numbers.length) return showToast("Vui lòng nhập ít nhất 1 số phòng", "warning");

  const fixedFloor = Number(fd.get("floor") || 0);
  const type = String(fd.get("type") || "Standard").trim();
  const priceHour = Number(fd.get("priceHour") || 120000);
  const priceOvernight = Number(fd.get("priceOvernight") || 350000);
  const priceDay = Number(fd.get("priceDay") || 450000);
  const overwrite = fd.get("overwrite") === "on";

  const updates = {};
  let created = 0, skipped = 0;

  for (const num of numbers) {
    const key = `P${num}`;
    if (!overwrite && state.rooms[key]) { skipped++; continue; }
    const autoFloor = fixedFloor > 0 ? fixedFloor : (parseInt(String(num)[0], 10) || 1);
    updates[`pms/rooms/${key}`] = {
      number: num,
      floor: autoFloor,
      type,
      priceHour,
      priceOvernight,
      priceDay,
      status: state.rooms[key]?.status === "occupied" && !overwrite ? "occupied" : "available",
      currentStay: state.rooms[key]?.status === "occupied" && !overwrite ? state.rooms[key].currentStay : null
    };
    created++;
  }

  if (!created) return showToast(`Bỏ qua ${skipped} phòng đã tồn tại`, "warning");

  try {
    await update(ref(db), updates);
    closeModal();
    showToast(`Đã tạo ${created} phòng${skipped ? `, bỏ qua ${skipped} phòng trùng` : ""}`);
  } catch (err) {
    showToast("Lỗi tạo phòng: " + err.message, "error");
  }
};

window.deleteRoom = async (id) => {
  if (!confirm("Xóa phòng này?")) return;
  await remove(ref(db, `pms/rooms/${id}`));
  showToast("Đã xóa phòng");
};

// Seed sample data
window.seedSampleData = async () => {
  if (!confirm("Khởi tạo 12 phòng mẫu và 8 dịch vụ minibar lên Firebase?")) return;
  const sampleRooms = {
    P101: { number: "101", floor: 1, type: "Standard Single", priceHour: 120000, priceOvernight: 350000, priceDay: 450000, status: "available" },
    P102: { number: "102", floor: 1, type: "Standard Single", priceHour: 120000, priceOvernight: 350000, priceDay: 450000, status: "available" },
    P103: { number: "103", floor: 1, type: "Standard Double", priceHour: 150000, priceOvernight: 420000, priceDay: 550000, status: "available" },
    P104: { number: "104", floor: 1, type: "Standard Double", priceHour: 150000, priceOvernight: 420000, priceDay: 550000, status: "dirty" },
    P201: { number: "201", floor: 2, type: "Superior Double", priceHour: 160000, priceOvernight: 480000, priceDay: 620000, status: "available" },
    P202: { number: "202", floor: 2, type: "Superior Double", priceHour: 160000, priceOvernight: 480000, priceDay: 620000, status: "available" },
    P203: { number: "203", floor: 2, type: "Superior Twin", priceHour: 170000, priceOvernight: 500000, priceDay: 650000, status: "available" },
    P204: { number: "204", floor: 2, type: "Superior Twin", priceHour: 170000, priceOvernight: 500000, priceDay: 650000, status: "available" },
    P301: { number: "301", floor: 3, type: "Family Room", priceHour: 220000, priceOvernight: 650000, priceDay: 850000, status: "available" },
    P302: { number: "302", floor: 3, type: "Family Room", priceHour: 220000, priceOvernight: 650000, priceDay: 850000, status: "available" },
    P303: { number: "303", floor: 3, type: "VIP Balcony", priceHour: 250000, priceOvernight: 750000, priceDay: 950000, status: "available" },
    P304: { number: "304", floor: 3, type: "VIP Balcony", priceHour: 250000, priceOvernight: 750000, priceDay: 950000, status: "maintenance" }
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

// Khởi chạy
initFirebaseListeners();