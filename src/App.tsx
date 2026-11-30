import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { DTC } from './types/obd';
import { useObd, obd } from './state/obdController';
import { BottomNav, TabId, TopBar, ToastHost } from './shell/Shell';
import { HomeScreen } from './screens/HomeScreen';
import { CodesScreen } from './screens/CodesScreen';
import { LiveScreen } from './screens/LiveScreen';
import { MonitorsScreen } from './screens/MonitorsScreen';
import { MoreScreen, TerminalSheet } from './screens/MoreScreen';
import { DtcDetailSheet } from './screens/DtcDetailSheet';
import { ConnectOptions, ConnectionDetails } from './screens/Connection';
import { Sheet } from './ui/primitives';
import { ReportSheet } from './screens/ReportSheet';
import { RecordsSheet } from './screens/RecordsSheet';
import { BackupSheet } from './screens/BackupSheet';
import { SymptomTroubleshooter } from './components/SymptomTroubleshooter';
import { SessionStorage, DriveRecord } from './services/storage/sessionStorage';
import { shareOrSaveTextFile } from './services/storage/fileExport';
import { backgroundDriveService } from './services/storage/backgroundDriveMode';
import { DeviceStorage } from './services/obd/deviceStorage';
import { initBackButton } from './ui/backStack';

export const App: React.FC = () => {
  const s = useObd();
  const [tab, setTab] = useState<TabId>('home');
  const [sheet, setSheet] = useState<null | 'connection' | 'report' | 'records' | 'symptoms' | 'terminal' | 'backup'>(null);
  const [reportDriveRecord, setReportDriveRecord] = useState<DriveRecord | null>(null);
  const [selectedDtc, setSelectedDtc] = useState<DTC | null>(null);
  const mainRef = useRef<HTMLElement>(null);

  const closeSheet = useCallback(() => {
    setSheet(null);
    setTimeout(() => {
      if (typeof document !== 'undefined' && document.querySelectorAll('[role="dialog"]').length === 0) {
        document.body.style.overflow = '';
      }
    }, 50);
  }, []);
  const closeDtc = useCallback(() => {
    setSelectedDtc(null);
    setTimeout(() => {
      if (typeof document !== 'undefined' && document.querySelectorAll('[role="dialog"]').length === 0) {
        document.body.style.overflow = '';
      }
    }, 50);
  }, []);

  const changeTab = (t: TabId) => {
    setTab(t);
    if (typeof document !== 'undefined' && document.querySelectorAll('[role="dialog"]').length === 0) {
      document.body.style.overflow = '';
    }
    window.scrollTo({ top: 0 });
  };

  // Android back button: close sheets, then go to Home, then leave
  const tabRef = useRef(tab);
  tabRef.current = tab;
  useEffect(() => initBackButton(() => {
    if (tabRef.current !== 'home') { setTab('home'); return true; }
    return false;
  }), []);

  // Reconnect to the last adapter when the app opens (opt-in)
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !DeviceStorage.getAutoReconnect()) return;
    const last = DeviceStorage.getLastDevice();
    if (last) void obd.connectDevice(last.deviceId, last.name);
  }, []);

  // Keep the drive being recorded while the screen is off (foreground service)
  useEffect(() => {
    if (s.link === 'ready' && s.kind !== 'demo') void backgroundDriveService.start();
    if (s.link === 'closed' || s.link === 'idle') void backgroundDriveService.stop();
  }, [s.link, s.kind]);

  // Last chance to keep a drive when the app is closed
  useEffect(() => {
    const save = () => { obd.saveRecordingNow(); };
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  }, []);

  const exportCsv = async () => {
    const samples = obd.recorderSamples;
    if (samples.length === 0) {
      obd.toast('info', 'No drive data recorded yet. Recording starts when the engine starts.');
      return;
    }
    const csv = SessionStorage.generateCsv(samples, s.vehicle);
    const res = await shareOrSaveTextFile(`OmniScan-${s.vehicle.vin || 'drive'}-${Date.now()}.csv`, csv, 'text/csv', 'Export drive data');
    obd.toast(res.success ? 'success' : 'error', res.message);
  };

  const openDtc = (d: DTC) => setSelectedDtc(d);
  const connectedLike = s.link === 'ready' || s.link === 'reconnecting';

  return (
    <div className="flex min-h-full flex-col bg-[#080c14] text-slate-100">
      <TopBar snapshot={s} onOpenConnection={() => setSheet('connection')} />
      <ToastHost toast={s.toast} />

      <main ref={mainRef} className="mx-auto w-full max-w-3xl flex-1 px-4 pt-3" style={{ paddingBottom: 'calc(88px + var(--sab))' }}>
        {tab === 'home' && <HomeScreen s={s} go={changeTab} openDtc={openDtc} openReport={() => { setReportDriveRecord(null); setSheet('report'); }} openRecords={() => setSheet('records')} />}
        {tab === 'codes' && <CodesScreen s={s} openDtc={openDtc} openSymptoms={() => setSheet('symptoms')} goHome={() => changeTab('home')} />}
        {tab === 'live' && <LiveScreen s={s} onExport={exportCsv} goHome={() => changeTab('home')} openRecords={() => setSheet('records')} />}
        {tab === 'monitors' && <MonitorsScreen s={s} goHome={() => changeTab('home')} />}
        {tab === 'more' && (
          <MoreScreen
            s={s}
            openReport={() => { setReportDriveRecord(null); setSheet('report'); }}
            openRecords={() => setSheet('records')}
            openSymptoms={() => setSheet('symptoms')}
            openTerminal={() => setSheet('terminal')}
            openBackup={() => setSheet('backup')}
          />
        )}
      </main>

      <BottomNav active={tab} onChange={changeTab} codeCount={s.dtcs.length} />

      {sheet === 'connection' && (
        <Sheet title={connectedLike ? 'Connection' : 'Connect'} onClose={closeSheet}>
          {connectedLike ? (
            <ConnectionDetails snapshot={s} onDisconnect={() => { void obd.disconnect(); closeSheet(); }} onSwitchAdapter={closeSheet} />
          ) : (
            <ConnectOptions snapshot={s} onStarted={closeSheet} />
          )}
        </Sheet>
      )}

      {sheet === 'terminal' && <TerminalSheet s={s} onClose={closeSheet} />}

      {sheet === 'symptoms' && (
        <Sheet title="Symptom guide" onClose={closeSheet} tall>
          <SymptomTroubleshooter onSelectDtc={d => { closeSheet(); setSelectedDtc(d); }} />
        </Sheet>
      )}

      {selectedDtc && <DtcDetailSheet dtc={selectedDtc} freezeFrame={s.freezeFrame} onClose={closeDtc} />}

      {sheet === 'report' && (
        <ReportSheet
          vehicle={s.vehicle}
          telemetry={s.telemetry}
          dtcs={s.dtcs}
          monitors={s.monitors}
          freezeFrame={s.freezeFrame}
          initialDriveRecord={reportDriveRecord}
          onClose={closeSheet}
        />
      )}

      {sheet === 'records' && (
        <RecordsSheet
          vehicle={s.vehicle}
          activeSamples={obd.recorderSamples}
          logs={s.logs}
          onClose={closeSheet}
          onBuildReport={(rec) => {
            setReportDriveRecord(rec || null);
            setSheet('report');
          }}
          onOpenBackup={() => setSheet('backup')}
        />
      )}

      {sheet === 'backup' && (
        <BackupSheet onClose={closeSheet} />
      )}
    </div>
  );
};

export default App;
