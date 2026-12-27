// Đăng ký ứng dụng, nút cài đặt và báo mất mạng
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch((err) => console.error(err));

const chip = (id, text, style) => {
  const el = Object.assign(document.createElement("button"), { id, type: "button", textContent: text });
  el.style.cssText = `position:fixed;left:50%;transform:translateX(-50%);z-index:110;padding:9px 16px;border:0;border-radius:99px;font-weight:700;font-size:13px;box-shadow:0 8px 24px #0004;white-space:nowrap;${style}`;
  document.body.appendChild(el);
  return el;
};

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  if (sessionStorage.getItem("pwa_dismissed") || document.getElementById("pwa-install")) return;
  const button = chip("pwa-install", "⬇ Cài ứng dụng HTCloud", "top:8px;background:#F5A300;color:#082C62");
  button.onclick = async () => {
    button.remove();
    e.prompt();
    if ((await e.userChoice).outcome !== "accepted") sessionStorage.setItem("pwa_dismissed", "1");
  };
  setTimeout(() => button.remove(), 12000);
});

const network = () => {
  document.getElementById("pwa-offline")?.remove();
  if (!navigator.onLine) chip("pwa-offline", "Mất kết nối mạng, chưa nên thao tác", "top:8px;background:#be123c;color:#fff");
};
window.addEventListener("online", network);
window.addEventListener("offline", network);
network();
