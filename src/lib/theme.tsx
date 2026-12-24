import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Moon, Palette, Sun } from 'lucide-react';

export type ThemeMode = 'light' | 'dark';
export type ColorPalette = 'blue' | 'emerald' | 'violet' | 'amber' | 'rose';

export interface PaletteOption {
  id: ColorPalette;
  label: string;
  swatch: string;
  chartPrimary: string;
  chartSecondary: string;
}

export const COLOR_PALETTES: PaletteOption[] = [
  { id: 'blue', label: 'Royal Blue', swatch: '#1d4ed8', chartPrimary: '#2563eb', chartSecondary: '#10b981' },
  { id: 'emerald', label: 'Emerald Teal', swatch: '#047857', chartPrimary: '#059669', chartSecondary: '#0ea5e9' },
  { id: 'violet', label: 'Indigo Violet', swatch: '#6d28d9', chartPrimary: '#7c3aed', chartSecondary: '#10b981' },
  { id: 'amber', label: 'Warm Amber', swatch: '#c2410c', chartPrimary: '#d97706', chartSecondary: '#0ea5e9' },
  { id: 'rose', label: 'Crimson Rose', swatch: '#be123c', chartPrimary: '#e11d48', chartSecondary: '#10b981' },
];

interface ThemeContextValue {
  theme: ThemeMode;
  palette: ColorPalette;
  toggleTheme: () => void;
  setTheme: (mode: ThemeMode) => void;
  setPalette: (palette: ColorPalette) => void;
}

const MODE_STORAGE_KEY = 'royals_hospital_theme';
const PALETTE_STORAGE_KEY = 'royals_hospital_palette';

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  palette: 'blue',
  toggleTheme: () => {},
  setTheme: () => {},
  setPalette: () => {},
});

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  const saved = window.localStorage.getItem(MODE_STORAGE_KEY);
  return saved === 'dark' || saved === 'light' ? saved : 'light';
}

function readInitialPalette(): ColorPalette {
  if (typeof window === 'undefined') return 'blue';
  const saved = window.localStorage.getItem(PALETTE_STORAGE_KEY);
  if (COLOR_PALETTES.some((p) => p.id === saved)) return saved as ColorPalette;
  return 'blue';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(readInitialTheme);
  const [palette, setPaletteState] = useState<ColorPalette>(readInitialPalette);

  const applyTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', mode === 'dark');
    }
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(MODE_STORAGE_KEY, mode);
    }
  }, []);

  const applyPalette = useCallback((next: ColorPalette) => {
    setPaletteState(next);
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-palette', next);
    }
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(PALETTE_STORAGE_KEY, next);
    }
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute('data-palette', palette);
  }, [palette]);

  const toggleTheme = useCallback(() => {
    applyTheme(theme === 'dark' ? 'light' : 'dark');
  }, [theme, applyTheme]);

  return (
    <ThemeContext.Provider
      value={{ theme, palette, toggleTheme, setTheme: applyTheme, setPalette: applyPalette }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

export function ThemeToggle({ className = '', showPalette = true }: { className?: string; showPalette?: boolean }) {
  const { theme, palette, toggleTheme, setPalette } = useTheme();
  const [open, setOpen] = useState(false);
  const isDark = theme === 'dark';
  const currentPalette = COLOR_PALETTES.find((p) => p.id === palette) || COLOR_PALETTES[0];

  return (
    <div className={`relative inline-flex items-center gap-1.5 shrink-0 ${className}`}>
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
        title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-100 border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700"
      >
        {isDark ? (
          <>
            <Sun className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
            <span>Light</span>
          </>
        ) : (
          <>
            <Moon className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
            <span>Dark</span>
          </>
        )}
      </button>

      {showPalette && (
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-label="Choose color theme"
            aria-expanded={open}
            title={`Color Theme: ${currentPalette.label}`}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-100 border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            <span
              className="w-3 h-3 rounded-full ring-1 ring-black/15 shrink-0"
              style={{ backgroundColor: currentPalette.swatch }}
              aria-hidden="true"
            />
            <Palette className="w-3.5 h-3.5 hidden sm:inline" aria-hidden="true" />
            <span className="hidden sm:inline">{currentPalette.label.split(' ')[1] || currentPalette.label}</span>
          </button>

          {open && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setOpen(false)}
                aria-hidden="true"
              />
              <div
                role="menu"
                aria-label="Color theme options"
                className="absolute right-0 mt-1.5 z-50 w-44 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-1.5 space-y-0.5"
              >
                <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  5 Color Themes
                </p>
                {COLOR_PALETTES.map((opt) => {
                  const active = opt.id === palette;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => {
                        setPalette(opt.id);
                        setOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full ring-1 ring-black/15 shrink-0"
                        style={{ backgroundColor: opt.swatch }}
                      />
                      <span className="flex-1 text-left">{opt.label}</span>
                      {active && <span className="text-[10px] font-bold">✓</span>}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
