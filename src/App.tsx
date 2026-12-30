import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { DTC } from './types/obd';
import { useObd, obd } from './state/obdController';
import { BottomNav, TabId, ToastHost, liveness } from './shell/Shell';
import { CarScreen } from './screens/CarScreen';
import { CodesScreen } from './screens/CodesScreen';
import { DriveTab } from './screens/DriveTab';
import { DataScreen } from './screens/DataScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { SettingsSheet } from './screens/SettingsSheet';
import { TerminalSheet } from './screens/TerminalSheet';
import { DtcDetailSheet } from './screens/DtcDetailSheet';
import { ConnectOptions, ConnectionDetails } from './screens/Connection';
import { Sheet } from './ui/primitives';
import { ReportSheet } from './screens/ReportSheet';
import { BackupSheet } from './screens/BackupSheet';
import { SymptomTroubleshooter } from './components/SymptomTroubleshooter';
import { DriveRecord } from './services/storage/sessionStorage';
import { backgroundDriveService } from './services/storage/backgroundDriveMode';
import { DeviceStorage } from './services/obd/deviceStorage';
import { initBackButton } from './ui/backStack';
import { feel } from './ui/feel';
import { applyTheme } from './ui/theme';
import { refreshStatusNotification, startStatusNotification } from './state/statusNotification';
import { marker, useTriggerSettings } from './state/events';
import { configureTriggers, onNativeTrigger } from './services/events/triggers';

type SheetId = 'connection' | 'report' | 'symptoms' | 'settings';

export const App: React.FC = () => {
  const s = useObd();
  const [tab, setTab] = useState<TabId>(() => feel.get().startTab);
  const [sheet, setSheet] = useState<SheetId | null>(null);
  /** tools opened on top of Settings */
  const [tool, setTool] = useState<'backup' | 'terminal' | null>(null);
  const [reportDriveRecord, setReportDriveRecord] = useState<DriveRecord | null>(null);
  const [selectedDtc, setSelectedDtc] = useState<DTC | null>(null);
  const triggers = useTriggerSettings();

  const closeSheet = useCallback(() => setSheet(null), []);

  // After restoring a backup or erasing everything: show the look, sensors and drives that are now saved
  const [dataVersion, setDataVersion] = useState(0);
  const dataReplaced = () => {
    applyTheme();
    feel.reload();
    setDataVersion(v => v + 1);
  };

  const changeTab = (t: TabId) => {
    setTab(t);
    window.scrollTo({ top: 0 });
  };

  // Android back button: close sheets, then go to Car, then leave
  const tabRef = useRef(tab);
  tabRef.current = tab;
  useEffect(() => initBackButton(() => {
    if (tabRef.current !== 'car') { setTab('car'); return true; }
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
    if (s.link === 'ready' && s.kind !== 'demo') void backgroundDriveService.start().then(refreshStatusNotification);
    if (s.link === 'closed' || s.link === 'idle') void backgroundDriveService.stop();
  }, [s.link, s.kind]);

  // The hardware buttons for marking events are only taken over while the car is on
  // (or while a drive's adapter link is briefly lost)
  const driving = (s.link === 'ready' && (s.vehicleState === 'running' || s.vehicleState === 'ignition_on'))
    || (s.link === 'reconnecting' && s.recording.active);
  useEffect(() => {
    configureTriggers({
      volume: triggers.volume && (driving || tab === 'drive'),
      notification: triggers.notification && driving,
      media: triggers.media && driving,
    });
    refreshStatusNotification();
  }, [triggers, driving, tab]);

  useEffect(() => startStatusNotification(), []);

  useEffect(() => onNativeTrigger(e => {
    if (e.action === 'press') marker.press(e.source, e.at, e.appVisible);
    else if (e.action === 'release') marker.release(e.source);
    else marker.mark(e.source, e.at);
  }), []);

  // Last chance to keep a drive when the app is closed
  useEffect(() => {
    const save = () => { obd.saveRecordingNow(); };
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  }, []);

  const connectedLike = s.link === 'ready' || s.link === 'reconnecting';
  const openReport = (record: DriveRecord | null) => { setReportDriveRecord(record); setSheet('report'); };

  return (
    <div className="flex min-h-full flex-col bg-bg text-ink">
      {/* keeps scrolled content from showing through the status bar */}
      <div aria-hidden="true" className="fixed inset-x-0 top-0 z-30 bg-bg" style={{ height: 'var(--sat)' }} />
      <ToastHost toast={s.toast} />

      <main key={dataVersion} className="mx-auto w-full max-w-3xl flex-1 px-4" style={{ paddingTop: 'var(--sat)', paddingBottom: 'calc(var(--nav-h) + var(--sab) + 36px)' }}>
        {tab === 'car' && (
          <CarScreen
            s={s}
            openCodes={() => changeTab('codes')}
            openConnection={() => setSheet('connection')}
            openSettings={() => setSheet('settings')}
            openReport={() => openReport(null)}
            openDtc={setSelectedDtc}
          />
        )}
        {tab === 'codes' && <CodesScreen s={s} openDtc={setSelectedDtc} openSymptoms={() => setSheet('symptoms')} goCar={() => changeTab('car')} />}
        {tab === 'drive' && <DriveTab s={s} goCar={() => changeTab('car')} />}
        {tab === 'data' && <DataScreen s={s} goCar={() => changeTab('car')} />}
        {tab === 'history' && <HistoryScreen s={s} onBuildReport={openReport} />}
      </main>

      <BottomNav active={tab} onChange={changeTab} codeCount={s.dtcs.length} quiet={liveness(s) !== 'live'} />

      {sheet === 'connection' && (
        <Sheet title={connectedLike ? 'Connection' : 'Connect'} onClose={closeSheet}>
          {connectedLike ? (
            <ConnectionDetails snapshot={s} onDisconnect={() => { void obd.disconnect(); closeSheet(); }} onSwitchAdapter={closeSheet} />
          ) : (
            <ConnectOptions snapshot={s} onStarted={closeSheet} />
          )}
        </Sheet>
      )}

      {sheet === 'settings' && <SettingsSheet s={s} onClose={closeSheet} openBackup={() => setTool('backup')} openTerminal={() => setTool('terminal')} />}
      {tool === 'backup' && <BackupSheet onClose={() => setTool(null)} onDataChanged={dataReplaced} />}
      {tool === 'terminal' && <TerminalSheet s={s} onClose={() => setTool(null)} />}

      {sheet === 'symptoms' && (
        <Sheet title="Symptom guide" onClose={closeSheet} tall>
          <SymptomTroubleshooter onSelectDtc={d => setSelectedDtc(s.dtcs.find(own => own.code === d.code) ?? d)} />
        </Sheet>
      )}

      {selectedDtc && (
        <DtcDetailSheet
          dtc={selectedDtc}
          freezeFrame={s.freezeFrame}
          onClose={() => setSelectedDtc(null)}
          onLoadFreezeFrame={s.link === 'ready' && !selectedDtc.lookedUp ? () => void obd.loadFreezeFrame() : undefined}
          loadingFreezeFrame={s.freezeFrameState === 'scanning'}
        />
      )}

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
    </div>
  );
};

export default App;
