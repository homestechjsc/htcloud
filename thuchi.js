// ===== FIREBASE CONFIG (Dùng chung RTDB hiện tại) =====
const FIREBASE_CONFIG = {
    databaseURL: 'https://db-ht-roomhub-default-rtdb.asia-southeast1.firebasedatabase.app'
};
const DB_ROOT = 'thuchi';
const CACHE_TX_KEY = 'qltc_cache_transactions';
const CACHE_API_KEY = 'qltc_cache_gemini_key';
const CACHE_PROXY_KEY = 'qltc_cache_gemini_proxy';
const CACHE_MODE_KEY = 'qltc_cache_voice_mode';

const GEMINI_MODELS = [
    'gemini-3.6-flash',
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-3.8-flash'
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
let geminiProxyUrl = '';
let voiceCaptureMode = 'auto'; // 'auto' | 'audio' | 'speech'
let currentMonth = new Date().getMonth();
let currentYear = new Date().getFullYear();
let currentFilter = 'all';
let parsedAiData = null;

// ===== TRẠNG THÁI TRỢ LÝ GIỌNG NÓI =====
let assistantMode = false;
let awaitingConfirm = false;
let isSpeaking = false;
let isStarting = false;
let isAnalyzingAi = false;
let silenceTimer = null;
let preferredModel = null;

// ===== AUDIO RECORDER =====
let mediaRecorder = null;
let audioChunks = [];
let activeAudioStream = null;
let silenceMonitor = null;

// ===== SPEECH RECOGNITION =====
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let isRecording = false;

if (SpeechRecognition) {
    recognition = new SpeechRecognition();
    recognition.lang = 'vi-VN';
    recognition.interimResults = true;
    recognition.continuous = false;

    recognition.onresult = (event) => {
        let combined = '';
        for (let i = 0; i < event.results.length; i++) {
            combined += event.results[i][0].transcript + ' ';
        }
        document.getElementById('voiceText').value = combined.replace(/\s+/g, ' ').trim();
    };
    recognition.onend = () => {
        clearTimeout(silenceTimer);
        stopRecordingUI('Đã dừng thu âm. Đang xử lý...');
        const spoken = document.getElementById('voiceText').value.trim();
        if (assistantMode && spoken && !isSpeaking) {
            handleAssistantTurn(spoken);
        } else if (!spoken) {
            document.getElementById('voiceStatus').textContent = 'Chưa nghe được, bấm micro để nói lại.';
        }
    };
    recognition.onerror = (event) => {
        clearTimeout(silenceTimer);
        stopRecordingUI('Chưa nghe được, bấm micro để nói lại.');
        if (event.error !== 'no-speech' && event.error !== 'aborted') {
            showToast('Không thể nhận diện giọng nói: ' + event.error);
        }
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
            updateCaptureModeBadge();
        });

        db.ref(`${DB_ROOT}/settings/geminiProxy`).on('value', (snap) => {
            const proxy = String(snap.val() || '').trim();
            if (proxy) {
                geminiProxyUrl = proxy;
                writeCache(CACHE_PROXY_KEY, proxy);
            }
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
    geminiProxyUrl = String(readCache(CACHE_PROXY_KEY, '') || '').trim();
    const savedMode = readCache(CACHE_MODE_KEY, 'auto');
    if (['auto', 'audio', 'speech'].includes(savedMode)) voiceCaptureMode = savedMode;

    document.getElementById('apiWarning').classList.toggle('hidden', !!geminiApiKey);
    updateCaptureModeBadge();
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
    const payload = { ...tx, id, amount: Math.max(0, Math.round(Number(tx.amount) || 0)) };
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
        if (db) await db.ref(`${DB_ROOT}/transactions/${id}`).remove();
        else {
            transactions = transactions.filter(t => String(t.id) !== String(id));
            writeCache(CACHE_TX_KEY, transactions);
            renderAll();
        }
        showToast('Đã xóa giao dịch');
    } catch (err) {
        showToast('Lỗi xóa phiếu: ' + err.message);
    }
}

// ===== VOICE CAPTURE MODES =====
function hasMediaRecorder() {
    return Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
}

function shouldUseAudioGemini() {
    if (voiceCaptureMode === 'speech') return false;
    if (!hasMediaRecorder()) return false;
    if (voiceCaptureMode === 'audio') return true;
    return Boolean(geminiApiKey || geminiProxyUrl);
}

function updateCaptureModeBadge() {
    const el = document.getElementById('captureModeBadge');
    if (!el) return;
    const labels = {
        auto: shouldUseAudioGemini() ? 'Chế độ: Tự động (Audio Gemini)' : 'Chế độ: Tự động (Speech)',
        audio: 'Chế độ: Audio Gemini',
        speech: 'Chế độ: Speech trình duyệt'
    };
    el.textContent = labels[voiceCaptureMode] || labels.auto;
}

function cycleCaptureMode() {
    const order = ['auto', 'audio', 'speech'];
    voiceCaptureMode = order[(order.indexOf(voiceCaptureMode) + 1) % order.length];
    writeCache(CACHE_MODE_KEY, voiceCaptureMode);
    updateCaptureModeBadge();
    showToast('Đã đổi chế độ nghe');
}

// ===== VOICE ASSISTANT & GEMINI AI =====
function preprocessVietnameseVoice(raw) {
    return String(raw || '').normalize('NFC').replace(/\s+/g, ' ').trim();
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
    updateCaptureModeBadge();

    const welcome = 'Mời bạn nói giao dịch cần ghi. Nói xong im lặng ~2s hoặc bấm Dừng & Gửi.';
    document.getElementById('voiceStatus').textContent = welcome;
    if (shouldUseAudioGemini() || SpeechRecognition) {
        isSpeaking = false;
        startListening();
    } else {
        document.getElementById('voiceStatus').textContent = 'Trình duyệt chưa hỗ trợ thu âm trực tiếp, hãy nhập tay.';
    }
}

function closeVoiceModal() {
    assistantMode = false;
    awaitingConfirm = false;
    clearTimeout(silenceTimer);
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    stopActiveRecording(false);
    document.getElementById('voiceModal').classList.add('hidden');
}

function setMicRecordingUI(active, statusText) {
    isRecording = active;
    const micBtn = document.getElementById('micBtn');
    const sendBtn = document.getElementById('sendAudioNowBtn');
    if (active) {
        micBtn.classList.add('bg-rose-500', 'pulse-ring');
        micBtn.classList.remove('bg-brand-600');
        sendBtn?.classList.remove('hidden');
    } else {
        micBtn.classList.remove('bg-rose-500', 'pulse-ring');
        micBtn.classList.add('bg-brand-600');
        sendBtn?.classList.add('hidden');
    }
    if (statusText) document.getElementById('voiceStatus').textContent = statusText;
}

function clearSilenceMonitor() {
    if (silenceMonitor) {
        clearInterval(silenceMonitor.timer);
        silenceMonitor.ctx?.close?.().catch(() => {});
        silenceMonitor = null;
    }
}

function stopActiveRecording(shouldProcess = true) {
    clearTimeout(silenceTimer);
    clearSilenceMonitor();
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
        mediaRecorder._shouldProcess = shouldProcess;
        try { mediaRecorder.stop(); } catch {}
    }
    if (recognition && isRecording) {
        try { recognition.stop(); } catch {}
    }
    setMicRecordingUI(false, shouldProcess ? 'Đã dừng thu âm. Đang xử lý...' : 'Đã dừng.');
}

