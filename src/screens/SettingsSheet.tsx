import React, { useState, useSyncExternalStore } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { BackgroundMode } from '@anuradev/capacitor-background-mode';
import pkg from '../../package.json';
import { ObdSnapshot, obd } from '../state/obdController';
import { useTriggerSettings } from '../state/events';
import { ensureMicrophone, triggerSettings, TriggerSettings } from '../services/events/triggers';
import { DeviceStorage } from '../services/obd/deviceStorage';
import { backgroundDriveService } from '../services/storage/backgroundDriveMode';
import { ListGroup, ListRow, SectionTitle, Sheet, Switch } from '../ui/primitives';
import { getThemeChoice, setThemeChoice, subscribeTheme, ThemeChoice } from '../ui/theme';
import { cn } from '../utils/cn';
import { ACCENTS, DRIVE_PANELS, feel } from '../ui/feel';
import { feedback } from '../services/events/triggers';

const THEMES: { id: ThemeChoice; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'system', label: 'Like phone' },
];

interface Props {
  s: ObdSnapshot;
  onClose: () => void;
  openBackup: () => void;
  openTerminal: () => void;
}

export const SettingsSheet: React.FC<Props> = ({ s, onClose, openBackup, openTerminal }) => {
  const theme = useSyncExternalStore(subscribeTheme, getThemeChoice);
  const triggers = useTriggerSettings();
  const look = useSyncExternalStore(feel.subscribe, () => feel.get());
  const [autoConnect, setAutoConnect] = useState(DeviceStorage.getAutoReconnect());
  const [background, setBackground] = useState(backgroundDriveService.isEnabled());
  const native = Capacitor.isNativePlatform();
  const chevron = <ChevronRight className="h-5 w-5 text-sub" />;

  // ask for what a button needs while parked, not in the middle of a drive
  const toggleTrigger = async (key: keyof TriggerSettings, on: boolean) => {
    triggerSettings.set({ [key]: on });
    if (!on) return;
    if (key === 'notification') {
      const perm = await BackgroundMode.requestNotificationsPermission().catch(() => null);
      if (perm && perm.notifications !== 'granted') obd.toast('warning', 'Allow notifications for OmniScan to see the button.');
    } else if (key === 'volume' && !(await ensureMicrophone())) {
      obd.toast('warning', 'Without the microphone, events are marked without voice notes.');
    }
  };

  const triggerRow = (key: keyof TriggerSettings, title: string, subtitle: string) => (
    <ListRow title={title} subtitle={subtitle} right={<Switch label={title} checked={triggers[key]} onChange={v => void toggleTrigger(key, v)} />} />
  );

  return (
    <Sheet title="Settings" onClose={onClose} tall>
      <div className="space-y-5 pb-3">
        <div>
          <SectionTitle>Look and feel</SectionTitle>
          <div role="radiogroup" aria-label="Appearance" className="grid grid-cols-3 gap-1.5 rounded-2xl bg-surface p-1.5">
            {THEMES.map(t => (
              <button key={t.id} role="radio" aria-checked={theme === t.id} onClick={() => setThemeChoice(t.id)} className={cn('h-11 rounded-xl text-[15px] font-semibold', theme === t.id ? 'bg-accent text-onaccent' : 'text-sub')}>
                {t.label}
              </button>
            ))}
          </div>
          <ListGroup className="mt-2">
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="text-base text-ink">Color</span>
              <div role="radiogroup" aria-label="Accent color" className="flex gap-2">
                {ACCENTS.map(a => (
                  <button
                    key={a.id}
                    role="radio"
                    aria-checked={look.accent === a.id}
                    aria-label={a.label}
                    onClick={() => feel.set({ accent: a.id })}
                    className={cn('flex h-10 w-10 items-center justify-center rounded-full text-white', look.accent === a.id && 'ring-2 ring-ink ring-offset-2 ring-offset-surface')}
                    style={{ background: a.swatch }}
                  >
                    {look.accent === a.id && <Check className="h-4 w-4 stroke-[3]" />}
                  </button>
                ))}
              </div>
            </div>
            <ListRow title="Larger text" right={<Switch label="Larger text" checked={look.largeText} onChange={v => feel.set({ largeText: v })} />} />
            <div className="flex items-center justify-between gap-3 px-4 py-2.5">
              <span className="text-base text-ink">Opens on</span>
              <div role="radiogroup" aria-label="Opens on" className="grid grid-cols-2 gap-1 rounded-xl bg-surface2 p-1">
                {(['car', 'drive'] as const).map(t => (
                  <button key={t} role="radio" aria-checked={look.startTab === t} onClick={() => feel.set({ startTab: t })} className={cn('h-10 w-16 rounded-lg text-sm font-semibold', look.startTab === t ? 'bg-accent text-onaccent' : 'text-sub')}>
                    {t === 'car' ? 'Car' : 'Drive'}
                  </button>
                ))}
              </div>
            </div>
          </ListGroup>
        </div>

        <div>
          <SectionTitle>Readings</SectionTitle>
          <ListGroup>
            <ListRow
              title="Only what my car sends"
              subtitle="Hides sensors and values it does not have, everywhere"
              right={<Switch label="Only what my car sends" checked={look.onlyCarReadings} onChange={v => feel.set({ onlyCarReadings: v })} />}
            />
            <div className="px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-base text-ink">Chart limit lines</span>
                <div role="radiogroup" aria-label="Chart limit lines" className="grid grid-cols-2 gap-1 rounded-xl bg-surface2 p-1">
                  {([
                    { id: 'warn', label: 'Amber / red' },
                    { id: 'series', label: 'Match line' },
                  ] as const).map(opt => (
                    <button
                      key={opt.id}
                      role="radio"
                      aria-checked={look.chartLimitStyle === opt.id}
                      onClick={() => feel.set({ chartLimitStyle: opt.id })}
                      className={cn('h-10 rounded-lg px-2.5 text-xs font-semibold whitespace-nowrap', look.chartLimitStyle === opt.id ? 'bg-accent text-onaccent' : 'text-sub')}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <p className="mt-1.5 text-[13px] leading-snug text-sub">
                {look.chartLimitStyle === 'warn'
                  ? 'Hold a sensor card on a chart to toggle limits. Yellow dashed = moderate, orange/red dotted = high.'
                  : 'Hold a sensor card on a chart to toggle limits. Same color as the trace: dashed = moderate, dotted = high.'}
              </p>
            </div>
          </ListGroup>
        </div>

        <div>
          <SectionTitle>Drive tab</SectionTitle>
          <ListGroup>
            <ListRow title="Dial for the main number" subtitle="With amber and red zones" right={<Switch label="Dial for the main number" checked={look.driveGauge} onChange={v => feel.set({ driveGauge: v })} />} />
            <div className="px-4 py-3">
              <div className="text-base text-ink">Below the numbers</div>
              <div role="radiogroup" aria-label="Below the numbers" className="mt-2 grid grid-cols-4 gap-1 rounded-xl bg-surface2 p-1">
                {DRIVE_PANELS.map(p => (
                  <button key={p.id} role="radio" aria-checked={look.drivePanel === p.id} onClick={() => feel.set({ drivePanel: p.id })} className={cn('h-10 min-w-0 rounded-lg text-[13px] font-semibold', look.drivePanel === p.id ? 'bg-accent text-onaccent' : 'text-sub')}>
                    {p.label}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[13px] leading-snug text-sub">
                {look.drivePanel === 'mark' && 'The big button: tap to mark a moment, hold to talk.'}
                {look.drivePanel === 'graph' && 'The last minute of the main number. No Mark button.'}
                {look.drivePanel === 'warnings' && 'Anything that looks wrong, listed. No Mark button.'}
                {look.drivePanel === 'numbers' && 'Four more numbers. No Mark button.'}
              </p>
            </div>
          </ListGroup>
        </div>

        <div>
          <SectionTitle>When you mark</SectionTitle>
          <ListGroup>
            <ListRow title="Beep" right={<Switch label="Beep" checked={look.markSound} onChange={v => { feel.set({ markSound: v }); feedback('mark'); }} />} />
            <ListRow title="Buzz" right={<Switch label="Buzz" checked={look.markBuzz} onChange={v => { feel.set({ markBuzz: v }); feedback('mark'); }} />} />
          </ListGroup>
        </div>

        <div>
          <SectionTitle>While driving</SectionTitle>
          <ListGroup>
            <ListRow
              title="Connect on launch"
              subtitle="Reconnect to your adapter automatically"
              right={<Switch label="Connect on launch" checked={autoConnect} onChange={v => { DeviceStorage.setAutoReconnect(v); setAutoConnect(v); }} />}
            />
            {native && (
              <ListRow
                title="Record with screen off"
                subtitle="Shows a notification while connected"
                right={<Switch label="Record with screen off" checked={background} onChange={v => { backgroundDriveService.setEnabled(v); setBackground(v); if (v && s.link === 'ready') void backgroundDriveService.start(); }} />}
              />
            )}
          </ListGroup>
        </div>

        {native && (
          <div>
            <SectionTitle>Extra mark buttons</SectionTitle>
            <ListGroup>
              {triggerRow('volume', 'Volume-down', 'On screen only. Hold to talk')}
              {triggerRow('notification', 'Notification', 'Works over other apps. No voice')}
              {triggerRow('media', 'Car or headset button', 'Play/pause marks, not music. No voice')}
            </ListGroup>
            <p className="mt-2 px-1 text-xs text-sub">They are taken over only while the car is on, and work whatever the Drive tab shows.</p>
          </div>
        )}

        <div>
          <SectionTitle>Data and tools</SectionTitle>
          <ListGroup>
            <ListRow title="Backup and restore" right={chevron} onClick={openBackup} />
            <ListRow title="Adapter terminal and log" right={chevron} onClick={openTerminal} />
          </ListGroup>
        </div>

        <p className="px-1 text-center text-xs text-sub">
          OmniScan {pkg.version}
          <br />
          Works with ELM327-compatible Bluetooth LE OBD-II adapters.
        </p>
      </div>
    </Sheet>
  );
};
