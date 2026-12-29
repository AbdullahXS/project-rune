// Runs before first paint. A separate file (not inline) so a strict script-src 'self' works.
try {
  const theme = localStorage.getItem("rune.theme");
  if (theme === "dark" || theme === "light") document.documentElement.dataset.theme = theme;
} catch {}
{
  const light =
    (document.documentElement.dataset.theme ??
      (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark")) === "light";
  // The bars of the browser or the phone take the ground of the interface.
  if (light) document.querySelector("meta[name=theme-color]").content = "#ffffff";
  // iPhones and iPads zoom into whatever is typed in and never back out. This stops only that:
  // there, two fingers still zoom a page that allows it.
  if (
    /iP(hone|ad|od)/.test(navigator.platform) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  )
    document.querySelector("meta[name=viewport]").content += ", maximum-scale=1";
}
