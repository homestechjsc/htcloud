<!DOCTYPE html>
<html lang="vi">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
    <meta name="theme-color" content="#0072bc">
    <title>Quản Lý Thu Chi AI - Firebase</title>
    <script src="https://cdn.tailwindcss.com"></script>
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css">
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
    <script>
        tailwind.config = {
            theme: {
                extend: {
                    fontFamily: { sans: ['Inter', 'sans-serif'] },
                    colors: {
                        brand: {
                            50: '#eff6ff',
                            100: '#dbeafe',
                            500: '#2563eb',
                            600: '#0072bc',
                            700: '#035a96',
                        }
                    }
                }
            }
        }
    </script>
    <style>
        body {
            -webkit-tap-highlight-color: transparent;
            background-color: #f1f5f9;
            padding-bottom: calc(88px + env(safe-area-inset-bottom));
        }
        .safe-bottom { padding-bottom: env(safe-area-inset-bottom); }
        .pulse-ring {
            animation: pulse-ring 1.5s cubic-bezier(0.215, 0.61, 0.355, 1) infinite;
        }
        @keyframes pulse-ring {
            0% { transform: scale(0.9); box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.7); }
            70% { transform: scale(1.05); box-shadow: 0 0 0 18px rgba(239, 68, 68, 0); }
            100% { transform: scale(0.9); box-shadow: 0 0 0 0 rgba(239, 68, 68, 0); }
        }
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
    </style>