function watchSilence(stream, recorder) {
    clearSilenceMonitor();
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    ctx.resume().catch(() => {});
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const startedAt = Date.now();
    let floor = 0.02, voiced = 0, lastVoice = 0;

    const timer = setInterval(() => {
        if (!recorder || recorder.state !== 'recording') {
            clearSilenceMonitor();
            return;
        }
        analyser.getFloatTimeDomainData(buf);
        const rms = Math.sqrt(buf.reduce((a, v) => a + v * v, 0) / buf.length);
        if (rms > 0) floor = Math.min(floor, rms);
        const now = Date.now();
        if (rms > Math.max(0.015, floor * 3)) { voiced++; lastVoice = now; }
        if ((voiced >= 3 && now - lastVoice > 2200) || now - startedAt > 30000) {
            stopActiveRecording(true);
        }
    }, 120);

    silenceMonitor = { ctx, timer };
}

async function startListening() {
    if (isSpeaking || isRecording || isStarting || isAnalyzingAi) return;
    isStarting = true;
    try { await beginCapture(); } finally { isStarting = false; }
}

async function beginCapture() {
    if (shouldUseAudioGemini()) {
        try {
            audioChunks = [];
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
            });
            if (!assistantMode) {
                stream.getTracks().forEach(t => t.stop());
                return;
            }
            activeAudioStream = stream;
            const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg']
                .find(t => MediaRecorder.isTypeSupported(t)) || '';
            mediaRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
            mediaRecorder._mimeType = (mediaRecorder.mimeType || mimeType || 'audio/mp4').split(';')[0];
            mediaRecorder._shouldProcess = true;

            mediaRecorder.ondataavailable = (e) => {
                if (e.data && e.data.size > 0) audioChunks.push(e.data);
            };
            mediaRecorder.onstop = async () => {
                clearSilenceMonitor();
                const shouldProcess = mediaRecorder._shouldProcess;
                const cleanMime = mediaRecorder._mimeType;
                stream.getTracks().forEach(t => t.stop());
                if (activeAudioStream === stream) activeAudioStream = null;
                if (!shouldProcess || !assistantMode) return;

                const blob = new Blob(audioChunks, { type: cleanMime });
                if (blob.size < 500) {
                    document.getElementById('voiceStatus').textContent = 'Chưa thu được tiếng, bấm micro để nói lại.';
                    return;
                }
                await analyzeAudioWithGemini(blob, cleanMime);
            };

            mediaRecorder.start(250);
            watchSilence(stream, mediaRecorder);
            setMicRecordingUI(true, awaitingConfirm
                ? 'Đang thu âm xác nhận... Nói xong im lặng ~2s hoặc bấm Dừng & Gửi.'
                : 'Đang thu âm... Nói xong im lặng ~2s hoặc bấm Dừng & Gửi.');
            return;
        } catch (err) {
            console.warn('MediaRecorder fallback to SpeechRecognition:', err);
        }
    }

    if (!SpeechRecognition) return;
    try {
        document.getElementById('voiceText').value = '';
        recognition.start();
        setMicRecordingUI(true, awaitingConfirm
            ? 'Đang nghe xác nhận (nói "Xác nhận", "Hủy", hoặc sửa số tiền)...'
            : 'Đang lắng nghe...');
    } catch (e) {
        console.warn('Start mic error:', e);
    }
}

