// Loaded in <head> so the chosen theme is applied before the page is drawn.
(() => {
  let theme = 'dark';
  try { theme = localStorage.getItem('so-theme') === 'light' ? 'light' : 'dark'; } catch { /* storage is blocked */ }
  document.documentElement.dataset.theme = theme;
})();
