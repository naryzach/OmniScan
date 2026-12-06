import { VehicleProfile } from '../../types/obd';
import { TelemetrySample } from '../storage/sessionStorage';

export interface VehicleBaseline {
  /** Compact summary line printed in the PDF header/profile bar */
  profileLabel: string;
  aspiration: 'na' | 'turbo';
  isDiesel: boolean;
  airflowType: 'map' | 'maf' | 'hybrid';
  smartCharging: 'standard' | 'honda_eld' | 'gm_rvc' | 'euro_ibs';
  isLegacyBus: boolean;
  coolant: {
    normalMinF: number;
    normalMaxF: number;
    warnF: number;
    alertF: number;
    thermostatOpenMinF: number;
  };
  battery: {
    runningWarnMinV: number;
    runningAlertMinV: number;
    runningWarnMaxV: number;
    runningAlertMaxV: number;
    note?: string;
  };
  rpm: {
    idleMin: number;
    idleMax: number;
    warnPeak: number;
    alertPeak: number;
    idleStdDevWarn: number;
  };
  map: {
    idleMinKpa: number;
    idleMaxKpa: number;
    maxNormalKpa: number;
  };
  fuelTrim: {
    warnPct: number;
    alertPct: number;
    peakAlertPct: number;
  };
  intakeAirWarnF: number;
  knownQuirks: string[];
}

/**
 * Derives vehicle-tuned diagnostic baselines and engineering thresholds from VIN/profile
 * metadata (make, model, year, engine, protocol) and observed sensor presence.
 */