function toggleRecording() {
    if (!shouldUseAudioGemini() && !SpeechRecognition) {
        return showToast('Trình duyệt không hỗ trợ thu âm trực tiếp');
    }
    if (isRecording) {
        stopActiveRecording(true);
    } else {
        if ('speechSynthesis' in window) window.speechSynthesis.cancel();
        isSpeaking = false;
        assistantMode = true;
        startListening();
    }
}

function stopRecordingUI(text = 'Đã dừng thu âm. Đang xử lý...') {
    setMicRecordingUI(false, text);
}

function detectQuickIntent(text) {
    const t = text.normalize('NFC').toLowerCase().replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim();
    if (awaitingConfirm && parsedAiData) {
        if (/^(xác nhận|đúng|đúng rồi|ok|okay|ô kê|lưu|lưu đi|lưu lại|chốt|đồng ý|ừ|ừm|có|phải rồi)( (nhé|nha|đi|luôn|rồi))?$/.test(t)) return 'confirm';
        if (/^(hủy|huỷ|hủy bỏ|thôi|bỏ|bỏ đi|không lưu|xóa đi|xoá đi|đừng lưu)( (nhé|nha|đi|luôn))?$/.test(t)) return 'cancel';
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
        speakVietnamese(msg);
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
    if (start === -1 || end === -1) throw new Error('Không đọc được JSON từ phản hồi Gemini.');
    return JSON.parse(clean.slice(start, end + 1));
}

function buildGeminiEndpoint(model, apiKey) {
    const cleanModel = encodeURIComponent(String(model || '').trim());
    const rawProxy = String(geminiProxyUrl || '').trim();
    if (/^https?:\/\//i.test(rawProxy) && !rawProxy.includes('{') && !rawProxy.includes('%7B')) {
        const base = rawProxy.replace(/\/+$/, '');
        return `${base}/v1beta/models/${cleanModel}:generateContent`;
    }
    return `https://generativelanguage.googleapis.com/v1beta/models/${cleanModel}:generateContent?key=${encodeURIComponent(apiKey)}`;
}

async function callGeminiParts(apiKey, parts) {
    const cleanKey = String(apiKey || '').trim();
    if (!cleanKey && !geminiProxyUrl) throw new Error('Thiếu Gemini API Key');
    if (isAnalyzingAi) throw new Error('AI đang xử lý, vui lòng đợi...');

    isAnalyzingAi = true;
    const retryable = [429, 500, 502, 503, 504];
    const timeout = parts.some(p => p.inlineData) ? 18000 : 9000;
    const orderedModels = preferredModel
        ? [preferredModel, ...GEMINI_MODELS.filter(m => m !== preferredModel)]
        : GEMINI_MODELS;

    try {
        let lastError = null;
        for (const model of orderedModels.slice(0, 2)) {
            const url = buildGeminiEndpoint(model, cleanKey);
            const abort = new AbortController();
            const timer = setTimeout(() => abort.abort(), timeout);
            const generationConfig = { responseMimeType: 'application/json' };
            if (model === 'gemini-3.8-flash') generationConfig.thinkingConfig = { thinkingLevel: 'low' };

            const headers = { 'Content-Type': 'application/json' };
            if (cleanKey) headers['x-goog-api-key'] = cleanKey;

            try {
                const res = await fetch(url, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ contents: [{ parts }], generationConfig }),
                    signal: abort.signal
                });
                const rawBody = await res.text();
                let data = {};
                try { data = rawBody ? JSON.parse(rawBody) : {}; } catch {}

                if (res.ok) {
                    preferredModel = model;
                    return { data, model };
                }

                const isHtml405 = res.status === 405 && /<title>\s*405\s+Not\s+Allowed/i.test(rawBody);
                const msg = isHtml405
                    ? 'Request POST bị chặn 405 (kiểm tra URL/proxy/SW)'
                    : (data?.error?.message || rawBody.slice(0, 160) || `HTTP ${res.status}`);

                console.warn('[Gemini]', { model, status: res.status, url, msg });
                const error = new Error(`HTTP ${res.status} (${model}): ${msg}`);
                if (!retryable.includes(res.status)) throw error;
                lastError = error;
            } catch (err) {
                if (err.name === 'AbortError') {
                    lastError = new Error(`Máy chủ AI phản hồi quá chậm (${model}).`);
                } else {
                    throw err;
                }
            } finally {
                clearTimeout(timer);
            }
        }
        throw lastError || new Error('Không có model Gemini nào khả dụng.');
    } finally {
        isAnalyzingAi = false;
    }
}

