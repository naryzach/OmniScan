import React, { useEffect, useState } from 'react';
import { Bluetooth, Trash2, Usb, FlaskConical, Power, Info, ChevronDown } from 'lucide-react';
import { Button, Card, Chip, ListGroup, ListRow, Segmented, SectionTitle } from '../ui/primitives';
import { ObdSnapshot, obd } from '../state/obdController';
import { DeviceStorage, SavedObdDevice } from '../services/obd/deviceStorage';
import { SIMULATION_SCENARIOS } from '../services/simulation/vehicleSimulator';
import { serialSupported } from '../services/obd/transports/serial';
import { bluetoothSupported } from '../services/obd/transports/ble';
import { Ignition } from '../services/simulation/elm327Emulator';
import { cn } from '../utils/cn';

const LINK_LABEL: Record<string, string> = {
  idle: 'Not connected',
  connecting: 'Connecting',
  ready: 'Connected',
  reconnecting: 'Reconnecting',
  closed: 'Not connected',
};

export const ConnectOptions: React.FC<{ snapshot: ObdSnapshot; onStarted?: () => void }> = ({ snapshot, onStarted }) => {
  const [saved, setSaved] = useState<SavedObdDevice[]>(() => DeviceStorage.getSavedDevices());
  const [showDemo, setShowDemo] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [picking, setPicking] = useState(false);
  const error = snapshot.link === 'closed' && snapshot.linkMessage && !/^(Not connected|Disconnected)$/.test(snapshot.linkMessage) ? snapshot.linkMessage : null;

  useEffect(() => {
    setSaved(DeviceStorage.getSavedDevices());
  }, [snapshot.link, snapshot.adapterName]);

  const start = (fn: () => Promise<void>) => {
    onStarted?.();
    void fn();
  };

  const findBluetooth = async () => {
    if (picking) return;
    setPicking(true);
    try {
      const picked = await obd.connectBle();
      if (picked) onStarted?.();
    } finally {
      setPicking(false);
    }
  };

  return (
    <div className="space-y-4">
      {error && (
        <Card tone="bad" className="text-sm text-red-100">
          <div className="font-semibold">Could not connect</div>
          <div className="mt-1 text-red-200/90">{error}</div>
        </Card>
      )}

      <div className="space-y-2">
        <Button variant="primary" size="lg" block loading={picking} icon={<Bluetooth className="h-5 w-5" />} disabled={!bluetoothSupported()} onClick={() => void findBluetooth()}>
          {saved.length > 0 ? 'Add / find Bluetooth adapter' : 'Find my Bluetooth adapter'}
        </Button>
        {serialSupported() && (
          <Button variant="secondary" block icon={<Usb className="h-5 w-5" />} onClick={() => start(() => obd.connectSerial(38400))}>
            USB / serial adapter
          </Button>
        )}
      </div>

      {saved.length > 0 && (
        <div>
          <SectionTitle>Saved adapters</SectionTitle>
          <ListGroup>
            {saved.map(d => (
              <ListRow
                key={d.deviceId}
                icon={<Bluetooth className="h-5 w-5" />}
                title={d.name}
                subtitle={`Last used ${new Date(d.lastConnected).toLocaleDateString()}`}
                onClick={() => start(() => obd.connectDevice(d.deviceId, d.name))}
                right={
                  <span
                    role="button"
                    aria-label={`Forget ${d.name}`}
                    onClick={e => {
                      e.stopPropagation();
                      DeviceStorage.removeDevice(d.deviceId);
                      setSaved(DeviceStorage.getSavedDevices());
                    }}
                    className="p-2 text-slate-500 hover:text-red-300"
                  >
                    <Trash2 className="h-4 w-4" />
                  </span>
                }
              />
            ))}
          </ListGroup>
        </div>
      )}

      <div>
        <SectionTitle>Quick start</SectionTitle>
        <Card className="space-y-2 text-sm text-slate-300">
          <p><span className="font-semibold text-white">1.</span> Plug the adapter into the OBD-II port under the dashboard.</p>
          <p><span className="font-semibold text-white">2.</span> Turn the ignition on (the engine can stay off) or start the car.</p>
          <p><span className="font-semibold text-white">3.</span> Tap the button above and pick your adapter. OmniScan finds the car by itself, even if you start it later.</p>
        </Card>
      </div>

      <button onClick={() => setShowHelp(v => !v)} className="flex w-full items-center gap-2 px-1 text-sm font-medium text-slate-400">
        <Info className="h-4 w-4" /> Which adapters work?
        <ChevronDown className={cn('ml-auto h-4 w-4 transition-transform', showHelp && 'rotate-180')} />
      </button>
      {showHelp && (
        <Card className="space-y-2 text-sm text-slate-300 animate-fade-in">
          <p>Bluetooth LE (4.0+) ELM327 adapters: FIXD, Veepeak OBDCheck BLE, Vgate iCar Pro BLE, vLinker, OBDLink CX, Carista, LELink and similar.</p>
          <p>Classic-Bluetooth-only ELM327 clones (the cheapest ones that pair in Android settings, such as many BAFX models) cannot be used by an Android app in this build. USB and serial adapters work in desktop Chrome or Edge.</p>
        </Card>
      )}

      <div>
        <SectionTitle>No car handy?</SectionTitle>
        {!showDemo ? (
          <Button variant="ghost" block icon={<FlaskConical className="h-5 w-5" />} onClick={() => setShowDemo(true)}>
            Try the demo vehicle
          </Button>
        ) : (
          <DemoPicker onStart={(id, ign) => start(() => obd.connectDemo(id, ign))} />
        )}
      </div>
    </div>
  );
};

