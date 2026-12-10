# OmniScan

An OBD-II scan tool for Android (and desktop Chrome). It talks to ELM327-compatible adapters, reads trouble codes, streams live engine data and checks emissions readiness. Built with React, Vite, Tailwind and Capacitor.

## What it does

Five tabs, each job in one place:

| Tab | What you get |
| :-- | :-- |
| **Car** | Is it all right: the check engine light, what the live readings say, a health report (PDF or text). Settings behind the gear. |
| **Codes** | Stored (Mode 03), pending (07) and permanent (0A) codes, each with a repair guide and its freeze frame (Mode 02); emissions readiness and on-board test results (Mode 06); symptom guide; clear codes (Mode 04). |
| **Drive** | The raised middle button: a few big numbers you choose (tap the big one to change it), outlined in amber or red when something looks wrong. The main one can be a half-circle dial with amber and red zones for that sensor. Below them, as chosen in Settings: the Mark button, a graph, a warnings list or more numbers. |
| **Data** | Every sensor the car supports, searchable and grouped; tap one for its graph or to put it on Drive. A scrolling graph of up to six. |
| **History** | Drives, recorded automatically, each naming its car and flagged with its main problems; analysis, charts and raw data; one Share button for report, PDF, CSV and JSON; delete at the foot of a drive's summary. Each drive holds its own marks. Up to 500 drives are kept on the phone, then the oldest go. |

Light by default, with a dark look in Settings (or follow the phone), a choice of accent color, larger text, which tab opens first, and the beep and buzz when marking.

Sensors and values your car does not send are left out of the screens, saved drives and reports (CSV and JSON exports keep every column); a switch in Settings shows them again, marked as not sent. When nothing is coming from the car (off, or not connected) the screens say so and step back, and the Drive button turns gray.

While connected, one notification shows the car's state, any problem, the main readings, the recording time and marks (with a Mark button if switched on).

OmniScan notices the car by itself: connect with the car off and it starts reading the moment the ignition comes on; it follows engine start and stop, and reconnects if Bluetooth drops. New codes appear without tapping Scan.

## Marking events

For things the scanner cannot see ("the heater went cold"). A mark saves the time and the sensor readings from a minute before to half a minute after; add what happened later on the drive's page under **History**, where a drive with a mark still waiting says so. Each mark belongs to one drive: it is a numbered flag on that drive's charts and PDF, is in its CSV and JSON exports and in backups, and is deleted with the drive. A mark with no saved drive is listed under the drives.

| Way to mark | Voice note | Notes |
| :-- | :-- | :-- |
| Drive tab: one big button | Hold to talk | OmniScan on screen; can be swapped for something else in Settings |
| Volume-down | Hold to talk | OmniScan on screen; off by default |
| Notification button | No | Works over other apps; off by default |
| Car or headset play/pause | No | Takes the button from music; Android keeps a held press for its assistant; off by default |

The other three are switched on in Settings, and are only taken over while the ignition is on (volume-down also while the Drive tab is open). A buzz and beep confirm each mark.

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
src/state/eventMarker.ts, events.ts         press to mark, hold for voice
src/services/events/                        event storage, voice notes (IndexedDB), triggers
android/.../EventTriggersPlugin.java        volume key, notification button, media button, buzz/beep
src/screens, src/ui, src/shell              the interface
```

Tests live in `src/services/obd/__tests__`. They include the cases that used to break the app: CAN trouble codes with a count byte, older buses without one, `BUS INIT: OK`, replies that arrive after a timeout, back-to-back mode switching, the car being switched off and on, and Bluetooth dropping.

## Release

`./gradlew :app:assembleRelease` (in `android/`) builds the release APK. The version is `versionName` in `android/app/build.gradle`. Signing settings are read from a git-ignored `keystore.properties` in the repository root (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`); without one the release build is signed with the debug key, which is fine for installing on your own phone but not for distribution.

## Not verified on real hardware

The OBD logic is tested against a simulated adapter, not a physical one. Behavior on a specific car or adapter (timing quirks, clone firmware) can still differ.

Event marking was tested on an Android emulator with the demo vehicle. Not yet tried: a real car or headset button over Bluetooth (especially while music is playing), how audible the beep is in a car, and how a voice note sounds with road noise.