function parseSimple(text) {
    const t = text.toLowerCase().replace(/[.!]+$/, '');
    const money = t.match(/(?<![\d.,])(\d+)\s?(k|nghìn|ngàn)(?![\p{L}\d])/u);
    if (!money || parsedAiData || (t.match(/\d+/g) || []).length !== 1) return null;
    const has = words => new RegExp(`(?<!\\p{L})(${words})(?!\\p{L})`, 'u').test(t);
    if (has('qua|kia|mai|tuần|tháng|thứ|thu|nhận|lương|thưởng|bán|được|trả lại|không|đừng|sửa|đổi|hủy|huỷ|rưỡi|triệu|củ|tỷ|và|với')) return null;
    const rules = [
        ['ăn sáng|ăn trưa|ăn tối|ăn vặt|phở|bún|cơm', 'Ăn uống'],
        ['đổ xăng|xăng|gửi xe|taxi|grab bike', 'Đi lại / Xăng xe'],
        ['tiền điện|tiền nước|tiền mạng|internet', 'Hóa đơn / Điện nước'],
        ['cà phê|cafe|trà sữa|xem phim', 'Giải trí / Cà phê']
    ].filter(([words]) => has(words));
    if (rules.length !== 1) return null;
    const note = t.replace(money[0], ' ').replace(/(?<!\p{L})(chi|hết|hôm nay)(?!\p{L})/gu, ' ').replace(/\s+/g, ' ').trim();
    return {
        intent: 'create',
        transaction: { type: 'expense', amount: Number(money[1]) * 1000, category: rules[0][1], date: getTodayStr(), note }
    };
}

