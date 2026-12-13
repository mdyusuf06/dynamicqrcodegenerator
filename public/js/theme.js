(function () {
  const STORAGE_KEY = 'qr_manager_theme';

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    const btn = document.getElementById('themeToggleBtn');
    if (btn) {
      btn.textContent = theme === 'dark' ? 'Light Mode' : 'Dark Mode';
    }
  }

  function getPreferredTheme() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch (_) {}
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
    return 'light';
  }

  document.addEventListener('DOMContentLoaded', function () {
    let current = getPreferredTheme();
    applyTheme(current);

    const btn = document.getElementById('themeToggleBtn');
    if (btn) {
      btn.addEventListener('click', function () {
        current = current === 'dark' ? 'light' : 'dark';
        try {
          localStorage.setItem(STORAGE_KEY, current);
        } catch (_) {}
        applyTheme(current);
      });
    }
  });
})();
