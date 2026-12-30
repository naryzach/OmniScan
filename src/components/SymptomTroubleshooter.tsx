import React, { useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Search, SearchX } from 'lucide-react';
import { SYMPTOM_DATABASE, SymptomGuide } from '../data/symptomDatabase';
import { getDtcInfo } from '../data/dtcDatabase';
import { DTC } from '../types/obd';
import { Button, Card, Chip, Dropdown, EmptyState, SectionTitle } from '../ui/primitives';
import { cn } from '../utils/cn';
import { Answers, QUESTIONS, symptomAdvice } from '../data/symptomAdvice';

interface SymptomTroubleshooterProps {
  onSelectDtc: (dtc: DTC) => void;
}

const CATEGORIES = ['All', ...new Set(SYMPTOM_DATABASE.map(s => s.category))];
const LIKELIHOOD_TONE = { High: 'warn', Medium: 'default', Low: 'default' } as const;

/** For when something feels wrong but there is no code: three questions, or a list to look through. */
export const SymptomTroubleshooter: React.FC<SymptomTroubleshooterProps> = ({ onSelectDtc }) => {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [openId, setOpenId] = useState<string | null>(null);
  const cards = useRef(new Map<string, HTMLDivElement>());

  const term = search.trim().toLowerCase();
  const found = SYMPTOM_DATABASE.filter(s =>
    (category === 'All' || s.category === category)
    && [s.symptom, s.description, ...s.relatedDTCs].some(text => text.toLowerCase().includes(term))
  );

  const showGuide = (id: string) => {
    setSearch('');
    setCategory('All');
    setOpenId(id);
    requestAnimationFrame(() => cards.current.get(id)?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  };

  const openCode = (code: string) => {
    const info = getDtcInfo(code);
    onSelectDtc({ code, type: 'confirmed', description: info.title, severity: info.severity, details: info, lookedUp: true });
  };

  return (
    <div className="space-y-5 pb-4">
      <Questions onShowGuide={showGuide} />

      <div className="space-y-2">
        <SectionTitle>Look through the symptoms</SectionTitle>
        <div className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-sub" />
          <input
            type="search"
            aria-label="Search symptoms"
            placeholder="Shaking, gas smell, P0171…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="h-11 w-full rounded-xl border border-line bg-surface pl-11 pr-3 text-[15px] text-ink placeholder-sub focus:border-accent focus:outline-none"
          />
        </div>
        <Dropdown label="Symptom category" value={category} onChange={setCategory} options={CATEGORIES.map(c => ({ id: c, label: c === 'All' ? 'All categories' : c }))} />
      </div>

      {found.length === 0 && (
        <EmptyState
          icon={<SearchX className="h-6 w-6" />}
          title="Nothing matches"
          text="Try another word, or look in all categories."
          action={<Button size="sm" onClick={() => { setSearch(''); setCategory('All'); }}>Show all symptoms</Button>}
        />
      )}

      <div className="space-y-3">
        {found.map(item => {
          const open = openId === item.id;
          return (
            <div key={item.id} ref={el => { if (el) cards.current.set(item.id, el); else cards.current.delete(item.id); }} className="scroll-mt-2 overflow-hidden rounded-2xl bg-surface">
              <button aria-expanded={open} onClick={() => setOpenId(open ? null : item.id)} className="flex w-full items-start gap-3 px-4 py-3.5 text-left active:bg-surface2">
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-semibold leading-snug text-ink">{item.symptom}</span>
                  <span className={cn('mt-1 block text-sm leading-snug text-sub', !open && 'line-clamp-2')}>{item.description}</span>
                </span>
                <ChevronDown aria-hidden="true" className={cn('mt-0.5 h-5 w-5 shrink-0 text-sub transition-transform', open && 'rotate-180')} />
              </button>
              {open && <Guide item={item} onOpenCode={openCode} />}
            </div>
          );
        })}
      </div>
    </div>
  );
};

const Part: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div>
    <h3 className="mb-2 text-sm font-semibold text-sub">{title}</h3>
    {children}
  </div>
);