function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result || '').split(',')[1] || '');
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

function buildAssistantPrompt(rawInput, normalizedText, isAudio = false) {
    const today = getTodayStr();
    const expenseCats = CATEGORIES.expense.map(c => c.name).join(', ');
    const incomeCats = CATEGORIES.income.map(c => c.name).join(', ');
    const currentDraft = parsedAiData ? JSON.stringify(parsedAiData) : 'null';

    return `Bạn là trợ lý tài chính cá nhân giao tiếp bằng giọng nói tiếng Việt.
Ngày hôm nay: ${today}.
Danh mục chi hợp lệ: ${expenseCats}.
Danh mục thu hợp lệ: ${incomeCats}.
Phiếu nháp đang chờ xác nhận hiện tại: ${currentDraft}.
${isAudio
    ? 'Hãy nghe kỹ file âm thanh đính kèm để chép lại câu nói và bóc tách ý định.'
    : `Câu gốc người dùng nói: "${rawInput}"\nCâu đã chuẩn hóa đơn vị tiền: "${normalizedText}"`}

Quy tắc nghe và hiểu:
- Tiếng Việt giọng Bắc, Trung, Nam, có thể chen từ tiếng Anh (Grab, Shopee, cafe).
- "transcript" chép đúng lời nghe được, đủ dấu.
- Đơn vị tiền: k/nghìn/ngàn/cành = 1.000; lít/xị = 100.000; củ/chai = 1.000.000; tỷ = 1.000.000.000.
- Phân biệt hàng hóa với tiền ("2 chai bia 40k" -> 40.000; "đổ 2 lít xăng" không phải 200.000).
- Nếu đang có phiếu nháp và người dùng sửa: intent = update, giữ nguyên các trường khác. Chỉ dùng confirm khi đồng ý.
- Không nghe rõ: intent = chat, confidence = low.

Trả về DUY NHẤT JSON:
{
  "transcript": "câu người dùng nói",
  "intent": "create|update|confirm|cancel|chat",
  "confidence": "high|medium|low",
  "transaction": {"type":"expense|income","amount":number,"category":"string","date":"YYYY-MM-DD","note":"string"},
  "reply": "câu tiếng Việt ngắn gọn đọc xác nhận trước khi lưu"
}`;
}

async function applyAssistantResult(result, model, fallbackNote = '') {
    if (result.transcript) document.getElementById('voiceText').value = result.transcript;
    const today = getTodayStr();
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
        speakVietnamese(reply);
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
            note: String(obj.note || result.transcript || fallbackNote).trim()
        };
        awaitingConfirm = true;
        renderAiPreview(parsedAiData);

        const labelType = type === 'income' ? 'khoản thu' : 'khoản chi';
        const suspicious = parsedAiData.amount === 0 || parsedAiData.amount > 50000000 || result.confidence === 'low';
        const reply = suspicious
            ? `Mình nghe chưa chắc số tiền ${formatMoneySpeech(parsedAiData.amount)} cho ${parsedAiData.note}. Bấm micro để nói lại hoặc bấm Lưu phiếu.`
            : (result.reply || `Bạn muốn ghi ${labelType} ${parsedAiData.note}, số tiền ${formatMoneySpeech(parsedAiData.amount)}, đúng không?`);

        document.getElementById('voiceStatus').textContent = `${reply} (${model})`;
        speakVietnamese(reply);
        return;
    }

    const reply = result.reply || 'Mình chưa nghe rõ giao dịch, bạn nói lại giúp mình nhé.';
    document.getElementById('voiceStatus').textContent = reply;
    speakVietnamese(reply);
}

