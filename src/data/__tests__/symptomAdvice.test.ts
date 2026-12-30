import { describe, it, expect } from 'vitest';
import { Answers, QUESTIONS, symptomAdvice } from '../symptomAdvice';
import { SYMPTOM_DATABASE } from '../symptomDatabase';

const all = QUESTIONS[0].options.flatMap(a => QUESTIONS[1].options.flatMap(b => QUESTIONS[2].options.map(c =>
  ({ when: a.id, engine: b.id, light: c.id }) as Answers)));

describe('symptom questions', () => {
  it('has advice for every combination, with a guide that exists', () => {
    expect(all).toHaveLength(27);
    for (const answers of all) {
      const advice = symptomAdvice(answers);
      expect(advice.title).toBeTruthy();
      expect(advice.lines.every(Boolean)).toBe(true);
      if (advice.guideId) expect(SYMPTOM_DATABASE.map(s => s.id)).toContain(advice.guideId);
    }
  });

  it('uses every answer: changing one changes the advice', () => {
    const base: Answers = { when: 'idle', engine: 'cold', light: 'solid' };
    const text = (a: Answers) => JSON.stringify(symptomAdvice(a));
    for (const other of [{ when: 'accel' }, { engine: 'warm' }, { light: 'off' }] as Partial<Answers>[]) {
      expect(text({ ...base, ...other })).not.toBe(text(base));
    }
  });

  it('says to stop driving when the light flashes, whatever else was answered', () => {
    for (const answers of all) expect(!!symptomAdvice(answers).urgent).toBe(answers.light === 'flashing');
  });
});
