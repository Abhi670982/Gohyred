'use client';

import { useEffect, useRef, useCallback } from 'react';
import { useTheme } from 'next-themes';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Startup } from './startup-card';
import { cn } from '@/lib/utils';
import { REGIONS } from '@/lib/startup-radar/constants';

interface StartupMapProps {
  startups: Startup[];
  center: [number, number];
  selectedStartup: Startup | null;
  onSelectStartup: (startup: Startup) => void;
  viewMode?: 'map' | 'grid';
  showFilters?: boolean;
}

// Fix Leaflet default icon issue in Next.js
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
});

// Tile Layer URLs for dark and light themes
// CARTO basemaps require a public API key (free, 5M tiles/month).
// The key is intentionally exposed to the browser — this is CARTO's standard usage pattern.
const CARTO_KEY = process.env.NEXT_PUBLIC_CARTO_API_KEY || '';
const DARK_TILE_URL = `https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png${CARTO_KEY ? `?key=${CARTO_KEY}` : ''}`;
const LIGHT_TILE_URL = `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png${CARTO_KEY ? `?key=${CARTO_KEY}` : ''}`;

// CARTO attribution (required by CARTO terms of service)
const CARTO_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';

// ─── Marker Icon ────────────────────────────────────────────────────────────

/**
 * Extract 1-2 char initials from a name.
 */
function getMarkerInitials(name: string): string {
  const words = name.trim().split(/\s+/);
  if (words.length === 1) return words[0].charAt(0).toUpperCase();
  return (words[0].charAt(0) + words[1].charAt(0)).toUpperCase();
}

/**
 * Create a polished custom marker showing logo or initials.
 * Size scales intelligently with job count. Adapts to light/dark themes with subtle depth.
 */
function createMarkerIcon(
  startup: { name: string; logoUrl?: string | null; hiring: boolean; activeJobCount: number },
  isSelected: boolean,
  isLight: boolean = false,
): L.DivIcon {
  const { name, logoUrl, hiring, activeJobCount } = startup;

  // Size tiers: 0 jobs -> small, 1-3 -> medium, 4-10 -> large, 10+ -> prominent
  let size: number;
  if (activeJobCount >= 10) size = 48;
  else if (activeJobCount >= 4) size = 42;
  else if (activeJobCount >= 1) size = 36;
  else size = 30;

  if (isSelected) size += 8;

  const initials = getMarkerInitials(name);
  const borderWidth = isSelected ? 3 : 2;

  const borderColor = isSelected
    ? (isLight ? '#4f46e5' : '#818cf8')
    : hiring
      ? (isLight ? '#4338ca' : '#6366f1')
      : (isLight ? '#94a3b8' : '#475569');

  // Layered box-shadow with ambient depth & subtle bevel for light mode
  const shadow = isSelected
    ? (isLight
      ? '0 0 0 3px rgba(79,70,229,0.3), 0 8px 24px rgba(79,70,229,0.22), inset 0 1px 1px rgba(255,255,255,0.6)'
      : '0 0 0 3px rgba(129,140,248,0.3), 0 4px 16px rgba(0,0,0,0.4)')
    : hiring
      ? (isLight
        ? '0 4px 12px rgba(67,56,202,0.22), 0 1px 3px rgba(0,0,0,0.1), inset 0 1px 1px rgba(255,255,255,0.5)'
        : '0 2px 8px rgba(0,0,0,0.3)')
      : (isLight
        ? '0 2px 6px rgba(0,0,0,0.1), inset 0 1px 1px rgba(255,255,255,0.4)'
        : '0 1px 4px rgba(0,0,0,0.2)');

  // Inner logo image or initials
  const innerContent = logoUrl
    ? `<img src="${logoUrl}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:50%;" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'" />`
    : '';
  const initialsDisplay = logoUrl ? 'none' : 'flex';

  const badgeBorder = isLight ? '#ffffff' : '#0f172a';

  // Job count badge for hiring startups
  const badge = hiring && activeJobCount > 0
    ? `<div style="position:absolute;bottom:-4px;right:-4px;min-width:18px;height:18px;border-radius:9px;background:#10b981;color:#fff;font-size:9px;font-weight:700;display:flex;align-items:center;justify-content:center;padding:0 4px;border:2px solid ${badgeBorder};box-shadow: 0 2px 4px rgba(0,0,0,0.15);font-family:system-ui;">${activeJobCount}</div>`
    : '';

  const background = logoUrl
    ? (isLight ? '#ffffff' : '#1e293b')
    : (isLight
      ? 'linear-gradient(135deg, #4f46e5, #3b82f6)'
      : 'linear-gradient(135deg, #312e81, #1e40af)');

  const initialsColor = hiring
    ? (isLight ? '#ffffff' : '#c7d2fe')
    : (isLight ? '#475569' : '#94a3b8');

  const html = `<div style="
    width: ${size}px;
    height: ${size}px;
    border-radius: 50%;
    border: ${borderWidth}px solid ${borderColor};
    box-shadow: ${shadow};
    position: relative;
    overflow: visible;
    transition: transform 0.15s ease, box-shadow 0.15s ease;
    background: ${background};
  ">
    ${innerContent}
    <div style="
      display: ${initialsDisplay};
      align-items: center;
      justify-content: center;
      width: 100%;
      height: 100%;
      border-radius: 50%;
      color: ${initialsColor};
      font-size: ${size > 40 ? 14 : size > 34 ? 12 : 10}px;
      font-weight: 700;
      font-family: system-ui;
    ">${initials}</div>
    ${badge}
  </div>`;

  return L.divIcon({
    className: '',
    html,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2 - 4],
  });
}