</head>
<body class="text-slate-800 antialiased selection:bg-brand-100">

    <!-- Header -->
    <header class="bg-gradient-to-br from-brand-600 to-brand-700 text-white pt-6 pb-20 px-4 rounded-b-[2rem] shadow-lg relative">
        <div class="max-w-md mx-auto">
            <div class="flex items-center justify-between mb-4">
                <div>
                    <div class="flex items-center gap-2">
                        <p class="text-blue-100 text-xs font-medium uppercase tracking-wider">Tài chính cá nhân</p>
                        <span id="syncBadge" class="text-[10px] px-2 py-0.5 rounded-full bg-white/15 font-semibold">Đang kết nối...</span>
                    </div>
                    <h1 class="text-xl font-bold tracking-tight">Thu Chi Thông Minh</h1>
                </div>
                <button onclick="openSettings()" class="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center backdrop-blur-sm transition">
                    <i class="fa-solid fa-gear text-sm"></i>
                </button>
            </div>

            <!-- Month Selector -->
            <div class="flex items-center justify-between bg-white/10 backdrop-blur-sm rounded-2xl p-1.5 border border-white/15">
                <button onclick="changeMonth(-1)" class="w-9 h-9 rounded-xl flex items-center justify-center hover:bg-white/15 transition">
                    <i class="fa-solid fa-chevron-left text-xs"></i>
                </button>
                <span id="currentMonthLabel" class="font-semibold text-sm">Tháng 12, 2026</span>
                <button onclick="changeMonth(1)" class="w-9 h-9 rounded-xl flex items-center justify-center hover:bg-white/15 transition">
                    <i class="fa-solid fa-chevron-right text-xs"></i>
                </button>
            </div>
        </div>
    </header>

    <!-- Main Container -->
    <main class="max-w-md mx-auto px-4 -mt-14 relative z-10 space-y-4">
        <section class="bg-white rounded-3xl p-5 shadow-md border border-slate-100">
            <div class="text-center mb-4">
                <p class="text-slate-500 text-xs font-medium mb-1">Số dư tháng này</p>
                <h2 id="totalBalance" class="text-3xl font-extrabold text-slate-900 tracking-tight">0 ₫</h2>
            </div>
            <div class="grid grid-cols-2 gap-3 pt-4 border-t border-slate-100">
                <div class="bg-emerald-50/80 rounded-2xl p-3 flex items-center gap-3">
                    <div class="w-10 h-10 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-sm">
                        <i class="fa-solid fa-arrow-down-left"></i>
                    </div>
                    <div class="min-w-0">
                        <p class="text-[11px] font-medium text-emerald-700">Tổng Thu</p>
                        <p id="totalIncome" class="text-sm font-bold text-emerald-800 truncate">0 ₫</p>
                    </div>
                </div>
                <div class="bg-rose-50/80 rounded-2xl p-3 flex items-center gap-3">
                    <div class="w-10 h-10 rounded-xl bg-rose-500 text-white flex items-center justify-center shrink-0 shadow-sm">
                        <i class="fa-solid fa-arrow-up-right"></i>
                    </div>
                    <div class="min-w-0">
                        <p class="text-[11px] font-medium text-rose-700">Tổng Chi</p>
                        <p id="totalExpense" class="text-sm font-bold text-rose-800 truncate">0 ₫</p>
                    </div>
                </div>
            </div>
        </section>

        <div id="apiWarning" class="hidden bg-amber-50 border border-amber-200 rounded-2xl p-3.5 flex items-center gap-3 text-amber-800">
            <i class="fa-solid fa-wand-magic-sparkles text-amber-500 text-lg"></i>
            <div class="flex-1 text-xs leading-relaxed">
                Chưa có <strong>Gemini API Key</strong>. Nhấn <button onclick="openSettings()" class="underline font-bold">vào đây</button> để cài đặt.
            </div>
        </div>

        <div id="viewHome" class="space-y-4">
            <div class="space-y-2.5">
                <div class="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                    <button onclick="setFilter('all')" data-filter="all" class="filter-btn px-4 py-1.5 rounded-full text-xs font-semibold bg-brand-600 text-white shadow-sm shrink-0 transition">Tất cả</button>
                    <button onclick="setFilter('income')" data-filter="income" class="filter-btn px-4 py-1.5 rounded-full text-xs font-semibold bg-white text-slate-600 border border-slate-200 shrink-0 transition">Thu nhập</button>
                    <button onclick="setFilter('expense')" data-filter="expense" class="filter-btn px-4 py-1.5 rounded-full text-xs font-semibold bg-white text-slate-600 border border-slate-200 shrink-0 transition">Chi tiêu</button>
                </div>
                <div class="relative">
                    <i class="fa-solid fa-magnifying-glass absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                    <input type="text" id="searchInput" oninput="renderTransactions()" placeholder="Tìm ghi chú, danh mục..." class="w-full pl-9 pr-4 py-2.5 bg-white border border-slate-200 rounded-2xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500 transition">
                </div>
            </div>
            <div id="transactionList" class="space-y-2.5 pb-4"></div>
        </div>

        <div id="viewStats" class="hidden space-y-4 pb-4">
            <div class="bg-white rounded-3xl p-5 shadow-sm border border-slate-100 space-y-4">
                <h3 class="font-bold text-slate-800 text-sm flex items-center gap-2">
                    <i class="fa-solid fa-chart-pie text-brand-600"></i> Phân bổ Chi tiêu
                </h3>
                <div id="expenseStats" class="space-y-3"></div>
            </div>
            <div class="bg-white rounded-3xl p-5 shadow-sm border border-slate-100 space-y-4">
                <h3 class="font-bold text-slate-800 text-sm flex items-center gap-2">
                    <i class="fa-solid fa-coins text-emerald-600"></i> Phân bổ Thu nhập
                </h3>
                <div id="incomeStats" class="space-y-3"></div>
            </div>
        </div>
    </main>

    <!-- Bottom Navigation -->
    <nav class="fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-md border-t border-slate-200 z-40 safe-bottom">
        <div class="max-w-md mx-auto grid grid-cols-5 items-center h-16 px-2 relative">
            <button onclick="switchTab('home')" id="navHome" class="flex flex-col items-center justify-center gap-1 text-brand-600">
                <i class="fa-solid fa-house text-lg"></i>
                <span class="text-[10px] font-semibold">Sổ sách</span>
            </button>
            <button onclick="switchTab('stats')" id="navStats" class="flex flex-col items-center justify-center gap-1 text-slate-400">
                <i class="fa-solid fa-chart-simple text-lg"></i>
                <span class="text-[10px] font-semibold">Thống kê</span>
            </button>
            <div class="flex justify-center -mt-7">
                <button onclick="openVoiceModal()" class="w-16 h-16 rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-xl shadow-brand-500/35 border-4 border-white flex items-center justify-center active:scale-95 transition">
                    <i class="fa-solid fa-microphone text-2xl"></i>
                </button>
            </div>
            <button onclick="openManualModal()" class="flex flex-col items-center justify-center gap-1 text-slate-400">
                <i class="fa-solid fa-plus-circle text-lg"></i>
                <span class="text-[10px] font-semibold">Ghi tay</span>
            </button>
            <button onclick="openSettings()" class="flex flex-col items-center justify-center gap-1 text-slate-400">
                <i class="fa-solid fa-sliders text-lg"></i>
                <span class="text-[10px] font-semibold">Cài đặt</span>
            </button>
        </div>
    </nav>

    <!-- MODAL: AI Voice -->
    <div id="voiceModal" class="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 hidden flex items-end sm:items-center justify-center">
        <div class="bg-white w-full max-w-md rounded-t-[2rem] sm:rounded-3xl p-6 shadow-2xl space-y-5 safe-bottom">
            <div class="flex items-center justify-between">
                <div class="flex items-center gap-2">
                    <span class="w-8 h-8 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center">
                        <i class="fa-solid fa-sparkles"></i>
                    </span>
                    <h3 class="font-bold text-slate-900">Ghi Thu Chi bằng Giọng Nói</h3>
                </div>
                <button onclick="closeVoiceModal()" class="w-8 h-8 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center">
                    <i class="fa-solid fa-xmark"></i>
                </button>
            </div>
            <div class="flex flex-col items-center py-4">
                <button id="micBtn" onclick="toggleRecording()" class="w-20 h-20 rounded-full bg-brand-600 text-white flex items-center justify-center text-3xl shadow-lg transition">
                    <i class="fa-solid fa-microphone"></i>
                </button>
                <p id="voiceStatus" class="text-xs font-medium text-slate-500 mt-4">Nhấn micro để bắt đầu nói...</p>
            </div>
            <div class="space-y-2">
                <label class="text-xs font-semibold text-slate-600">Nội dung bạn nói:</label>
                <textarea id="voiceText" rows="2" placeholder="Ví dụ: Sáng nay ăn phở 45 nghìn..." class="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/30"></textarea>
            </div>
            <button id="analyzeBtn" onclick="analyzeWithGemini()" class="w-full py-3.5 rounded-2xl bg-brand-600 hover:bg-brand-700 text-white font-bold text-sm shadow-md flex items-center justify-center gap-2 transition">
                <i class="fa-solid fa-wand-magic-sparkles"></i> Phân tích bằng Gemini AI
            </button>
            <div id="aiPreview" class="hidden bg-blue-50/70 border border-brand-100 rounded-2xl p-4 space-y-3">
                <p class="text-[11px] font-bold uppercase tracking-wider text-brand-600">Kết quả AI bóc tách</p>
                <div class="flex items-center justify-between">
                    <span id="prevType" class="px-2.5 py-1 rounded-full text-xs font-bold"></span>
                    <span id="prevAmount" class="text-lg font-extrabold text-slate-900"></span>
                </div>
                <div class="grid grid-cols-2 gap-2 text-xs text-slate-600">
                    <div>Danh mục: <strong id="prevCategory" class="text-slate-800"></strong></div>
                    <div>Ngày: <strong id="prevDate" class="text-slate-800"></strong></div>
                </div>
                <p class="text-xs text-slate-600">Ghi chú: <strong id="prevNote" class="text-slate-800"></strong></p>
                <div class="flex gap-2 pt-1">
                    <button onclick="saveAiTransaction()" class="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-xs shadow-sm">
                        <i class="fa-solid fa-check mr-1"></i> Lưu phiếu này
                    </button>
                    <button onclick="editAiTransaction()" class="px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-700 font-semibold text-xs">Chỉnh sửa</button>
                </div>
            </div>
        </div>
    </div>

    <!-- MODAL: Manual -->
    <div id="manualModal" class="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 hidden flex items-end sm:items-center justify-center">
        <div class="bg-white w-full max-w-md rounded-t-[2rem] sm:rounded-3xl p-6 shadow-2xl space-y-4 safe-bottom">
            <div class="flex items-center justify-between">
                <h3 id="manualModalTitle" class="font-bold text-slate-900">Thêm phiếu thu chi</h3>
                <button onclick="closeManualModal()" class="w-8 h-8 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center">
                    <i class="fa-solid fa-xmark"></i>
                </button>
            </div>
            <form id="txForm" onsubmit="handleManualSubmit(event)" class="space-y-3.5">
                <input type="hidden" id="txId">
                <div class="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-2xl">
                    <button type="button" onclick="setFormType('expense')" id="typeExpenseBtn" class="py-2 rounded-xl text-sm font-bold bg-rose-500 text-white shadow-sm transition">Khoản Chi</button>
                    <button type="button" onclick="setFormType('income')" id="typeIncomeBtn" class="py-2 rounded-xl text-sm font-bold text-slate-600 transition">Khoản Thu</button>
                </div>
                <input type="hidden" id="txType" value="expense">
                <div>
                    <label class="text-xs font-semibold text-slate-600 block mb-1">Số tiền (VNĐ)</label>
                    <input type="number" id="txAmount" required min="1" placeholder="Ví dụ: 50000" class="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-lg font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-500/30">
                </div>
                <div class="grid grid-cols-2 gap-3">
                    <div>
                        <label class="text-xs font-semibold text-slate-600 block mb-1">Danh mục</label>
                        <select id="txCategory" class="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-sm focus:outline-none"></select>
                    </div>
                    <div>
                        <label class="text-xs font-semibold text-slate-600 block mb-1">Ngày giao dịch</label>
                        <input type="date" id="txDate" required class="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-sm focus:outline-none">
                    </div>
                </div>
                <div>
                    <label class="text-xs font-semibold text-slate-600 block mb-1">Ghi chú</label>
                    <input type="text" id="txNote" required placeholder="Mô tả ngắn gọn..." class="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/30">
                </div>
                <button type="submit" class="w-full py-3.5 rounded-2xl bg-brand-600 hover:bg-brand-700 text-white font-bold text-sm shadow-md transition">Lưu Giao Dịch</button>
            </form>
        </div>
    </div>

    <!-- MODAL: Settings -->
    <div id="settingsModal" class="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 hidden flex items-end sm:items-center justify-center">
        <div class="bg-white w-full max-w-md rounded-t-[2rem] sm:rounded-3xl p-6 shadow-2xl space-y-5 safe-bottom">
            <div class="flex items-center justify-between">
                <h3 class="font-bold text-slate-900">Cài đặt & Firebase</h3>
                <button onclick="closeSettings()" class="w-8 h-8 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center">
                    <i class="fa-solid fa-xmark"></i>
                </button>
            </div>
            <div class="space-y-2">
                <label class="text-xs font-semibold text-slate-700 block">Gemini API Key</label>
                <input type="password" id="apiKeyInput" placeholder="Dán API key bắt đầu bằng AIza..." class="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/30">
                <p class="text-[11px] text-slate-500 leading-relaxed">
                    Lấy key tại <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noopener" class="text-brand-600 underline font-medium">Google AI Studio</a>. Cấu hình đồng bộ qua nhánh <code>thuchi/settings/geminiKey</code> trên Firebase và cache cục bộ.
                </p>
            </div>
            <button onclick="saveSettings()" class="w-full py-3 rounded-2xl bg-brand-600 text-white font-bold text-sm shadow-md">Lưu cài đặt</button>
            <div class="pt-4 border-t border-slate-100 space-y-2">
                <p class="text-xs font-bold text-slate-700">Sao lưu dữ liệu (JSON)</p>
                <div class="grid grid-cols-2 gap-2">
                    <button onclick="exportData()" class="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs flex items-center justify-center gap-1.5">
                        <i class="fa-solid fa-download"></i> Xuất file
                    </button>
                    <label class="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer">
                        <i class="fa-solid fa-upload"></i> Nhập file
                        <input type="file" accept=".json" onchange="importData(event)" class="hidden">
                    </label>
                </div>
            </div>
        </div>
    </div>

    <div id="toast" class="fixed top-5 left-1/2 -translate-x-1/2 bg-slate-900/90 text-white text-xs font-semibold px-4 py-2.5 rounded-full shadow-lg z-[60] hidden transition"></div>

    <!-- Firebase Realtime Database Compat SDK -->
    <script src="https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js"></script>
    <script src="https://www.gstatic.com/firebasejs/10.12.2/firebase-database-compat.js"></script>
    <script src="./thuchi.js?v=5"></script>
</body>
</html>