const Guide: React.FC<{ item: SymptomGuide; onOpenCode: (code: string) => void }> = ({ item, onOpenCode }) => (
  <div className="animate-fade-in space-y-5 border-t border-line px-4 py-4 text-sm text-ink2">
    <Part title="Readings to watch">
      <div className="space-y-3">
        {item.livePidsToWatch.map(p => (
          <div key={p.pidName}>
            <div className="font-semibold text-ink">{p.pidName}</div>
            <div className="text-sub">Normal: {p.targetRange}</div>
            <p className="mt-0.5">{p.whatAbnormalMeans}</p>
          </div>
        ))}
      </div>
    </Part>

    <Part title="Quick checks you can do">
      <div className="space-y-3">
        {item.quickTests.map(t => (
          <div key={t.title}>
            <div className="font-semibold text-ink">{t.title}</div>
            <p className="mt-0.5">{t.test}</p>
            <p className="mt-1.5 rounded-xl bg-accent/10 px-3 py-2 text-ink">{t.easyDiyTip}</p>
          </div>
        ))}
      </div>
    </Part>

    <Part title="Likely parts and what they cost">
      <div className="divide-y divide-line">
        {item.likelyCulprits.map(c => (
          <div key={c.part} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-ink">{c.part}</span>
              <Chip tone={LIKELIHOOD_TONE[c.likelihood]} className="mt-1">{c.likelihood} likelihood</Chip>
            </span>
            <span className="shrink-0 font-semibold tabular-nums text-ink">{c.estimatedCost}</span>
          </div>
        ))}
      </div>
    </Part>

    <Part title="Codes that go with this">
      <div className="flex flex-wrap gap-2">
        {item.relatedDTCs.map(code => (
          <button key={code} onClick={() => onOpenCode(code)} className="inline-flex h-10 items-center gap-1 rounded-xl bg-surface2 pl-3 pr-2 font-semibold text-accent active:bg-line">
            {code}<ChevronRight aria-hidden="true" className="h-4 w-4" />
          </button>
        ))}
      </div>
    </Part>
  </div>
);

const Questions: React.FC<{ onShowGuide: (id: string) => void }> = ({ onShowGuide }) => {
  /** null: not started. As many answers as questions: show the advice. */
  const [answers, setAnswers] = useState<string[] | null>(null);

  if (!answers) {
    return (
      <Card className="space-y-3">
        <div>
          <div className="text-base font-semibold text-ink">Not sure where to start?</div>
          <p className="mt-0.5 text-sm text-sub">Three questions about what the car does.</p>
        </div>
        <Button variant="primary" block onClick={() => setAnswers([])}>Answer three questions</Button>
      </Card>
    );
  }

  if (answers.length < QUESTIONS.length) {
    const q = QUESTIONS[answers.length];
    return (
      <Card className="space-y-3">
        <div>
          <div className="text-sm text-sub">Question {answers.length + 1} of {QUESTIONS.length}</div>
          <div className="mt-0.5 text-base font-semibold text-ink">{q.text}</div>
        </div>
        <div className="space-y-2">
          {q.options.map(o => <Button key={o.id} block className="justify-start text-left" onClick={() => setAnswers([...answers, o.id])}>{o.label}</Button>)}
        </div>
        <Button variant="ghost" size="sm" className="-ml-3" onClick={() => setAnswers(answers.length ? answers.slice(0, -1) : null)}>Back</Button>
      </Card>
    );
  }

  const [when, engine, light] = answers;
  const advice = symptomAdvice({ when, engine, light } as Answers);
  const guide = SYMPTOM_DATABASE.find(s => s.id === advice.guideId);
  return (
    <Card tone={advice.urgent ? 'bad' : 'info'} className="space-y-3">
      <div>
        <div className={cn('text-base font-semibold', advice.urgent ? 'text-bad' : 'text-ink')}>{advice.title}</div>
        {advice.lines.map(line => <p key={line} className="mt-1.5 text-sm text-ink2">{line}</p>)}
      </div>
      <div className="flex flex-wrap gap-2">
        {guide && <Button size="sm" variant="primary" onClick={() => onShowGuide(guide.id)}>See what to check</Button>}
        <Button size="sm" onClick={() => setAnswers([])}>Start again</Button>
      </div>
    </Card>
  );
};
