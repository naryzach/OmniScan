import { DetailedDiagnosticInfo, CodeSeverity } from '../types/obd';

export const DTC_DATABASE: Record<string, DetailedDiagnosticInfo> = {
  P0171: {
    code: 'P0171',
    title: 'System Too Lean (Bank 1)',
    category: 'Powertrain',
    subsystem: 'Fuel and Air Metering',
    severity: 'moderate',
    safeToDrive: true,
    safeToDriveDetails: 'Safe for short commutes to auto shop or home. Avoid aggressive acceleration, heavy towing, or high-speed highway driving, as prolonged lean running increases combustion temperatures and can damage the catalytic converter or pistons.',
    symptoms: [
      'Check Engine Light illuminated (MIL on)',
      'Engine hesitation, stumbling, or lack of power when accelerating',
      'Rough or fluctuating idle speed',
      'Hissing or sucking noise from engine bay (vacuum leak)',
      'Hard starting when engine is cold',
      'Decreased fuel economy'
    ],
    possibleCauses: [
      {
        cause: 'Vacuum leak (cracked intake boot, PCV hose, or intake manifold gasket)',
        probability: 'Very Common',
        difficultyToCheck: 'Easy'
      },
      {
        cause: 'Dirty or contaminated Mass Air Flow (MAF) sensor wire',
        probability: 'Very Common',
        difficultyToCheck: 'Easy'
      },
      {
        cause: 'Stuck open EVAP purge valve sucking vapor/air uncontrolled',
        probability: 'Common',
        difficultyToCheck: 'Moderate'
      },
      {
        cause: 'Weak fuel pump or clogged fuel filter causing low rail pressure',
        probability: 'Less Common',
        difficultyToCheck: 'Advanced'
      },
      {
        cause: 'Clogged or faulty fuel injectors on Bank 1',
        probability: 'Less Common',
        difficultyToCheck: 'Moderate'
      },
      {
        cause: 'Exhaust leak upstream of the primary oxygen sensor',
        probability: 'Less Common',
        difficultyToCheck: 'Moderate'
      }
    ],
    diagnosticSteps: [
      {
        step: 1,
        title: 'Check Short-Term & Long-Term Fuel Trims',
        instruction: 'In the Live Telemetry tab, check STFT and LTFT on Bank 1 at idle. If LTFT is above +10% to +20%, the ECU is dumping extra fuel to compensate for unmetered air.',
        expectedResult: 'Combined fuel trims (STFT + LTFT) should be between -5% and +5%.',
        ifFails: 'If trims drop toward 0% when revved to 2,500 RPM, it is almost certainly a vacuum leak. If trims stay high at 2,500 RPM, suspect a dirty MAF or low fuel pressure.'
      },
      {
        step: 2,
        title: 'Visual Vacuum Hose & Intake Boot Inspection',
        instruction: 'Inspect the accordion rubber intake hose between the air filter box and the throttle body. Bend it gently to look for dry-rot cracks or loose hose clamps.',
        expectedResult: 'Hoses should be soft, pliable, and free of cracks or loose barbs.',
        ifFails: 'Replace cracked hose or re-tighten hose clamp with a flathead screwdriver.'
      },
      {
        step: 3,
        title: 'Clean the Mass Air Flow (MAF) Sensor',
        instruction: 'Remove the 2 screws holding the MAF sensor on the intake tube. Spray the fine sensor wire gently with dedicated MAF Sensor Cleaner spray (do not touch with fingers or cotton swab). Let it dry 10 minutes and reinstall.',
        expectedResult: 'MAF sensor wires should look silver and shiny with zero lint or oil buildup.',
        ifFails: 'If cleaning changes nothing and MAF g/s reading stays lower than engine displacement (e.g. 2.0L engine should read ~2.0 g/s at idle), consider replacing MAF.'
      },
      {
        step: 4,
        title: 'Inspect EVAP Purge Solenoid',
        instruction: 'Unplug the electrical connector to the purge valve while engine idles. Disconnect the vacuum line going to the intake and feel for suction on the port.',
        expectedResult: 'With the purge valve disconnected or de-energized, there should be zero vacuum suction.',
        ifFails: 'If you feel vacuum sucking into the intake, the valve is stuck open and leaking air into the manifold. Replace purge valve.'
      }
    ],
    repairGuide: {
      diySummary: 'Over 70% of P0171 codes are resolved at home with a $10 can of MAF cleaner, a $15 replacement PCV hose, or tightening a loose intake clamp.',
      toolsNeeded: ['Phillips screwdriver', 'Flathead screwdriver', 'MAF Cleaner spray', 'Carb/Intake cleaner or smoke machine'],
      diyDifficulty: 2,
      estimatedTime: '20 - 45 minutes',
      estimatedPartsCost: '$10 - $65',
      estimatedShopCost: '$180 - $380',
      riskIfIgnored: 'Running lean causes elevated cylinder temperatures that can burn exhaust valves, melt spark plug electrodes, and eventually destroy the catalytic converter ($1,200+).',
      recommendedParts: ['CRC Mass Air Flow Cleaner', 'PCV Breather Hose', 'Intake Manifold Gasket Set']
    }
  },

  P0300: {
    code: 'P0300',
    title: 'Random / Multiple Cylinder Misfire Detected',
    category: 'Powertrain',
    subsystem: 'Ignition System or Misfire',
    severity: 'critical',
    safeToDrive: false,
    safeToDriveDetails: 'CAUTION: If the Check Engine Light is BLINKING or FLASHING, pull over safely immediately and shut down the engine! A flashing CEL indicates raw unburned fuel is entering the exhaust and will melt your catalytic converter within minutes.',
    symptoms: [
      'Flashing Check Engine Light under acceleration or load',
      'Noticeable engine jerking, shuddering, or violent shaking at stoplights',
      'Severe loss of engine power and sluggish throttle response',
      'Strong sulfur or unburned gasoline odor from the exhaust',
      'Engine may stall at low speeds or difficult to start'
    ],
    possibleCauses: [
      {
        cause: 'Worn, fouled, or improperly gapped spark plugs across multiple cylinders',
        probability: 'Very Common',
        difficultyToCheck: 'Moderate'
      },
      {
        cause: 'Failing ignition coil packs or damaged ignition wire set',
        probability: 'Very Common',
        difficultyToCheck: 'Moderate'
      },
      {
        cause: 'Severe intake vacuum leak leaning out multiple cylinders',
        probability: 'Common',
        difficultyToCheck: 'Easy'
      },
      {
        cause: 'Low fuel pressure (failing fuel pump or clogged fuel filter)',
        probability: 'Common',
        difficultyToCheck: 'Advanced'
      },
      {
        cause: 'Contaminated fuel (water or low octane in fuel tank)',
        probability: 'Less Common',
        difficultyToCheck: 'Moderate'
      },
      {
        cause: 'Low engine cylinder compression or jumped timing chain/belt',
        probability: 'Less Common',
        difficultyToCheck: 'Advanced'
      }
    ],
    diagnosticSteps: [
      {
        step: 1,
        title: 'Check Mode 06 Live Misfire Counters',
        instruction: 'Open the Mode 06 Diagnostics tab in this app to see individual cylinder misfire counters. Identify if all cylinders are misfiring equally or if one cylinder is causing 90% of the counts.',
        expectedResult: 'Misfire counts should stay at 0 per 1,000 engine revolutions.',
        ifFails: 'If misfires isolate to Cylinder 1, 2, 3, or 4, diagnose that specific cylinder coil and plug first.'
      },
      {
        step: 2,
        title: 'Inspect Spark Plugs and Coil Boots',
        instruction: 'Remove ignition coils and spark plugs. Check for oil contamination from a leaking valve cover gasket tube seal, black carbon fouling, or excessive electrode wear.',
        expectedResult: 'Plug electrodes should have a light tan or grayish powder coating with clean ceramic insulators.',
        ifFails: 'Replace spark plugs if gap is worn beyond factory spec (usually 0.035 - 0.044 in) or covered in wet fuel/oil.'
      },
      {
        step: 3,
        title: 'Verify Fuel Pressure & Battery Voltage',
        instruction: 'Check vehicle battery voltage in Live Telemetry. If below 12.0V or alternator is under 13.2V, weak spark can induce random misfires.',
        expectedResult: 'Alternator charging voltage should be 13.8V - 14.5V with engine running.',
        ifFails: 'Test battery and charging system; hook up a fuel pressure gauge to the fuel rail test port.'
      }
    ],
    repairGuide: {
      diySummary: 'Replace all spark plugs and inspect ignition coils. If coils have white heat tracking lines or torn rubber boots, replace them.',
      toolsNeeded: ['5/8" or 14mm Spark plug socket', 'Torque wrench', 'Spark plug gap gauge', 'Ratchet extension'],
      diyDifficulty: 3,
      estimatedTime: '45 - 90 minutes',
      estimatedPartsCost: '$30 - $160 (set of plugs & coils)',
      estimatedShopCost: '$250 - $650',
      riskIfIgnored: 'Raw fuel entering the exhaust will overheat the catalytic converter honeycomb to over 1,800°F, melting the substrate and permanently ruining the exhaust ($1,500+).',
      recommendedParts: ['Iridium Spark Plugs (NGK or Denso OEM)', 'Ignition Coil Pack Set']
    }
  },

  P0301: {
    code: 'P0301',
    title: 'Cylinder 1 Misfire Detected',
    category: 'Powertrain',
    subsystem: 'Ignition System or Misfire',
    severity: 'critical',
    safeToDrive: false,
    safeToDriveDetails: 'Do not drive if Check Engine light is blinking! If steady, you can limp home or to a nearby repair shop at low speeds. Avoid high loads and high RPM.',
    symptoms: [
      'Engine shakes or stumbles noticeably, particularly under acceleration',
      'CEL blinking or illuminated steady',
      'Exhaust note sounds uneven ("putt-putt" rhythmic thumping)',
      'Hesitation when pressing gas pedal'
    ],
    possibleCauses: [
      {
        cause: 'Failed ignition coil on Cylinder 1',
        probability: 'Very Common',
        difficultyToCheck: 'Easy'
      },
      {
        cause: 'Fouled, worn, or cracked spark plug in Cylinder 1',
        probability: 'Very Common',
        difficultyToCheck: 'Easy'
      },
      {
        cause: 'Clogged or defective Cylinder 1 fuel injector',
        probability: 'Less Common',
        difficultyToCheck: 'Moderate'
      },
      {
        cause: 'Oil leaking into spark plug well from valve cover tube seal',
        probability: 'Common',
        difficultyToCheck: 'Easy'
      },
      {
        cause: 'Low cylinder compression (burned valve, blown head gasket, or piston ring wear)',
        probability: 'Less Common',
        difficultyToCheck: 'Advanced'
      }
    ],
    diagnosticSteps: [
      {
        step: 1,
        title: 'The Famous "Coil Swap" Test (Quickest Diagnosis)',
        instruction: 'Swap the ignition coil from Cylinder 1 with the coil from Cylinder 2. Clear codes in this app using Mode 04. Start the engine and drive for 2 minutes until code returns.',
        expectedResult: 'If the misfire moves to Cylinder 2 (code becomes P0302), you have 100% confirmed a bad ignition coil!',
        ifFails: 'If the misfire remains on Cylinder 1 (P0301), the coil is fine. Pull the spark plug on Cylinder 1 next.'
      },
      {
        step: 2,
        title: 'Spark Plug Swap Test',
        instruction: 'Pull the spark plug from Cylinder 1 and move it to Cylinder 3. Does code change to P0303?',
        expectedResult: 'If the code follows the plug, simply replace the spark plug ($8-$12 fix).',
        ifFails: 'If code still stays on Cylinder 1, test the fuel injector and perform a compression test.'
      }
    ],
    repairGuide: {
      diySummary: 'Swap the coil to cylinder 2 to confirm. If confirmed, replacing an ignition coil requires only 1 bolt (usually 10mm) and 5 minutes of work.',
      toolsNeeded: ['10mm socket', 'Spark plug socket', 'Torque wrench'],
      diyDifficulty: 2,
      estimatedTime: '15 - 30 minutes',
      estimatedPartsCost: '$35 - $85',
      estimatedShopCost: '$160 - $280',
      riskIfIgnored: 'Catalytic converter meltdown and raw fuel washing engine oil off cylinder walls, accelerating piston wear.',
      recommendedParts: ['OEM Ignition Coil (Denso / Bosch / Motorcraft)', 'OEM Iridium Spark Plug']
    }
  },

  P0420: {
    code: 'P0420',
    title: 'Catalyst System Efficiency Below Threshold (Bank 1)',
    category: 'Powertrain',
    subsystem: 'Auxiliary Emission Controls',
    severity: 'moderate',
    safeToDrive: true,
    safeToDriveDetails: 'Yes, vehicle is safe to drive normally. The engine is not in imminent danger, but your emissions are elevated and the vehicle will FAIL state emissions inspection.',
    symptoms: [
      'Check Engine Light illuminated (often with zero noticeable driving symptoms)',
      'Slight drop in fuel economy',
      'Rotten egg / sulfur smell from exhaust under heavy load',
      'Lack of passing power if catalytic converter is physically clogged'
    ],
    possibleCauses: [
      {
        cause: 'Exhaust leak near or between upstream and downstream oxygen sensors',
        probability: 'Common',
        difficultyToCheck: 'Easy'
      },
      {
        cause: 'Worn or degraded catalytic converter substrate',
        probability: 'Very Common',
        difficultyToCheck: 'Moderate'
      },
      {
        cause: 'Degraded or slow downstream oxygen sensor (Bank 1 Sensor 2)',
        probability: 'Common',
        difficultyToCheck: 'Moderate'
      },
      {
        cause: 'Prior engine misfire or rich fuel condition that fouled the cat catalyst',
        probability: 'Common',
        difficultyToCheck: 'Moderate'
      }
    ],
    diagnosticSteps: [
      {
        step: 1,
        title: 'Inspect Live O2 Sensor Waveforms',
        instruction: 'In the Live Telemetry tab, warm up engine fully to 195°F and hold engine at 2,000 RPM. Compare Sensor 1 (upstream) vs Sensor 2 (downstream).',
        expectedResult: 'Sensor 1 should oscillate rapidly between 0.1V and 0.9V. Sensor 2 should stay flat and steady around 0.6V to 0.7V.',
        ifFails: 'If Sensor 2 is oscillating rapidly like a mirror of Sensor 1, the catalytic converter has lost oxygen storage capability.'
      },
      {
        step: 2,
        title: 'Check for Exhaust Leaks',
        instruction: 'With car on ramps and engine running, listen and feel (carefully without touching hot pipes) for exhaust puffing around exhaust manifold flange, flex pipe, or O2 sensor bungs.',
        expectedResult: 'Zero exhaust leaks upstream of or near the converter.',
        ifFails: 'Fixing an exhaust donut gasket or welding a crack can fix P0420 without buying a new converter!'
      }
    ],
    repairGuide: {
      diySummary: 'First fix any underlying exhaust leaks or misfires. If the converter is truly worn, bolt-on direct-fit catalytic converters can be installed with basic hand tools.',
      toolsNeeded: ['Ramps/Jack stands', 'Penetrating oil (PB Blaster)', 'O2 sensor socket', 'Socket set'],
      diyDifficulty: 3,
      estimatedTime: '1 - 2 hours',
      estimatedPartsCost: '$150 - $450 (direct fit)',
      estimatedShopCost: '$650 - $1,800',
      riskIfIgnored: 'Emissions inspection failure. If converter disintegrates internally, ceramic dust can get sucked back into cylinders on deceleration on certain engines (e.g. Nissan QR25).',
      recommendedParts: ['Direct-Fit Catalytic Converter (Walker / MagnaFlow)', 'Downstream O2 Sensor']
    }
  },

  P0442: {
    code: 'P0442',
    title: 'EVAP System Leak Detected (Small Leak - 0.040")',
    category: 'Powertrain',
    subsystem: 'Auxiliary Emission Controls',
    severity: 'minor',
    safeToDrive: true,
    safeToDriveDetails: 'Completely safe to drive. This is an evaporative emissions issue where gasoline vapors are escaping into the atmosphere. No danger to engine reliability.',
    symptoms: [
      'Check Engine Light on',
      'Occasional faint gasoline smell near rear quarter panel or gas door',
      'No loss of engine performance or fuel mileage'
    ],
    possibleCauses: [
      {
        cause: 'Loose, cracked, or degraded fuel tank gas cap O-ring seal',
        probability: 'Very Common',
        difficultyToCheck: 'Easy'
      },
      {
        cause: 'Corroded or dirty fuel filler neck lip where gas cap seals',
        probability: 'Common',
        difficultyToCheck: 'Easy'
      },
      {
        cause: 'Failing EVAP vent valve solenoid (near fuel tank or canister)',
        probability: 'Common',
        difficultyToCheck: 'Moderate'
      },
      {
        cause: 'Failing EVAP purge solenoid valve (under the hood)',
        probability: 'Common',
        difficultyToCheck: 'Easy'
      },
      {
        cause: 'Small hairline crack in EVAP nylon vapor lines',
        probability: 'Less Common',
        difficultyToCheck: 'Moderate'
      }
    ],
    diagnosticSteps: [
      {
        step: 1,
        title: 'Inspect & Clean the Gas Cap Seal',
        instruction: 'Remove the gas cap. Inspect the black rubber gasket for cracks, drying, or grit. Wipe the metal lip of the fuel filler neck with a clean microfiber cloth. Tighten the gas cap until it clicks 3 times.',
        expectedResult: 'Gasket should be smooth, supple, and click tightly into place.',
        ifFails: 'Replace gas cap with a new genuine OEM cap ($15 - $25).'
      },
      {
        step: 2,
        title: 'Check EVAP Purge Solenoid Seal',
        instruction: 'Remove the under-hood purge valve and try to blow through it by mouth with no power connected.',
        expectedResult: 'Purge valve should be airtight when unpowered.',
        ifFails: 'If you can blow air through it, the internal valve seat is degraded. Replace purge valve ($25-$45).'
      }
    ],
    repairGuide: {
      diySummary: '80% of small EVAP leaks are fixed by wiping the filler neck clean or buying a new OEM gas cap. The remaining are usually the purge or vent solenoid.',
      toolsNeeded: ['Clean rag', 'Flathead screwdriver (if removing valve)'],
      diyDifficulty: 1,
      estimatedTime: '5 - 15 minutes',
      estimatedPartsCost: '$15 - $50',
      estimatedShopCost: '$150 - $280',
      riskIfIgnored: 'Car will not pass state emissions inspection. Gasoline vapors vent into the atmosphere.',
      recommendedParts: ['OEM Locking/Replacement Gas Cap', 'Dorman / OEM EVAP Purge Solenoid']
    }
  },

  P0455: {
    code: 'P0455',
    title: 'EVAP System Leak Detected (Gross Leak / No Flow)',
    category: 'Powertrain',
    subsystem: 'Auxiliary Emission Controls',
    severity: 'minor',
    safeToDrive: true,
    safeToDriveDetails: 'Safe to drive. A gross leak means a large opening exists in the EVAP system, such as a missing gas cap or disconnected vapor line.',
    symptoms: [
      'Check Engine Light on',
      'Gas cap warning light or "CHECK FUEL CAP" message on gauge cluster',
      'Gasoline smell near gas cap or rear of vehicle'
    ],
    possibleCauses: [
      {
        cause: 'Gas cap left off, cross-threaded, or seal completely missing',
        probability: 'Very Common',
        difficultyToCheck: 'Easy'
      },
      {
        cause: 'EVAP vent solenoid stuck wide open or electrical connector unplugged',
        probability: 'Common',
        difficultyToCheck: 'Moderate'
      },
      {
        cause: 'Disconnected or fractured EVAP vapor line near tank or charcoal canister',
        probability: 'Common',
        difficultyToCheck: 'Moderate'
      }
    ],
    diagnosticSteps: [
      {
        step: 1,
        title: 'Inspect Gas Cap',
        instruction: 'Verify gas cap is present and tightly closed.',
        expectedResult: 'Cap is clicked shut tightly.',
        ifFails: 'Reinstall or replace missing gas cap.'
      },
      {
        step: 2,
        title: 'Inspect Charcoal Canister Lines',
        instruction: 'Look under the vehicle near the rear fuel tank. Check if a rubber line has slipped off the charcoal canister or vent valve.',
        expectedResult: 'All vapor hoses should be securely connected with spring clamps.',
        ifFails: 'Reattach disconnected hose or replace rusted hose clamp.'
      }
    ],
    repairGuide: {
      diySummary: 'Check gas cap first. If cap is tight, inspect under car near gas tank for a detached vapor hose.',
      toolsNeeded: ['Flashlight', 'Pliers'],
      diyDifficulty: 1,
      estimatedTime: '10 minutes',
      estimatedPartsCost: '$15 - $45',
      estimatedShopCost: '$120 - $250',
      riskIfIgnored: 'Emissions inspection failure.',
      recommendedParts: ['OEM Gas Cap', 'Vapor Canister Vent Solenoid']
    }
  },

  P0128: {
    code: 'P0128',
    title: 'Coolant Thermostat (Coolant Temp Below Regulating Temperature)',
    category: 'Powertrain',
    subsystem: 'Fuel and Air Metering',
    severity: 'moderate',
    safeToDrive: true,
    safeToDriveDetails: 'Vehicle is drivable, but the engine is running too cold because the thermostat is stuck open. Cabin heater output may be lukewarm.',
    symptoms: [
      'Engine takes abnormally long time to reach normal operating temperature (195°F / 90°C)',
      'Temperature gauge on dashboard stays near "Cold" or lower than normal',
      'Cabin heater blows lukewarm or cool air on cold days',
      'Slight decrease in fuel mileage (ECU remains in open-loop warm-up enrichment)'
    ],
    possibleCauses: [
      {
        cause: 'Thermostat stuck open or opening prematurely',
        probability: 'Very Common',
        difficultyToCheck: 'Moderate'
      },
      {
        cause: 'Low engine coolant level allowing air pockets at the temp sensor',
        probability: 'Common',
        difficultyToCheck: 'Easy'
      },
      {
        cause: 'Engine Coolant Temperature (ECT) sensor reading inaccurately',
        probability: 'Less Common',
        difficultyToCheck: 'Moderate'
      },
      {
        cause: 'Radiator cooling fan running continuously at high speed',
        probability: 'Less Common',
        difficultyToCheck: 'Easy'
      }
    ],
    diagnosticSteps: [
      {
        step: 1,
        title: 'Check Coolant Temp Sensor in Live Telemetry',
        instruction: 'Drive vehicle for 10-15 minutes while monitoring Coolant Temp in this app. Does it climb steadily to at least 185°F - 200°F (85°C - 93°C)?',
        expectedResult: 'Operating temp should reach 190°F+ within 8-10 minutes of driving.',
        ifFails: 'If it plateaus at 160°F - 175°F while cruising on the highway, the thermostat is stuck open.'
      },
      {
        step: 2,
        title: 'Check Upper Radiator Hose Warmup',
        instruction: 'Start a cold engine. Immediately touch the upper radiator hose. It should stay completely cold for the first 5 minutes until the thermostat snaps open.',
        expectedResult: 'Upper radiator hose stays cold until engine reaches 185°F, then gets hot quickly.',
        ifFails: 'If the hose gets warm immediately from the moment you start the engine, the thermostat is stuck open and allowing continuous bypass flow.'
      }
    ],
    repairGuide: {
      diySummary: 'Drain 1 gallon of coolant, remove 2-3 bolts holding thermostat housing, insert new thermostat and rubber gasket, refill coolant and burp air.',
      toolsNeeded: ['Drain pan', '10mm/12mm socket', 'Funnel', 'Coolant bleeder kit'],
      diyDifficulty: 2,
      estimatedTime: '45 - 60 minutes',
      estimatedPartsCost: '$18 - $40 (Thermostat & Coolant)',
      estimatedShopCost: '$180 - $350',
      riskIfIgnored: 'Engine never enters closed-loop fuel control, causing excess fuel consumption, carbon buildup on valves, and premature spark plug fouling.',
      recommendedParts: ['Stant / MotoRad / OEM Thermostat & Gasket', '50/50 Prediluted OEM Coolant']
    }
  },

  P0113: {
    code: 'P0113',
    title: 'Intake Air Temperature (IAT) Sensor 1 Circuit High',
    category: 'Powertrain',
    subsystem: 'Fuel and Air Metering',
    severity: 'minor',
    safeToDrive: true,
    safeToDriveDetails: 'Safe to drive. Engine may experience slightly delayed start or slight loss of fuel efficiency.',
    symptoms: [
      'Check Engine Light on',
      'Slightly rich fuel mixture when warm',
      'Hard starting in extreme cold or extreme heat',
      'Live telemetry IAT shows extreme -40°F reading (indicates open circuit)'
    ],
    possibleCauses: [
      {
        cause: 'IAT sensor connector unplugged or damaged harness wire',
        probability: 'Very Common',
        difficultyToCheck: 'Easy'
      },
      {
        cause: 'Faulty IAT sensor (often integrated into the MAF sensor)',
        probability: 'Common',
        difficultyToCheck: 'Easy'
      },
      {
        cause: 'Dirty or corroded connector terminals',
        probability: 'Common',
        difficultyToCheck: 'Easy'
      }
    ],
    diagnosticSteps: [
      {
        step: 1,
        title: 'Check Live IAT Reading',
        instruction: 'Look at Intake Air Temp in this app. If it reads exactly -40°F (-40°C), this is the hallmark signature of an open circuit or unplugged connector.',
        expectedResult: 'IAT should read close to outside ambient temperature before engine startup.',
        ifFails: 'Inspect the wiring harness connector at the MAF/IAT sensor on the intake tube.'
      }
    ],
    repairGuide: {
      diySummary: 'Inspect and re-seat connector. If wiring is intact, replace the IAT or combined MAF sensor.',
      toolsNeeded: ['Screwdriver or Torx bit'],
      diyDifficulty: 1,
      estimatedTime: '15 minutes',
      estimatedPartsCost: '$20 - $70',
      estimatedShopCost: '$120 - $220',
      riskIfIgnored: 'Suboptimal fuel/air mixture calculation by ECU.',
      recommendedParts: ['Replacement IAT / MAF Sensor']
    }
  },

  P2135: {
    code: 'P2135',
    title: 'Throttle/Pedal Position Sensor/Switch A / B Voltage Correlation',
    category: 'Powertrain',
    subsystem: 'Fuel and Air Metering',
    severity: 'critical',
    safeToDrive: false,
    safeToDriveDetails: 'DANGEROUS: Vehicle will frequently enter "Reduced Engine Power" or "Limp Mode", limiting speed to 15-20 MPH and ignoring accelerator pedal inputs. Pull off traffic into a safe area.',
    symptoms: [
      '"Reduced Engine Power" or "Engine Failsafe Mode" warning on dash',
      'Accelerator pedal becomes unresponsive or sluggish',
      'Engine will not rev past 2,000 - 2,500 RPM',
      'Harsh or jerky transmission shifting'
    ],
    possibleCauses: [
      {
        cause: 'Worn or dirty Throttle Position Sensor (TPS) potentiometer tracks inside electronic throttle body',
        probability: 'Very Common',
        difficultyToCheck: 'Moderate'
      },
      {
        cause: 'Loose or corroded throttle body wiring harness connector pins',
        probability: 'Common',
        difficultyToCheck: 'Easy'
      },
      {
        cause: 'Heavy carbon sludge buildup blocking throttle butterfly blade movement',
        probability: 'Common',
        difficultyToCheck: 'Easy'
      },
      {
        cause: 'Faulty Accelerator Pedal Position (APP) sensor assembly',
        probability: 'Less Common',
        difficultyToCheck: 'Moderate'
      }
    ],
    diagnosticSteps: [
      {
        step: 1,
        title: 'Check Throttle Position Sensor in Live Telemetry',
        instruction: 'Turn key ON with engine OFF. Slowly depress accelerator pedal from 0% to 100% while observing Throttle % in this app.',
        expectedResult: 'Throttle % should rise smoothly and continuously from ~10-15% to 85-95% without sudden dropouts or spikes.',
        ifFails: 'If the reading suddenly drops to 0% or jumps wildly halfway through the travel, the TPS potentiometer track is worn.'
      },
      {
        step: 2,
        title: 'Clean Throttle Body & Inspect Connector',
        instruction: 'Disconnect battery. Remove intake tube. Spray electronic throttle body cleaner on a rag and wipe all carbon deposits off the throttle bore and blade.',
        expectedResult: 'Throttle bore should be silver metal with zero sticky black oil residue.',
        ifFails: 'If cleaning does not resolve the voltage correlation fault, replace electronic throttle body assembly.'
      }
    ],
    repairGuide: {
      diySummary: 'Clean throttle body first. If TPS is integrated into throttle body, replace the complete assembly (usually 4 bolts and 1 plug). Perform throttle idle relearn procedure.',
      toolsNeeded: ['10mm socket', 'Throttle body cleaner', 'Clean rag'],
      diyDifficulty: 2,
      estimatedTime: '30 - 60 minutes',
      estimatedPartsCost: '$75 - $190',
      estimatedShopCost: '$300 - $550',
      riskIfIgnored: 'Vehicle may suddenly lose power while merging or crossing intersections, creating serious collision risk.',
      recommendedParts: ['Complete Electronic Throttle Body Assembly', 'Throttle Body Mounting Gasket']
    }
  },

  P0700: {
    code: 'P0700',
    title: 'Transmission Control System (MIL Request)',
    category: 'Powertrain',
    subsystem: 'Transmission',
    severity: 'moderate',
    safeToDrive: true,
    safeToDriveDetails: 'Vehicle may drive normally or may be locked into "Limp-in Mode" (usually 2nd or 3rd gear). Safe to drive short distance to service shop.',
    symptoms: [
      'Check Engine Light on',
      'Transmission will not shift past 3rd gear or feels sluggish off the line',
      'Harsh engagement into Drive or Reverse',
      'Transmission temperature warning light'
    ],
    possibleCauses: [
      {
        cause: 'Transmission Control Module (TCM) has detected a sub-code (e.g. shift solenoid, speed sensor, or fluid pressure)',
        probability: 'Very Common',
        difficultyToCheck: 'Moderate'
      },
      {
        cause: 'Low or burnt automatic transmission fluid (ATF)',
        probability: 'Common',
        difficultyToCheck: 'Easy'
      },
      {
        cause: 'Faulty shift solenoid or valve body wiring harness',
        probability: 'Common',
        difficultyToCheck: 'Advanced'
      }
    ],
    diagnosticSteps: [
      {
        step: 1,
        title: 'Check Transmission Fluid Level and Condition',
        instruction: 'Check transmission dipstick (if equipped) with engine running at idle on level ground. Check fluid color and smell.',
        expectedResult: 'Fluid should be translucent pink/red and at the "HOT" mark. Should not smell burnt or look dark brown/black.',
        ifFails: 'Top up with correct manufacturer spec ATF fluid or change fluid & filter.'
      },
      {
        step: 2,
        title: 'Check for Specific Transmission DTCs',
        instruction: 'P0700 is an informational "flag" code sent by the TCM to turn on the engine light. Look for companion transmission codes (such as P0715, P0730, P0740, P0750) in Pending/Stored codes.',
        expectedResult: 'Identify the exact solenoid or sensor causing the request.',
        ifFails: 'Use the specific companion DTC to pinpoint the affected solenoid circuit.'
      }
    ],
    repairGuide: {
      diySummary: 'Check and top up fluid. P0700 is a generic alert; inspect accompanied sub-codes for solenoids or speed sensors.',
      toolsNeeded: ['Transmission fluid funnel', 'Clean paper towel'],
      diyDifficulty: 2,
      estimatedTime: '20 minutes to 2 hours',
      estimatedPartsCost: '$30 - $180',
      estimatedShopCost: '$250 - $900',
      riskIfIgnored: 'Transmission slipping can burn clutches and turn a minor solenoid fix into a $3,500 transmission rebuild.',
      recommendedParts: ['OEM Automatic Transmission Fluid', 'Transmission Filter Kit']
    }
  },

  U0100: {
    code: 'U0100',
    title: 'Lost Communication With ECM / PCM "A"',
    category: 'Network',
    subsystem: 'Vehicle Communication Network',
    severity: 'critical',
    safeToDrive: false,
    safeToDriveDetails: 'Vehicle may crank but not start, or shut off unexpectedly. Not safe to drive until communication integrity is verified.',
    symptoms: [
      'No-crank or crank-no-start condition',
      'Multiple dash warning lights illuminated (ABS, Airbag, Check Engine, Traction Control)',
      'Speedometer or tachometer needles drop to zero while driving',
      'HVAC or instrument cluster communication freezes'
    ],
    possibleCauses: [
      {
        cause: 'Corroded or loose battery ground cable / chassis ground straps',
        probability: 'Very Common',
        difficultyToCheck: 'Easy'
      },
      {
        cause: 'Blown PCM / ECM power fuse or faulty ignition relay',
        probability: 'Common',
        difficultyToCheck: 'Easy'
      },
      {
        cause: 'CAN bus communication wire shorted to ground or power',
        probability: 'Common',
        difficultyToCheck: 'Advanced'
      },
      {
        cause: 'Internal failure of Engine Control Module (ECM)',
        probability: 'Less Common',
        difficultyToCheck: 'Advanced'
      }
    ],
    diagnosticSteps: [
      {
        step: 1,
        title: 'Check Main Battery Terminals and Ground Connections',
        instruction: 'Inspect positive and negative battery posts for blue/white fuzzy corrosion. Check the main engine ground strap for fraying or rust.',
        expectedResult: 'Terminals must be tight enough that they cannot be twisted by hand; 0 corrosion.',
        ifFails: 'Clean battery posts with wire brush and tighten 10mm terminal nuts.'
      },
      {
        step: 2,
        title: 'Inspect ECM / PCM Fuses and Relays',
        instruction: 'Open the under-hood fuse box. Locate the ECM/PCM fuse and relay. Test fuse with multimeter or test light.',
        expectedResult: 'Fuse filament should be continuous and carry 12V on both test pins.',
        ifFails: 'Replace blown fuse and check for shorted wiring.'
      }
    ],
    repairGuide: {
      diySummary: 'Clean ground straps and inspect ECM fuse/relays first. CAN bus wiring repair may require digital multimeter.',
      toolsNeeded: ['Digital multimeter', 'Wire terminal brush', 'Socket set'],
      diyDifficulty: 3,
      estimatedTime: '30 - 90 minutes',
      estimatedPartsCost: '$5 - $120',
      estimatedShopCost: '$180 - $600',
      riskIfIgnored: 'Vehicle stalling in traffic or complete electrical shutdown.',
      recommendedParts: ['Replacement Main Ground Cable', 'PCM Power Relay']
    }
  }
};