// ─── Separation Logic ───────────────────────────────────────────────────────
//
// Two thresholds govern when separation is applied:
//
//   OVERLAP_PX (4)     — markers are genuinely overlapping; apply the minimum
//                        stagger to make them distinguishable.
//
//   READABLE_PX (34)   — markers are close but not touching; a cluster click
//                        just zoomed in and they're still within one marker-
//                        diameter of each other. Spread them enough so every
//                        startup is clearly visible and individually tappable.
//
// The spread for READABLE_PX uses SPREAD_STEP_PX spacing between adjacent
// markers — enough room to read each logo/initials without looking cluttered.
//
// Layout: same stagger-grid as the tight case, just wider spacing.
// Result: no circles, no fans, markers stay close to their real area.

const OVERLAP_PX     = 4;   // below this → tight 6px stagger
const READABLE_PX    = 34;  // below this → readable 50px stagger (post-zoom)
const SPREAD_STEP_PX = 50;  // spacing used when spreading for readability

/**
 * Returns a [dx, dy] pixel offset for marker at `index` in a group of `total`,
 * using `step` pixels between adjacent positions.
 *
 * Layout (identical logic for both tight and spread cases, only step differs):
 *   total=2  → [-step/2, 0]  [+step/2, 0]
 *   total=3  → [-step, 0]  [0, 0]  [+step, 0]
 *   total=4+ → 2-row stagger grid with `step` column spacing
 *
 * No circles. No fans. Markers move only horizontally/vertically.
 */
function getGridOffset(index: number, total: number, step: number): [number, number] {
  if (total <= 1) return [0, 0];

  if (total === 2) {
    return index === 0 ? [-step / 2, 0] : [step / 2, 0];
  }

  if (total === 3) {
    return [(index - 1) * step, 0];
  }

  // 4+ markers: 2-row stagger
  const row      = index % 2;
  const col      = Math.floor(index / 2);
  const totalCols = Math.ceil(total / 2);
  const xCenter  = ((totalCols - 1) / 2) * step;
  const x        = col * step - xCenter + (row === 1 ? step / 2 : 0);
  const y        = (row - 0.5) * step;

  return [x, y];
}

/**
 * Computes per-marker [dx, dy] pixel offsets for a group whose members all
 * mapped to the same pixel cluster at the current zoom level.
 *
 * Decision tree:
 *   • min pair distance ≥ READABLE_PX  → no offset (already individually visible)
 *   • min pair distance ≥ OVERLAP_PX   → spread with SPREAD_STEP_PX so every
 *                                         marker is clearly readable
 *   • min pair distance < OVERLAP_PX   → tight 6px stagger (truly overlapping)
 */
