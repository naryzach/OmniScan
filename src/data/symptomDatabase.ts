export interface SymptomGuide {
  id: string;
  symptom: string;
  category: 'Engine Performance' | 'Emissions & Odors' | 'Starting & Electrical' | 'Transmission & Drivetrain' | 'Temperature & Cooling';
  description: string;
  relatedDTCs: string[];
  livePidsToWatch: {
    pidName: string;
    targetRange: string;
    whatAbnormalMeans: string;
  }[];
  quickTests: {
    title: string;
    test: string;
    easyDiyTip: string;
  }[];
  likelyCulprits: {
    part: string;
    likelihood: 'High' | 'Medium' | 'Low';
    estimatedCost: string;
  }[];
}

export const SYMPTOM_DATABASE: SymptomGuide[] = [
  {
    id: 'rough-idle-shaking',
    symptom: 'Engine Shakes or Idles Rough at Stoplights',
    category: 'Engine Performance',
    description: 'Vehicle vibrates noticeably or RPM tachometer needle bounces while waiting at red lights or in park, but smooths out when accelerating.',
    relatedDTCs: ['P0300', 'P0301', 'P0302', 'P0303', 'P0304', 'P0171', 'P0505'],
    livePidsToWatch: [
      {
        pidName: 'Short Term Fuel Trim (STFT)',
        targetRange: '-5% to +5%',
        whatAbnormalMeans: 'If above +12%, extra air is leaking into the intake at idle (vacuum leak).'
      },
      {
        pidName: 'Mode 06 Cylinder Misfires',
        targetRange: '0 counts per cylinder',
        whatAbnormalMeans: 'Identifies which cylinder is dropping combustion events before a Check Engine Light even illuminates.'
      },
      {
        pidName: 'Calculated Engine Load',
        targetRange: '15% to 25% at idle in Park',
        whatAbnormalMeans: 'Abnormally high load at idle indicates seized A/C compressor, alternator drag, or stuck throttle body.'
      }
    ],
    quickTests: [
      {
        title: 'Spritz Test for Vacuum Leaks',
        test: 'Gently mist water or throttle cleaner around the intake manifold gaskets and PCV hoses while idling.',
        easyDiyTip: 'If the idle RPM suddenly jumps or smooths out, you just found the exact crack where air is being sucked in!'
      },
      {
        title: 'A/C On vs Off Test',
        test: 'Turn off A/C and climate control. Does the shaking completely disappear?',
        easyDiyTip: 'If vibration stops with A/C off, suspect worn engine mounts (motor mounts) rather than an engine misfire.'
      }
    ],
    likelyCulprits: [
      { part: 'Cracked Vacuum Hose or PCV Tube', likelihood: 'High', estimatedCost: '$15 - $35' },
      { part: 'Worn Spark Plugs or Ignition Coil', likelihood: 'High', estimatedCost: '$40 - $120' },
      { part: 'Dirty Throttle Body / Carbon Buildup', likelihood: 'High', estimatedCost: '$8 (can of cleaner)' },
      { part: 'Collapsed Rubber Engine Motor Mounts', likelihood: 'Medium', estimatedCost: '$80 - $220' }
    ]
  },
  {
    id: 'hesitation-acceleration',
    symptom: 'Hesitation, Stumbling or Bogging When Pressing Gas',
    category: 'Engine Performance',
    description: 'When stepping on the accelerator pedal to merge or pass, the car stumbles, jerks, or hesitates for 1-2 seconds before speeding up.',
    relatedDTCs: ['P0101', 'P0102', 'P0171', 'P2135', 'P0300'],
    livePidsToWatch: [
      {
        pidName: 'Mass Air Flow (MAF)',
        targetRange: 'Idle: 2-5 g/s; WOT: 100-250+ g/s',
        whatAbnormalMeans: 'If MAF does not instantly spike when gas is floored, sensor wire is baked in dust/oil.'
      },
      {
        pidName: 'Throttle Position %',
        targetRange: 'Smooth 10% to 90% curve',
        whatAbnormalMeans: 'Spikes or flat spots indicate a dead track on electronic throttle pedal sensor.'
      },
      {
        pidName: 'Fuel Rail Pressure',
        targetRange: '35 - 60 PSI (Port) or 400 - 2,500 PSI (Direct)',
        whatAbnormalMeans: 'Pressure dipping under throttle indicates a dying fuel pump or clogged fuel filter.'
      }
    ],
    quickTests: [
      {
        title: 'Unplug MAF Sensor Test',
        test: 'With engine off, unplug the MAF sensor wire. Start and drive around the block.',
        easyDiyTip: 'If the hesitation is completely gone with MAF unplugged (engine uses default fuel map), the MAF sensor is dirty or dead.'
      }
    ],
    likelyCulprits: [
      { part: 'Dirty Mass Air Flow (MAF) Sensor', likelihood: 'High', estimatedCost: '$10 for MAF spray' },
      { part: 'Weak Ignition Coil under high combustion pressure', likelihood: 'High', estimatedCost: '$45 - $95' },
      { part: 'Clogged Fuel Filter / Weak Fuel Pump', likelihood: 'Medium', estimatedCost: '$25 - $220' }
    ]
  },
  {
    id: 'gas-smell-evap',
    symptom: 'Gasoline Smell Around the Vehicle or After Fill-up',
    category: 'Emissions & Odors',
    description: 'Faint or strong fuel vapor smell outside the car, particularly after parking in a garage or filling the tank.',
    relatedDTCs: ['P0440', 'P0442', 'P0455', 'P0456'],
    livePidsToWatch: [
      {
        pidName: 'EVAP System Vapor Pressure',
        targetRange: '-0.5 to -2.5 kPa under test',
        whatAbnormalMeans: 'Pressure staying at 0.0 kPa indicates system cannot hold a vacuum seal.'
      },
      {
        pidName: 'Fuel Level Input',
        targetRange: 'Percentage (0 - 100%)',
        whatAbnormalMeans: 'EVAP monitor runs only between 15% and 85% tank level.'
      }
    ],
    quickTests: [
      {
        title: 'Gas Cap Click & Seal Check',
        test: 'Remove gas cap and check if O-ring is dry, cracked, or missing. Clean neck and reinstall tightly until 3 clicks.',
        easyDiyTip: 'Apply a microscopic dab of silicone grease to the gas cap O-ring to improve seal.'
      }
    ],
    likelyCulprits: [
      { part: 'Degraded Fuel Tank Gas Cap Gasket', likelihood: 'High', estimatedCost: '$15 - $25' },
      { part: 'EVAP Canister Vent Solenoid Stuck Open', likelihood: 'High', estimatedCost: '$30 - $60' },
      { part: 'Under-hood EVAP Purge Solenoid', likelihood: 'Medium', estimatedCost: '$35 - $65' }
    ]
  },
  {
    id: 'engine-runs-cold-lukewarm-heater',
    symptom: 'Heater Blows Lukewarm Air / Dash Temp Gauge Stays Low',
    category: 'Temperature & Cooling',
    description: 'Cabin air never gets hot in cold weather, and temperature gauge needle remains hovering near Cold or below middle mark.',
    relatedDTCs: ['P0128', 'P0118', 'P0117'],
    livePidsToWatch: [
      {
        pidName: 'Engine Coolant Temperature',
        targetRange: '190°F to 215°F (88°C to 102°C)',
        whatAbnormalMeans: 'If it plateaus at 155°F - 170°F during highway cruise, thermostat is stuck open.'
      }
    ],
    quickTests: [
      {
        title: 'Upper Radiator Hose Temperature Check',
        test: 'Touch upper radiator hose 3 minutes after a cold start. It should stay ice cold until engine hits 185°F.',
        easyDiyTip: 'If the hose gets warm immediately, coolant is bypassing constantly through a stuck-open thermostat.'
      }
    ],
    likelyCulprits: [
      { part: 'Stuck Open Engine Thermostat', likelihood: 'High', estimatedCost: '$20 - $45' },
      { part: 'Low Engine Coolant Level / Air Pocket', likelihood: 'Medium', estimatedCost: '$18 (coolant top-up)' },
      { part: 'Engine Coolant Temp Sensor Drift', likelihood: 'Low', estimatedCost: '$25 - $50' }
    ]
  },
  {
    id: 'battery-light-flicker-low-voltage',
    symptom: 'Battery Light Flickers / Dim Headlights at Idle',
    category: 'Starting & Electrical',
    description: 'Dashboard battery symbol lights up intermittently, interior dome lights dim at stoplights, or car cranks sluggishly.',
    relatedDTCs: ['P0562', 'U0100'],
    livePidsToWatch: [
      {
        pidName: 'Control Module Voltage (ECU Battery Voltage)',
        targetRange: 'Engine running: 13.8V - 14.6V; Engine off: 12.4V - 12.8V',
        whatAbnormalMeans: 'Below 13.2V while idling means alternator is undercharging or diodes are failing.'
      }
    ],
    quickTests: [
      {
        title: 'Alternator Load Test in Live Telemetry',
        test: 'Watch battery voltage in app. Turn on high beams, rear defroster, and maximum A/C fan.',
        easyDiyTip: 'Healthy alternator will maintain 13.8V+ even under full electrical load. If voltage plunges to 12.2V, alternator is weak.'
      }
    ],
    likelyCulprits: [
      { part: 'Loose / Corroded Battery Terminal Post', likelihood: 'High', estimatedCost: '$3 wire brush' },
      { part: 'Worn Alternator / Brushes / Voltage Regulator', likelihood: 'High', estimatedCost: '$120 - $280' },
      { part: 'Loose or Glazed Serpentine Accessory Belt', likelihood: 'Medium', estimatedCost: '$25 - $45' },
      { part: 'Aged 12V Battery with dead cell', likelihood: 'High', estimatedCost: '$120 - $200' }
    ]
  }
];
