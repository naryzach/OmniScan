import React, { useState } from 'react';
import {
  CheckCircle2, AlertTriangle, AlertOctagon, ChevronDown, ChevronRight,
  Wrench, Sparkles, Info, ShieldCheck, Activity, Flag
} from 'lucide-react';
import { DTC } from '../types/obd';
import {
  DriveTelemetryAnalysis, SeverityLevel, TelemetryFinding, CodeCorrelation
} from '../services/report/driveAnalytics';
import { Card, Chip, SectionTitle } from '../ui/primitives';
import { cn } from '../utils/cn';

interface Props {
  analysis: DriveTelemetryAnalysis;
  dtcs?: DTC[];
  onSelectDtc?: (dtc: DTC) => void;
  /** Compact mode trims secondary sections slightly for live-tracking sheet */
  live?: boolean;
}

const OVERALL_STYLES: Record<
  DriveTelemetryAnalysis['overall'],
  { tone: 'ok' | 'warn' | 'bad'; label: string; icon: React.ReactNode; badgeClass: string }
> = {
  healthy: {
    tone: 'ok',
    label: 'Healthy',
    icon: <CheckCircle2 className="h-5 w-5 text-ok shrink-0" />,
    badgeClass: 'bg-ok/15 text-ok border-ok/30',
  },
  attention: {
    tone: 'warn',
    label: 'Needs Attention',
    icon: <AlertTriangle className="h-5 w-5 text-warn shrink-0" />,
    badgeClass: 'bg-warn/15 text-warn border-warn/30',
  },
  action: {
    tone: 'bad',
    label: 'Action Needed',
    icon: <AlertOctagon className="h-5 w-5 text-bad shrink-0" />,
    badgeClass: 'bg-bad/15 text-bad border-bad/30',
  },
};

export function severityToTone(sev: SeverityLevel): 'ok' | 'warn' | 'bad' {
  return sev === 'alert' ? 'bad' : sev === 'warn' ? 'warn' : 'ok';
}