function computeGroupOffsets(
  map: L.Map,
  group: Array<{ latitude: number; longitude: number }>,
): Array<[number, number]> {
  if (group.length <= 1) return [[0, 0]];

  const pts = group.map(s =>
    map.latLngToContainerPoint([s.latitude, s.longitude]),
  );

  let minDist = Infinity;
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const dx = pts[i].x - pts[j].x;
      const dy = pts[i].y - pts[j].y;
      const d  = Math.sqrt(dx * dx + dy * dy);
      if (d < minDist) minDist = d;
    }
  }

  // Already individually readable — render at true geographic positions
  if (minDist >= READABLE_PX) {
    return group.map((): [number, number] => [0, 0]);
  }

  // Close but not touching — spread with comfortable readable spacing
  if (minDist >= OVERLAP_PX) {
    return group.map((_, i) => getGridOffset(i, group.length, SPREAD_STEP_PX));
  }

  // Truly overlapping — tight 6px stagger
  return group.map((_, i) => getGridOffset(i, group.length, 6));
}

// ─── Exact-Same-Coordinate Detection ────────────────────────────────────────
//
// Startups that genuinely share the exact same lat/lng (e.g. they were
// geocoded to the same building or office block) are detected before the
// pixel-distance clustering loop. They are rendered as a single "stacked
// location" marker that shows a count and the text "N startups at this location".
//
// Per the spec:
//   • No company names shown in the stacked-location state
//   • No artificial spreading of these markers
//   • User clicks the marker to see the list in the sidebar (opens the first)

const EXACT_COORD_EPSILON = 1e-9; // float comparison tolerance

function exactSameCoord(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): boolean {
  return (
    Math.abs(a.latitude - b.latitude) < EXACT_COORD_EPSILON &&
    Math.abs(a.longitude - b.longitude) < EXACT_COORD_EPSILON
  );
}

/**
 * Groups startups by exact coordinate equality.
 * Returns an array of groups; groups with length === 1 are singletons.
 *
 * Startups without valid coordinates are excluded (handled by the caller).
 */
function groupByExactCoord(
  startups: Startup[],
): Array<Startup[]> {
  const groups: Array<Startup[]> = [];
  const used = new Set<string>();

  for (const s of startups) {
    if (s.latitude == null || s.longitude == null || used.has(s.id)) continue;
    const group: Startup[] = [s];
    used.add(s.id);
    for (const other of startups) {
      if (other.latitude == null || other.longitude == null || used.has(other.id)) continue;
      if (exactSameCoord(
        { latitude: s.latitude!, longitude: s.longitude! },
        { latitude: other.latitude!, longitude: other.longitude! },
      )) {
        group.push(other);
        used.add(other.id);
      }
    }
    groups.push(group);
  }

  return groups;
}

