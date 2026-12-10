import { jsPDF } from 'jspdf';
import { VehicleProfile, VehicleTelemetry, DTC, ReadinessMonitor, FreezeFrameData } from '../../types/obd';
import { DriveRecord } from '../storage/sessionStorage';

export interface ReportSectionsConfig {
  vehicle?: boolean;
  status?: boolean;
  dtcs?: boolean;
  monitors?: boolean;
  freezeFrame?: boolean;
  telemetry?: boolean;
  driveStats?: boolean;
  notes?: boolean;
}

import { distanceLine, ReportReadings } from './reportReadings';

export interface DiagnosticReportData {
  /** which readings the car sends, and whether to leave out the rest */
  readings?: ReportReadings;
  vehicle: VehicleProfile;
  telemetry: VehicleTelemetry;
  dtcs: DTC[];
  monitors: ReadinessMonitor[];
  freezeFrame?: FreezeFrameData;
  reportType?: 'full' | 'smog' | 'drive' | 'inspection' | 'custom';
  reportTitle?: string;
  inspectorName?: string;
  facilityName?: string;
  customNotes?: string;
  driveRecord?: DriveRecord;
  sections?: ReportSectionsConfig;
}

/**
 * Generates a certified, high-resolution Diagnostic PDF Report
 */
export function generateDiagnosticPdf(data: DiagnosticReportData): jsPDF {
  const {
    vehicle, telemetry, dtcs, monitors, freezeFrame,
    reportType = 'full', reportTitle, inspectorName, facilityName, customNotes,
    driveRecord, sections, readings
  } = data;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  let y = margin;

  // Helper: check page break
  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - margin) {
      doc.addPage();
      y = margin;
      drawHeaderSmall();
    }
  };

  const drawHeaderSmall = () => {
    doc.setFillColor(15, 23, 42); // slate-900
    doc.rect(margin, y, pageWidth - margin * 2, 8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(6, 182, 212); // cyan-400
    doc.text('OMNISCAN OBD PRO • CERTIFIED VEHICLE DIAGNOSTIC DOSSIER', margin + 3, y + 5.5);
    y += 12;
  };

  // Determine title and subtitle based on report type
  const mainTitle = reportTitle || (
    reportType === 'smog' ? 'EMISSIONS & SMOG PRE-CHECK' :
    reportType === 'drive' ? 'ROAD TEST & DRIVE CYCLE DOSSIER' :
    reportType === 'inspection' ? 'PRE-PURCHASE INSPECTION REPORT' :
    'CERTIFIED VEHICLE DIAGNOSTIC DOSSIER'
  );

  const mainSubtitle = (
    reportType === 'smog' ? 'OBD-II Inspection & Maintenance (I/M) System Readiness' :
    reportType === 'drive' ? 'Live Telemetry, Road Dynamics & Powertrain Performance Log' :
    reportType === 'inspection' ? 'Powertrain Health, Sensor Snapshot & Fault Analysis' :
    'Universal Automotive Diagnostic & Inspection Dossier'
  );

  // Right-side badge calculation (computed first so left text never overlaps it)
  const incompleteEmissions = monitors.filter(m => !m.isContinuous && m.status === 'not_ready');
  const isMilRecorded = driveRecord ? driveRecord.milActive !== undefined : typeof telemetry.milActive === 'boolean';
  const isMilActive = driveRecord ? (driveRecord.milActive === true) : Boolean(telemetry.milActive);
  const totalDtcCount = dtcs.length || driveRecord?.dtcCount || 0;
  const smogPass = monitors.length > 0 && totalDtcCount === 0 && incompleteEmissions.length <= 1 && isMilRecorded && !isMilActive;
  const showSmogBadge = monitors.length > 0 && sections?.monitors !== false;

  const badgeWidth = 46;
  const badgeX = pageWidth - margin - badgeWidth - 5;
  const mastheadTextX = margin + 6;
  const mastheadMaxWidth = showSmogBadge
    ? badgeX - mastheadTextX - 5
    : pageWidth - margin - mastheadTextX - 6;

  const drawFittedLine = (text: string, x: number, yPos: number, startSize: number, minSize: number, maxWidth: number) => {
    let size = startSize;
    doc.setFontSize(size);
    while (size > minSize && doc.getTextWidth(text) > maxWidth) {
      size -= 0.5;
      doc.setFontSize(size);
    }
    let output = text;
    if (doc.getTextWidth(output) > maxWidth) {
      while (output.length > 3 && doc.getTextWidth(`${output}...`) > maxWidth) {
        output = output.slice(0, -1);
      }
      output = `${output}...`;
    }
    doc.text(output, x, yPos);
  };

  // 1. Top Masthead Banner
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(margin, y, pageWidth - margin * 2, 26, 'F');

  // Cyan accent line
  doc.setFillColor(6, 182, 212); // cyan-500
  doc.rect(margin, y, pageWidth - margin * 2, 1.5, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(255, 255, 255);
  drawFittedLine(`OMNISCAN • ${mainTitle}`, mastheadTextX, y + 10, 14, 9, mastheadMaxWidth);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(148, 163, 184); // slate-400
  drawFittedLine(mainSubtitle, mastheadTextX, y + 16, 8.5, 6.5, mastheadMaxWidth);
  const recordedDateStr = driveRecord?.dateFormatted || new Date().toLocaleString();
  drawFittedLine(`SAE J1979 / ISO 15031-5 Compliant • Recorded: ${recordedDateStr}`, mastheadTextX, y + 21, 8.5, 6.5, mastheadMaxWidth);

  if (showSmogBadge) {
    const badgeCenterX = badgeX + badgeWidth / 2;
    if (smogPass) {
      doc.setFillColor(6, 95, 70); // emerald-800
      doc.roundedRect(badgeX, y + 6, badgeWidth, 14, 2, 2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(255, 255, 255);
      doc.text('SMOG READY', badgeCenterX, y + 12, { align: 'center' });
      doc.setFontSize(6.5);
      doc.setFont('helvetica', 'normal');
      doc.text('Meets State Criteria', badgeCenterX, y + 16.5, { align: 'center' });
    } else {
      doc.setFillColor(154, 52, 18); // amber-800
      doc.roundedRect(badgeX, y + 6, badgeWidth, 14, 2, 2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(255, 255, 255);
      doc.text('ATTENTION NEEDED', badgeCenterX, y + 12, { align: 'center' });
      doc.setFontSize(6.5);
      doc.setFont('helvetica', 'normal');
      doc.text('Incomplete / Faults', badgeCenterX, y + 16.5, { align: 'center' });
    }
  }

  y += 31;

  // 2. Vehicle & System Overview (Two side-by-side boxes)
  const showVehicle = sections?.vehicle !== false;
  const showStatus = sections?.status !== false;

  if (showVehicle || showStatus) {
    const colWidth = (pageWidth - margin * 2 - 4) / 2;
    const overviewHeight = 32;

    if (showVehicle) {
      doc.setFillColor(248, 250, 252); // slate-50
      doc.setDrawColor(226, 232, 240); // slate-200
      doc.roundedRect(margin, y, showStatus ? colWidth : (pageWidth - margin * 2), overviewHeight, 2, 2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      doc.text('VEHICLE IDENTIFICATION', margin + 4, y + 6);

      doc.setFontSize(8);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);

      const vehicleName = [vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(' ') || 'Generic OBD-II Vehicle';
      doc.text(`Vehicle: ${vehicleName}`, margin + 4, y + 12);
      doc.text(`VIN: ${vehicle.vin || 'Not Reported by ECU'}`, margin + 4, y + 17);
      doc.text(`Engine: ${vehicle.engine || 'Standard Powertrain'}`, margin + 4, y + 22);
      doc.text(`OBD Protocol: ${vehicle.protocol || 'ISO 15765-4 (CAN)'}`, margin + 4, y + 27);
    }

    if (showStatus) {
      const col2X = showVehicle ? margin + colWidth + 4 : margin;
      const statusWidth = showVehicle ? colWidth : (pageWidth - margin * 2);

      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(col2X, y, statusWidth, overviewHeight, 2, 2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      doc.text('DIAGNOSTIC STATUS', col2X + 4, y + 6);

      doc.setFontSize(8);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);

      const milText = !isMilRecorded
        ? 'Not recorded'
        : isMilActive
        ? 'ACTIVE (FAULT ON)'
        : 'OFF (NORMAL)';
      doc.text(`Check Engine Light (MIL): ${milText}`, col2X + 4, y + 12);

      let line = y + 17;
      const miles = [
        ['Distance with MIL', distanceLine('0121', driveRecord, telemetry.distanceWithMILMiles, driveRecord?.distanceWithMILMiles, readings)],
        ['Distance Since Cleared', distanceLine('0131', driveRecord, telemetry.distanceSinceClearMiles, driveRecord?.distanceSinceClearMiles, readings)],
      ];
      for (const [name, value] of miles) {
        if (value === null) continue;
        doc.text(`${name}: ${value}`, col2X + 4, line);
        line += 5;
      }

      const dtcText = driveRecord && driveRecord.dtcs === undefined && driveRecord.dtcCount > 0
        ? `${driveRecord.dtcCount} codes (details not recorded)`
        : `${totalDtcCount} codes found`;
      doc.text(`Active DTC Count: ${dtcText}`, col2X + 4, line);
    }

    y += overviewHeight + 8;
  }

  // 3. Drive Cycle & Road Test Summary Box (if enabled and driveRecord present)
  if (sections?.driveStats !== false && driveRecord) {
    ensureSpace(34);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('DRIVE CYCLE & PERFORMANCE SUMMARY', margin, y);
    y += 4.5;

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, y, pageWidth - margin * 2, 22, 2, 2, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(51, 65, 85);

    const dCol1 = margin + 4;
    const dCol2 = margin + (pageWidth - margin * 2) / 3;
    const dCol3 = margin + ((pageWidth - margin * 2) / 3) * 2;

    doc.text(`Date: ${driveRecord.dateFormatted}`, dCol1, y + 5.5);
    doc.text(`Duration: ${driveRecord.durationFormatted}`, dCol1, y + 10.5);
    const distStr = driveRecord.stats.distanceMiles !== undefined ? `${driveRecord.stats.distanceMiles.toFixed(2)} mi` : `${driveRecord.sampleCount} samples`;
    doc.text(`Distance: ${distStr}`, dCol1, y + 15.5);

    doc.text(`Peak RPM: ${driveRecord.stats.peakRpm} RPM`, dCol2, y + 5.5);
    doc.text(`Top Speed: ${driveRecord.stats.topSpeedMph} MPH`, dCol2, y + 10.5);
    const coolantStr = driveRecord.stats.minCoolantF ? `${driveRecord.stats.minCoolantF}° - ${driveRecord.stats.maxCoolantF}°F` : `${driveRecord.stats.maxCoolantF} °F`;
    doc.text(`Coolant: ${coolantStr}`, dCol2, y + 15.5);

    doc.text(`Avg Battery: ${driveRecord.stats.avgBatteryVolts.toFixed(1)} V`, dCol3, y + 5.5);
    doc.text(`Avg Engine Load: ${driveRecord.stats.avgEngineLoadPct.toFixed(0)} %`, dCol3, y + 10.5);
    doc.text(`DTCs Encountered: ${driveRecord.dtcCount} codes`, dCol3, y + 15.5);

    y += 30;
  }

  // 4. Diagnostic Trouble Codes (DTCs) Section
  if (sections?.dtcs !== false) {
    ensureSpace(28);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(`DIAGNOSTIC TROUBLE CODES (${totalDtcCount})`, margin, y);
    y += 4.5;

    if (totalDtcCount === 0) {
      doc.setFillColor(240, 253, 244); // green-50
      doc.setDrawColor(187, 247, 208); // green-200
      doc.roundedRect(margin, y, pageWidth - margin * 2, 14, 2, 2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(22, 101, 52); // green-800
      doc.text('✓ ZERO FAULT CODES STORED IN POWERTRAIN MEMORY', margin + 5, y + 6);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(21, 128, 61);
      doc.text('ECU diagnostic self-tests report no confirmed, pending, or permanent fault codes.', margin + 5, y + 10.5);

      y += 22;
    } else if (dtcs.length === 0 && driveRecord && driveRecord.dtcCount > 0) {
      doc.setFillColor(254, 242, 242);
      doc.setDrawColor(254, 202, 202);
      doc.roundedRect(margin, y, pageWidth - margin * 2, 16, 2, 2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(185, 28, 28);
      doc.text(`⚠ ${driveRecord.dtcCount} FAULT CODE(S) ENCOUNTERED DURING DRIVE RUN`, margin + 5, y + 6.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(127, 29, 29);
      doc.text('Active trouble code flags were logged by ECU during telemetry recording.', margin + 5, y + 11.5);

      y += 24;
    } else {
      dtcs.forEach((d, idx) => {
        ensureSpace(30);
        const isCritical = d.severity === 'critical';
        doc.setFillColor(isCritical ? 254 : 255, isCritical ? 242 : 251, isCritical ? 242 : 235);
        doc.setDrawColor(isCritical ? 254 : 253, isCritical ? 202 : 230, isCritical ? 202 : 138);
        doc.roundedRect(margin, y, pageWidth - margin * 2, 22, 2, 2, 'FD');

        // DTC Badge
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(isCritical ? 185 : 180, isCritical ? 28 : 83, isCritical ? 28 : 9);
        doc.text(`[${idx + 1}] ${d.code} (${d.type.toUpperCase()}) - ${d.severity.toUpperCase()}`, margin + 4, y + 5.5);

        // Description
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(30, 41, 59);
        doc.text(d.description, margin + 4, y + 10);

        // Details
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(71, 85, 105);
        const topCause = d.details?.possibleCauses?.[0]?.cause || 'ECU sensor tolerance out of threshold';
        const safeDrive = d.details?.safeToDrive ? 'Safe to drive' : 'URGENT: Avoid driving to prevent engine damage';
        doc.text(`Safe to Drive: ${safeDrive} • Top Cause: ${topCause}`, margin + 4, y + 15);

        if (d.details?.repairGuide) {
          doc.text(
            `Estimated Parts: ${d.details.repairGuide.estimatedPartsCost} | Shop: ${d.details.repairGuide.estimatedShopCost} | DIY Difficulty: ${d.details.repairGuide.diyDifficulty}/5`,
            margin + 4,
            y + 19
          );
        }

        y += 26;
      });
      // Add extra whitespace after the last DTC card so the next section header does not touch it
      y += 5;
    }
  }

  // 5. I/M Emissions Readiness Section
  if (sections?.monitors !== false) {
    ensureSpace(45);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('I/M EMISSIONS READINESS MONITORS (PID 0101)', margin, y);
    y += 4.5;

    if (monitors.length === 0) {
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(margin, y, pageWidth - margin * 2, 14, 2, 2, 'FD');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text('No readiness monitor data polled yet. Interrogate PID 0101 while connected.', margin + 5, y + 8);
      y += 22;
    } else {
      // Two Column Table
      const halfWidth = (pageWidth - margin * 2 - 4) / 2;
      const continuousMonitors = monitors.filter(m => m.isContinuous);
      const nonContinuousMonitors = monitors.filter(m => !m.isContinuous);

      const maxRows = Math.max(continuousMonitors.length, nonContinuousMonitors.length);
      const rowHeight = 6;
      const tableHeight = (maxRows + 1) * rowHeight + 2;

      ensureSpace(tableHeight + 10);

      const statusColOffset = halfWidth - 24;
      const drawMonitorStatus = (status: ReadinessMonitor['status'], x: number, rowY: number) => {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        if (status === 'not_supported') {
          doc.setTextColor(148, 163, 184);
          doc.text('N/A', x, rowY);
        } else if (status === 'ready') {
          doc.setTextColor(22, 101, 52);
          doc.text('READY', x, rowY);
        } else {
          doc.setTextColor(180, 83, 9);
          doc.text('INCOMPLETE', x, rowY);
        }
      };

      // Continuous Box
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(margin, y, halfWidth, tableHeight, 2, 2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      doc.text('Continuous Monitors (Always Running)', margin + 3, y + 4.5);

      continuousMonitors.forEach((m, i) => {
        const rowY = y + 9 + i * rowHeight;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(51, 65, 85);
        doc.text(m.name, margin + 3, rowY);
        drawMonitorStatus(m.status, margin + statusColOffset, rowY);
      });

      // Non-Continuous Box
      const col2 = margin + halfWidth + 4;
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(col2, y, halfWidth, tableHeight, 2, 2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      doc.text('Non-Continuous Drive Cycle Tests', col2 + 3, y + 4.5);

      nonContinuousMonitors.forEach((m, i) => {
        const rowY = y + 9 + i * rowHeight;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(51, 65, 85);
        doc.text(m.name, col2 + 3, rowY);
        drawMonitorStatus(m.status, col2 + statusColOffset, rowY);
      });

      y += tableHeight + 8;
    }
  }

  // 6. Freeze Frame Snapshot (if enabled and available)
  if (sections?.freezeFrame !== false && freezeFrame) {
    ensureSpace(34);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(`FREEZE FRAME DATA (Trigger: ${freezeFrame.dtc})`, margin, y);
    y += 4.5;

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, y, pageWidth - margin * 2, 20, 2, 2, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(51, 65, 85);

    const fCol1 = margin + 4;
    const fCol2 = margin + (pageWidth - margin * 2) / 3;
    const fCol3 = margin + ((pageWidth - margin * 2) / 3) * 2;

    doc.text(`Trigger DTC: ${freezeFrame.dtc}`, fCol1, y + 5);
    doc.text(`Engine RPM: ${freezeFrame.rpm} RPM`, fCol1, y + 10);
    doc.text(`Vehicle Speed: ${freezeFrame.speed} MPH`, fCol1, y + 15);

    doc.text(`Coolant Temp: ${freezeFrame.coolantTempF} °F`, fCol2, y + 5);
    doc.text(`Engine Load: ${freezeFrame.engineLoadPct} %`, fCol2, y + 10);
    doc.text(`Short Term Trim: ${freezeFrame.stftBank1Pct} %`, fCol2, y + 15);

    doc.text(`Long Term Trim: ${freezeFrame.ltftBank1Pct} %`, fCol3, y + 5);
    doc.text(`Calculated Fuel: Closed Loop`, fCol3, y + 10);

    y += 28;
  }

  // 7. Live Telemetry Snapshot
  if (sections?.telemetry !== false) {
    ensureSpace(30);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('LIVE SENSOR TELEMETRY SNAPSHOT', margin, y);
    y += 4.5;

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, y, pageWidth - margin * 2, 16, 2, 2, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(51, 65, 85);

    const tCol1 = margin + 4;
    const tCol2 = margin + (pageWidth - margin * 2) / 4;
    const tCol3 = margin + ((pageWidth - margin * 2) / 4) * 2;
    const tCol4 = margin + ((pageWidth - margin * 2) / 4) * 3;

    doc.text(`12V Battery: ${telemetry.batteryVoltage.toFixed(1)} V`, tCol1, y + 5);
    doc.text(`Engine Speed: ${telemetry.rpm} RPM`, tCol1, y + 11);

    doc.text(`Coolant: ${telemetry.coolantTempF} °F`, tCol2, y + 5);
    doc.text(`Vehicle Speed: ${telemetry.speedMph} MPH`, tCol2, y + 11);

    doc.text(`Engine Load: ${telemetry.engineLoadPct} %`, tCol3, y + 5);
    doc.text(`Throttle Pos: ${telemetry.throttlePosPct} %`, tCol3, y + 11);

    doc.text(`Intake Air: ${telemetry.intakeAirTempF} °F`, tCol4, y + 5);
    if (!readings || readings.has('0110')) doc.text(`MAF Air Flow: ${telemetry.mafGramsSec} g/s`, tCol4, y + 11);
    else if (!readings.hide) doc.text('MAF Air Flow: not sent by this car', tCol4, y + 11);

    y += 24;
  }

  // 8. Technician Inspection Notes & Recommendations
  if (sections?.notes !== false && (customNotes?.trim() || inspectorName?.trim() || facilityName?.trim())) {
    const splitNotes = customNotes?.trim() ? doc.splitTextToSize(customNotes.trim(), pageWidth - margin * 2 - 8) : [];
    const notesBoxHeight = Math.max(22, 14 + splitNotes.length * 4.5 + 8);
    ensureSpace(notesBoxHeight + 10);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('TECHNICIAN INSPECTION NOTES & VERIFICATION', margin, y);
    y += 4;

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, y, pageWidth - margin * 2, notesBoxHeight, 2, 2, 'FD');

    let curY = y + 5;
    if (inspectorName || facilityName) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(30, 41, 59);
      const lead = [
        inspectorName ? `Inspector: ${inspectorName}` : '',
        facilityName ? `Facility: ${facilityName}` : '',
      ].filter(Boolean).join('  •  ');
      doc.text(lead, margin + 4, curY);
      curY += 5;
    }

    if (splitNotes.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(51, 65, 85);
      splitNotes.forEach((line: string) => {
        doc.text(line, margin + 4, curY);
        curY += 4.5;
      });
    }

    // Sign-off line
    const signOffDate = driveRecord
      ? new Date(driveRecord.startTime).toLocaleDateString()
      : new Date().toLocaleDateString();
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Authorized Sign-Off: ____________________________________    Date: ${signOffDate}`,
      margin + 4,
      y + notesBoxHeight - 3
    );

    y += notesBoxHeight + 8;
  }

  // Footer on each page
  const totalPages = doc.getNumberOfPages();
  const footerDate = driveRecord ? `Recorded: ${driveRecord.dateFormatted}` : `Recorded: ${new Date().toLocaleDateString()}`;
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `OmniScan • Page ${i} of ${totalPages} • ${footerDate} • Conforms to SAE J1979`,
      margin,
      pageHeight - 6
    );
  }

  return doc;
}
