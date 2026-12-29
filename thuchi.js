// ===== FIREBASE CONFIG (Dùng chung RTDB hiện tại) =====
const FIREBASE_CONFIG = {
    databaseURL: 'https://db-ht-roomhub-default-rtdb.asia-southeast1.firebasedatabase.app'
};
const DB_ROOT = 'thuchi';
const CACHE_TX_KEY = 'qltc_cache_transactions';
const CACHE_API_KEY = 'qltc_cache_gemini_key';

const GEMINI_MODELS = [
    'gemini-3.5-flash-lite',
    'gemini-3.8-flash',
    'gemini-2.5-flash',
    'gemini-2.5-flash-lite'
];

const CATEGORIES = {
    expense: [
        { name: 'Ăn uống', icon: 'fa-utensils', color: 'text-orange-600 bg-orange-100' },
        { name: 'Đi lại / Xăng xe', icon: 'fa-gas-pump', color: 'text-blue-600 bg-blue-100' },
        { name: 'Hóa đơn / Điện nước', icon: 'fa-bolt', color: 'text-amber-600 bg-amber-100' },
        { name: 'Mua sắm', icon: 'fa-bag-shopping', color: 'text-pink-600 bg-pink-100' },
        { name: 'Giải trí / Cà phê', icon: 'fa-mug-hot', color: 'text-purple-600 bg-purple-100' },
        { name: 'Sức khỏe', icon: 'fa-heart-pulse', color: 'text-rose-600 bg-rose-100' },
        { name: 'Khác', icon: 'fa-box', color: 'text-slate-600 bg-slate-100' }
    ],
    income: [
        { name: 'Lương', icon: 'fa-wallet', color: 'text-emerald-600 bg-emerald-100' },
        { name: 'Thưởng', icon: 'fa-gift', color: 'text-teal-600 bg-teal-100' },
        { name: 'Kinh doanh', icon: 'fa-store', color: 'text-blue-600 bg-blue-100' },
        { name: 'Đầu tư', icon: 'fa-chart-line', color: 'text-indigo-600 bg-indigo-100' },
        { name: 'Khác', icon: 'fa-coins', color: 'text-slate-600 bg-slate-100' }
    ]
};

let db = null;
let transactions = [];
let geminiApiKey = '';
let currentMonth = new Date().getMonth();
let currentYear = new Date().getFullYear();
let currentFilter = 'all';
let parsedAiData = null;
let discoveredModelsCache = null;

// ===== TRẠNG THÁI TRỢ LÝ GIỌNG NÓI =====
let assistantMode = false;
let awaitingConfirm = false;
let isSpeaking = false;
let silenceTimer = null;

// ===== SPEECH RECOGNITION =====
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let isRecording = false;

if (SpeechRecognition) {
    recognition = new SpeechRecognition();
    recognition.lang = 'vi-VN';
    recognition.interimResults = true;
    recognition.continuous = true;

    recognition.onresult = (event) => {
        let finalText = '';
        let interimText = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
            const chunk = event.results[i][0].transcript;
            if (event.results[i].isFinal) finalText += chunk + ' ';
            else interimText += chunk;
        }
        const combined = (finalText + interimText).replace(/\s+/g, ' ').trim();
        document.getElementById('voiceText').value = combined;

        clearTimeout(silenceTimer);
        silenceTimer = setTimeout(() => {
            if (isRecording && recognition) recognition.stop();
        }, 1300);
    };
    recognition.onend = () => {
        clearTimeout(silenceTimer);
        stopRecordingUI();
        const spoken = document.getElementById('voiceText').value.trim();
        if (assistantMode && spoken && !isSpeaking) {
            handleAssistantTurn(spoken);
        }
    };
    recognition.onerror = (event) => {
        clearTimeout(silenceTimer);
        stopRecordingUI();
        showToast('Không thể nhận diện giọng nói: ' + event.error);
    };
}

// ===== SAFE CACHE HELPERS =====
function readCache(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
    } catch {
        return fallback;
    }
}

function writeCache(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch {}
}

