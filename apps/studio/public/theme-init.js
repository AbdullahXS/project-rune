// Runs before first paint. A separate file (not inline) so a strict script-src 'self' works.
try {
  const theme = localStorage.getItem("rune.theme");
  if (theme === "dark" || theme === "light") document.documentElement.dataset.theme = theme;
} catch {}
