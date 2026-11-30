import { VehicleProfile } from '../types/obd';

export async function decodeVin(vin: string): Promise<Partial<VehicleProfile>> {
  const cleanVin = vin.trim().toUpperCase();
  if (cleanVin.length !== 17) {
    return { vin: cleanVin };
  }

  try {
    const res = await fetch(`https://vpic.nhtsa.dot.gov/api/vehicles/decodevinvalues/${cleanVin}?format=json`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(9000)
    });

    if (res.ok) {
      const data = await res.json();
      const item = data.Results?.[0];
      if (item && item.Make) {
        return {
          vin: cleanVin,
          year: item.ModelYear || decodeModelYear(cleanVin),
          make: tidy(item.Make),
          model: item.Model,
          engine: [item.DisplacementL ? `${item.DisplacementL}L` : '', item.EngineConfiguration, item.EngineCylinders ? `${item.EngineCylinders}-Cyl` : ''].filter(Boolean).join(' ') || item.EngineModel,
          trim: item.Trim,
          transmission: item.TransmissionStyle
        };
      }
    }
  } catch (err) {
    console.warn('Online VIN decode failed, falling back to offline decode:', err);
  }

  // Offline fallback
  return {
    vin: cleanVin,
    year: decodeModelYear(cleanVin),
    make: decodeMakePrefix(cleanVin)
  };
}

/** NHTSA returns makes in capitals ("HONDA"): show "Honda". Short names such as BMW stay as they are. */
function tidy(name: string): string {
  if (!name || name !== name.toUpperCase() || name.length <= 3) return name;
  return name.toLowerCase().replace(/(^|[\s-])([a-z])/g, (_, sep, ch) => sep + ch.toUpperCase());
}

function decodeModelYear(vin: string): string {
  const yearChar = vin[9];
  const yearMap: Record<string, string> = {
    A: '2010', B: '2011', C: '2012', D: '2013', E: '2014', F: '2015',
    G: '2016', H: '2017', J: '2018', K: '2019', L: '2020', M: '2021',
    N: '2022', P: '2023', R: '2024', S: '2025', T: '2026',
    '1': '2001', '2': '2002', '3': '2003', '4': '2004', '5': '2005',
    '6': '2006', '7': '2007', '8': '2008', '9': '2009'
  };
  return yearMap[yearChar] || 'Unknown';
}

const WMI_MAKES: Record<string, string> = {
  '1FT': 'Ford', '1FA': 'Ford', '1FM': 'Ford', '1FD': 'Ford', '3FA': 'Ford',
  '1GC': 'Chevrolet', '1G1': 'Chevrolet', '2G1': 'Chevrolet', '3GN': 'Chevrolet',
  '1HG': 'Honda', '2HG': 'Honda', '3HG': 'Honda', 'JHM': 'Honda', 'SHH': 'Honda', '19X': 'Honda', '2HK': 'Honda', '5FN': 'Honda',
  '4S4': 'Subaru', '4S3': 'Subaru', 'JF1': 'Subaru',
  '1N4': 'Nissan', '3N1': 'Nissan', 'JN1': 'Nissan', '5N1': 'Nissan',
  '4T1': 'Toyota', '2T1': 'Toyota', 'JT2': 'Toyota', 'JTD': 'Toyota', '5TD': 'Toyota', 'JTM': 'Toyota',
  'WAU': 'Audi', 'WBA': 'BMW', 'WDD': 'Mercedes-Benz', 'WVW': 'Volkswagen', '1VW': 'Volkswagen',
  'KMH': 'Hyundai', '5NP': 'Hyundai', 'KNA': 'Kia', 'KND': 'Kia',
  '1C4': 'Chrysler', '2C3': 'Chrysler', '1B3': 'Dodge', '3C6': 'Ram', 'JM1': 'Mazda', '1YV': 'Mazda',
};

function decodeMakePrefix(vin: string): string {
  return WMI_MAKES[vin.substring(0, 3)] ?? '';
}