function setSyncBadge(text, ok = true) {
    const badge = document.getElementById('syncBadge');
    if (!badge) return;
    badge.textContent = text;
    badge.className = `text-[10px] px-2 py-0.5 rounded-full font-semibold ${
        ok ? 'bg-emerald-400/25 text-emerald-100' : 'bg-amber-400/25 text-amber-100'
    }`;
}

// ===== FIREBASE INIT & SYNC =====
function initFirebase() {
    try {
        if (!window.firebase) {
            setSyncBadge('Thiếu SDK', false);
            return;
        }
        if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG);
        db = firebase.database();

        db.ref('.info/connected').on('value', (snap) => {
            const online = Boolean(snap.val());
            setSyncBadge(online ? 'Firebase Online' : 'Offline Cache', online);
        });

        db.ref(`${DB_ROOT}/transactions`).on('value', (snap) => {
            const val = snap.val() || {};
            transactions = Object.entries(val).map(([id, item]) => ({
                ...item,
                id: item?.id ?? id
            }));
            writeCache(CACHE_TX_KEY, transactions);
            renderAll();
        }, (err) => {
            setSyncBadge('Lỗi Firebase', false);
            showToast('Lỗi đọc Firebase: ' + err.message);
        });

        db.ref(`${DB_ROOT}/settings/geminiKey`).on('value', (snap) => {
            const key = String(snap.val() || '').trim();
            if (key) {
                geminiApiKey = key;
                writeCache(CACHE_API_KEY, key);
            }
            document.getElementById('apiWarning').classList.toggle('hidden', !!geminiApiKey);
        });
    } catch (err) {
        setSyncBadge('Local Only', false);
        showToast('Chưa khởi tạo được Firebase: ' + err.message);
    }
}

// ===== INIT & UI HELPERS =====
function init() {
    transactions = readCache(CACHE_TX_KEY, []);
    geminiApiKey = String(readCache(CACHE_API_KEY, '') || '').trim();
    document.getElementById('apiWarning').classList.toggle('hidden', !!geminiApiKey);
    updateMonthLabel();
    renderAll();
    initFirebase();
}

function formatMoney(num) {
    return new Intl.NumberFormat('vi-VN').format(Number(num) || 0) + ' ₫';
}

function formatMoneySpeech(num) {
    const n = Number(num) || 0;
    if (n >= 1000000) {
        const tr = (n / 1000000).toFixed(n % 1000000 === 0 ? 0 : 1).replace('.', ' phẩy ');
        return `${tr} triệu đồng`;
    }
    if (n >= 1000) {
        return `${Math.round(n / 1000)} nghìn đồng`;
    }
    return `${n} đồng`;
}

function getTodayStr() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.add('hidden'), 4200);
}

// ===== NAVIGATION & MONTH =====
function changeMonth(delta) {
    currentMonth += delta;
    if (currentMonth > 11) { currentMonth = 0; currentYear++; }
    if (currentMonth < 0) { currentMonth = 11; currentYear--; }
    updateMonthLabel();
    renderAll();
}

function updateMonthLabel() {
    document.getElementById('currentMonthLabel').textContent = `Tháng ${currentMonth + 1}, ${currentYear}`;
}

function switchTab(tab) {
    const isHome = tab === 'home';
    document.getElementById('viewHome').classList.toggle('hidden', !isHome);
    document.getElementById('viewStats').classList.toggle('hidden', isHome);
    document.getElementById('navHome').className = `flex flex-col items-center justify-center gap-1 ${isHome ? 'text-brand-600' : 'text-slate-400'}`;
    document.getElementById('navStats').className = `flex flex-col items-center justify-center gap-1 ${!isHome ? 'text-brand-600' : 'text-slate-400'}`;
    if (!isHome) renderStats();
}

function setFilter(f) {
    currentFilter = f;
    document.querySelectorAll('.filter-btn').forEach(btn => {
        btn.className = btn.dataset.filter === f
            ? 'filter-btn px-4 py-1.5 rounded-full text-xs font-semibold bg-brand-600 text-white shadow-sm shrink-0 transition'
            : 'filter-btn px-4 py-1.5 rounded-full text-xs font-semibold bg-white text-slate-600 border border-slate-200 shrink-0 transition';
    });
    renderTransactions();
}

