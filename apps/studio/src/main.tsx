/**
 * Two programs share this page. A client opening a share link gets only the portal: no account,
 * no app code, no service worker. Everything else is Studio.
 */
const container = document.getElementById("root");
if (!container) throw new Error("Missing #root");

if (/^#\/share(\?|$)/.test(window.location.hash))
  void import("./share/boot.tsx").then((m) => m.boot(container));
else {
  void import("./app/start.tsx").then((m) => m.start(container));
  // Following a share link from inside the app needs the other program.
  window.addEventListener("hashchange", () => {
    if (/^#\/share\?/.test(window.location.hash)) window.location.reload();
  });
}