/** Create a "stacked location" marker icon for N genuinely co-located startups */
function createStackedLocationIcon(count: number, isLight: boolean): L.DivIcon {
  const size = 40;
  const bg = isLight
    ? 'linear-gradient(135deg, #7c3aed, #4f46e5)'
    : 'linear-gradient(135deg, #4c1d95, #312e81)';
  const border = isLight ? '#ffffff' : '#7c3aed';
  const shadow = isLight
    ? '0 4px 14px rgba(124,58,237,0.32)'
    : '0 2px 8px rgba(0,0,0,0.4)';

  const html = `<div style="
    width:${size}px;height:${size}px;border-radius:50%;
    background:${bg};
    border:2px solid ${border};
    box-shadow:${shadow};
    display:flex;flex-direction:column;
    align-items:center;justify-content:center;
    color:#fff;font-family:system-ui;
    position:relative;
  ">
    <span style="font-size:13px;font-weight:700;line-height:1;">${count}</span>
    <span style="font-size:7px;font-weight:600;opacity:0.85;line-height:1;margin-top:1px;">here</span>
  </div>`;

  return L.divIcon({
    className: '',
    html,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

// ─── Component ──────────────────────────────────────────────────────────────

export default function StartupMap({ startups, center, selectedStartup, onSelectStartup, viewMode = 'map', showFilters = false }: StartupMapProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const userInteractedRef = useRef(false);
  const flyToTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevSelectedIdRef = useRef<string | null>(null);

  const { resolvedTheme, theme } = useTheme();
  const isLight = (resolvedTheme || theme) === 'light';

  // Initialize map (runs once)
  useEffect(() => {
    if (!mapRef.current || mapInstanceRef.current) return;

    const map = L.map(mapRef.current, {
      center,
      zoom: 11,
      zoomControl: false,
      attributionControl: true,
      zoomAnimation: true,
      fadeAnimation: true,
    });

    const initialTileUrl = isLight ? LIGHT_TILE_URL : DARK_TILE_URL;

    // Both styles are CARTO basemaps — require CARTO attribution per their ToS
    const tileAttribution = CARTO_ATTRIBUTION;

    const tileLayer = L.tileLayer(initialTileUrl, {
      attribution: tileAttribution,
      subdomains: 'abcd',
      maxZoom: 19,
    }).addTo(map);

    tileLayerRef.current = tileLayer;

    L.control.zoom({ position: 'topright' }).addTo(map);

    // Single layer group for all markers
    const markersLayer = L.layerGroup().addTo(map);
    markersLayerRef.current = markersLayer;

    // Track user interaction to avoid fighting their zoom/pan
    map.on('mousedown', () => { userInteractedRef.current = true; });
    map.on('zoomstart', () => { userInteractedRef.current = true; });
    map.on('movestart', () => { userInteractedRef.current = true; });

    // ResizeObserver for container dimension changes
    resizeObserverRef.current = new ResizeObserver(() => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.invalidateSize({ animate: false });
      }
    });
    resizeObserverRef.current.observe(mapRef.current);

    mapInstanceRef.current = map;

    // Trigger immediate layout recalculation after flexbox/DOM settlement
    requestAnimationFrame(() => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.invalidateSize({ animate: false });
      }
    });
    const initTimer1 = setTimeout(() => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.invalidateSize({ animate: false });
      }
    }, 100);
    const initTimer2 = setTimeout(() => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.invalidateSize({ animate: false });
      }
    }, 350);

    return () => {
      clearTimeout(initTimer1);
      clearTimeout(initTimer2);
      if (flyToTimeoutRef.current) clearTimeout(flyToTimeoutRef.current);
      resizeObserverRef.current?.disconnect();
      map.remove();
      mapInstanceRef.current = null;
      markersLayerRef.current = null;
      tileLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update map tile layer when theme changes
  useEffect(() => {
    if (tileLayerRef.current) {
      const targetUrl = isLight ? LIGHT_TILE_URL : DARK_TILE_URL;
      tileLayerRef.current.setUrl(targetUrl);
      // Also update attribution to match the tile provider
      tileLayerRef.current.options.attribution = CARTO_ATTRIBUTION;
      // Update attribution control text without removing/recreating it
      const map = mapInstanceRef.current;
      if (map) {
        const attrContainer = map.getContainer().querySelector('.leaflet-control-attribution');
        if (attrContainer) {
          attrContainer.innerHTML = CARTO_ATTRIBUTION;
        }
      }
    }
  }, [isLight]);

  // Recalculate size and redraw tiles when map container becomes visible in viewport
  useEffect(() => {
    if (!mapRef.current) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && mapInstanceRef.current) {
            const map = mapInstanceRef.current;
            map.invalidateSize({ animate: false });
            if (tileLayerRef.current) {
              tileLayerRef.current.redraw();
            }
          }
        }
      },
      { threshold: 0.05 }
    );

    observer.observe(mapRef.current);
    return () => observer.disconnect();
  }, []);

  // Recalculate size and redraw tiles when browser tab becomes active or window focuses
  useEffect(() => {
    const handleActive = () => {
      if (document.visibilityState === 'visible' && mapInstanceRef.current) {
        const map = mapInstanceRef.current;
        map.invalidateSize({ animate: false });
        if (tileLayerRef.current) {
          tileLayerRef.current.redraw();
        }
      }
    };

    document.addEventListener('visibilitychange', handleActive);
    window.addEventListener('focus', handleActive);
    window.addEventListener('pageshow', handleActive);

    return () => {
      document.removeEventListener('visibilitychange', handleActive);
      window.removeEventListener('focus', handleActive);
      window.removeEventListener('pageshow', handleActive);
    };
  }, []);

  // Invalidate map size when switching back from grid to map
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || viewMode !== 'map') return;
    const timer1 = setTimeout(() => {
      map.invalidateSize({ animate: false });
      if (tileLayerRef.current) {
        tileLayerRef.current.redraw();
      }
    }, 50);
    const timer2 = setTimeout(() => {
      map.invalidateSize({ animate: false });
    }, 300);
    return () => {
      clearTimeout(timer1);
      clearTimeout(timer2);
    };
  }, [viewMode]);

  // Update markers when startups, selection, theme, or zoom changes
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const renderMarkers = () => {
      const markersLayer = markersLayerRef.current;
      if (!markersLayer) return;
      markersLayer.clearLayers();

      const zoom = map.getZoom();

      // ── Step 1: separate exact-same-coordinate groups ──────────────────
      // Startups that share the exact same lat/lng (geocoded to the same
      // point) are handled before the pixel-distance clustering loop.
      // They render as a single stacked-location marker.
      // Startups that don't share exact coordinates pass through to Step 2.
      const validStartups = startups.filter(
        s => s.latitude != null && s.longitude != null,
      );

      const exactGroups = groupByExactCoord(validStartups);

      // Split into: stacked (>1 with identical coords) and singles/geo-groups
      const stackedGroups: Startup[][] = [];
      const geoStartups: Startup[] = [];

      for (const g of exactGroups) {
        if (g.length > 1) {
          stackedGroups.push(g);
        } else {
          // length === 1: singleton, goes into the normal geo-cluster path
          if (g[0]) geoStartups.push(g[0]);
        }
      }

      // ── Render stacked-location markers ────────────────────────────────
      for (const group of stackedGroups) {
        const rep = group[0];
        if (!rep?.latitude || !rep?.longitude) continue;

        const anySelected = group.some(s => s.id === selectedStartup?.id);

        // If a selected startup is in this group, show it as an individual
        // marker at the shared location (no offset needed — they're identical)
        if (anySelected) {
          group.forEach(startup => {
            const isSel = startup.id === selectedStartup?.id;
            const icon = createMarkerIcon(startup, isSel, isLight);
            const marker = L.marker([startup.latitude!, startup.longitude!], { icon });
            const tooltipJobCountColor = isLight ? '#047857' : '#10b981';
            marker.bindTooltip(
              `<div style="font-family:system-ui;font-size:11px;font-weight:600;white-space:nowrap;">
                ${startup.name}${startup.hiring ? ` <span style="color:${tooltipJobCountColor};font-size:9px;margin-left:3px;font-weight:700;">${startup.activeJobCount} jobs</span>` : ''}
              </div>`,
              { className: 'startup-tooltip', direction: 'top', offset: [0, -8] },
            );
            marker.on('click', () => {
              userInteractedRef.current = true;
              onSelectStartup(startup);
            });
            markersLayer.addLayer(marker);
          });
          continue;
        }

        // Normal stacked-location marker: shows count, no names
        const icon = createStackedLocationIcon(group.length, isLight);
        const marker = L.marker([rep.latitude, rep.longitude], { icon });

        const totalJobs = group.reduce((sum, s) => sum + (s.activeJobCount || 0), 0);
        const jobLine = totalJobs > 0
          ? ` · <span style="color:${isLight ? '#047857' : '#10b981'};font-weight:700;">${totalJobs} jobs</span>`
          : '';

        marker.bindTooltip(
          `<div style="font-family:system-ui;font-size:11px;font-weight:600;white-space:nowrap;">
            ${group.length} startups at this location${jobLine}
          </div>`,
          { className: 'startup-tooltip', direction: 'top', offset: [0, -8] },
        );
        // Clicking opens the first startup in the sidebar
        marker.on('click', () => {
          userInteractedRef.current = true;
          onSelectStartup(group[0]);
        });
        markersLayer.addLayer(marker);
      }

      // ── Step 2: pixel-distance geographic clustering ────────────────────
      // Only runs on startups that do NOT share exact coordinates.
      const distanceThreshold = zoom < 10 ? 40 : zoom < 13 ? 20 : 12;

      const geoClusters: Startup[][] = [];
      const usedGeo = new Set<string>();

      for (const startup of geoStartups) {
        if (usedGeo.has(startup.id)) continue;
        const p1 = map.latLngToContainerPoint([startup.latitude!, startup.longitude!]);

        const clusterGroup: typeof validStartups = [startup];
        usedGeo.add(startup.id);

        for (const other of geoStartups) {
          if (usedGeo.has(other.id)) continue;
          const p2 = map.latLngToContainerPoint([other.latitude!, other.longitude!]);
          const dx = p1.x - p2.x;
          const dy = p1.y - p2.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < distanceThreshold) {
            clusterGroup.push(other);
            usedGeo.add(other.id);
          }
        }
        geoClusters.push(clusterGroup);
      }

      // ── Render geographic clusters and individual markers ───────────────
      geoClusters.forEach(group => {
        const primary = group.find(s => s.id === selectedStartup?.id) || group[0];
        const isSelected = selectedStartup?.id === primary.id;

        if (group.length > 1 && zoom < 15 && !isSelected) {
          // ── Cluster bubble ─────────────────────────────────────────────
          const size = 36;
          const clusterBg = isLight
            ? 'linear-gradient(135deg, #4f46e5, #2563eb)'
            : 'linear-gradient(135deg, #312e81, #1e40af)';
          const clusterBorder = isLight ? '#ffffff' : '#6366f1';
          const clusterShadow = isLight
            ? '0 4px 14px rgba(37,99,235,0.28)'
            : '0 2px 8px rgba(0,0,0,0.3)';

          const html = `<div style="
            width:${size}px;height:${size}px;border-radius:50%;
            background:${clusterBg};
            border:2px solid ${clusterBorder};box-shadow:${clusterShadow};
            display:flex;align-items:center;justify-content:center;
            color:#fff;font-size:13px;font-weight:700;font-family:system-ui;
          ">${group.length}</div>`;

          const icon = L.divIcon({
            className: '', html, iconSize: [size, size], iconAnchor: [size / 2, size / 2],
          });

          const marker = L.marker([primary.latitude!, primary.longitude!], { icon });
          marker.bindTooltip(
            `Cluster of ${group.length} startups. Click to zoom.`,
            { className: 'startup-tooltip', direction: 'top', offset: [0, -8] },
          );
          marker.on('click', () => {
            userInteractedRef.current = true;
            // Zoom +2: gets the cluster area into view; the renderMarkers
            // zoomend handler then applies the readable spread so every
            // startup is individually visible after the zoom lands.
            map.flyTo(
              [primary.latitude!, primary.longitude!],
              map.getZoom() + 2,
              { duration: 0.5 },
            );
          });
          markersLayer.addLayer(marker);

        } else {
          // ── Individual markers ─────────────────────────────────────────
          // computeGroupOffsets decides the right spread based on how
          // close markers are on screen after the current zoom level:
          //   • ≥ READABLE_PX (34px) apart → no offset, true geo positions
          //   • ≥ OVERLAP_PX  ( 4px) apart → SPREAD_STEP_PX (50px) stagger
          //                                   so every startup is readable
          //   • < OVERLAP_PX            → tight 6px stagger (truly overlapping)
          // No circles, no fans. All offsets are horizontal/vertical grid.
          const offsets = group.length > 1
            ? computeGroupOffsets(
                map,
                group.map(s => ({ latitude: s.latitude!, longitude: s.longitude! })),
              )
            : ([[0, 0]] as Array<[number, number]>);

          group.forEach((startup, i) => {
            const isSel = selectedStartup?.id === startup.id;
            const icon = createMarkerIcon(startup, isSel, isLight);
            const marker = L.marker([startup.latitude!, startup.longitude!], { icon });

            // Apply the computed offset only if non-zero
            const [dx, dy] = offsets[i] ?? [0, 0];
            if (dx !== 0 || dy !== 0) {
              const pt = map.latLngToContainerPoint([startup.latitude!, startup.longitude!]);
              marker.setLatLng(map.containerPointToLatLng([pt.x + dx, pt.y + dy]));
            }

            const tooltipJobCountColor = isLight ? '#047857' : '#10b981';
            marker.bindTooltip(
              `<div style="font-family:system-ui;font-size:11px;font-weight:600;white-space:nowrap;">
                ${startup.name}${startup.hiring
                  ? ` <span style="color:${tooltipJobCountColor};font-size:9px;margin-left:3px;font-weight:700;">${startup.activeJobCount} jobs</span>`
                  : ''}
              </div>`,
              { className: 'startup-tooltip', direction: 'top', offset: [0, -8] },
            );
            marker.on('click', () => {
              userInteractedRef.current = true;
              onSelectStartup(startup);
            });
            markersLayer.addLayer(marker);
          });
        }
      });
    };

    renderMarkers();
    map.on('zoomend', renderMarkers);

    // Fit bounds to show all markers when the filtered dataset changes.
    // Only auto-fit if the user hasn't manually interacted with the map.
    if (startups.length > 0 && !userInteractedRef.current) {
      const coords = startups
        .filter(s => s.latitude != null && s.longitude != null)
        .map(s => [s.latitude!, s.longitude!] as [number, number]);
      if (coords.length > 0) {
        const bounds = L.latLngBounds(coords);
        if (bounds.isValid()) {
          map.fitBounds(bounds, { padding: [40, 40], maxZoom: 13 });
        }
      }
    }

    return () => {
      map.off('zoomend', renderMarkers);
    };
  }, [startups, selectedStartup, onSelectStartup, isLight]);

  // Fly to selected startup
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const newId = selectedStartup?.id || null;

    if (newId !== prevSelectedIdRef.current) {
      prevSelectedIdRef.current = newId;

      if (selectedStartup?.latitude && selectedStartup?.longitude) {
        if (flyToTimeoutRef.current) clearTimeout(flyToTimeoutRef.current);

        flyToTimeoutRef.current = setTimeout(() => {
          const targetZoom = 14;
          const targetPoint = map.project([selectedStartup.latitude!, selectedStartup.longitude!], targetZoom);
          targetPoint.y += 80;

          const offsetLatLng = map.unproject(targetPoint, targetZoom);
          map.flyTo(offsetLatLng, targetZoom, { duration: 0.8 });
        }, 100);
      }
    }

    return () => {
      if (flyToTimeoutRef.current) clearTimeout(flyToTimeoutRef.current);
    };
  }, [selectedStartup]);

  // Focus on Delhi NCR bounds
  const handleFocusDelhi = useCallback(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const region = REGIONS['Delhi NCR'];
    if (region) {
      const [south, west, north, east] = region.bounds;
      map.flyToBounds(
        [[south, west], [north, east]] as L.LatLngBoundsExpression,
        { padding: [40, 40], maxZoom: region.zoom, duration: 0.8 },
      );
    }
  }, []);

  return (
    <div className="w-full h-full relative overflow-hidden">
      <div ref={mapRef} className="w-full h-full" />

      {/* Subtle edge vignette shadow for framing depth */}
      <div className="absolute inset-0 z-[400] pointer-events-none shadow-[inset_0_0_24px_rgba(0,0,0,0.06)] dark:shadow-[inset_0_0_32px_rgba(0,0,0,0.4)]" />

      {/* Count overlay + Delhi NCR focus */}
      <div className={cn(
        "absolute left-3 z-[1000] flex items-center gap-2 transition-all duration-200",
        showFilters ? "top-[145px] md:top-[115px]" : "top-3",
      )}>
        <div className="backdrop-blur-md bg-background/90 px-3 py-1.5 text-xs font-medium border border-border/80 rounded-xl shadow-xs">
          <span className="text-foreground font-semibold">{startups.length}</span>
          <span className="text-muted-foreground ml-1">startups on map</span>
        </div>
        <button
          onClick={handleFocusDelhi}
          className="backdrop-blur-md bg-background/90 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/10 transition-colors cursor-pointer border border-border/80 rounded-xl shadow-xs"
          title="Reset to Delhi NCR view"
        >
          📍 Delhi NCR
        </button>
      </div>

      <style jsx global>{`
        /* Standard Leaflet map cursors */
        .leaflet-container,
        .leaflet-container .leaflet-grab,
        .leaflet-grab {
          cursor: grab !important;
          cursor: -webkit-grab !important;
          cursor: -moz-grab !important;
        }

        .leaflet-container:active,
        .leaflet-drag-target,
        .leaflet-dragging .leaflet-container,
        .leaflet-grabbing {
          cursor: grabbing !important;
          cursor: -webkit-grabbing !important;
          cursor: -moz-grabbing !important;
        }

        .leaflet-interactive,
        .leaflet-marker-icon,
        .leaflet-control a {
          cursor: pointer !important;
        }

        .leaflet-popup-pane,
        .leaflet-control {
          cursor: auto;
        }

        /* Light mode map tile color enhancement */
        .leaflet-tile {
          filter: saturate(1.08) contrast(1.02);
        }

        .leaflet-container {
          background: #f1f5f9 !important;
        }

        /* Glassmorphism Light Tooltip */
        .startup-tooltip {
          background: rgba(255, 255, 255, 0.95) !important;
          backdrop-filter: blur(8px) !important;
          border: 1px solid rgba(226, 232, 240, 0.9) !important;
          color: #0f172a !important;
          border-radius: 10px !important;
          padding: 5px 10px !important;
          box-shadow: 0 8px 20px rgba(0, 0, 0, 0.08), 0 2px 6px rgba(0, 0, 0, 0.04) !important;
          cursor: default !important;
        }
        .startup-tooltip::before {
          border-top-color: #ffffff !important;
        }

        /* Refined Light Zoom Controls */
        .leaflet-control-zoom {
          border: none !important;
          box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08) !important;
          border-radius: 12px !important;
          overflow: hidden !important;
        }
        .leaflet-control-zoom a {
          background: rgba(255, 255, 255, 0.92) !important;
          backdrop-filter: blur(8px) !important;
          color: #1e293b !important;
          border-color: #f1f5f9 !important;
          transition: background 0.15s ease !important;
        }
        .leaflet-control-zoom a:hover {
          background: #ffffff !important;
          color: #4f46e5 !important;
        }

        .leaflet-control-attribution {
          background: rgba(255, 255, 255, 0.85) !important;
          backdrop-filter: blur(4px) !important;
          color: #64748b !important;
          font-size: 9px !important;
          border-top-left-radius: 6px !important;
        }
        .leaflet-control-attribution a {
          color: #2563eb !important;
        }

        /* Dark mode overrides */
        .dark .leaflet-tile {
          filter: brightness(0.95) contrast(1.05);
        }
        .dark .leaflet-container {
          background: oklch(0.09 0.009 242) !important;
        }
        .dark .startup-tooltip {
          background: oklch(0.125 0.011 242 / 0.95) !important;
          backdrop-filter: blur(8px) !important;
          border: 1px solid oklch(1 0 0 / 9%) !important;
          color: oklch(0.94 0.006 245) !important;
          box-shadow: 0 4px 16px oklch(0 0 0 / 0.4) !important;
        }
        .dark .startup-tooltip::before {
          border-top-color: oklch(0.125 0.011 242) !important;
        }
        .dark .leaflet-control-zoom a {
          background: oklch(0.125 0.011 242 / 0.9) !important;
          backdrop-filter: blur(8px) !important;
          color: oklch(0.94 0.006 245) !important;
          border-color: oklch(1 0 0 / 9%) !important;
        }
        .dark .leaflet-control-zoom a:hover {
          background: oklch(0.175 0.012 242) !important;
          color: oklch(0.8 0.15 258) !important;
        }
        .dark .leaflet-control-attribution {
          background: oklch(0.125 0.011 242 / 0.8) !important;
          color: oklch(0.58 0.012 245) !important;
        }
        .dark .leaflet-control-attribution a {
          color: oklch(0.62 0.22 258) !important;
        }
      `}</style>
    </div>
  );
}