async function analyzeAudioWithGemini(blob, mimeType) {
    if (!geminiApiKey && !geminiProxyUrl) {
        closeVoiceModal();
        openSettings();
        return showToast('Vui lòng nhập Gemini API Key trước!');
    }
    const btn = document.getElementById('analyzeBtn');
    btn.disabled = true;
    btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Đang nghe âm thanh...`;
    document.getElementById('voiceStatus').textContent = 'Đang gửi âm thanh cho Gemini...';
    try {
        const base64Audio = await blobToBase64(blob);
        const parts = [
            { text: buildAssistantPrompt('', '', true) },
            { inlineData: { mimeType, data: base64Audio } }
        ];
        const { data, model } = await callGeminiParts(geminiApiKey, parts);
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!rawText) throw new Error('Gemini không trả về nội dung phân tích.');
        await applyAssistantResult(extractJsonObject(rawText), model);
    } catch (err) {
        showToast('Lỗi AI: ' + err.message);
        document.getElementById('voiceStatus').textContent = 'Lỗi: ' + err.message;
    } finally {
        btn.disabled = false;
        btn.innerHTML = `<i class="fa-solid fa-wand-magic-sparkles"></i> Phân tích bằng Gemini AI`;
    }
}

async function analyzeWithGemini(overrideText = null) {
    const rawInput = (overrideText ?? document.getElementById('voiceText').value).trim();
    const text = preprocessVietnameseVoice(rawInput);
    if (!text) return showToast('Vui lòng nói hoặc nhập nội dung!');
    const local = parseSimple(text);
    if (local) return applyAssistantResult(local, 'xử lý tức thì', rawInput);
    if (!geminiApiKey && !geminiProxyUrl) {
        closeVoiceModal();
        openSettings();
        return showToast('Vui lòng nhập Gemini API Key trước!');
    }

    const btn = document.getElementById('analyzeBtn');
    btn.disabled = true;
    btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Trợ lý đang xử lý...`;

    try {
        const { data, model } = await callGeminiParts(geminiApiKey, [{ text: buildAssistantPrompt(rawInput, text, false) }]);
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!rawText) throw new Error('Gemini không trả về nội dung phân tích.');
        await applyAssistantResult(extractJsonObject(rawText), model, rawInput);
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
        if (fromVoice) speakVietnamese(doneMsg, () => closeVoiceModal());
        else closeVoiceModal();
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
    document.getElementById('proxyUrlInput').value = geminiProxyUrl;
    document.getElementById('settingsModal').classList.remove('hidden');
}

function closeSettings() { document.getElementById('settingsModal').classList.add('hidden'); }

async function saveSettings() {
    const nextKey = document.getElementById('apiKeyInput').value.trim();
    const nextProxy = document.getElementById('proxyUrlInput').value.trim();
    if (nextKey !== geminiApiKey || nextProxy !== geminiProxyUrl) preferredModel = null;
    geminiApiKey = nextKey;
    geminiProxyUrl = nextProxy;
    writeCache(CACHE_API_KEY, geminiApiKey);
    writeCache(CACHE_PROXY_KEY, geminiProxyUrl);
    try {
        if (db) {
            await db.ref(`${DB_ROOT}/settings/geminiKey`).set(geminiApiKey);
            await db.ref(`${DB_ROOT}/settings/geminiProxy`).set(geminiProxyUrl);
        }
        document.getElementById('apiWarning').classList.toggle('hidden', !!geminiApiKey);
        updateCaptureModeBadge();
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