const DemoPicker: React.FC<{ onStart: (scenarioId: string, ignition: Ignition) => void }> = ({ onStart }) => {
  const [scenario, setScenario] = useState(SIMULATION_SCENARIOS[0].id);
  const [ignition, setIgnition] = useState<Ignition>('running');
  return (
    <Card className="space-y-3 animate-fade-in">
      <div className="space-y-1.5">
        {SIMULATION_SCENARIOS.map(s => (
          <button
            key={s.id}
            onClick={() => setScenario(s.id)}
            className={cn('w-full rounded-xl border px-3 py-2 text-left', scenario === s.id ? 'border-cyan-500/60 bg-cyan-500/10' : 'border-slate-800 bg-slate-900/60')}
          >
            <div className="text-sm font-semibold text-white">{s.vehicle.year} {s.vehicle.make} {s.vehicle.model}</div>
            <div className="text-xs text-slate-400">{s.initialDtcs.length === 0 ? 'No faults' : s.initialDtcs.map(d => d.code).join(', ')}</div>
          </button>
        ))}
      </div>
      <div>
        <div className="mb-1 text-xs font-medium text-slate-400">Start with the car…</div>
        <Segmented<Ignition>
          value={ignition}
          onChange={setIgnition}
          options={[{ id: 'off', label: 'Off' }, { id: 'on', label: 'Ignition on' }, { id: 'running', label: 'Running' }]}
        />
      </div>
      <Button variant="primary" block onClick={() => onStart(scenario, ignition)}>Start demo</Button>
    </Card>
  );
};

export const ConnectionDetails: React.FC<{ snapshot: ObdSnapshot; onDisconnect: () => void; onSwitchAdapter?: () => void }> = ({ snapshot: s, onDisconnect, onSwitchAdapter }) => {
  const [picking, setPicking] = useState(false);
  const rows: [string, string][] = [
    ['Adapter', s.adapterName || '—'],
    ['Link', LINK_LABEL[s.link] ?? s.link],
    ['Vehicle', { unknown: 'Looking…', asleep: 'Off', ignition_on: 'Ignition on', running: 'Engine running' }[s.vehicleState]],
    ['Protocol', s.vehicle.protocol || '—'],
    ['Battery', s.telemetry.batteryVoltage ? `${s.telemetry.batteryVoltage.toFixed(1)} V` : '—'],
    ['Data rate', s.stats.requestsPerSecond ? `${s.stats.requestsPerSecond} requests/s` : '—'],
  ];
  const switchAdapter = async () => {
    if (picking) return;
    setPicking(true);
    try {
      const picked = await obd.connectBle();
      if (picked) onSwitchAdapter?.();
    } finally {
      setPicking(false);
    }
  };
  return (
    <div className="space-y-4">
      <ListGroup>
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
            <span className="text-slate-400">{k}</span>
            <span className="min-w-0 truncate font-medium text-slate-100">{v}</span>
          </div>
        ))}
      </ListGroup>
      {s.link === 'reconnecting' && <Card tone="warn" className="text-sm text-amber-100">{s.linkMessage}</Card>}
      {s.demo && <DemoControls snapshot={s} />}
      <div className="space-y-2">
        {bluetoothSupported() && (
          <Button variant="secondary" block loading={picking} icon={<Bluetooth className="h-5 w-5" />} onClick={() => void switchAdapter()}>
            Add / switch Bluetooth adapter
          </Button>
        )}
        <Button variant="danger" block icon={<Power className="h-5 w-5" />} onClick={onDisconnect}>Disconnect</Button>
      </div>
    </div>
  );
};

export const DemoControls: React.FC<{ snapshot: ObdSnapshot }> = ({ snapshot }) => {
  const d = snapshot.demo;
  if (!d) return null;
  return (
    <div>
      <SectionTitle>Demo car controls</SectionTitle>
      <Card className="space-y-3">
        <Segmented<Ignition>
          value={d.ignition}
          onChange={v => obd.demoIgnition(v)}
          options={[{ id: 'off', label: 'Off' }, { id: 'on', label: 'Ignition on' }, { id: 'running', label: 'Running' }]}
        />
        <div>
          <div className="mb-1 flex justify-between text-xs text-slate-400"><span>Throttle</span><span>{d.throttle}%</span></div>
          <input type="range" min={0} max={100} value={d.throttle} onChange={e => obd.demoThrottle(Number(e.target.value))} className="w-full accent-cyan-400" aria-label="Throttle" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => obd.demoFault('vacuum_leak')}>Add lean code</Button>
          <Button size="sm" onClick={() => obd.demoFault('misfire_cyl2')}>Add misfire</Button>
          <Chip tone="info">Turn the car off and on to watch detection</Chip>
        </div>
      </Card>
    </div>
  );
};