export function getVehicleBaseline(
  vehicle: VehicleProfile,
  samples: TelemetrySample[] = []
): VehicleBaseline {
  const make = (vehicle.make || '').toLowerCase();
  const model = (vehicle.model || '').toLowerCase();
  const engine = (vehicle.engine || '').toLowerCase();
  const trim = (vehicle.trim || '').toLowerCase();
  const protocol = (vehicle.protocol || '').toLowerCase();
  const year = parseInt(vehicle.year || '', 10) || 0;
  const combinedText = `${make} ${model} ${engine} ${trim}`;

  const isLegacyBus = /9141|kwp|14230|j1850|pwm|vpw/.test(protocol);
  const isDiesel = /\b(diesel|tdi|power\s?stroke|duramax|cummins|cdi|bluetec|ecodiesel)\b/.test(combinedText);
  const isTurbo =
    isDiesel ||
    /\b(turbo|ecoboost|tsi|tfsi|wrx|sti|gti|mazdaspeed|kompressor|supercharged|biturbo|twin\s?turbo)\b/.test(combinedText) ||
    /\b\d\.\d\s?t\b/.test(combinedText);
  const isV8OrTruck =
    /\b(v8|8-cyl|v10|v12|5\.\d+l|6\.\d+l|silverado|sierra|tahoe|suburban|yukon|f-?150|f-?250|f-?350|ram\s?1500|tundra|titan|expedition)\b/.test(
      combinedText
    );
  const isV6 = /\b(v6|6-cyl|3\.\d+l|2\.7l|2\.8l)\b/.test(combinedText) && !isV8OrTruck;

  const isHondaAcura = /\b(honda|acura)\b/.test(make);
  const isToyotaLexus = /\b(toyota|lexus|scion)\b/.test(make);
  const isGm = /\b(chevrolet|chevy|gmc|buick|cadillac|pontiac|saturn|oldsmobile)\b/.test(make);
  const isEuro = /\b(bmw|mini|mercedes|audi|volkswagen|vw|porsche|volvo)\b/.test(make);
  const isSubaru = /\bsubaru\b/.test(make);

  // Detect actual MAF vs MAP availability from recorded data when present
  const hasMafData = samples.some(s => typeof s.mafGramsSec === 'number' && s.mafGramsSec > 0);
  const hasMapData = samples.some(s => typeof s.mapKpa === 'number' && s.mapKpa > 0);

  let airflowType: VehicleBaseline['airflowType'] = 'hybrid';
  if (hasMafData && hasMapData) airflowType = 'hybrid';
  else if (hasMafData) airflowType = 'maf';
  else if (hasMapData) airflowType = 'map';
  else if (isHondaAcura && year > 0 && year <= 2005) airflowType = 'map';
  else if (isToyotaLexus || isSubaru) airflowType = 'maf';

  let smartCharging: VehicleBaseline['smartCharging'] = 'standard';
  const knownQuirks: string[] = [];

  // Default baseline (standard NA gasoline passenger car)
  const coolant = {
    normalMinF: 180,
    normalMaxF: 210,
    warnF: 214,
    alertF: 226,
    thermostatOpenMinF: 165,
  };

  const battery: VehicleBaseline['battery'] = {
    runningWarnMinV: 12.8,
    runningAlertMinV: 12.0,
    runningWarnMaxV: 14.8,
    runningAlertMaxV: 15.1,
  };

  const rpm = {
    idleMin: isV8OrTruck ? 520 : 600,
    idleMax: isV8OrTruck ? 720 : 800,
    warnPeak: isDiesel ? 3800 : isV8OrTruck ? 5200 : 5800,
    alertPeak: isDiesel ? 4400 : isV8OrTruck ? 5800 : 6500,
    idleStdDevWarn: 130,
  };

  const map = {
    idleMinKpa: 24,
    idleMaxKpa: 42,
    maxNormalKpa: isTurbo ? 255 : 105,
  };

  const fuelTrim = {
    warnPct: 10,
    alertPct: 15,
    peakAlertPct: 25,
  };

  let intakeAirWarnF = isTurbo ? 150 : 140;

  // ---- Make / Platform Specific Tuning -----------------------------------------------------
  if (isHondaAcura) {
    const isHighRevHonda = /\b(si|type[\s-]?r|type[\s-]?s|s2000|gs-?r)\b/.test(combinedText);
    rpm.idleMin = 620;
    rpm.idleMax = 780;
    rpm.warnPeak = isHighRevHonda ? 7200 : isV6 ? 5900 : 6100;
    rpm.alertPeak = isHighRevHonda ? 8000 : isV6 ? 6600 : 6800;
    map.idleMinKpa = 22;
    map.idleMaxKpa = 38;

    if (year === 0 || year >= 2001) {
      smartCharging = 'honda_eld';
      battery.runningWarnMinV = 12.2;
      battery.runningAlertMinV = 11.8;
      battery.note = 'Honda ELD smart charging intentionally drops to 12.4-12.8V at low-load cruise.';
      knownQuirks.push('Honda ELD smart charging: 12.4-12.8V during low-load cruise is normal when headlights/A/C are off.');
    }
    if (year > 0 && year <= 2005 && !isV6) {
      knownQuirks.push('Speed-density (MAP-based) Honda engine: no factory MAF sensor; MAP & O2 sensors govern fueling.');
    }
    if (model.includes('civic') && year >= 2001 && year <= 2005) {
      coolant.warnF = 212;
      coolant.alertF = 224;
      knownQuirks.push('7th-gen Civic (D17) cooling note: keep peak coolant <= 212 F; sustained overheating risks head gasket wear.');
    }
  } else if (isEuro) {
    if (year === 0 || year >= 2004) {
      coolant.normalMinF = 185;
      coolant.normalMaxF = 218;
      coolant.warnF = 224;
      coolant.alertF = 235;
      knownQuirks.push('Map-controlled European thermostat: light-load cruise temps up to 218 F can be normal by design.');
    }
    if (year >= 2008) {
      smartCharging = 'euro_ibs';
      battery.runningWarnMinV = 12.4;
      battery.note = 'Intelligent Battery Sensor (IBS) dynamically varies alternator output (12.6-14.8V).';
    }
  } else if (isGm) {
    if (year === 0 || year >= 2005) {
      smartCharging = 'gm_rvc';
      battery.runningWarnMinV = 12.3;
      battery.note = 'GM RVC smart charging can drop to 12.5-12.8V on steady highway cruise.';
      knownQuirks.push('GM Regulated Voltage Control (RVC): cruising voltage near 12.5-12.8V is normal under low electrical load.');
    }
  } else if (isToyotaLexus) {
    coolant.normalMinF = 180;
    coolant.normalMaxF = 208;
    coolant.warnF = 214;
    coolant.alertF = 225;
    rpm.idleMin = 580;
    rpm.idleMax = 760;
  } else if (isSubaru) {
    rpm.idleMin = 620;
    rpm.idleMax = 780;
    if (isTurbo) {
      intakeAirWarnF = 155;
      knownQuirks.push('Turbo Subaru top-mount intercooler: intake air temps spike at slow traffic/idle and drop on cruise.');
    }
  }

  if (isLegacyBus) {
    knownQuirks.push(`Legacy ${vehicle.protocol} OBD-II bus: lower polling rate and fewer optional PIDs are normal.`);
  }

  // Compose compact, readable profile summary tag for the PDF
  const vehName = [vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(' ') || 'Generic OBD-II';
  const tags: string[] = [
    isDiesel ? 'Diesel' : isTurbo ? 'Turbo' : 'NA',
    airflowType === 'map' ? 'MAP' : airflowType === 'maf' ? 'MAF' : 'MAF+MAP',
  ];
  if (smartCharging === 'honda_eld') tags.push('Honda ELD');
  else if (smartCharging === 'gm_rvc') tags.push('GM RVC');
  else if (smartCharging === 'euro_ibs') tags.push('Euro IBS');
  tags.push(`Idle ${rpm.idleMin}-${rpm.idleMax} RPM`);
  tags.push(`Coolant <=${coolant.normalMaxF}F`);

  return {
    profileLabel: `${vehName} (${tags.join(' | ')})`,
    aspiration: isTurbo ? 'turbo' : 'na',
    isDiesel,
    airflowType,
    smartCharging,
    isLegacyBus,
    coolant,
    battery,
    rpm,
    map,
    fuelTrim,
    intakeAirWarnF,
    knownQuirks,
  };
}
