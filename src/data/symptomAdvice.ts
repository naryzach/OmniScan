/** The three questions of the symptom guide, and what the answers point to. */

export interface Answers {
  when: 'idle' | 'accel' | 'cruise';
  engine: 'cold' | 'warm' | 'always';
  light: 'solid' | 'flashing' | 'off';
}

export interface Advice {
  title: string;
  lines: string[];
  /** entry of the symptom list with the checks to do */
  guideId?: string;
  urgent?: boolean;
}

export const QUESTIONS: { text: string; options: { id: string; label: string }[] }[] = [
  {
    text: 'When does it happen?',
    options: [
      { id: 'idle', label: 'Standing still, engine idling' },
      { id: 'accel', label: 'When accelerating' },
      { id: 'cruise', label: 'At a steady speed' },
    ],
  },
  {
    text: 'With a cold or a warm engine?',
    options: [
      { id: 'cold', label: 'Only in the first minutes' },
      { id: 'warm', label: 'Only once it is warm' },
      { id: 'always', label: 'Both' },
    ],
  },
  {
    text: 'What does the check engine light do?',
    options: [
      { id: 'solid', label: 'It is on' },
      { id: 'flashing', label: 'It flashes' },
      { id: 'off', label: 'It is off' },
    ],
  },
];

const WHEN: Record<Answers['when'], Omit<Advice, 'lines'> & { line: string }> = {
  idle: {
    title: 'Most likely an air leak in the intake',
    line: 'A cracked hose or intake boot lets in extra air, which matters most at idle. A dirty throttle body does much the same. Watch Short Term Fuel Trim: above +12% at idle and normal when you rev the engine means a leak.',
    guideId: 'rough-idle-shaking',
  },
  accel: {
    title: 'Most likely an ignition coil or the air flow sensor',
    line: 'A weak coil fails under load. A dirty mass air flow (MAF) sensor misreads the extra air: clean it with MAF sensor spray only.',
    guideId: 'hesitation-acceleration',
  },
  cruise: {
    title: 'Most likely an oxygen sensor or the catalytic converter',
    line: 'Both show up at a steady speed. Look for code P0420, and watch the oxygen sensor readings while you cruise.',
  },
};

const ENGINE: Record<Answers['engine'], string> = {
  cold: 'As it goes away once the engine is warm, also check the coolant temperature reading, and hoses and gaskets that only seal when hot.',
  warm: 'As it starts once the engine is warm, suspect electrical parts first: coils and sensors often fail as they heat up.',
  always: 'As it does not depend on temperature, the readings should show it whenever it happens.',
};

const LIGHT: Record<Exclude<Answers['light'], 'flashing'>, string> = {
  solid: 'The light is on, so the car has stored a code. Read it on the Codes screen before you replace anything.',
  off: 'Scan for codes even with the light off: a pending code shows up before the light does.',
};

export function symptomAdvice({ when, engine, light }: Answers): Advice {
  if (light === 'flashing') {
    return {
      title: 'Stop driving as soon as it is safe',
      lines: [
        'A flashing light means the engine is misfiring badly enough to damage the catalytic converter.',
        'Have the spark plugs and ignition coils checked before you drive on. Codes P0300 to P0308 tell which cylinder it is.',
      ],
      guideId: 'rough-idle-shaking',
      urgent: true,
    };
  }
  const { line, ...rest } = WHEN[when];
  return { ...rest, lines: [line, ENGINE[engine], LIGHT[light]] };
}