// ===== RENDER =====
function parseTxDate(dateStr) {
    const parts = String(dateStr || '').split('-');
    if (parts.length === 3) {
        return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    }
    return new Date(dateStr);
}

function getMonthTransactions() {
    return transactions.filter(t => {
        const d = parseTxDate(t.date);
        return !Number.isNaN(d.getTime()) && d.getMonth() === currentMonth && d.getFullYear() === currentYear;
    }).sort((a, b) => parseTxDate(b.date) - parseTxDate(a.date) || String(b.id).localeCompare(String(a.id)));
}

function renderAll() {
    const monthTx = getMonthTransactions();
    const income = monthTx.filter(t => t.type === 'income').reduce((s, t) => s + Number(t.amount || 0), 0);
    const expense = monthTx.filter(t => t.type === 'expense').reduce((s, t) => s + Number(t.amount || 0), 0);
    document.getElementById('totalIncome').textContent = formatMoney(income);
    document.getElementById('totalExpense').textContent = formatMoney(expense);
    document.getElementById('totalBalance').textContent = formatMoney(income - expense);
    renderTransactions();
    renderStats();
}

function getCategoryMeta(type, catName) {
    const list = CATEGORIES[type] || CATEGORIES.expense;
    return list.find(c => c.name === catName) || list[list.length - 1];
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function renderTransactions() {
    const container = document.getElementById('transactionList');
    const query = document.getElementById('searchInput').value.toLowerCase().trim();
    let list = getMonthTransactions();

    if (currentFilter !== 'all') list = list.filter(t => t.type === currentFilter);
    if (query) {
        list = list.filter(t =>
            String(t.note || '').toLowerCase().includes(query) ||
            String(t.category || '').toLowerCase().includes(query)
        );
    }

    if (!list.length) {
        container.innerHTML = `
            <div class="bg-white rounded-3xl p-8 text-center border border-slate-100">
                <div class="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
                    <i class="fa-solid fa-receipt text-xl"></i>
                </div>
                <p class="text-sm font-semibold text-slate-600">Chưa có giao dịch nào</p>
                <p class="text-xs text-slate-400 mt-1">Nhấn nút Micro ở giữa để nói và lưu lên Firebase.</p>
            </div>`;
        return;
    }

    container.innerHTML = list.map(t => {
        const meta = getCategoryMeta(t.type, t.category);
        const isIncome = t.type === 'income';
        const dateFmt = String(t.date || '').split('-').reverse().join('/');
        return `
        <div class="bg-white rounded-2xl p-3.5 shadow-sm border border-slate-100 flex items-center gap-3 active:bg-slate-50 transition">
            <div class="w-11 h-11 rounded-2xl ${meta.color} flex items-center justify-center shrink-0">
                <i class="fa-solid ${meta.icon}"></i>
            </div>
            <div class="flex-1 min-w-0" onclick="editTransaction('${escapeHtml(t.id)}')">
                <p class="text-sm font-bold text-slate-800 truncate">${escapeHtml(t.note)}</p>
                <p class="text-[11px] text-slate-500 mt-0.5">${escapeHtml(t.category)} • ${escapeHtml(dateFmt)}</p>
            </div>
            <div class="text-right shrink-0">
                <p class="text-sm font-extrabold ${isIncome ? 'text-emerald-600' : 'text-rose-600'}">
                    ${isIncome ? '+' : '-'}${new Intl.NumberFormat('vi-VN').format(Number(t.amount) || 0)} ₫
                </p>
                <button onclick="deleteTransaction('${escapeHtml(t.id)}')" class="text-[11px] text-slate-400 hover:text-rose-500 mt-0.5 px-1">
                    <i class="fa-regular fa-trash-can"></i> Xóa
                </button>
            </div>
        </div>`;
    }).join('');
}

function renderStats() {
    const monthTx = getMonthTransactions();
    renderStatsGroup('expense', monthTx, 'expenseStats', 'bg-rose-500');
    renderStatsGroup('income', monthTx, 'incomeStats', 'bg-emerald-500');
}

function renderStatsGroup(type, list, elementId, barColor) {
    const el = document.getElementById(elementId);
    const filtered = list.filter(t => t.type === type);
    const total = filtered.reduce((s, t) => s + Number(t.amount || 0), 0);
    if (!total) {
        el.innerHTML = `<p class="text-xs text-slate-400 text-center py-2">Chưa có dữ liệu</p>`;
        return;
    }
    const grouped = {};
    filtered.forEach(t => {
        const cat = t.category || 'Khác';
        grouped[cat] = (grouped[cat] || 0) + Number(t.amount || 0);
    });
    el.innerHTML = Object.entries(grouped)
        .sort((a, b) => b[1] - a[1])
        .map(([cat, amt]) => {
            const pct = Math.round((amt / total) * 100);
            return `
            <div class="space-y-1">
                <div class="flex justify-between text-xs font-medium">
                    <span class="text-slate-700">${escapeHtml(cat)} (${pct}%)</span>
                    <span class="font-bold text-slate-900">${formatMoney(amt)}</span>
                </div>
                <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div class="${barColor} h-full rounded-full" style="width: ${pct}%"></div>
                </div>
            </div>`;
        }).join('');
}

// ===== CRUD WITH FIREBASE =====
async function upsertTransaction(tx) {
    const id = String(tx.id || Date.now());
    const payload = {
        ...tx,
        id,
        amount: Math.max(0, Math.round(Number(tx.amount) || 0))
    };
    if (db) {
        await db.ref(`${DB_ROOT}/transactions/${id}`).set(payload);
    } else {
        const idx = transactions.findIndex(t => String(t.id) === id);
        if (idx >= 0) transactions[idx] = payload; else transactions.push(payload);
        writeCache(CACHE_TX_KEY, transactions);
        renderAll();
    }
}

function populateCategories(type, selected = '') {
    const sel = document.getElementById('txCategory');
    const list = CATEGORIES[type] || CATEGORIES.expense;
    const matched = list.some(c => c.name === selected) ? selected : list[list.length - 1].name;
    sel.innerHTML = list.map(c =>
        `<option value="${escapeHtml(c.name)}" ${c.name === matched ? 'selected' : ''}>${escapeHtml(c.name)}</option>`
    ).join('');
}

function setFormType(type) {
    document.getElementById('txType').value = type;
    const expBtn = document.getElementById('typeExpenseBtn');
    const incBtn = document.getElementById('typeIncomeBtn');
    if (type === 'expense') {
        expBtn.className = 'py-2 rounded-xl text-sm font-bold bg-rose-500 text-white shadow-sm transition';
        incBtn.className = 'py-2 rounded-xl text-sm font-bold text-slate-600 transition';
    } else {
        incBtn.className = 'py-2 rounded-xl text-sm font-bold bg-emerald-500 text-white shadow-sm transition';
        expBtn.className = 'py-2 rounded-xl text-sm font-bold text-slate-600 transition';
    }
    populateCategories(type);
}

function openManualModal(prefill = null) {
    document.getElementById('manualModal').classList.remove('hidden');
    document.getElementById('txId').value = prefill?.id || '';
    document.getElementById('manualModalTitle').textContent = prefill?.id ? 'Chỉnh sửa phiếu' : 'Thêm phiếu thu chi';
    const type = prefill?.type === 'income' ? 'income' : 'expense';
    setFormType(type);
    populateCategories(type, prefill?.category || '');
    document.getElementById('txAmount').value = prefill?.amount || '';
    document.getElementById('txDate').value = prefill?.date || getTodayStr();
    document.getElementById('txNote').value = prefill?.note || '';
}

function closeManualModal() { document.getElementById('manualModal').classList.add('hidden'); }

async function handleManualSubmit(e) {
    e.preventDefault();
    const id = document.getElementById('txId').value || String(Date.now());
    try {
        await upsertTransaction({
            id,
            type: document.getElementById('txType').value,
            amount: Number(document.getElementById('txAmount').value),
            category: document.getElementById('txCategory').value,
            date: document.getElementById('txDate').value,
            note: document.getElementById('txNote').value.trim()
        });
        closeManualModal();
        showToast('Đã đồng bộ phiếu lên Firebase!');
    } catch (err) {
        showToast('Lỗi lưu phiếu: ' + err.message);
    }
}

function editTransaction(id) {
    const tx = transactions.find(t => String(t.id) === String(id));
    if (tx) openManualModal(tx);
}

async function deleteTransaction(id) {
    if (!confirm('Bạn có chắc muốn xóa giao dịch này?')) return;
    try {
        if (db) {
            await db.ref(`${DB_ROOT}/transactions/${id}`).remove();
        } else {
            transactions = transactions.filter(t => String(t.id) !== String(id));
            writeCache(CACHE_TX_KEY, transactions);
            renderAll();
        }
        showToast('Đã xóa giao dịch');
    } catch (err) {
        showToast('Lỗi xóa phiếu: ' + err.message);
    }
}

// ===== VOICE ASSISTANT & GEMINI AI =====
function preprocessVietnameseVoice(raw) {
    let text = String(raw || '').trim();
    if (!text) return '';

    const replacements = [
        [/\b(\d+)\s*(k|ca|cành|ngàn|nghìn)\b/gi, (_, n) => `${Number(n) * 1000} đồng`],
        [/\b(\d+)\s*(xị|lít)\b/gi, (_, n) => `${Number(n) * 100000} đồng`],
        [/\b(\d+)\s*(củ|chai)\b/gi, (_, n) => `${Number(n) * 1000000} đồng`],
        [/\b(\d+)\s*(tr|triệu)\s*(\d+)\b/gi, (_, tr, _u, le) => `${Number(tr) * 1000000 + Number(le) * 100000} đồng`],
        [/\bnửa\s*(triệu|củ)\b/gi, '500000 đồng']
    ];

    for (const [pattern, repl] of replacements) {
        text = text.replace(pattern, repl);
    }
    return text;
}

function speakVietnamese(text, onDone) {
    if (!('speechSynthesis' in window)) {
        if (onDone) onDone();
        return;
    }
    window.speechSynthesis.cancel();
    isSpeaking = true;
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'vi-VN';
    utter.rate = 1.05;
    const voices = window.speechSynthesis.getVoices();
    const viVoice = voices.find(v => v.lang.toLowerCase().includes('vi'));
    if (viVoice) utter.voice = viVoice;
    utter.onend = () => { isSpeaking = false; if (onDone) onDone(); };
    utter.onerror = () => { isSpeaking = false; if (onDone) onDone(); };
    window.speechSynthesis.speak(utter);
}

function openVoiceModal() {
    document.getElementById('voiceModal').classList.remove('hidden');
    document.getElementById('aiPreview').classList.add('hidden');
    document.getElementById('voiceText').value = '';
    parsedAiData = null;
    awaitingConfirm = false;
    assistantMode = true;

    const welcome = 'Mời bạn nói giao dịch cần ghi.';
    document.getElementById('voiceStatus').textContent = welcome;
    if (SpeechRecognition) {
        speakVietnamese(welcome, () => {
            if (assistantMode) startListening();
        });
    } else {
        document.getElementById('voiceStatus').textContent = 'Trình duyệt chưa hỗ trợ thu âm trực tiếp, hãy nhập tay.';
    }
}

function closeVoiceModal() {
    assistantMode = false;
    awaitingConfirm = false;
    clearTimeout(silenceTimer);
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    if (isRecording && recognition) recognition.stop();
    document.getElementById('voiceModal').classList.add('hidden');
}

function startListening() {
    if (!SpeechRecognition || isSpeaking || isRecording) return;
    try {
        document.getElementById('voiceText').value = '';
        recognition.start();
        isRecording = true;
        const micBtn = document.getElementById('micBtn');
        micBtn.classList.add('bg-rose-500', 'pulse-ring');
        micBtn.classList.remove('bg-brand-600');
        document.getElementById('voiceStatus').textContent = awaitingConfirm
            ? 'Đang nghe xác nhận (nói "Xác nhận", "Hủy", hoặc sửa số tiền)...'
            : 'Đang lắng nghe...';
    } catch (e) {
        console.warn('Start mic error:', e);
    }
}

function toggleRecording() {
    if (!SpeechRecognition) return showToast('Trình duyệt không hỗ trợ Web Speech API');
    if (isRecording) {
        recognition.stop();
    } else {
        if ('speechSynthesis' in window) window.speechSynthesis.cancel();
        assistantMode = true;
        startListening();
    }
}

function stopRecordingUI() {
    isRecording = false;
    const micBtn = document.getElementById('micBtn');
    micBtn.classList.remove('bg-rose-500', 'pulse-ring');
    micBtn.classList.add('bg-brand-600');
    document.getElementById('voiceStatus').textContent = 'Đã dừng thu âm. Đang xử lý...';
}

function detectQuickIntent(text) {
    const t = text.toLowerCase().trim();
    if (awaitingConfirm && parsedAiData) {
        if (/^(xác nhận|đúng rồi|đúng|ok|okay|lưu đi|lưu|chốt|đồng ý|ừ|có)\b/.test(t)) return 'confirm';
        if (/^(hủy|huỷ|thôi|bỏ|không lưu|xóa đi|đừng lưu)\b/.test(t)) return 'cancel';
    }
    return null;
}

async function handleAssistantTurn(userText) {
    const quick = detectQuickIntent(userText);
    if (quick === 'confirm') {
        await saveAiTransaction(true);
        return;
    }
    if (quick === 'cancel') {
        parsedAiData = null;
        awaitingConfirm = false;
        document.getElementById('aiPreview').classList.add('hidden');
        const msg = 'Đã hủy phiếu. Bạn muốn ghi giao dịch khác không?';
        document.getElementById('voiceStatus').textContent = msg;
        speakVietnamese(msg, () => { if (assistantMode) startListening(); });
        return;
    }
    await analyzeWithGemini(userText);
}

function renderAiPreview(data) {
    const isInc = data.type === 'income';
    const prevType = document.getElementById('prevType');
    prevType.textContent = isInc ? 'Khoản Thu' : 'Khoản Chi';
    prevType.className = `px-2.5 py-1 rounded-full text-xs font-bold ${isInc ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`;
    document.getElementById('prevAmount').textContent = formatMoney(data.amount);
    document.getElementById('prevCategory').textContent = data.category;
    document.getElementById('prevDate').textContent = data.date.split('-').reverse().join('/');
    document.getElementById('prevNote').textContent = data.note;
    document.getElementById('aiPreview').classList.remove('hidden');
}

function normalizeAmount(val) {
    if (typeof val === 'number' && Number.isFinite(val)) return Math.round(val);
    const cleaned = String(val || '').trim().toLowerCase().replace(/\s+/g, '');
    if (!cleaned) return 0;
    if (/^\d+(\.\d{3})+$/.test(cleaned)) {
        return Number(cleaned.replace(/\./g, ''));
    }
    const num = Number(cleaned.replace(/,/g, ''));
    return Number.isFinite(num) ? Math.round(num) : 0;
}

function extractJsonObject(rawText) {
    const clean = String(rawText || '')
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
    const start = clean.indexOf('{');
    const end = clean.lastIndexOf('}');
    if (start === -1 || end === -1) {
        throw new Error('Không đọc được JSON từ phản hồi Gemini.');
    }
    return JSON.parse(clean.slice(start, end + 1));
}

async function discoverGeminiModels(apiKey) {
    if (Array.isArray(discoveredModelsCache) && discoveredModelsCache.length) {
        return discoveredModelsCache;
    }
    try {
        const res = await fetch(
            `[https://generativelanguage.googleapis.com/v1beta/models?key=$](https://generativelanguage.googleapis.com/v1beta/models?key=$){encodeURIComponent(apiKey)}`
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !Array.isArray(data.models)) return [];

        const list = data.models
            .filter(m => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
            .map(m => String(m.name || '').replace(/^models\//, ''))
            .filter(Boolean)
            .sort((a, b) => {
                const score = (name) => (name.includes('flash') ? 0 : 1) + (name.includes('lite') ? 0.5 : 0);
                return score(a) - score(b);
            });

        discoveredModelsCache = list;
        return list;
    } catch (err) {
        console.warn('ListModels failed:', err);
        return [];
    }
}

async function callGeminiGenerateContent(apiKey, prompt) {
    const cleanKey = String(apiKey || '').trim();
    if (!cleanKey) throw new Error('Thiếu Gemini API Key');

    let lastError = null;

    for (const model of GEMINI_MODELS) {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
        const url = `${endpoint}?key=${encodeURIComponent(cleanKey)}`;

        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: { responseMimeType: 'application/json' }
            })
        });

        const rawBody = await res.text().catch(() => '');
        let data = {};
        try { data = rawBody ? JSON.parse(rawBody) : {}; } catch {}

        if (res.ok) return { data, model };

        const msg = data?.error?.message || rawBody.slice(0, 140) || `HTTP ${res.status}`;
        console.error('[Gemini]', { model, status: res.status, endpoint, msg });
        lastError = new Error(`HTTP ${res.status} (${model}): ${msg}`);

        if (res.status === 405) {
            throw new Error(`HTTP 405 (${model}): Request POST bị chặn ở proxy/SW/mạng`);
        }
        if (res.status !== 404 && !/no longer available|not found|not supported|deprecated/i.test(msg)) {
            throw lastError;
        }
    }

    throw lastError || new Error('Không gọi được Gemini API');
}

