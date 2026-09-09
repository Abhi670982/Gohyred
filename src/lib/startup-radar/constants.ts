export const SECTORS: string[] = [
  'All Sectors',
  'AI',
  'SaaS',
  'FinTech',
  'EdTech',
  'HealthTech',
  'E-commerce',
  'Mobility',
  'Developer Tools',
  'Other'
];

export type Sector = string;

/**
 * Bounding boxes for area-based coordinate validation.
 * Used to validate that startup coordinates match their declared area.
 * Format: [southLat, westLng, northLat, eastLng]
 */
export interface RegionBounds {
  bounds: [number, number, number, number]; // [south, west, north, east]
  center: [number, number];
  zoom: number;
}

export const REGIONS: Record<string, RegionBounds> = {
  Delhi: {
    bounds: [28.40, 76.83, 28.88, 77.34],
    center: [28.6139, 77.2090],
    zoom: 12,
  },
  Gurugram: {
    bounds: [28.34, 76.96, 28.52, 77.20],
    center: [28.4595, 77.0266],
    zoom: 12,
  },
  Noida: {
    bounds: [28.47, 77.25, 28.62, 77.50],
    center: [28.5355, 77.3910],
    zoom: 12,
  },
  Faridabad: {
    bounds: [28.32, 77.16, 28.47, 77.36],
    center: [28.4089, 77.3178],
    zoom: 12,
  },
  Ghaziabad: {
    bounds: [28.58, 77.30, 28.74, 77.53],
    center: [28.6692, 77.4538],
    zoom: 12,
  },
  // Broader Delhi NCR envelope (union of all areas + buffer)
  'Delhi NCR': {
    bounds: [28.20, 76.80, 28.90, 77.60],
    center: [28.6139, 77.2090],
    zoom: 11,
  },
};
