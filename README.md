# OmniScan

An OBD-II scan tool for Android (and desktop Chrome). It talks to ELM327-compatible adapters, reads trouble codes, streams live engine data and checks emissions readiness. Built with React, Vite, Tailwind and Capacitor.

## What it does

| Screen | What you get |
| :-- | :-- |
| **Home** | Is the car off, ignition on or running; check engine light, emissions readiness, battery voltage, a live snapshot and the top trouble codes. |
| **Codes** | Stored (Mode 03), pending (07) and permanent (0A) codes, freeze frame (Mode 02), clear codes (Mode 04), and a repair guide for each code: safe to drive, likely causes, step-by-step checks, DIY vs shop cost. Symptom guide for problems without a code. |
| **Live** | RPM and speed gauges, pinned sensor tiles, a searchable list of every sensor the car supports (about 55 PIDs) and a scrolling graph. Drives are recorded automatically and can be exported as CSV. |
| **Monitors** | I/M readiness with a smog-test verdict, and the ECU's on-board test results (Mode 06). |
| **More** | PDF/text health report, drive history, adapter terminal, settings. |

OmniScan notices the car by itself: connect with the car off and it starts reading the moment the ignition comes on; it follows engine start and stop, and reconnects if Bluetooth drops. New codes appear without tapping Scan.

## Adapters

- **Works:** Bluetooth LE (4.0+) ELM327 adapters, for example FIXD, Veepeak OBDCheck BLE, Vgate iCar Pro BLE, vLinker, OBDLink CX, Carista, LELink.
- **Desktop Chrome / Edge:** the same BLE adapters through Web Bluetooth, and USB or paired serial adapters through Web Serial.
- **Does not work on Android:** adapters that are Classic Bluetooth only (the cheapest ELM327 clones that pair in Android's Bluetooth settings). Android apps need a different Bluetooth API for those and it is not included.

No car at hand? **Try the demo vehicle** on the connect screen. It is a simulated ELM327 adapter with four vehicles (faults included); you can switch its ignition off/on/running to watch detection work.

## Develop

```bash
npm install
npm run dev        # http://localhost:5173 (Chrome, Edge or Brave)
npm test           # parsing and session tests against the simulated adapter
npm run build
```

Android:

```bash
npm run build
npx cap sync android
cd android
./gradlew :app:assembleDebug   # needs JDK 21 and the Android SDK
```

## How it is put together

```
src/services/obd/
  transport.ts          byte pipe interface (BLE, serial, demo adapter)
  transports/ble.ts     Capacitor BLE / Web Bluetooth, picks the right TX/RX characteristics
  transports/serial.ts  Web Serial
  elm.ts                ELM327 command queue: priorities, one reply per command, timeout recovery
  parse.ts              replies -> codes, VIN, readiness, freeze frame, Mode 06 (CAN, KWP, ISO 9141, J1850)
  pidDefinitions.ts     Mode 01 PIDs: formula, byte length, polling tier
  session.ts            ignition/engine state machine, protocol learning, polling scheduler,
                        auto-reconnect, on-demand diagnostics
src/services/simulation/elm327Emulator.ts   fake adapter used by the tests and the demo mode
src/state/obdController.ts                  app state (batched telemetry, drive recording)
src/screens, src/ui, src/shell              the interface
```

Tests live in `src/services/obd/__tests__`. They include the cases that used to break the app: CAN trouble codes with a count byte, older buses without one, `BUS INIT: OK`, replies that arrive after a timeout, back-to-back mode switching, the car being switched off and on, and Bluetooth dropping.

## Release

`./gradlew :app:assembleRelease` (in `android/`) builds the release APK. The version is `versionName` in `android/app/build.gradle`. Signing settings are read from a git-ignored `keystore.properties` in the repository root (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`); without one the release build is signed with the debug key, which is fine for installing on your own phone but not for distribution.

## Not verified on real hardware

The OBD logic is tested against a simulated adapter, not a physical one. Behaviour on a specific car or adapter (timing quirks, clone firmware) can still differ.