export const DriveAnalysisPanel: React.FC<Props> = ({ analysis, dtcs, onSelectDtc, live }) => {
  // null = the default: open when there is nothing else to show, closed otherwise
  const [showOkFindings, setShowOkFindings] = useState<boolean | null>(null);
  const [showQuirks, setShowQuirks] = useState(false);
  const [showCheckpoints, setShowCheckpoints] = useState(false);

  const overall = OVERALL_STYLES[analysis.overall];

  const flaggedFindings = analysis.findings.filter(f => f.severity !== 'ok');
  const okFindings = analysis.findings.filter(f => f.severity === 'ok');
  const okOpen = showOkFindings ?? flaggedFindings.length === 0;

  // Notable checkpoints (exclude generic 'Interval' rows so the list stays crisp)
  const notableCheckpoints = analysis.checkpoints.filter(
    cp => cp.reasons.some(r => r !== 'Interval' && r !== 'Drive Start' && r !== 'Drive End')
  );

  const findDtcObject = (code: string): DTC | undefined =>
    dtcs?.find(d => d.code.toUpperCase() === code.toUpperCase());

  return (
    <div className="space-y-4 animate-fade-in">
      {/* 1. Overall Health Verdict */}
      <Card tone={overall.tone} className="space-y-2.5 p-3.5">
        {/* badge on its own row so the headline and summary use the full width on a phone */}
        <div className="flex items-center justify-between gap-2">
          {overall.icon}
          <span className={cn('shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap', overall.badgeClass)}>
            {overall.label}
          </span>
        </div>
        <div>
          <div className="text-sm font-bold text-ink leading-snug">{analysis.headline}</div>
          <p className="text-xs text-ink2 mt-1 leading-relaxed">{analysis.driveNarrative}</p>
        </div>

        <div className="pt-1.5 border-t border-line flex items-center gap-1.5 text-[11px] text-sub">
          <Sparkles className="h-3.5 w-3.5 text-accent shrink-0" />
          <span className="line-clamp-2">Baseline: {analysis.baseline.profileLabel}</span>
        </div>
      </Card>

      {/* 2. DTC Root-Cause Correlations */}
      {analysis.codeCorrelations.length > 0 && (
        <div className="space-y-2">
          <SectionTitle>Code Root-Cause Analysis</SectionTitle>
          <div className="space-y-2">
            {analysis.codeCorrelations.map((corr, idx) => (
              <CorrelationCard
                key={corr.code + idx}
                corr={corr}
                dtcObj={findDtcObject(corr.code)}
                onSelectDtc={onSelectDtc}
              />
            ))}
          </div>
        </div>
      )}

      {/* 3. Flagged Findings (Alerts & Warnings first) */}
      {flaggedFindings.length > 0 && (
        <div className="space-y-2">
          <SectionTitle>
            Findings ({flaggedFindings.length} {flaggedFindings.length === 1 ? 'item' : 'items'})
          </SectionTitle>
          <div className="space-y-2">
            {flaggedFindings.map((f, idx) => (
              <FindingCard key={f.category + f.title + idx} finding={f} />
            ))}
          </div>
        </div>
      )}

      {/* 4. Recommendations */}
      {analysis.recommendations.length > 0 && (
        <div className="space-y-2">
          <SectionTitle>Recommended Next Steps</SectionTitle>
          <Card className="p-3.5 space-y-2">
            {analysis.recommendations.map((rec, idx) => (
              <div key={idx} className="flex items-start gap-2.5 text-xs text-ink leading-relaxed">
                <Wrench className="h-3.5 w-3.5 text-accent shrink-0 mt-0.5" />
                <span>{rec}</span>
              </div>
            ))}
          </Card>
        </div>
      )}

      {/* 5. Passing / Normal Checks (Collapsible when there are warnings, or open if all healthy) */}
      {okFindings.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setShowOkFindings(!okOpen)}
            aria-expanded={okOpen}
            className="w-full flex items-center justify-between px-1 py-2.5 text-left group"
          >
            <span className="flex items-center gap-1.5 text-[13px] font-semibold uppercase tracking-wider text-sub group-hover:text-ink">
              <ShieldCheck className="h-4 w-4 text-ok" />
              Passed Checks ({okFindings.length})
            </span>
            <ChevronDown
              className={cn(
                'h-4 w-4 text-sub transition-transform',
                okOpen && 'rotate-180'
              )}
            />
          </button>
          {okOpen && (
            <div className="space-y-1.5 mt-1.5">
              {okFindings.map((f, idx) => (
                <FindingCard key={f.category + f.title + idx} finding={f} compact />
              ))}
            </div>
          )}
        </div>
      )}

      {/* 6. Key Drive Checkpoints (Collapsible, past drives & live with enough data) */}
      {!live && notableCheckpoints.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setShowCheckpoints(v => !v)}
            className="w-full flex items-center justify-between px-1 py-2.5 text-left group"
          >
            <span className="flex items-center gap-1.5 text-[13px] font-semibold uppercase tracking-wider text-sub group-hover:text-ink">
              <Flag className="h-3.5 w-3.5 text-accent" />
              Drive Checkpoints ({notableCheckpoints.length})
            </span>
            <ChevronDown className={cn('h-4 w-4 text-sub transition-transform', showCheckpoints && 'rotate-180')} />
          </button>
          {showCheckpoints && (
            <Card className="mt-1.5 p-3 divide-y divide-line">
              {notableCheckpoints.map((cp, idx) => (
                <div key={cp.sampleIndex + '-' + idx} className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={cn(
                        'h-2 w-2 rounded-full shrink-0',
                        cp.severity === 'alert' ? 'bg-bad' : cp.severity === 'warn' ? 'bg-warn' : 'bg-ok'
                      )}
                    />
                    <span className="text-ink truncate">{cp.primaryReason}</span>
                  </div>
                  <span className="text-[11px] font-mono text-sub shrink-0">pt #{cp.sampleIndex + 1}</span>
                </div>
              ))}
            </Card>
          )}
        </div>
      )}

      {/* 7. Vehicle-Specific Engineering Notes (Collapsible) */}
      {analysis.baseline.knownQuirks.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setShowQuirks(v => !v)}
            className="w-full flex items-center justify-between px-1 py-2.5 text-left group"
          >
            <span className="flex items-center gap-1.5 text-[13px] font-semibold uppercase tracking-wider text-sub group-hover:text-ink">
              <Info className="h-3.5 w-3.5 text-sub" />
              Vehicle Notes ({analysis.baseline.knownQuirks.length})
            </span>
            <ChevronDown className={cn('h-4 w-4 text-sub transition-transform', showQuirks && 'rotate-180')} />
          </button>
          {showQuirks && (
            <Card className="mt-1.5 p-3 space-y-1.5">
              {analysis.baseline.knownQuirks.map((q, idx) => (
                <p key={idx} className="text-xs text-sub leading-relaxed">
                  • {q}
                </p>
              ))}
            </Card>
          )}
        </div>
      )}
    </div>
  );
};

