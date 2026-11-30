import { useState, useEffect } from 'react';


const THEME_KEY = 'aura_theme';
const THEME_KEY_ANTIGA = 'allos_theme'; // nome da versão anterior: ainda é lido
const META_DARK = '#021514';   // = --chapter do modo escuro
const META_LIGHT = '#062f2e';  // = verde profundo da marca

function getInitialTheme() {
  const applied = document.documentElement.getAttribute('data-theme');
  if (applied === 'dark') return 'dark';
  try {
    const salvo = localStorage.getItem(THEME_KEY) || localStorage.getItem(THEME_KEY_ANTIGA);
    if (salvo === 'dark') return 'dark';
  } catch { /* localStorage indisponível */ }
  return 'light';
}

function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'dark') root.setAttribute('data-theme', 'dark');
  else root.removeAttribute('data-theme');
  // Acompanha a cor da barra do navegador (mobile/PWA).
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? META_DARK : META_LIGHT);
}

export default function ThemeToggle() {
  const [theme, setTheme] = useState(getInitialTheme);

  useEffect(() => { applyTheme(theme); }, [theme]);

  const isDark = theme === 'dark';

  function toggle() {
    const next = isDark ? 'light' : 'dark';
    setTheme(next);
    try { localStorage.setItem(THEME_KEY, next); } catch { /* ignore */ }
  }

  return (
    <button
      type="button"
      className="theme-toggle-btn"
      onClick={toggle}
      title={isDark ? 'Mudar para modo claro' : 'Mudar para modo escuro'}
      aria-label={isDark ? 'Ativar modo claro' : 'Ativar modo escuro'}
      aria-pressed={isDark}
    >
      {isDark ? (
        // Está escuro → ícone de sol (clicar volta ao claro)
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
        </svg>
      ) : (
        // Está claro → ícone de lua (clicar vai ao escuro)
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
      )}
    </button>
  );
}
