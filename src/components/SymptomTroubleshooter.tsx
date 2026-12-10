import React, { useState } from 'react';
import { 
  Search, 
  HelpCircle, 
  Wrench, 
  Sparkles, 
  AlertTriangle, 
  ArrowRight, 
  Activity, 
  CheckCircle2, 
  DollarSign,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { SYMPTOM_DATABASE, SymptomGuide } from '../data/symptomDatabase';
import { getDtcInfo } from '../data/dtcDatabase';
import { DTC } from '../types/obd';
import { Dropdown } from '../ui/primitives';

interface SymptomTroubleshooterProps {
  onSelectDtc: (dtc: DTC) => void;
}

export const SymptomTroubleshooter: React.FC<SymptomTroubleshooterProps> = ({ onSelectDtc }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [expandedSymptomId, setExpandedSymptomId] = useState<string | null>(SYMPTOM_DATABASE[0].id);

  // Guided Questionnaire State
  const [showWizard, setShowWizard] = useState(false);
  const [wizardStep, setWizardStep] = useState(1);
  const [answers, setAnswers] = useState<Record<string, string>>({});

  const categories = ['All', 'Engine Performance', 'Emissions & Odors', 'Starting & Electrical', 'Temperature & Cooling'];

  const filteredSymptoms = SYMPTOM_DATABASE.filter(item => {
    const matchesSearch = item.symptom.toLowerCase().includes(searchTerm.toLowerCase()) ||
                          item.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
                          item.relatedDTCs.some(c => c.toLowerCase().includes(searchTerm.toLowerCase()));
    const matchesCat = selectedCategory === 'All' || item.category === selectedCategory;
    return matchesSearch && matchesCat;
  });

  const handleSelectRelatedCode = (code: string) => {
    const info = getDtcInfo(code);
    onSelectDtc({
      code,
      type: 'confirmed',
      description: info.title,
      severity: info.severity,
      details: info
    });
  };

  return (
    <div className="space-y-6">
      
      {/* Interactive Guided Diagnosis Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-accent/10 via-surface to-surface border border-accent/80 p-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="p-1 rounded-lg bg-accent text-onaccent">
                <Sparkles className="w-4 h-4" />
              </span>
              <span className="text-xs font-bold uppercase tracking-wider text-accent">
                Intelligent Diagnostic Assistant
              </span>
            </div>
            <h3 className="text-lg font-bold text-ink">
              Why Did Things Go Wrong? Diagnostic Wizard
            </h3>
            <p className="text-xs text-ink2 mt-1 max-w-xl leading-relaxed">
              Not sure which sensor or part failed? Answer 3 quick questions about what your car is doing, and we'll isolate the root causes and tell you what to test on your FIXD live data.
            </p>
          </div>

          <button
            onClick={() => {
              setShowWizard(!showWizard);
              setWizardStep(1);
              setAnswers({});
            }}
            className="px-4 py-2.5 rounded-xl bg-accent hover:bg-accent text-onaccent font-bold text-xs shadow-lg shadow-accent/20 transition-all active:scale-95 shrink-0"
          >
            {showWizard ? 'Hide Guided Wizard' : 'Start Diagnostic Interview'}
          </button>
        </div>

        {/* Guided Wizard Box */}
        {showWizard && (
          <div className="mt-5 pt-5 border-t border-line animate-fade-in text-xs">
            {wizardStep === 1 && (
              <div className="space-y-3">
                <div className="font-bold text-ink text-sm">
                  Step 1: When does the symptom or drivability problem occur?
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {[
                    { label: 'At idle / sitting at stoplights', value: 'idle' },
                    { label: 'Under acceleration / merging onto highway', value: 'accel' },
                    { label: 'Steady highway cruising at constant speed', value: 'cruise' },
                  ].map(opt => (
                    <button
                      key={opt.value}
                      onClick={() => {
                        setAnswers(prev => ({ ...prev, condition: opt.value }));
                        setWizardStep(2);
                      }}
                      className="p-3 text-left rounded-xl bg-surface2/80 border border-line hover:border-accent/40 hover:text-ink transition-colors"
                    >
                      <span className="font-semibold text-ink block">{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {wizardStep === 2 && (
              <div className="space-y-3">
                <div className="font-bold text-ink text-sm">
                  Step 2: Is the engine cold or fully warmed up?
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {[
                    { label: 'Only on cold starts (first 5 minutes of driving)', value: 'cold' },
                    { label: 'Only after the engine is completely warmed up', value: 'hot' },
                    { label: 'All the time regardless of temperature', value: 'always' },
                  ].map(opt => (
                    <button
                      key={opt.value}
                      onClick={() => {
                        setAnswers(prev => ({ ...prev, temp: opt.value }));
                        setWizardStep(3);
                      }}
                      className="p-3 text-left rounded-xl bg-surface2/80 border border-line hover:border-accent/40 hover:text-ink transition-colors"
                    >
                      <span className="font-semibold text-ink block">{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {wizardStep === 3 && (
              <div className="space-y-3">
                <div className="font-bold text-ink text-sm">
                  Step 3: What is your Check Engine Light doing?
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {[
                    { label: 'Light is ON solid and steady', value: 'solid' },
                    { label: 'Light is FLASHING or BLINKING', value: 'blinking' },
                    { label: 'No Check Engine Light is on yet', value: 'none' },
                  ].map(opt => (
                    <button
                      key={opt.value}
                      onClick={() => {
                        setAnswers(prev => ({ ...prev, mil: opt.value }));
                        setWizardStep(4);
                      }}
                      className="p-3 text-left rounded-xl bg-surface2/80 border border-line hover:border-accent/40 hover:text-ink transition-colors"
                    >
                      <span className="font-semibold text-ink block">{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {wizardStep === 4 && (
              <div className="p-4 rounded-xl bg-surface2 border border-accent/80 space-y-3">
                <div className="flex items-center gap-2 text-accent font-bold text-sm">
                  <CheckCircle2 className="w-4 h-4" />
                  Diagnostic Recommendation based on your inputs:
                </div>

                <div className="text-ink2 leading-relaxed space-y-2">
                  {answers.mil === 'blinking' ? (
                    <div className="p-3 rounded-lg bg-bad/10 border border-bad/40 text-bad">
                      🚨 <strong>URGENT:</strong> A flashing check engine light indicates an active severe cylinder misfire (P0300 - P0308). Do not drive until you inspect ignition coils and spark plugs!
                    </div>
                  ) : answers.condition === 'idle' ? (
                    <p>
                      Vibrations and rough running isolated to <strong>idle</strong> are predominantly caused by an <strong>intake vacuum leak</strong> (cracked PCV hose or intake boot) or dirty carbon deposits around the throttle body butterfly valve. Watch your <strong>STFT Bank 1</strong> in Live Telemetry: if it reads over +12% at idle but drops to normal when revved, you have a vacuum leak!
                    </p>
                  ) : answers.condition === 'accel' ? (
                    <p>
                      Stumbling or hesitation specifically during <strong>acceleration</strong> points to a weak <strong>ignition coil</strong> breaking down under cylinder pressure, or a contaminated <strong>Mass Air Flow (MAF) sensor</strong>. Clean the MAF sensor wire with dedicated spray.
                    </p>
                  ) : (
                    <p>
                      Highway cruise issues typically relate to <strong>catalytic converter efficiency</strong> (P0420) or a lazy oxygen sensor.
                    </p>
                  )}
                </div>

                <button
                  onClick={() => {
                    setWizardStep(1);
                    setAnswers({});
                  }}
                  className="text-accent hover:underline font-semibold"
                >
                  Restart Interview ↺
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Search Toolbar & Filter */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-surface border border-line">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-sub absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search symptoms (e.g. shaking, hesitation, gas odor, heater cold)..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-4 py-2 rounded-xl bg-surface2 border border-line text-xs text-ink placeholder-sub focus:outline-none focus:border-accent/40 transition-colors"
          />
        </div>

        <Dropdown
          label="Symptom category"
          value={selectedCategory}
          onChange={setSelectedCategory}
          options={categories.map(cat => ({ id: cat, label: cat === 'All' ? 'All categories' : cat }))}
        />
      </div>

      {/* Symptom Cards Accordion */}
      <div className="space-y-4">
        {filteredSymptoms.map((item) => {
          const isExpanded = expandedSymptomId === item.id;

          return (
            <div 
              key={item.id}
              className={`rounded-2xl border transition-all overflow-hidden ${
                isExpanded 
                  ? 'bg-gradient-to-br from-surface to-surface border-accent/80 shadow-xl' 
                  : 'bg-surface border-line hover:border-line'
              }`}
            >
              {/* Card Header / Summary */}
              <div 
                onClick={() => setExpandedSymptomId(isExpanded ? null : item.id)}
                className="p-5 flex items-start justify-between gap-4 cursor-pointer"
              >
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-surface2 text-sub border border-line">
                      {item.category}
                    </span>
                    <span className="text-xs text-sub">
                      Related Codes: <strong className="font-mono text-accent">{item.relatedDTCs.join(', ')}</strong>
                    </span>
                  </div>

                  <h3 className="text-base font-bold text-ink group-hover:text-accent transition-colors">
                    {item.symptom}
                  </h3>

                  <p className="text-xs text-sub mt-1 line-clamp-2">
                    {item.description}
                  </p>
                </div>

                <button className="p-2 rounded-xl text-sub hover:text-ink bg-surface2/60 shrink-0">
                  {isExpanded ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
                </button>
              </div>

              {/* Expanded Deep-Dive Details */}
              {isExpanded && (
                <div className="px-5 pb-5 pt-2 border-t border-line space-y-5 text-xs text-ink2 animate-fade-in">
                  
                  {/* 1. What PIDs to Watch on FIXD */}
                  <div>
                    <h4 className="font-bold text-ink uppercase tracking-wider text-xs mb-2.5 flex items-center gap-2">
                      <Activity className="w-4 h-4 text-accent" />
                      Live PIDs to Watch in App for this Issue
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                      {item.livePidsToWatch.map((pid, idx) => (
                        <div key={idx} className="p-3 rounded-xl bg-surface2/80 border border-line">
                          <span className="font-bold text-accent block mb-1">{pid.pidName}</span>
                          <div className="text-[11px] text-sub mb-1">
                            Normal Spec: <strong className="text-ink">{pid.targetRange}</strong>
                          </div>
                          <div className="text-[11px] text-ink2 leading-relaxed">
                            {pid.whatAbnormalMeans}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* 2. Quick DIY Tests you can do in 5 mins */}
                  <div>
                    <h4 className="font-bold text-ink uppercase tracking-wider text-xs mb-2.5 flex items-center gap-2">
                      <Wrench className="w-4 h-4 text-warn" />
                      Easy 5-Minute DIY Driveway Tests
                    </h4>
                    <div className="space-y-2">
                      {item.quickTests.map((test, idx) => (
                        <div key={idx} className="p-3.5 rounded-xl bg-surface2/80 border border-line flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <span className="font-bold text-ink block">{test.title}</span>
                            <span className="text-sub text-xs">{test.test}</span>
                          </div>
                          <div className="px-3 py-1.5 rounded-lg bg-accent/10 border border-accent/60 text-accent text-[11px] shrink-0">
                            💡 {test.easyDiyTip}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* 3. Likely Culprits & Cost */}
                  <div>
                    <h4 className="font-bold text-ink uppercase tracking-wider text-xs mb-2.5 flex items-center gap-2">
                      <DollarSign className="w-4 h-4 text-ok" />
                      Most Likely Faulty Parts & Replacement Cost
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
                      {item.likelyCulprits.map((c, idx) => (
                        <div key={idx} className="p-3 rounded-xl bg-surface2/80 border border-line flex flex-col justify-between">
                          <div>
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded uppercase border inline-block mb-1.5 ${
                              c.likelihood === 'High' ? 'bg-warn/10 text-warn border-warn/40' : 'bg-surface2 text-sub border-line'
                            }`}>
                              {c.likelihood} Likelihood
                            </span>
                            <div className="font-semibold text-ink text-xs">{c.part}</div>
                          </div>
                          <div className="font-mono font-bold text-ok text-sm mt-2 pt-2 border-t border-line">
                            {c.estimatedCost}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* 4. Action Button: Inspect Related Code */}
                  <div className="pt-2 flex flex-wrap items-center gap-2">
                    <span className="text-xs text-sub">Jump to Full Diagnostic Repair Tree:</span>
                    {item.relatedDTCs.map(code => (
                      <button
                        key={code}
                        onClick={() => handleSelectRelatedCode(code)}
                        className="min-h-8 px-2.5 rounded-lg bg-accent/10 text-accent border border-accent/40 hover:bg-accent/10 font-mono font-bold text-xs transition-colors flex items-center gap-1"
                      >
                        <span>{code}</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    ))}
                  </div>

                </div>
              )}
            </div>
          );
        })}
      </div>

    </div>
  );
};
