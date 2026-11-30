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
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-cyan-950/60 via-slate-900 to-slate-900 border border-cyan-800/80 p-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="p-1 rounded-lg bg-cyan-500 text-slate-950">
                <Sparkles className="w-4 h-4" />
              </span>
              <span className="text-xs font-bold uppercase tracking-wider text-cyan-400">
                Intelligent Diagnostic Assistant
              </span>
            </div>
            <h3 className="text-lg font-bold text-white">
              Why Did Things Go Wrong? Diagnostic Wizard
            </h3>
            <p className="text-xs text-slate-300 mt-1 max-w-xl leading-relaxed">
              Not sure which sensor or part failed? Answer 3 quick questions about what your car is doing, and we'll isolate the root causes and tell you what to test on your FIXD live data.
            </p>
          </div>

          <button
            onClick={() => {
              setShowWizard(!showWizard);
              setWizardStep(1);
              setAnswers({});
            }}
            className="px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs shadow-lg shadow-cyan-500/20 transition-all active:scale-95 shrink-0"
          >
            {showWizard ? 'Hide Guided Wizard' : 'Start Diagnostic Interview'}
          </button>
        </div>

        {/* Guided Wizard Box */}
        {showWizard && (
          <div className="mt-5 pt-5 border-t border-slate-800 animate-fade-in text-xs">
            {wizardStep === 1 && (
              <div className="space-y-3">
                <div className="font-bold text-white text-sm">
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
                      className="p-3 text-left rounded-xl bg-slate-950/80 border border-slate-800 hover:border-cyan-500 hover:text-white transition-colors"
                    >
                      <span className="font-semibold text-slate-200 block">{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {wizardStep === 2 && (
              <div className="space-y-3">
                <div className="font-bold text-white text-sm">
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
                      className="p-3 text-left rounded-xl bg-slate-950/80 border border-slate-800 hover:border-cyan-500 hover:text-white transition-colors"
                    >
                      <span className="font-semibold text-slate-200 block">{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {wizardStep === 3 && (
              <div className="space-y-3">
                <div className="font-bold text-white text-sm">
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
                      className="p-3 text-left rounded-xl bg-slate-950/80 border border-slate-800 hover:border-cyan-500 hover:text-white transition-colors"
                    >
                      <span className="font-semibold text-slate-200 block">{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {wizardStep === 4 && (
              <div className="p-4 rounded-xl bg-slate-950 border border-cyan-800/80 space-y-3">
                <div className="flex items-center gap-2 text-cyan-400 font-bold text-sm">
                  <CheckCircle2 className="w-4 h-4" />
                  Diagnostic Recommendation based on your inputs:
                </div>

                <div className="text-slate-300 leading-relaxed space-y-2">
                  {answers.mil === 'blinking' ? (
                    <div className="p-3 rounded-lg bg-red-950/50 border border-red-800 text-red-200">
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
                  className="text-cyan-400 hover:underline font-semibold"
                >
                  Restart Interview ↺
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Search Toolbar & Filter */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-slate-900/80 border border-slate-800">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search symptoms (e.g. shaking, hesitation, gas odor, heater cold)..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-4 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 transition-colors"
          />
        </div>

        <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                selectedCategory === cat
                  ? 'bg-cyan-500 text-slate-950 shadow-md shadow-cyan-500/20'
                  : 'bg-slate-800/80 text-slate-400 hover:text-slate-200'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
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
                  ? 'bg-gradient-to-br from-slate-900 to-[#0e1626] border-cyan-800/80 shadow-xl' 
                  : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
              }`}
            >
              {/* Card Header / Summary */}
              <div 
                onClick={() => setExpandedSymptomId(isExpanded ? null : item.id)}
                className="p-5 flex items-start justify-between gap-4 cursor-pointer"
              >
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                      {item.category}
                    </span>
                    <span className="text-xs text-slate-400">
                      Related Codes: <strong className="font-mono text-cyan-400">{item.relatedDTCs.join(', ')}</strong>
                    </span>
                  </div>

                  <h3 className="text-base font-bold text-white group-hover:text-cyan-300 transition-colors">
                    {item.symptom}
                  </h3>

                  <p className="text-xs text-slate-400 mt-1 line-clamp-2">
                    {item.description}
                  </p>
                </div>

                <button className="p-2 rounded-xl text-slate-400 hover:text-white bg-slate-800/60 shrink-0">
                  {isExpanded ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
                </button>
              </div>

              {/* Expanded Deep-Dive Details */}
              {isExpanded && (
                <div className="px-5 pb-5 pt-2 border-t border-slate-800/80 space-y-5 text-xs text-slate-300 animate-fade-in">
                  
                  {/* 1. What PIDs to Watch on FIXD */}
                  <div>
                    <h4 className="font-bold text-white uppercase tracking-wider text-xs mb-2.5 flex items-center gap-2">
                      <Activity className="w-4 h-4 text-cyan-400" />
                      Live PIDs to Watch in App for this Issue
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                      {item.livePidsToWatch.map((pid, idx) => (
                        <div key={idx} className="p-3 rounded-xl bg-slate-950/80 border border-slate-800">
                          <span className="font-bold text-cyan-400 block mb-1">{pid.pidName}</span>
                          <div className="text-[11px] text-slate-400 mb-1">
                            Normal Spec: <strong className="text-slate-200">{pid.targetRange}</strong>
                          </div>
                          <div className="text-[11px] text-slate-300 leading-relaxed">
                            {pid.whatAbnormalMeans}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* 2. Quick DIY Tests you can do in 5 mins */}
                  <div>
                    <h4 className="font-bold text-white uppercase tracking-wider text-xs mb-2.5 flex items-center gap-2">
                      <Wrench className="w-4 h-4 text-amber-400" />
                      Easy 5-Minute DIY Driveway Tests
                    </h4>
                    <div className="space-y-2">
                      {item.quickTests.map((test, idx) => (
                        <div key={idx} className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <span className="font-bold text-white block">{test.title}</span>
                            <span className="text-slate-400 text-xs">{test.test}</span>
                          </div>
                          <div className="px-3 py-1.5 rounded-lg bg-cyan-950/60 border border-cyan-800/60 text-cyan-300 text-[11px] shrink-0">
                            💡 {test.easyDiyTip}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* 3. Likely Culprits & Cost */}
                  <div>
                    <h4 className="font-bold text-white uppercase tracking-wider text-xs mb-2.5 flex items-center gap-2">
                      <DollarSign className="w-4 h-4 text-emerald-400" />
                      Most Likely Faulty Parts & Replacement Cost
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
                      {item.likelyCulprits.map((c, idx) => (
                        <div key={idx} className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-col justify-between">
                          <div>
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded uppercase border inline-block mb-1.5 ${
                              c.likelihood === 'High' ? 'bg-amber-950 text-amber-400 border-amber-800' : 'bg-slate-800 text-slate-400 border-slate-700'
                            }`}>
                              {c.likelihood} Likelihood
                            </span>
                            <div className="font-semibold text-slate-200 text-xs">{c.part}</div>
                          </div>
                          <div className="font-mono font-bold text-emerald-400 text-sm mt-2 pt-2 border-t border-slate-800/80">
                            {c.estimatedCost}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* 4. Action Button: Inspect Related Code */}
                  <div className="pt-2 flex flex-wrap items-center gap-2">
                    <span className="text-xs text-slate-400">Jump to Full Diagnostic Repair Tree:</span>
                    {item.relatedDTCs.map(code => (
                      <button
                        key={code}
                        onClick={() => handleSelectRelatedCode(code)}
                        className="px-2.5 py-1 rounded-lg bg-cyan-950 text-cyan-300 border border-cyan-800 hover:bg-cyan-900 font-mono font-bold text-xs transition-colors flex items-center gap-1"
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