/**
 * Universal SAE J2012 OBD-II Code Synthesizer
 * If an OBD code is not pre-populated in our detailed dictionary, this function decodes
 * the SAE J2012 specification to generate deep, actionable diagnostic guidance.
 */
/** Early versions saved only a scrap of each code's guide; showing one as if it were whole crashes. */
export function hasFullGuide(info: DetailedDiagnosticInfo | undefined): info is DetailedDiagnosticInfo {
  const g = info?.repairGuide;
  return !!info && !!g && typeof g.diySummary === 'string' && Array.isArray(g.toolsNeeded) && Array.isArray(g.recommendedParts)
    && Array.isArray(info.symptoms) && Array.isArray(info.diagnosticSteps)
    && Array.isArray(info.possibleCauses) && info.possibleCauses.every(c => !!c.probability);
}

export function getDtcInfo(code: string): DetailedDiagnosticInfo {
  const normalized = code.trim().toUpperCase();
  if (DTC_DATABASE[normalized]) {
    return DTC_DATABASE[normalized];
  }

  const prefix = normalized[0];
  const secondChar = normalized[1];
  const thirdChar = normalized[2];

  let category: DetailedDiagnosticInfo['category'] = 'Powertrain';
  if (prefix === 'C') category = 'Chassis';
  if (prefix === 'B') category = 'Body';
  if (prefix === 'U') category = 'Network';

  let isManufacturerSpecific = secondChar === '1' || secondChar === '3';

  let subsystem = 'Electronic Control Subsystem';
  let severity: CodeSeverity = 'moderate';
  let safeToDrive = true;
  let safeToDriveDetails = 'Vehicle is generally drivable to a repair facility or home. Monitor for unusual vibrations, noises, or temperature changes.';

  if (prefix === 'P') {
    switch (thirdChar) {
      case '0':
      case '1':
      case '2':
        subsystem = 'Fuel and Air Metering';
        break;
      case '3':
        subsystem = 'Ignition System or Engine Misfire';
        severity = 'critical';
        safeToDrive = false;
        safeToDriveDetails = 'Misfire codes can send unburned fuel into the catalytic converter, causing severe overheating and converter failure if driven continuously.';
        break;
      case '4':
        subsystem = 'Auxiliary Emission Controls (EVAP / Catalyst / Secondary Air)';
        severity = 'minor';
        break;
      case '5':
        subsystem = 'Vehicle Speed Controls and Idle Control System';
        break;
      case '6':
        subsystem = 'Computer Output Circuit or Internal ECU Fault';
        break;
      case '7':
      case '8':
      case '9':
        subsystem = 'Automatic Transmission / Transaxle System';
        break;
    }
  } else if (prefix === 'U') {
    subsystem = 'Inter-Module Communication Bus (CAN / LIN)';
    severity = 'moderate';
  } else if (prefix === 'C') {
    subsystem = 'Anti-Lock Brakes (ABS) / Traction / Steering';
    severity = 'moderate';
    safeToDriveDetails = 'Standard hydraulic braking remains functional, but ABS and traction stability assist may be disabled. Exercise caution on slippery roads.';
  } else if (prefix === 'B') {
    subsystem = 'Airbag (SRS) / Climate Control / Lighting / Body Module';
    severity = 'moderate';
  }

  return {
    code: normalized,
    title: `${isManufacturerSpecific ? 'Manufacturer Specific' : 'Generic SAE'} ${subsystem} Fault`,
    category,
    subsystem,
    severity,
    safeToDrive,
    safeToDriveDetails,
    symptoms: [
      `Check Engine Light or warning indicator illuminated on cluster`,
      `Possible performance degradation in ${subsystem.toLowerCase()} function`,
      `ECU has stored diagnostic freeze-frame data for this event`
    ],
    possibleCauses: [
      {
        cause: `Sensor or actuator circuit wiring harness loose, pinched, or corroded`,
        probability: 'Very Common',
        difficultyToCheck: 'Easy'
      },
      {
        cause: `Target component in ${subsystem} operating out of factory electrical range`,
        probability: 'Common',
        difficultyToCheck: 'Moderate'
      },
      {
        cause: `Ground wire resistance or low battery supply voltage`,
        probability: 'Common',
        difficultyToCheck: 'Easy'
      },
      {
        cause: `ECU or control module firmware parameter deviation`,
        probability: 'Less Common',
        difficultyToCheck: 'Advanced'
      }
    ],
    diagnosticSteps: [
      {
        step: 1,
        title: 'Review Freeze Frame Snapshot',
        instruction: 'Inspect the Mode 02 Freeze Frame snapshot in this app to see exact vehicle speed, RPM, and engine temperature when this code was recorded.',
        expectedResult: 'Freeze frame shows operating conditions at time of failure.',
        ifFails: 'If freeze frame is unavailable, check pending codes.'
      },
      {
        step: 2,
        title: 'Perform Visual Harness & Connector Inspection',
        instruction: `Locate the relevant sensor/actuator for ${subsystem}. Disconnect electrical harness and check for pushed-out pins, green moisture corrosion, or cracked locking tabs.`,
        expectedResult: 'Terminals should be clean, dry, and tight.',
        ifFails: 'Spray contact cleaner, repair broken pin or re-lock connector.'
      },
      {
        step: 3,
        title: 'Clear Code and Conduct Drive Cycle',
        instruction: 'Clear the trouble code using Mode 04 in this app. Perform a standard 10-mile OBD-II drive cycle with steady highway speed and stop-and-go driving.',
        expectedResult: 'If the issue was a temporary glitch or loose connector, the code will remain off.',
        ifFails: 'If code returns immediately, test sensor resistance or output voltage with a multimeter.'
      }
    ],
    repairGuide: {
      diySummary: `Start with visual inspection of wiring and ground connections related to ${subsystem}. Clean sensor connectors with electrical contact cleaner spray.`,
      toolsNeeded: ['Basic socket set', 'Electrical contact cleaner', 'Digital Multimeter'],
      diyDifficulty: 2,
      estimatedTime: '30 - 60 minutes',
      estimatedPartsCost: '$25 - $120',
      estimatedShopCost: '$160 - $380',
      riskIfIgnored: 'Continued driving may reduce vehicle efficiency or trigger additional cascade trouble codes.',
      recommendedParts: ['Replacement Sensor / Harness Connector', 'Dielectric Contact Grease']
    }
  };
}
