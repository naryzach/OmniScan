import { jsPDF } from 'jspdf';
import { DriveRecord, TelemetrySample } from '../storage/sessionStorage';
import type { EventMarkerLine } from '../events/eventExport';
import {
  analyzeDriveTelemetry,
  ChartAnnotation,
  DriveTelemetryAnalysis,
  SeverityLevel,
  SEV_RANK,
} from './driveAnalytics';

export { analyzeDriveTelemetry };
export type { DriveTelemetryAnalysis, SeverityLevel };

interface RGB {
  r: number;
  g: number;
  b: number;
}

interface ChartSeries {
  key: keyof TelemetrySample;
  label: string;
  unit: string;
  color: RGB;
  axis: 'left' | 'right';
  decimals: number;
  fixedMin?: number;
  fixedMax?: number;
  isAnomalous?: (v: number, sample: TelemetrySample) => SeverityLevel;
}

interface ThresholdLine {
  axis: 'left' | 'right';
  value: number;
  label: string;
  color: RGB;
}

interface SensorStatRow {
  key: keyof TelemetrySample;
  label: string;
  unit: string;
  min: number;
  avg: number;
  max: number;
  start: number;
  end: number;
  decimals: number;
  status: SeverityLevel;
}

function fmtNum(v: number, decimals: number): string {
  if (!Number.isFinite(v)) return '-';
  return decimals === 0 ? String(Math.round(v)) : v.toFixed(decimals);
}

function fmtElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function fmtDurationSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m === 0) return `${rem}s`;
  return `${m}m ${rem}s`;
}

function getNumericValues(samples: TelemetrySample[], key: keyof TelemetrySample): number[] {
  const out: number[] = [];
  for (const s of samples) {
    const v = s[key];
    if (typeof v === 'number' && Number.isFinite(v)) out.push(v);
  }
  return out;
}

function hasNonZeroData(samples: TelemetrySample[], key: keyof TelemetrySample): boolean {
  for (const s of samples) {
    const v = s[key];
    if (typeof v === 'number' && Number.isFinite(v) && v !== 0) return true;
  }
  return false;
}

