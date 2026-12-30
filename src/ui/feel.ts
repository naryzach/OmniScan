/** Choices about how the app looks and answers, beyond light and dark. */
// no red or amber: those mean something is wrong
export type Accent = 'blue' | 'teal' | 'green' | 'purple' | 'graphite';

export type DrivePanel = 'mark' | 'graph' | 'warnings' | 'numbers';
export type ChartLimitStyle = 'warn' | 'series';

export const DRIVE_PANELS: { id: DrivePanel; label: string }[] = [
  { id: 'mark', label: 'Mark' },
  { id: 'graph', label: 'Graph' },
  { id: 'warnings', label: 'Warnings' },
  { id: 'numbers', label: 'Numbers' },
];

export interface Feel {
  accent: Accent;
  largeText: boolean;
  /** the tab shown when the app opens */
  startTab: 'car' | 'drive';
  markSound: boolean;
  markBuzz: boolean;
  /** the main Drive number as a dial */
  driveGauge: boolean;
  /** what fills the bottom of Drive */
  drivePanel: DrivePanel;
  /** leave out sensors and values the car does not send */
  onlyCarReadings: boolean;
  /** how chart limit lines are colored: amber/red or matching each sensor's trace color */
  chartLimitStyle: ChartLimitStyle;
}

/** `swatch` is the color shown in Settings; the working values are in index.css. */
export const ACCENTS: { id: Accent; label: string; swatch: string }[] = [
  { id: 'blue', label: 'Blue', swatch: '#0b5cad' },
  { id: 'teal', label: 'Teal', swatch: '#0d746e' },
  { id: 'green', label: 'Green', swatch: '#156f3e' },
  { id: 'purple', label: 'Purple', swatch: '#6d3fc4' },
  { id: 'graphite', label: 'Graphite', swatch: '#374151' },
];

export const DEFAULT_FEEL: Feel = { accent: 'blue', largeText: false, startTab: 'car', markSound: true, markBuzz: true, driveGauge: false, drivePanel: 'mark', onlyCarReadings: true, chartLimitStyle: 'warn' };

// the omniscan_ prefix puts it in backups
const KEY = 'omniscan_feel';
const listeners = new Set<() => void>();
let cached: { raw: string | null; value: Feel } | null = null;

export const feel = {
  /** Same object until something changes (for useSyncExternalStore). */
  get(): Feel {
    let raw: string | null = null;
    try { raw = localStorage.getItem(KEY); } catch { /* ignore */ }
    if (!cached || cached.raw !== raw) {
      let value = DEFAULT_FEEL;
      try { value = { ...DEFAULT_FEEL, ...(raw ? JSON.parse(raw) : {}) }; } catch { /* keep defaults */ }
      cached = { raw, value };
    }
    return cached.value;
  },
  set(patch: Partial<Feel>): void {
    try { localStorage.setItem(KEY, JSON.stringify({ ...this.get(), ...patch })); } catch { /* ignore */ }
    applyFeel();
    listeners.forEach(l => l());
  },
  /** After the saved settings were changed from outside: a backup was restored, or everything erased. */
  reload(): void {
    applyFeel();
    listeners.forEach(l => l());
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  },
};

export function applyFeel(): void {
  if (typeof document === 'undefined') return;
  const f = feel.get();
  const root = document.documentElement;
  if (f.accent === 'blue') delete root.dataset.accent;
  else root.dataset.accent = f.accent;
  // sizes in the app are in rem, so this scales text and the controls around it together
  root.style.fontSize = f.largeText ? '112.5%' : '';
}