const FindingCard: React.FC<{ finding: TelemetryFinding; compact?: boolean }> = ({ finding, compact }) => {
  const tone = severityToTone(finding.severity);
  const dot =
    finding.severity === 'alert'
      ? 'bg-bad'
      : finding.severity === 'warn'
      ? 'bg-warn'
      : 'bg-ok';

  return (
    <Card tone={finding.severity === 'ok' ? 'default' : tone} className={cn(compact ? 'p-2.5' : 'p-3', 'space-y-1')}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <span className={cn('mt-1 h-2 w-2 rounded-full shrink-0', dot)} />
          <span className="text-xs font-semibold leading-snug text-ink">{finding.title}</span>
        </div>
        <Chip tone={finding.severity === 'ok' ? 'default' : tone} className="py-0 text-[10px] shrink-0">
          {finding.category}
        </Chip>
      </div>
      <p className="text-xs text-sub leading-relaxed pl-4">{finding.detail}</p>
    </Card>
  );
};

const CorrelationCard: React.FC<{
  corr: CodeCorrelation;
  dtcObj?: DTC;
  onSelectDtc?: (dtc: DTC) => void;
}> = ({ corr, dtcObj, onSelectDtc }) => {
  const [expanded, setExpanded] = useState(false);
  const tone = severityToTone(corr.severity);

  return (
    <Card tone={tone} className="p-3 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-mono text-xs font-bold text-ink">{corr.code}</span>
            {corr.types.map(t => (
              <Chip key={t} tone={tone} className="py-0 text-[10px]">
                {t}
              </Chip>
            ))}
          </div>
          <div className="text-xs font-medium text-ink mt-0.5">{corr.title}</div>
        </div>
        {dtcObj && onSelectDtc && (
          <button
            type="button"
            onClick={() => onSelectDtc(dtcObj)}
            className="shrink-0 inline-flex min-h-10 items-center gap-0.5 rounded-lg border border-line bg-surface2/80 px-3 text-xs font-semibold text-accent hover:bg-surface2"
          >
            Guide
            <ChevronRight className="h-3 w-3" />
          </button>
        )}
      </div>

      <div className="text-xs text-ink2 leading-relaxed">
        <span className="font-semibold text-ink">Likely cause: </span>
        {corr.likelyRootCause}
      </div>

      {corr.evidence.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setExpanded(v => !v)}
            className="hit inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:text-accent"
          >
            <Activity className="h-3 w-3" />
            {expanded ? 'Hide telemetry evidence' : `Show telemetry evidence (${corr.evidence.length})`}
          </button>
          {expanded && (
            <div className="mt-2 space-y-1.5 rounded-xl bg-surface2/60 border border-line p-2.5">
              {corr.evidence.map((ev, i) => (
                <div key={i} className="flex items-start gap-2 text-[11px] leading-relaxed">
                  <span
                    className={cn(
                      'shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide mt-0.5',
                      ev.status === 'supports'
                        ? 'bg-warn/20 text-warn'
                        : ev.status === 'rules_out'
                        ? 'bg-ok/20 text-ok'
                        : 'bg-surface2 text-ink2'
                    )}
                  >
                    {ev.status === 'supports' ? 'Supports' : ev.status === 'rules_out' ? 'Rules out' : 'Note'}
                  </span>
                  <span className="text-ink2">{ev.text}</span>
                </div>
              ))}
              <div className="pt-1.5 border-t border-line text-[11px] text-ink2">
                <span className="font-semibold text-accent">Next check: </span>
                {corr.nextCheck}
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  );
};