function computeBounds(values: number[], fixedMin?: number, fixedMax?: number): { min: number; max: number } {
  let lo = fixedMin !== undefined ? fixedMin : Infinity;
  let hi = fixedMax !== undefined ? fixedMax : -Infinity;
  for (const v of values) {
    if (fixedMin === undefined && v < lo) lo = v;
    if (fixedMax === undefined && v > hi) hi = v;
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { min: 0, max: 100 };
  if (lo === hi) {
    const pad = Math.abs(lo) > 10 ? Math.abs(lo) * 0.15 : 5;
    lo = fixedMin !== undefined ? fixedMin : lo - pad;
    hi = fixedMax !== undefined ? fixedMax : hi + pad;
  } else {
    const span = hi - lo;
    if (fixedMin === undefined) lo = lo - span * 0.1;
    if (fixedMax === undefined) hi = hi + span * 0.12;
  }
  const span = hi - lo;
  const step = span > 1000 ? 500 : span > 200 ? 50 : span > 50 ? 10 : span > 10 ? 5 : 1;
  if (fixedMin === undefined) lo = Math.floor(lo / step) * step;
  if (fixedMax === undefined) hi = Math.ceil(hi / step) * step;
  if (hi <= lo) hi = lo + step;
  return { min: lo, max: hi };
}

/**
 * Generates a data-focused Drive Telemetry PDF featuring vehicle-tuned baselines,
 * annotated vector time-series graphs, DTC root-cause telemetry correlations,
 * sensor statistics, explained chronological checkpoints, and a Drive Impression summary.
 */
export function generateDriveDataPdf(record: DriveRecord, markers: EventMarkerLine[] = []): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  let y = margin;

  const samples = record.samples || [];
  const analysis = analyzeDriveTelemetry(record);
  const { baseline, metrics } = analysis;
  const vehicleTitle = [record.vehicle.year, record.vehicle.make, record.vehicle.model].filter(Boolean).join(' ') || 'OBD-II Vehicle';
  const sampleRateHz = samples.length > 1 ? samples.length / metrics.durationSec : 0;

  const drawFittedLine = (text: string, x: number, yPos: number, startSize: number, minSize: number, maxWidth: number) => {
    let size = startSize;
    doc.setFontSize(size);
    while (size > minSize && doc.getTextWidth(text) > maxWidth) {
      size -= 0.5;
      doc.setFontSize(size);
    }
    let out = text;
    if (doc.getTextWidth(out) > maxWidth) {
      while (out.length > 3 && doc.getTextWidth(`${out}...`) > maxWidth) {
        out = out.slice(0, -1);
      }
      out = `${out}...`;
    }
    doc.text(out, x, yPos);
  };

  const drawContinuationHeader = () => {
    doc.setFillColor(15, 23, 42);
    doc.rect(margin, y, contentWidth, 8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(6, 182, 212);
    drawFittedLine(
      `OMNISCAN DRIVE TELEMETRY DATA  •  ${vehicleTitle}  •  Recorded: ${record.dateFormatted}`,
      margin + 3,
      y + 5.3,
      7.5,
      6.5,
      contentWidth - 6
    );
    y += 12;
  };

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - 14) {
      doc.addPage();
      y = margin;
      drawContinuationHeader();
    }
  };

  const drawSectionHeading = (title: string) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(title, margin, y);
    y += 4;
  };

  const drawStatusPill = (status: SeverityLevel, rightX: number, topY: number, labels?: { ok: string; warn: string; alert: string }) => {
    const text = status === 'alert' ? (labels?.alert ?? 'ALERT') : status === 'warn' ? (labels?.warn ?? 'ELEVATED') : (labels?.ok ?? 'NORMAL');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6);
    const pillW = Math.max(15, doc.getTextWidth(text) + 5);
    const pillX = rightX - pillW;
    if (status === 'alert') {
      doc.setFillColor(254, 226, 226);
      doc.setDrawColor(248, 113, 113);
      doc.setTextColor(185, 28, 28);
    } else if (status === 'warn') {
      doc.setFillColor(254, 243, 199);
      doc.setDrawColor(251, 191, 36);
      doc.setTextColor(180, 83, 9);
    } else {
      doc.setFillColor(220, 252, 231);
      doc.setDrawColor(134, 239, 172);
      doc.setTextColor(22, 101, 52);
    }
    doc.setLineWidth(0.2);
    doc.roundedRect(pillX, topY, pillW, 4.2, 1.2, 1.2, 'FD');
    doc.text(text, pillX + pillW / 2, topY + 2.95, { align: 'center' });
  };

  // ---- 1. Masthead Banner + Vehicle-Tuned Baseline Strip -----------------------------------
  const badgeW = 42;
  const badgeX = pageWidth - margin - badgeW - 4;
  const leftTextMaxW = badgeX - (margin + 5) - 4;

  doc.setFillColor(15, 23, 42);
  doc.rect(margin, y, contentWidth, 24, 'F');
  doc.setFillColor(6, 182, 212);
  doc.rect(margin, y, contentWidth, 1.5, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(255, 255, 255);
  drawFittedLine('OMNISCAN • DRIVE TELEMETRY & DATA LOG', margin + 5, y + 9, 13, 8.5, leftTextMaxW);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(203, 213, 225);
  const vehLine = `${vehicleTitle}${record.vehicle.vin ? `  •  VIN: ${record.vehicle.vin}` : ''}${record.vehicle.protocol ? `  •  ${record.vehicle.protocol}` : ''}`;
  drawFittedLine(vehLine, margin + 5, y + 14.5, 8, 6.2, leftTextMaxW);

  doc.setTextColor(148, 163, 184);
  const ratePart = sampleRateHz > 0 ? ` (${sampleRateHz.toFixed(1)} Hz)` : '';
  const metaLine = `Recorded: ${record.dateFormatted}  •  Duration: ${record.durationFormatted}  •  ${record.sampleCount} pts${ratePart}`;
  drawFittedLine(metaLine, margin + 5, y + 19.8, 7.6, 6.2, leftTextMaxW);

  const badgeCenterX = badgeX + badgeW / 2;
  if (analysis.overall === 'healthy') doc.setFillColor(6, 95, 70);
  else if (analysis.overall === 'attention') doc.setFillColor(146, 64, 14);
  else doc.setFillColor(153, 27, 27);
  doc.roundedRect(badgeX, y + 5.5, badgeW, 13, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(255, 255, 255);
  const badgeTop = analysis.overall === 'healthy' ? 'HEALTHY DRIVE' : analysis.overall === 'attention' ? 'ATTENTION' : 'ACTION NEEDED';
  doc.text(badgeTop, badgeCenterX, y + 11, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.2);
  const warnCount = analysis.findings.filter(f => f.severity === 'warn').length;
  const alertCount = analysis.findings.filter(f => f.severity === 'alert').length;
  const badgeSub = alertCount > 0
    ? `${alertCount} alert${alertCount === 1 ? '' : 's'}${warnCount > 0 ? `, ${warnCount} warn` : ''}`
    : warnCount > 0
    ? `${warnCount} item${warnCount === 1 ? '' : 's'} flagged`
    : 'All metrics normal';
  doc.text(badgeSub, badgeCenterX, y + 15.5, { align: 'center' });

  y += 24;

  // Tuned Vehicle Baseline Bar directly under masthead
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.2);
  doc.rect(margin, y, contentWidth, 6, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(15, 23, 42);
  doc.text('TUNED BASELINE:', margin + 3, y + 4);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(51, 65, 85);
  drawFittedLine(baseline.profileLabel, margin + 27, y + 4, 6.5, 5.5, contentWidth - 30);

  y += 10;

  // ---- 2. Drive Performance KPI Grid (2 rows x 4 cards) ------------------------------------
  const distVal = record.stats.distanceMiles !== undefined ? `${record.stats.distanceMiles.toFixed(2)} mi` : '-';
  const coolantSub = record.stats.minCoolantF
    ? `Range ${record.stats.minCoolantF}°-${record.stats.maxCoolantF}°F`
    : record.stats.avgCoolantF
    ? `Avg ${record.stats.avgCoolantF}°F`
    : 'Peak recorded';
  const battSub = record.stats.minBatteryVolts && record.stats.maxBatteryVolts
    ? `Range ${record.stats.minBatteryVolts.toFixed(1)}-${record.stats.maxBatteryVolts.toFixed(1)}V`
    : 'Average voltage';
  const eventsTotal = metrics.hardStops + metrics.rapidAccels;
  const eventsSub = `${metrics.hardStops} stops · ${metrics.rapidAccels} accels`;

  const kpis: { label: string; value: string; sub: string; accent: RGB; status: SeverityLevel }[] = [
    { label: 'DISTANCE', value: distVal, sub: record.durationFormatted, accent: { r: 2, g: 132, b: 199 }, status: 'ok' },
    { label: 'TOP SPEED', value: `${record.stats.topSpeedMph} mph`, sub: metrics.movingSamples > 0 ? `Avg moving ${metrics.avgMovingMph.toFixed(1)} mph` : 'Stationary', accent: { r: 217, g: 119, b: 6 }, status: 'ok' },
    { label: 'PEAK RPM', value: `${record.stats.peakRpm.toLocaleString()} rpm`, sub: metrics.avgRpm > 0 ? `Avg ${metrics.avgRpm.toLocaleString()} rpm` : 'Engine off', accent: { r: 8, g: 145, b: 178 }, status: analysis.kpiStatus.rpm },
    { label: 'DRIVE / IDLE', value: `${metrics.drivePct}% drive`, sub: `${fmtDurationSec(metrics.driveTimeSec)} / ${fmtDurationSec(metrics.idleTimeSec)}`, accent: { r: 5, g: 150, b: 105 }, status: 'ok' },
    { label: 'MAX COOLANT', value: `${record.stats.maxCoolantF} °F`, sub: coolantSub, accent: { r: 225, g: 29, b: 72 }, status: analysis.kpiStatus.coolant },
    { label: 'AVG BATTERY', value: `${record.stats.avgBatteryVolts.toFixed(1)} V`, sub: battSub, accent: { r: 234, g: 88, b: 12 }, status: analysis.kpiStatus.battery },
    { label: 'AVG ENGINE LOAD', value: `${record.stats.avgEngineLoadPct.toFixed(0)} %`, sub: record.stats.maxEngineLoadPct ? `Max ${record.stats.maxEngineLoadPct}%` : 'Calculated load', accent: { r: 124, g: 58, b: 237 }, status: analysis.kpiStatus.load },
    { label: 'DRIVING EVENTS', value: `${eventsTotal} events`, sub: eventsSub, accent: { r: 71, g: 85, b: 105 }, status: analysis.kpiStatus.events },
  ];

  const cardGap = 3;
  const cardW = (contentWidth - cardGap * 3) / 4;
  const cardH = 16;

  for (let i = 0; i < kpis.length; i++) {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const cx = margin + col * (cardW + cardGap);
    const cy = y + row * (cardH + cardGap);
    const k = kpis[i];

    if (k.status === 'alert') {
      doc.setFillColor(254, 242, 242);
      doc.setDrawColor(248, 113, 113);
    } else if (k.status === 'warn') {
      doc.setFillColor(255, 251, 235);
      doc.setDrawColor(251, 191, 36);
    } else {
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
    }
    doc.setLineWidth(k.status === 'ok' ? 0.2 : 0.35);
    doc.roundedRect(cx, cy, cardW, cardH, 1.8, 1.8, 'FD');

    const stripe = k.status === 'alert' ? { r: 220, g: 38, b: 38 } : k.status === 'warn' ? { r: 217, g: 119, b: 6 } : k.accent;
    doc.setFillColor(stripe.r, stripe.g, stripe.b);
    doc.rect(cx, cy + 1.5, 1.3, cardH - 3, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(
      k.status === 'alert' ? 185 : k.status === 'warn' ? 180 : 100,
      k.status === 'alert' ? 28 : k.status === 'warn' ? 83 : 116,
      k.status === 'alert' ? 28 : k.status === 'warn' ? 9 : 139
    );
    doc.text(k.label, cx + 3.5, cy + 4.2);

    if (k.status !== 'ok') {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.8);
      doc.text(k.status === 'alert' ? 'ALERT' : 'HIGH', cx + cardW - 2, cy + 4.2, { align: 'right' });
    }

    doc.setFont('helvetica', 'bold');
    if (k.status === 'alert') doc.setTextColor(153, 27, 27);
    else if (k.status === 'warn') doc.setTextColor(146, 64, 14);
    else doc.setTextColor(15, 23, 42);
    drawFittedLine(k.value, cx + 3.5, cy + 10.1, 10.5, 8, cardW - 5);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    drawFittedLine(k.sub, cx + 3.5, cy + 14.1, 6.4, 5.5, cardW - 5);
  }
  doc.setLineWidth(0.2);

  y += cardH * 2 + cardGap + 5.5;

  // ---- Events the driver marked ------------------------------------------------------------
  if (markers.length > 0) {
    ensureSpace(14);
    drawSectionHeading(`MARKED BY THE DRIVER (${markers.length})`);
    for (const [number, m] of markers.entries()) {
      const facts = [
        m.coolantTempF !== undefined ? `coolant ${Math.round(m.coolantTempF)} °F` : '',
        m.speedMph !== undefined ? `${Math.round(m.speedMph)} mph` : '',
      ].filter(Boolean).join(', ');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      const lines: string[] = doc.splitTextToSize(facts ? `${m.text}  (${facts})` : m.text, contentWidth - 32);
      ensureSpace(lines.length * 3.4 + 1.5);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(180, 83, 9);
      doc.text(`${number + 1}.  ${new Date(m.timestamp).toLocaleTimeString()}`, margin, y + 1);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(30, 41, 59);
      doc.text(lines, margin + 30, y + 1);
      y += lines.length * 3.4 + 1.5;
    }
    y += 3;
  }

  // ---- 3. Speed Distribution Bar -----------------------------------------------------------
  if (samples.length > 0) {
    ensureSpace(18);
    drawSectionHeading('SPEED OPERATING DISTRIBUTION');

    const totalS = samples.length;
    const zones = [
      { label: 'Idle (0 mph)', count: metrics.idleSamples, color: { r: 148, g: 163, b: 184 } },
      { label: 'City (1-35)', count: metrics.citySamples, color: { r: 56, g: 189, b: 248 } },
      { label: 'Arterial (36-55)', count: metrics.arterialSamples, color: { r: 16, g: 185, b: 129 } },
      { label: 'Highway (>55)', count: metrics.highwaySamples, color: { r: 245, g: 158, b: 11 } },
    ];

    const barH = 4.2;
    doc.setFillColor(226, 232, 240);
    doc.roundedRect(margin, y, contentWidth, barH, 1.2, 1.2, 'F');

    let bx = margin;
    for (const z of zones) {
      const w = (z.count / totalS) * contentWidth;
      if (w > 0.3) {
        doc.setFillColor(z.color.r, z.color.g, z.color.b);
        doc.rect(bx, y, w, barH, 'F');
        bx += w;
      }
    }

    y += barH + 3.3;
    const zColW = contentWidth / 4;
    zones.forEach((z, idx) => {
      const pct = Math.round((z.count / totalS) * 100);
      const zx = margin + idx * zColW;
      doc.setFillColor(z.color.r, z.color.g, z.color.b);
      doc.circle(zx + 1.5, y - 0.8, 1.2, 'F');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(51, 65, 85);
      doc.text(`${z.label}: ${pct}%`, zx + 4, y);
    });
    y += 6.5;
  }

  // ---- 4. Vector Time-Series Chart Renderer (with Callout Annotations + Thresholds) --------
  const drawTimeSeriesChart = (
    title: string,
    seriesList: ChartSeries[],
    status: SeverityLevel,
    thresholds: ThresholdLine[] = [],
    annotations: ChartAnnotation[] = [],
    chartHeight = 52
  ) => {
    if (samples.length < 2) return;
    const totalBoxH = chartHeight + 17;
    ensureSpace(totalBoxH + 4);

    if (status === 'alert') {
      doc.setFillColor(254, 248, 248);
      doc.setDrawColor(248, 113, 113);
      doc.setLineWidth(0.35);
    } else if (status === 'warn') {
      doc.setFillColor(255, 253, 245);
      doc.setDrawColor(251, 191, 36);
      doc.setLineWidth(0.35);
    } else {
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.25);
    }
    doc.roundedRect(margin, y, contentWidth, totalBoxH, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(title, margin + 3.5, y + 5.2);
    drawStatusPill(status, margin + contentWidth - 3, y + 2);

    const leftSeries = seriesList.filter(s => s.axis === 'left');
    const rightSeries = seriesList.filter(s => s.axis === 'right');

    const seriesValues = new Map<keyof TelemetrySample, number[]>();
    const seriesStats = new Map<keyof TelemetrySample, { min: number; avg: number; max: number }>();

    for (const s of seriesList) {
      const vals = getNumericValues(samples, s.key);
      seriesValues.set(s.key, vals);
      if (vals.length > 0) {
        let lo = Infinity;
        let hi = -Infinity;
        let sum = 0;
        for (const v of vals) {
          if (v < lo) lo = v;
          if (v > hi) hi = v;
          sum += v;
        }
        seriesStats.set(s.key, { min: lo, avg: sum / vals.length, max: hi });
      }
    }

    const leftAllVals = leftSeries.flatMap(s => seriesValues.get(s.key) || []);
    const leftBounds = computeBounds(
      leftAllVals,
      leftSeries.length === 1 ? leftSeries[0].fixedMin : undefined,
      leftSeries.length === 1 ? leftSeries[0].fixedMax : undefined
    );

    const rightAllVals = rightSeries.flatMap(s => seriesValues.get(s.key) || []);
    const rightBounds = rightSeries.length > 0
      ? computeBounds(
          rightAllVals,
          rightSeries.length === 1 ? rightSeries[0].fixedMin : undefined,
          rightSeries.length === 1 ? rightSeries[0].fixedMax : undefined
        )
      : null;

    // Legend line with Min / Avg / Max
    let lx = margin + 3.5;
    const ly = y + 9.5;
    for (const s of seriesList) {
      const st = seriesStats.get(s.key);
      const axisTag = rightSeries.length > 0 ? (s.axis === 'left' ? ' [L]' : ' [R]') : '';
      const statStr = st
        ? `${s.label}${axisTag}: ${fmtNum(st.min, s.decimals)}/${fmtNum(st.avg, s.decimals)}/${fmtNum(st.max, s.decimals)} ${s.unit}`
        : `${s.label}: -`;

      doc.setFillColor(s.color.r, s.color.g, s.color.b);
      doc.rect(lx, ly - 2, 2.8, 1.4, 'F');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.4);
      doc.setTextColor(51, 65, 85);
      doc.text(statStr, lx + 3.8, ly);
      lx += doc.getTextWidth(statStr) + 7;
    }

    const padLeft = 14;
    const padRight = rightSeries.length > 0 ? 14 : 4;
    const plotX = margin + padLeft;
    const plotY = y + 12.5;
    const plotW = contentWidth - padLeft - padRight;
    const plotH = chartHeight - 5;

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.rect(plotX, plotY, plotW, plotH, 'FD');

    // Grid lines & Y ticks
    const gridSteps = 4;
    for (let i = 0; i <= gridSteps; i++) {
      const frac = i / gridSteps;
      const gy = plotY + plotH - frac * plotH;
      if (i > 0 && i < gridSteps) {
        doc.setDrawColor(241, 245, 249);
        doc.setLineWidth(0.2);
        doc.line(plotX, gy, plotX + plotW, gy);
      }

      const lv = leftBounds.min + frac * (leftBounds.max - leftBounds.min);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6);
      doc.setTextColor(71, 85, 105);
      const lDec = (leftBounds.max - leftBounds.min) < 10 ? 1 : 0;
      doc.text(fmtNum(lv, lDec), plotX - 1.5, gy + 1, { align: 'right' });

      if (rightBounds) {
        const rv = rightBounds.min + frac * (rightBounds.max - rightBounds.min);
        const rDec = (rightBounds.max - rightBounds.min) < 10 ? 1 : 0;
        doc.text(fmtNum(rv, rDec), plotX + plotW + 1.5, gy + 1, { align: 'left' });
      }
    }

    // Dashed threshold lines
    for (const th of thresholds) {
      const bounds = th.axis === 'right' && rightBounds ? rightBounds : leftBounds;
      if (th.value <= bounds.min || th.value >= bounds.max) continue;
      const frac = (th.value - bounds.min) / Math.max(0.0001, bounds.max - bounds.min);
      const ty = plotY + plotH - frac * plotH;
      doc.setDrawColor(th.color.r, th.color.g, th.color.b);
      doc.setLineWidth(0.25);
      for (let dx = 0; dx < plotW; dx += 3.2) {
        doc.line(plotX + dx, ty, Math.min(plotX + plotW, plotX + dx + 1.8), ty);
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.4);
      doc.setTextColor(th.color.r, th.color.g, th.color.b);
      const labelX = th.axis === 'right' ? plotX + plotW - 1.5 : plotX + 1.5;
      doc.text(th.label, labelX, ty - 0.8, { align: th.axis === 'right' ? 'right' : 'left' });
    }

    // X-axis elapsed time ticks
    const t0 = samples[0].timestamp;
    const tEnd = samples[samples.length - 1].timestamp;
    const totalSpanMs = Math.max(1000, tEnd - t0);
    const xTicks = 4;
    for (let i = 0; i <= xTicks; i++) {
      const frac = i / xTicks;
      const gx = plotX + frac * plotW;
      if (i > 0 && i < xTicks) {
        doc.setDrawColor(241, 245, 249);
        doc.setLineWidth(0.2);
        doc.line(gx, plotY, gx, plotY + plotH);
      }
      const label = fmtElapsed(frac * totalSpanMs);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6);
      doc.setTextColor(100, 116, 139);
      const align = i === 0 ? 'left' : i === xTicks ? 'right' : 'center';
      doc.text(label, gx, plotY + plotH + 3.4, { align });
    }

    // Downsample polyline indices
    const maxPts = 280;
    const step = samples.length > maxPts ? (samples.length - 1) / (maxPts - 1) : 1;
    const indices: number[] = [];
    if (step === 1) {
      for (let i = 0; i < samples.length; i++) indices.push(i);
    } else {
      for (let i = 0; i < maxPts; i++) indices.push(Math.min(samples.length - 1, Math.round(i * step)));
    }

    // Draw series polylines
    for (const s of seriesList) {
      const bounds = s.axis === 'right' && rightBounds ? rightBounds : leftBounds;
      const span = Math.max(0.0001, bounds.max - bounds.min);

      doc.setDrawColor(s.color.r, s.color.g, s.color.b);
      doc.setLineWidth(0.45);

      let prevX: number | null = null;
      let prevY: number | null = null;
      let worstPoint: { x: number; y: number; sev: SeverityLevel; score: number } | null = null;

      for (const idx of indices) {
        const sample = samples[idx];
        const raw = sample[s.key];
        if (typeof raw !== 'number' || !Number.isFinite(raw)) {
          prevX = null;
          prevY = null;
          continue;
        }
        const xFrac = samples.length > 1 ? idx / (samples.length - 1) : 0;
        const yFrac = Math.max(0, Math.min(1, (raw - bounds.min) / span));
        const px = plotX + xFrac * plotW;
        const py = plotY + plotH - yFrac * plotH;

        if (prevX !== null && prevY !== null) {
          doc.line(prevX, prevY, px, py);
        }
        prevX = px;
        prevY = py;

        if (s.isAnomalous) {
          const ptSev = s.isAnomalous(raw, sample);
          if (ptSev !== 'ok') {
            const score = SEV_RANK[ptSev] * 10000 + Math.abs(raw);
            if (!worstPoint || score > worstPoint.score) {
              worstPoint = { x: px, y: py, sev: ptSev, score };
            }
          }
        }
      }

      if (worstPoint && !annotations.some(a => a.seriesKey === s.key && a.severity === worstPoint!.sev)) {
        if (worstPoint.sev === 'alert') doc.setFillColor(220, 38, 38);
        else doc.setFillColor(217, 119, 6);
        doc.setDrawColor(255, 255, 255);
        doc.setLineWidth(0.3);
        doc.circle(worstPoint.x, worstPoint.y, 1.3, 'FD');
      }
    }

    // ---- The driver's marks, numbered as in the list ---------------------------------------
    markers.forEach((m, i) => {
      const found = samples.findIndex(s => s.timestamp >= m.timestamp);
      const at = found < 0 ? samples.length - 1 : found;
      const mx = plotX + (samples.length > 1 ? at / (samples.length - 1) : 0) * plotW;
      doc.setDrawColor(180, 83, 9);
      doc.setLineWidth(0.3);
      doc.line(mx, plotY + 2.6, mx, plotY + plotH);
      doc.setFillColor(180, 83, 9);
      doc.circle(mx, plotY + 1.6, 1.6, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(4.8);
      doc.setTextColor(255, 255, 255);
      doc.text(String(i + 1), mx, plotY + 2.25, { align: 'center' });
    });

    // ---- Draw Smart Collision-Free Graph Callout Annotations -------------------------------
    const placedBoxes: { x1: number; y1: number; x2: number; y2: number }[] = [];
    const overlaps = (b: { x1: number; y1: number; x2: number; y2: number }) =>
      placedBoxes.some(p => !(b.x2 + 1.5 < p.x1 || b.x1 - 1.5 > p.x2 || b.y2 + 1 < p.y1 || b.y1 - 1 > p.y2));

    for (const ann of annotations) {
      const series = seriesList.find(s => s.key === ann.seriesKey);
      if (!series) continue;
      const sample = samples[ann.sampleIndex];
      if (!sample) continue;
      const raw = sample[ann.seriesKey];
      if (typeof raw !== 'number' || !Number.isFinite(raw)) continue;

      const bounds = series.axis === 'right' && rightBounds ? rightBounds : leftBounds;
      const span = Math.max(0.0001, bounds.max - bounds.min);
      const xFrac = samples.length > 1 ? ann.sampleIndex / (samples.length - 1) : 0;
      const yFrac = Math.max(0, Math.min(1, (raw - bounds.min) / span));
      const px = plotX + xFrac * plotW;
      const py = plotY + plotH - yFrac * plotH;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.6);
      const pillW = doc.getTextWidth(ann.label) + 3.6;
      const pillH = 3.8;

      // Try placing above, then below, then shifted slightly
      const preferBelow = py - plotY < 10;
      const yCandidates = preferBelow
        ? [py + 4.5, py + 9.5, py - 8.5, py - 13.5]
        : [py - 8.2, py + 4.5, py - 13, py + 9.5];

      let chosenBox: { x1: number; y1: number; x2: number; y2: number } | null = null;
      for (const candY of yCandidates) {
        const clampedY = Math.max(plotY + 1, Math.min(plotY + plotH - pillH - 1, candY));
        const rawX = px - pillW / 2;
        const clampedX = Math.max(plotX + 1, Math.min(plotX + plotW - pillW - 1, rawX));
        const box = { x1: clampedX, y1: clampedY, x2: clampedX + pillW, y2: clampedY + pillH };
        if (!overlaps(box)) {
          chosenBox = box;
          break;
        }
      }
      if (!chosenBox) continue;
      placedBoxes.push(chosenBox);

      const accent = ann.severity === 'alert'
        ? { r: 220, g: 38, b: 38 }
        : ann.severity === 'warn'
        ? { r: 217, g: 119, b: 6 }
        : series.color;

      // Leader stem from point to callout box
      const boxMidX = Math.max(chosenBox.x1 + 2, Math.min(chosenBox.x2 - 2, px));
      const boxEdgeY = chosenBox.y1 > py ? chosenBox.y1 : chosenBox.y2;
      doc.setDrawColor(accent.r, accent.g, accent.b);
      doc.setLineWidth(0.25);
      doc.line(px, py, boxMidX, boxEdgeY);

      // Marker dot on the exact data point
      doc.setFillColor(accent.r, accent.g, accent.b);
      doc.setDrawColor(255, 255, 255);
      doc.setLineWidth(0.3);
      doc.circle(px, py, 1.25, 'FD');

      // Callout pill box
      if (ann.severity === 'alert') doc.setFillColor(254, 242, 242);
      else if (ann.severity === 'warn') doc.setFillColor(255, 251, 235);
      else doc.setFillColor(255, 255, 255);
      doc.setDrawColor(accent.r, accent.g, accent.b);
      doc.setLineWidth(0.22);
      doc.roundedRect(chosenBox.x1, chosenBox.y1, pillW, pillH, 1, 1, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.6);
      doc.setTextColor(
        ann.severity === 'alert' ? 185 : ann.severity === 'warn' ? 146 : 30,
        ann.severity === 'alert' ? 28 : ann.severity === 'warn' ? 64 : 41,
        ann.severity === 'alert' ? 28 : ann.severity === 'warn' ? 14 : 59
      );
      doc.text(ann.label, chosenBox.x1 + pillW / 2, chosenBox.y1 + 2.75, { align: 'center' });
    }

    doc.setLineWidth(0.2);
    y += totalBoxH + 4.5;
  };

  if (samples.length >= 2) {
    // Chart 1: RPM & Speed
    drawTimeSeriesChart(
      'ENGINE SPEED (RPM) & VEHICLE SPEED (MPH)',
      [
        {
          key: 'rpm',
          label: 'RPM',
          unit: 'rpm',
          color: { r: 2, g: 132, b: 199 },
          axis: 'left',
          decimals: 0,
          fixedMin: 0,
          isAnomalous: v => (v >= baseline.rpm.alertPeak ? 'alert' : v >= baseline.rpm.warnPeak ? 'warn' : 'ok'),
        },
        { key: 'speedMph', label: 'Speed', unit: 'mph', color: { r: 217, g: 119, b: 6 }, axis: 'right', decimals: 0, fixedMin: 0 },
      ],
      analysis.chartStatus.rpmSpeed,
      record.stats.peakRpm >= baseline.rpm.warnPeak - 400
        ? [{ axis: 'left', value: baseline.rpm.warnPeak, label: `${baseline.rpm.warnPeak} RPM`, color: { r: 217, g: 119, b: 6 } }]
        : [],
      analysis.chartAnnotations.rpmSpeed,
      54
    );

    // Chart 2: Engine Load & Throttle
    drawTimeSeriesChart(
      'ENGINE LOAD (%) & THROTTLE POSITION (%)',
      [
        { key: 'engineLoadPct', label: 'Engine Load', unit: '%', color: { r: 124, g: 58, b: 237 }, axis: 'left', decimals: 0, fixedMin: 0, fixedMax: 100 },
        { key: 'throttlePosPct', label: 'Throttle', unit: '%', color: { r: 5, g: 150, b: 105 }, axis: 'left', decimals: 0, fixedMin: 0, fixedMax: 100 },
      ],
      analysis.chartStatus.loadThrottle,
      analysis.chartStatus.loadThrottle !== 'ok' ? [{ axis: 'left', value: 85, label: '85% High Load', color: { r: 217, g: 119, b: 6 } }] : [],
      analysis.chartAnnotations.loadThrottle,
      50
    );

    // Chart 3: Thermal & Electrical
    const thermalSeries: ChartSeries[] = [
      {
        key: 'coolantTempF',
        label: 'Coolant',
        unit: '°F',
        color: { r: 225, g: 29, b: 72 },
        axis: 'left',
        decimals: 0,
        isAnomalous: v => (v >= baseline.coolant.alertF ? 'alert' : v >= baseline.coolant.warnF ? 'warn' : 'ok'),
      },
    ];
    if (hasNonZeroData(samples, 'intakeAirTempF')) {
      thermalSeries.push({
        key: 'intakeAirTempF',
        label: 'Intake Air',
        unit: '°F',
        color: { r: 147, g: 51, b: 234 },
        axis: 'left',
        decimals: 0,
        isAnomalous: v => (v >= baseline.intakeAirWarnF ? 'warn' : 'ok'),
      });
    }
    if (hasNonZeroData(samples, 'batteryVoltage')) {
      thermalSeries.push({
        key: 'batteryVoltage',
        label: 'Battery',
        unit: 'V',
        color: { r: 234, g: 88, b: 12 },
        axis: 'right',
        decimals: 1,
        isAnomalous: (v, s) => {
          if (v > baseline.battery.runningAlertMaxV || (s.rpm >= 500 && v > 0 && v < baseline.battery.runningAlertMinV)) return 'alert';
          if (v > baseline.battery.runningWarnMaxV || (s.rpm >= 500 && v > 0 && v < baseline.battery.runningWarnMinV)) return 'warn';
          return 'ok';
        },
      });
    }
    const thermalThresholds: ThresholdLine[] = [];
    if (record.stats.maxCoolantF >= baseline.coolant.warnF - 10) {
      thermalThresholds.push({ axis: 'left', value: baseline.coolant.warnF, label: `${baseline.coolant.warnF}F Hot`, color: { r: 220, g: 38, b: 38 } });
    }
    if (analysis.kpiStatus.battery !== 'ok') {
      thermalThresholds.push({ axis: 'right', value: baseline.battery.runningWarnMinV, label: `${baseline.battery.runningWarnMinV.toFixed(1)}V Min`, color: { r: 217, g: 119, b: 6 } });
    }
    drawTimeSeriesChart(
      'THERMAL & ELECTRICAL PROFILE',
      thermalSeries,
      analysis.chartStatus.thermalElectrical,
      thermalThresholds,
      analysis.chartAnnotations.thermalElectrical,
      52
    );

    // Chart 4: Fuel Trims & Airflow (auto-picks MAF or MAP)
    const hasFuelTrims = hasNonZeroData(samples, 'stftBank1Pct') || hasNonZeroData(samples, 'ltftBank1Pct');
    const hasMaf = hasNonZeroData(samples, 'mafGramsSec');
    const hasMap = hasNonZeroData(samples, 'mapKpa');
    if (hasFuelTrims || hasMaf || hasMap) {
      const fuelSeries: ChartSeries[] = [];
      if (hasFuelTrims) {
        fuelSeries.push(
          {
            key: 'stftBank1Pct',
            label: 'STFT B1',
            unit: '%',
            color: { r: 37, g: 99, b: 235 },
            axis: 'left',
            decimals: 1,
            isAnomalous: v => (Math.abs(v) >= baseline.fuelTrim.alertPct ? 'alert' : Math.abs(v) >= baseline.fuelTrim.warnPct ? 'warn' : 'ok'),
          },
          {
            key: 'ltftBank1Pct',
            label: 'LTFT B1',
            unit: '%',
            color: { r: 79, g: 70, b: 229 },
            axis: 'left',
            decimals: 1,
            isAnomalous: v => (Math.abs(v) >= baseline.fuelTrim.alertPct ? 'alert' : Math.abs(v) >= baseline.fuelTrim.warnPct ? 'warn' : 'ok'),
          }
        );
      }
      if (hasMaf) {
        fuelSeries.push({ key: 'mafGramsSec', label: 'MAF', unit: 'g/s', color: { r: 13, g: 148, b: 136 }, axis: hasFuelTrims ? 'right' : 'left', decimals: 1, fixedMin: 0 });
      } else if (hasMap) {
        fuelSeries.push({ key: 'mapKpa', label: 'MAP', unit: 'kPa', color: { r: 13, g: 148, b: 136 }, axis: hasFuelTrims ? 'right' : 'left', decimals: 0, fixedMin: 0 });
      }
      const fuelThresholds: ThresholdLine[] = hasFuelTrims
        ? [
            { axis: 'left', value: baseline.fuelTrim.warnPct, label: `+${baseline.fuelTrim.warnPct}% Lean`, color: { r: 217, g: 119, b: 6 } },
            { axis: 'left', value: -baseline.fuelTrim.warnPct, label: `-${baseline.fuelTrim.warnPct}% Rich`, color: { r: 217, g: 119, b: 6 } },
          ]
        : [];
      if (fuelSeries.length > 0) {
        drawTimeSeriesChart(
          hasMaf ? 'FUEL TRIMS (%) & MAF AIRFLOW (g/s)' : hasMap ? 'FUEL TRIMS (%) & INTAKE MAP (kPa)' : 'FUEL TRIMS (%)',
          fuelSeries,
          analysis.chartStatus.fuelAirflow,
          fuelThresholds,
          analysis.chartAnnotations.fuelAirflow,
          50
        );
      }
    }
  }

  // ---- 5. Trouble Code Root-Cause & Telemetry Correlation Section --------------------------
  if (analysis.codeCorrelations.length > 0) {
    ensureSpace(38);
    drawSectionHeading(`TROUBLE CODE ROOT-CAUSE & TELEMETRY CORRELATION (${analysis.codeCorrelations.length})`);

    for (const corr of analysis.codeCorrelations) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.1);
      const evWrapped = corr.evidence.map(ev => ({
        status: ev.status,
        lines: doc.splitTextToSize(ev.text, contentWidth - 24) as string[],
      }));
      const rootLines = doc.splitTextToSize(`Likely Root Cause: ${corr.likelyRootCause}`, contentWidth - 8) as string[];
      const nextLines = doc.splitTextToSize(`Fastest Next Check: ${corr.nextCheck}`, contentWidth - 8) as string[];

      const evH = evWrapped.reduce((acc, e) => acc + e.lines.length * 3.6 + 1.2, 0);
      const boxH = 10 + evH + rootLines.length * 3.7 + nextLines.length * 3.7 + 6;
      ensureSpace(boxH + 4);

      const isAlert = corr.severity === 'alert';
      doc.setFillColor(isAlert ? 254 : 255, isAlert ? 248 : 252, isAlert ? 248 : 240);
      doc.setDrawColor(isAlert ? 248 : 251, isAlert ? 113 : 191, isAlert ? 113 : 36);
      doc.setLineWidth(0.35);
      doc.roundedRect(margin, y, contentWidth, boxH, 2, 2, 'FD');

      // Card header strip
      doc.setFillColor(isAlert ? 254 : 254, isAlert ? 226 : 243, isAlert ? 226 : 199);
      doc.rect(margin + 0.3, y + 0.3, contentWidth - 0.6, 7, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(isAlert ? 153 : 146, isAlert ? 27 : 64, isAlert ? 27 : 14);
      const typeTag = corr.types.map(t => t.toUpperCase()).join(' + ');
      drawFittedLine(`${corr.code} (${typeTag}) - ${corr.title}`, margin + 3.5, y + 5, 8, 6.5, contentWidth - 26);
      drawStatusPill(corr.severity, margin + contentWidth - 3, y + 1.6, { ok: 'INFO', warn: 'PENDING', alert: 'ACTIVE' });

      let cy = y + 11.2;

      // Evidence bullets with SUPPORTS / RULES OUT / DATA badges
      for (const ev of evWrapped) {
        const tag = ev.status === 'supports' ? 'SUPPORTS' : ev.status === 'rules_out' ? 'RULES OUT' : 'DATA';
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(5.7);
        if (ev.status === 'supports') doc.setTextColor(185, 28, 28);
        else if (ev.status === 'rules_out') doc.setTextColor(22, 101, 52);
        else doc.setTextColor(71, 85, 105);
        doc.text(tag, margin + 3.5, cy);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.1);
        doc.setTextColor(30, 41, 59);
        for (const line of ev.lines) {
          doc.text(line, margin + 19, cy);
          cy += 3.6;
        }
        cy += 1.2;
      }

      // Divider
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(margin + 3.5, cy - 0.5, margin + contentWidth - 3.5, cy - 0.5);
      cy += 3;

      // Likely root cause
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(15, 23, 42);
      for (const line of rootLines) {
        doc.text(line, margin + 3.5, cy);
        cy += 3.7;
      }
      cy += 0.8;

      // Fastest next check
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.1);
      doc.setTextColor(51, 65, 85);
      for (const line of nextLines) {
        doc.text(line, margin + 3.5, cy);
        cy += 3.7;
      }

      y += boxH + 4.5;
    }
  }

  // ---- 6. Comprehensive Sensor Statistics Table (with Status) ------------------------------
  if (samples.length > 0) {
    const sensorDefs: { key: keyof TelemetrySample; label: string; unit: string; decimals: number; alwaysShow?: boolean }[] = [
      { key: 'rpm', label: 'Engine Speed', unit: 'RPM', decimals: 0, alwaysShow: true },
      { key: 'speedMph', label: 'Vehicle Speed', unit: 'mph', decimals: 0, alwaysShow: true },
      { key: 'throttlePosPct', label: 'Throttle Position', unit: '%', decimals: 0, alwaysShow: true },
      { key: 'engineLoadPct', label: 'Engine Load', unit: '%', decimals: 0, alwaysShow: true },
      { key: 'coolantTempF', label: 'Coolant Temperature', unit: '°F', decimals: 0, alwaysShow: true },
      { key: 'batteryVoltage', label: 'Battery Voltage', unit: 'V', decimals: 1, alwaysShow: true },
      { key: 'intakeAirTempF', label: 'Intake Air Temp', unit: '°F', decimals: 0 },
      { key: 'stftBank1Pct', label: 'Short-Term Fuel Trim (B1)', unit: '%', decimals: 1 },
      { key: 'ltftBank1Pct', label: 'Long-Term Fuel Trim (B1)', unit: '%', decimals: 1 },
      { key: 'mafGramsSec', label: 'Mass Air Flow (MAF)', unit: 'g/s', decimals: 1 },
      { key: 'mapKpa', label: 'Intake Manifold Pressure (MAP)', unit: 'kPa', decimals: 0 },
      { key: 'timingAdvanceDeg', label: 'Ignition Timing Advance', unit: '°', decimals: 1 },
      { key: 'o2Bank1Sensor1Volts', label: 'O2 Sensor (Bank 1 Sensor 1)', unit: 'V', decimals: 2 },
      { key: 'o2Bank1Sensor2Volts', label: 'O2 Sensor (Bank 1 Sensor 2)', unit: 'V', decimals: 2 },
      { key: 'ambientAirTempF', label: 'Ambient Air Temp', unit: '°F', decimals: 0 },
      { key: 'fuelLevelPct', label: 'Fuel Tank Level', unit: '%', decimals: 0 },
      { key: 'baroPressureKpa', label: 'Barometric Pressure', unit: 'kPa', decimals: 0 },
      { key: 'oilTempF', label: 'Engine Oil Temp', unit: '°F', decimals: 0 },
    ];

    const statRows: SensorStatRow[] = [];
    for (const def of sensorDefs) {
      const vals = getNumericValues(samples, def.key);
      if (vals.length === 0) continue;
      if (!def.alwaysShow && !vals.some(v => v !== 0)) continue;
      let min = Infinity;
      let max = -Infinity;
      let sum = 0;
      for (const v of vals) {
        if (v < min) min = v;
        if (v > max) max = v;
        sum += v;
      }
      statRows.push({
        key: def.key,
        label: def.label,
        unit: def.unit,
        min,
        avg: sum / vals.length,
        max,
        start: vals[0],
        end: vals[vals.length - 1],
        decimals: def.decimals,
        status: analysis.sensorStatus[def.key] ?? 'ok',
      });
    }

    if (statRows.length > 0) {
      const rowH = 5.5;
      ensureSpace(Math.min((statRows.length + 1) * rowH + 10, 45));
      drawSectionHeading('SENSOR STATISTICS SUMMARY');

      const drawStatHeader = () => {
        doc.setFillColor(30, 41, 59);
        doc.rect(margin, y, contentWidth, rowH, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.setTextColor(255, 255, 255);
        doc.text('Sensor', margin + 3, y + 3.8);
        doc.text('Unit', margin + 66, y + 3.8);
        doc.text('Min', margin + 91, y + 3.8, { align: 'right' });
        doc.text('Avg', margin + 111, y + 3.8, { align: 'right' });
        doc.text('Max', margin + 131, y + 3.8, { align: 'right' });
        doc.text('Start -> End', margin + 163, y + 3.8, { align: 'right' });
        doc.text('Status', margin + contentWidth - 3, y + 3.8, { align: 'right' });
        y += rowH;
      };

      drawStatHeader();

      statRows.forEach((r, idx) => {
        if (y + rowH > pageHeight - 14) {
          doc.addPage();
          y = margin;
          drawContinuationHeader();
          drawStatHeader();
        }
        if (r.status === 'alert') {
          doc.setFillColor(254, 242, 242);
          doc.rect(margin, y, contentWidth, rowH, 'F');
        } else if (r.status === 'warn') {
          doc.setFillColor(255, 251, 235);
          doc.rect(margin, y, contentWidth, rowH, 'F');
        } else if (idx % 2 === 1) {
          doc.setFillColor(248, 250, 252);
          doc.rect(margin, y, contentWidth, rowH, 'F');
        }
        doc.setDrawColor(226, 232, 240);
        doc.line(margin, y + rowH, margin + contentWidth, y + rowH);

        doc.setFont('helvetica', r.status === 'ok' ? 'normal' : 'bold');
        doc.setFontSize(7.1);
        doc.setTextColor(
          r.status === 'alert' ? 153 : r.status === 'warn' ? 146 : 30,
          r.status === 'alert' ? 27 : r.status === 'warn' ? 64 : 41,
          r.status === 'alert' ? 27 : r.status === 'warn' ? 14 : 59
        );
        doc.text(r.label, margin + 3, y + 3.8);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(100, 116, 139);
        doc.text(r.unit, margin + 66, y + 3.8);

        doc.setTextColor(51, 65, 85);
        doc.text(fmtNum(r.min, r.decimals), margin + 91, y + 3.8, { align: 'right' });
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(fmtNum(r.avg, r.decimals), margin + 111, y + 3.8, { align: 'right' });
        doc.setFont('helvetica', r.status === 'ok' ? 'normal' : 'bold');
        doc.setTextColor(
          r.status === 'alert' ? 185 : r.status === 'warn' ? 180 : 51,
          r.status === 'alert' ? 28 : r.status === 'warn' ? 83 : 65,
          r.status === 'alert' ? 28 : r.status === 'warn' ? 9 : 85
        );
        doc.text(fmtNum(r.max, r.decimals), margin + 131, y + 3.8, { align: 'right' });

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(71, 85, 105);
        doc.text(`${fmtNum(r.start, r.decimals)} -> ${fmtNum(r.end, r.decimals)}`, margin + 163, y + 3.8, { align: 'right' });

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.5);
        if (r.status === 'alert') {
          doc.setTextColor(185, 28, 28);
          doc.text('ALERT', margin + contentWidth - 3, y + 3.8, { align: 'right' });
        } else if (r.status === 'warn') {
          doc.setTextColor(180, 83, 9);
          doc.text('WARN', margin + contentWidth - 3, y + 3.8, { align: 'right' });
        } else {
          doc.setTextColor(22, 101, 52);
          doc.text('OK', margin + contentWidth - 3, y + 3.8, { align: 'right' });
        }
        y += rowH;
      });
      y += 7;
    }
  }

  // ---- 7. Chronological Telemetry Checkpoints (with explicit Event / Significance Column) --
  if (analysis.checkpoints.length > 0 && samples.length > 0) {
    const useMaf = hasNonZeroData(samples, 'mafGramsSec');
    const rowH = 5.2;

    ensureSpace(42);
    drawSectionHeading(`CHRONOLOGICAL TELEMETRY CHECKPOINTS (${analysis.checkpoints.length} OF ${samples.length} SAMPLES)`);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Rows capture drive start/end, detected peaks & events (warm-up, anomalies, maneuvers), plus evenly spaced interval samples.',
      margin,
      y - 0.5
    );
    y += 2.8;

    // Color Key / Legend for checkpoint row & cell highlighting
    const keyItems: { label: string; fill: RGB; border: RGB; text: RGB }[] = [
      { label: 'Key Event / Peak', fill: { r: 240, g: 249, b: 255 }, border: { r: 3, g: 105, b: 161 }, text: { r: 3, g: 105, b: 161 } },
      { label: 'Warning / Elevated', fill: { r: 255, g: 251, b: 235 }, border: { r: 217, g: 119, b: 6 }, text: { r: 146, g: 64, b: 14 } },
      { label: 'Alert / Critical', fill: { r: 254, g: 242, b: 242 }, border: { r: 220, g: 38, b: 38 }, text: { r: 185, g: 28, b: 28 } },
      { label: 'Interval Baseline', fill: { r: 248, g: 250, b: 252 }, border: { r: 148, g: 163, b: 184 }, text: { r: 100, g: 116, b: 139 } },
    ];
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(71, 85, 105);
    doc.text('Color Key:', margin, y + 2.5);
    let kx = margin + 15.5;
    for (const item of keyItems) {
      doc.setFillColor(item.fill.r, item.fill.g, item.fill.b);
      doc.setDrawColor(item.border.r, item.border.g, item.border.b);
      doc.setLineWidth(0.25);
      doc.roundedRect(kx, y, 3.6, 3.2, 0.6, 0.6, 'FD');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.2);
      doc.setTextColor(item.text.r, item.text.g, item.text.b);
      doc.text(item.label, kx + 4.8, y + 2.5);
      kx += doc.getTextWidth(item.label) + 9.5;
    }
    doc.setLineWidth(0.2);
    y += 5.2;

    const drawLogHeader = () => {
      doc.setFillColor(30, 41, 59);
      doc.rect(margin, y, contentWidth, rowH, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.2);
      doc.setTextColor(255, 255, 255);
      doc.text('Time', margin + 2, y + 3.6);
      doc.text('Elap.', margin + 22.5, y + 3.6);
      doc.text('Event / Why Shown', margin + 34, y + 3.6);
      doc.text('RPM', margin + 79, y + 3.6, { align: 'right' });
      doc.text('MPH', margin + 91, y + 3.6, { align: 'right' });
      doc.text('Thr', margin + 102, y + 3.6, { align: 'right' });
      doc.text('Load', margin + 114, y + 3.6, { align: 'right' });
      doc.text('Cool', margin + 127, y + 3.6, { align: 'right' });
      doc.text('Batt', margin + 140, y + 3.6, { align: 'right' });
      doc.text('STFT', margin + 154, y + 3.6, { align: 'right' });
      doc.text('LTFT', margin + 167, y + 3.6, { align: 'right' });
      doc.text(useMaf ? 'MAF' : 'MAP', margin + contentWidth - 2, y + 3.6, { align: 'right' });
      y += rowH;
    };

    const drawCell = (text: string, x: number, yPos: number, sev: SeverityLevel) => {
      if (sev === 'alert') {
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(185, 28, 28);
      } else if (sev === 'warn') {
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(180, 83, 9);
      } else {
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(51, 65, 85);
      }
      doc.text(text, x, yPos, { align: 'right' });
    };

    drawLogHeader();
    const t0 = samples[0].timestamp;

    analysis.checkpoints.forEach((cp, rowIdx) => {
      if (y + rowH > pageHeight - 14) {
        doc.addPage();
        y = margin;
        drawContinuationHeader();
        drawLogHeader();
      }
      const s = samples[cp.sampleIndex];
      const isNotable = !(cp.reasons.length === 1 && cp.reasons[0] === 'Interval');

      const rpmCellSev: SeverityLevel = s.rpm >= baseline.rpm.alertPeak ? 'alert' : s.rpm >= baseline.rpm.warnPeak ? 'warn' : 'ok';
      const coolCellSev: SeverityLevel = s.coolantTempF >= baseline.coolant.alertF ? 'alert' : s.coolantTempF >= baseline.coolant.warnF ? 'warn' : 'ok';
      const battCellSev: SeverityLevel =
        s.batteryVoltage > baseline.battery.runningAlertMaxV || (s.rpm >= 500 && s.batteryVoltage > 0 && s.batteryVoltage < baseline.battery.runningAlertMinV)
          ? 'alert'
          : s.batteryVoltage > baseline.battery.runningWarnMaxV || (s.rpm >= 500 && s.batteryVoltage > 0 && s.batteryVoltage < baseline.battery.runningWarnMinV)
          ? 'warn'
          : 'ok';
      const stftCellSev: SeverityLevel = Math.abs(s.stftBank1Pct) >= baseline.fuelTrim.alertPct ? 'alert' : Math.abs(s.stftBank1Pct) >= baseline.fuelTrim.warnPct ? 'warn' : 'ok';
      const ltftCellSev: SeverityLevel = Math.abs(s.ltftBank1Pct) >= baseline.fuelTrim.alertPct ? 'alert' : Math.abs(s.ltftBank1Pct) >= baseline.fuelTrim.warnPct ? 'warn' : 'ok';

      if (cp.severity === 'alert') {
        doc.setFillColor(254, 242, 242);
        doc.rect(margin, y, contentWidth, rowH, 'F');
      } else if (cp.severity === 'warn') {
        doc.setFillColor(255, 251, 235);
        doc.rect(margin, y, contentWidth, rowH, 'F');
      } else if (isNotable) {
        doc.setFillColor(240, 249, 255);
        doc.rect(margin, y, contentWidth, rowH, 'F');
      } else if (rowIdx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, contentWidth, rowH, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y + rowH, margin + contentWidth, y + rowH);

      doc.setFontSize(6.2);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
      doc.text(s.timeFormatted || '-', margin + 2, y + 3.6);
      doc.text(fmtElapsed(s.timestamp - t0), margin + 22.5, y + 3.6);

      // Event / Why Shown label
      doc.setFont('helvetica', isNotable ? 'bold' : 'normal');
      if (cp.severity === 'alert') doc.setTextColor(185, 28, 28);
      else if (cp.severity === 'warn') doc.setTextColor(146, 64, 14);
      else if (isNotable) doc.setTextColor(3, 105, 161);
      else doc.setTextColor(148, 163, 184);
      drawFittedLine(cp.primaryReason, margin + 34, y + 3.6, 6.2, 5.2, 34);

      doc.setFontSize(6.2);
      drawCell(String(Math.round(s.rpm)), margin + 79, y + 3.6, rpmCellSev);
      drawCell(String(Math.round(s.speedMph)), margin + 91, y + 3.6, 'ok');
      drawCell(`${Math.round(s.throttlePosPct)}%`, margin + 102, y + 3.6, 'ok');
      drawCell(`${Math.round(s.engineLoadPct)}%`, margin + 114, y + 3.6, s.engineLoadPct >= 90 ? 'warn' : 'ok');
      drawCell(`${Math.round(s.coolantTempF)}°`, margin + 127, y + 3.6, coolCellSev);
      drawCell(s.batteryVoltage.toFixed(1), margin + 140, y + 3.6, battCellSev);
      drawCell(s.stftBank1Pct > 0 ? `+${s.stftBank1Pct.toFixed(1)}` : s.stftBank1Pct.toFixed(1), margin + 154, y + 3.6, stftCellSev);
      drawCell(s.ltftBank1Pct > 0 ? `+${s.ltftBank1Pct.toFixed(1)}` : s.ltftBank1Pct.toFixed(1), margin + 167, y + 3.6, ltftCellSev);
      drawCell(useMaf ? s.mafGramsSec.toFixed(1) : String(Math.round(s.mapKpa)), margin + contentWidth - 2, y + 3.6, 'ok');
      y += rowH;
    });

    y += 7;
  }

  // ---- 8. Drive Impression & Vehicle Health Summary ----------------------------------------
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  const narrativeLines: string[] = doc.splitTextToSize(analysis.driveNarrative, contentWidth - 8);
  const findingBlocks = analysis.findings.map(f => ({
    finding: f,
    lines: doc.splitTextToSize(`${f.title}: ${f.detail}`, contentWidth - 18) as string[],
  }));
  const recBlocks = analysis.recommendations.map(rec =>
    doc.splitTextToSize(`• ${rec}`, contentWidth - 10) as string[]
  );
  const quirkBlocks = baseline.knownQuirks.map(q =>
    doc.splitTextToSize(`• ${q}`, contentWidth - 10) as string[]
  );

  const narrativeH = 9 + narrativeLines.length * 4;
  const findingsH = 7 + findingBlocks.reduce((acc, b) => acc + b.lines.length * 3.8 + 2.5, 0);
  const recsH = 8 + recBlocks.reduce((acc, lines) => acc + lines.length * 3.8 + 1.5, 0);

  ensureSpace(Math.min(16 + narrativeH + findingsH, 85));
  drawSectionHeading('DRIVE IMPRESSION & VEHICLE HEALTH SUMMARY');

  if (analysis.overall === 'healthy') {
    doc.setFillColor(240, 253, 244);
    doc.setDrawColor(134, 239, 172);
  } else if (analysis.overall === 'attention') {
    doc.setFillColor(255, 251, 235);
    doc.setDrawColor(251, 191, 36);
  } else {
    doc.setFillColor(254, 242, 242);
    doc.setDrawColor(248, 113, 113);
  }
  doc.setLineWidth(0.35);
  doc.roundedRect(margin, y, contentWidth, 11, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  if (analysis.overall === 'healthy') doc.setTextColor(22, 101, 52);
  else if (analysis.overall === 'attention') doc.setTextColor(146, 64, 14);
  else doc.setTextColor(185, 28, 28);
  drawFittedLine(analysis.headline, margin + 4, y + 7, 8.5, 7, contentWidth - 8);
  y += 14;

  // How the drive looked
  ensureSpace(narrativeH + 4);
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.2);
  doc.roundedRect(margin, y, contentWidth, narrativeH, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(15, 23, 42);
  doc.text('HOW THE DRIVE LOOKED', margin + 4, y + 5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(51, 65, 85);
  let ny = y + 9.2;
  for (const line of narrativeLines) {
    doc.text(line, margin + 4, ny);
    ny += 3.9;
  }
  y += narrativeH + 4;

  // Vehicle Health Analytics
  ensureSpace(16);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(15, 23, 42);
  doc.text('VEHICLE HEALTH ANALYTICS', margin, y + 2);
  y += 5;

  for (const block of findingBlocks) {
    const bh = block.lines.length * 3.8 + 3.2;
    ensureSpace(bh + 2);

    const f = block.finding;
    if (f.severity === 'alert') {
      doc.setFillColor(254, 242, 242);
      doc.setDrawColor(252, 165, 165);
    } else if (f.severity === 'warn') {
      doc.setFillColor(255, 251, 235);
      doc.setDrawColor(252, 211, 77);
    } else {
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
    }
    doc.setLineWidth(0.2);
    doc.roundedRect(margin, y, contentWidth, bh, 1.5, 1.5, 'FD');

    const tagText = f.severity === 'alert' ? 'ALERT' : f.severity === 'warn' ? 'WARN' : 'OK';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6);
    if (f.severity === 'alert') doc.setTextColor(185, 28, 28);
    else if (f.severity === 'warn') doc.setTextColor(180, 83, 9);
    else doc.setTextColor(22, 101, 52);
    doc.text(tagText, margin + 3, y + 4.3);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.3);
    doc.setTextColor(30, 41, 59);
    let fy = y + 4.3;
    for (const line of block.lines) {
      doc.text(line, margin + 14.5, fy);
      fy += 3.8;
    }
    y += bh + 2;
  }

  // Vehicle-Specific Tuning Notes (if any)
  if (quirkBlocks.length > 0) {
    const quirksH = 8 + quirkBlocks.reduce((acc, lines) => acc + lines.length * 3.6 + 1, 0);
    ensureSpace(quirksH + 4);
    y += 1.5;
    doc.setFillColor(240, 249, 255);
    doc.setDrawColor(186, 230, 253);
    doc.roundedRect(margin, y, contentWidth, quirksH, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.3);
    doc.setTextColor(3, 105, 161);
    doc.text(`VEHICLE-SPECIFIC DIAGNOSTIC NOTES (${vehicleTitle.toUpperCase()})`, margin + 4, y + 5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(30, 58, 138);
    let qy = y + 9;
    for (const lines of quirkBlocks) {
      for (const line of lines) {
        doc.text(line, margin + 4, qy);
        qy += 3.6;
      }
      qy += 1;
    }
    y += quirksH + 3;
  }

  // Recommended Next Steps
  ensureSpace(recsH + 4);
  y += 1;
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, contentWidth, recsH, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(15, 23, 42);
  doc.text('RECOMMENDED NEXT STEPS', margin + 4, y + 5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.3);
  doc.setTextColor(51, 65, 85);
  let ry = y + 9.2;
  for (const lines of recBlocks) {
    for (const line of lines) {
      doc.text(line, margin + 4, ry);
      ry += 3.8;
    }
    ry += 1.2;
  }
  y += recsH + 5;

  // ---- Footer on every page ----------------------------------------------------------------
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `OmniScan Drive Telemetry  •  Recorded: ${record.dateFormatted}  •  Page ${i} of ${totalPages}`,
      margin,
      pageHeight - 6
    );
  }

  return doc;
}