async function analyzeWithGemini(overrideText = null) {
    const rawInput = (overrideText ?? document.getElementById('voiceText').value).trim();
    const text = preprocessVietnameseVoice(rawInput);
    if (!text) return showToast('Vui lòng nói hoặc nhập nội dung!');
    if (!geminiApiKey) {
        closeVoiceModal();
        openSettings();
        return showToast('Vui lòng nhập Gemini API Key trước!');
    }

    const btn = document.getElementById('analyzeBtn');
    btn.disabled = true;
    btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Trợ lý đang xử lý...`;

    const today = getTodayStr();
    const expenseCats = CATEGORIES.expense.map(c => c.name).join(', ');
    const incomeCats = CATEGORIES.income.map(c => c.name).join(', ');
    const currentDraft = parsedAiData ? JSON.stringify(parsedAiData) : 'null';

    const prompt = `Bạn là trợ lý tài chính cá nhân giao tiếp bằng giọng nói tiếng Việt.
Ngày hôm nay: ${today}.
Danh mục chi hợp lệ: ${expenseCats}.
Danh mục thu hợp lệ: ${incomeCats}.
Phiếu nháp đang chờ xác nhận hiện tại: ${currentDraft}.
Câu gốc người dùng nói: "${rawInput}"
Câu đã chuẩn hóa đơn vị tiền: "${text}"

Trả về DUY NHẤT JSON:
{
  "intent": "create|update|confirm|cancel|chat",
  "confidence": "high|medium|low",
  "transaction": {"type":"expense|income","amount":number,"category":"string","date":"YYYY-MM-DD","note":"string"},
  "reply": "câu tiếng Việt ngắn gọn đọc xác nhận trước khi lưu"
}`;

    try {
        const { data, model } = await callGeminiGenerateContent(geminiApiKey, prompt);
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!rawText) throw new Error('Gemini không trả về nội dung phân tích.');

        const result = extractJsonObject(rawText);
        const intent = result.intent || 'create';

        if (intent === 'confirm' && parsedAiData) {
            await saveAiTransaction(true);
            return;
        }
        if (intent === 'cancel') {
            parsedAiData = null;
            awaitingConfirm = false;
            document.getElementById('aiPreview').classList.add('hidden');
            const reply = result.reply || 'Đã hủy phiếu.';
            document.getElementById('voiceStatus').textContent = reply;
            speakVietnamese(reply, () => { if (assistantMode) startListening(); });
            return;
        }
        if ((intent === 'create' || intent === 'update') && result.transaction) {
            const obj = result.transaction;
            const type = obj.type === 'income' ? 'income' : 'expense';
            const validCats = CATEGORIES[type].map(c => c.name);
            parsedAiData = {
                type,
                amount: normalizeAmount(obj.amount),
                category: validCats.includes(obj.category) ? obj.category : 'Khác',
                date: /^\d{4}-\d{2}-\d{2}$/.test(String(obj.date || '')) ? obj.date : today,
                note: String(obj.note || rawInput).trim()
            };
            awaitingConfirm = true;
            renderAiPreview(parsedAiData);

            const labelType = type === 'income' ? 'khoản thu' : 'khoản chi';
            const suspicious = parsedAiData.amount === 0 || parsedAiData.amount > 50000000 || result.confidence === 'low';
            const reply = suspicious
                ? `Mình nghe chưa chắc số tiền ${formatMoneySpeech(parsedAiData.amount)} cho ${parsedAiData.note}. Bạn nói lại số tiền hoặc nói xác nhận nếu đúng nhé.`
                : (result.reply || `Bạn muốn ghi ${labelType} ${parsedAiData.note}, số tiền ${formatMoneySpeech(parsedAiData.amount)}, đúng không? Nói xác nhận để lưu nhé.`);

            document.getElementById('voiceStatus').textContent = `${reply} (${model})`;
            speakVietnamese(reply, () => { if (assistantMode) startListening(); });
            return;
        }

        const reply = result.reply || 'Mình chưa nghe rõ giao dịch, bạn nói lại giúp mình nhé.';
        document.getElementById('voiceStatus').textContent = reply;
        speakVietnamese(reply, () => { if (assistantMode) startListening(); });
    } catch (err) {
        showToast('Lỗi AI: ' + err.message);
        document.getElementById('voiceStatus').textContent = 'Lỗi: ' + err.message;
    } finally {
        btn.disabled = false;
        btn.innerHTML = `<i class="fa-solid fa-wand-magic-sparkles"></i> Phân tích bằng Gemini AI`;
    }
}

async function saveAiTransaction(fromVoice = false) {
    if (!parsedAiData) return;
    try {
        const saved = { ...parsedAiData };
        await upsertTransaction({ id: String(Date.now()), ...saved });
        parsedAiData = null;
        awaitingConfirm = false;
        document.getElementById('aiPreview').classList.add('hidden');
        const doneMsg = `Đã lưu ${saved.type === 'income' ? 'khoản thu' : 'khoản chi'} ${saved.note} ${formatMoneySpeech(saved.amount)}.`;
        showToast(doneMsg);
        document.getElementById('voiceStatus').textContent = doneMsg;
        if (fromVoice) {
            speakVietnamese(doneMsg, () => closeVoiceModal());
        } else {
            closeVoiceModal();
        }
    } catch (err) {
        showToast('Lỗi lưu phiếu AI: ' + err.message);
    }
}

function editAiTransaction() {
    if (!parsedAiData) return;
    const data = { ...parsedAiData, id: '' };
    closeVoiceModal();
    openManualModal(data);
}

// ===== SETTINGS & BACKUP =====
function openSettings() {
    document.getElementById('apiKeyInput').value = geminiApiKey;
    document.getElementById('settingsModal').classList.remove('hidden');
}

function closeSettings() { document.getElementById('settingsModal').classList.add('hidden'); }

async function saveSettings() {
    const nextKey = document.getElementById('apiKeyInput').value.trim();
    if (nextKey !== geminiApiKey) discoveredModelsCache = null;
    geminiApiKey = nextKey;
    writeCache(CACHE_API_KEY, geminiApiKey);
    try {
        if (db) await db.ref(`${DB_ROOT}/settings/geminiKey`).set(geminiApiKey);
        document.getElementById('apiWarning').classList.toggle('hidden', !!geminiApiKey);
        closeSettings();
        showToast('Đã lưu cấu hình lên Firebase!');
    } catch (err) {
        showToast('Đã lưu cache, lỗi Firebase: ' + err.message);
    }
}

function exportData() {
    const blob = new Blob([JSON.stringify(transactions, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `thuchi_firebase_${getTodayStr()}.json`;
    a.click();
    URL.revokeObjectURL(url);
}

function importData(e) {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
        try {
            const list = JSON.parse(ev.target.result);
            if (!Array.isArray(list)) return showToast('File không đúng định dạng!');
            const map = {};
            list.forEach((item, idx) => {
                const id = String(item.id || `${Date.now()}_${idx}`);
                map[id] = { ...item, id, amount: normalizeAmount(item.amount) };
            });
            if (db) await db.ref(`${DB_ROOT}/transactions`).set(map);
            transactions = Object.values(map);
            writeCache(CACHE_TX_KEY, transactions);
            renderAll();
            closeSettings();
            showToast('Đã nhập dữ liệu lên Firebase!');
        } catch {
            showToast('Lỗi đọc file JSON!');
        }
    };
    reader.readAsText(file);
}

init();