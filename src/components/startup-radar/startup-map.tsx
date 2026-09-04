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

const CARTO_KEY = process.env.NEXT_PUBLIC_CARTO_API_KEY || '';
const DARK_TILE_URL  = `https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png${CARTO_KEY ? `?key=${CARTO_KEY}` : ''}`;
const LIGHT_TILE_URL = `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png${CARTO_KEY ? `?key=${CARTO_KEY}` : ''}`;
const CARTO_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';

// ─── Marker icon ─────────────────────────────────────────────────────────────

function getMarkerInitials(name: string): string {
  const words = name.trim().split(/\s+/);
  if (words.length === 1) return words[0].charAt(0).toUpperCase();
  return (words[0].charAt(0) + words[1].charAt(0)).toUpperCase();
}

function createMarkerIcon(
  startup: { name: string; logoUrl?: string | null; hiring: boolean; activeJobCount: number },
  isSelected: boolean,
  isLight: boolean = false,
): L.DivIcon {
  const { name, logoUrl, hiring, activeJobCount } = startup;

  let size: number;
  if (activeJobCount >= 10) size = 48;
  else if (activeJobCount >= 4) size = 42;
  else if (activeJobCount >= 1) size = 36;
  else size = 30;
  if (isSelected) size += 8;

  const initials    = getMarkerInitials(name);
  const borderWidth = isSelected ? 3 : 2;
  const borderColor = isSelected
    ? (isLight ? '#4f46e5' : '#818cf8')
    : hiring
      ? (isLight ? '#4338ca' : '#6366f1')
      : (isLight ? '#94a3b8' : '#475569');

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

  const innerContent   = logoUrl
    ? `<img src="${logoUrl}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:50%;" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'" />`
    : '';
  const initialsDisplay = logoUrl ? 'none' : 'flex';
  const badgeBorder     = isLight ? '#ffffff' : '#0f172a';

  const badge = hiring && activeJobCount > 0
    ? `<div style="position:absolute;bottom:-4px;right:-4px;min-width:18px;height:18px;border-radius:9px;background:#10b981;color:#fff;font-size:9px;font-weight:700;display:flex;align-items:center;justify-content:center;padding:0 4px;border:2px solid ${badgeBorder};box-shadow:0 2px 4px rgba(0,0,0,0.15);font-family:system-ui;">${activeJobCount}</div>`
    : '';

  const background = logoUrl
    ? (isLight ? '#ffffff' : '#1e293b')
    : (isLight ? 'linear-gradient(135deg, #4f46e5, #3b82f6)' : 'linear-gradient(135deg, #312e81, #1e40af)');

  const initialsColor = hiring
    ? (isLight ? '#ffffff' : '#c7d2fe')
    : (isLight ? '#475569' : '#94a3b8');

  const html = `<div style="
    width:${size}px;height:${size}px;border-radius:50%;
    border:${borderWidth}px solid ${borderColor};
    box-shadow:${shadow};
    position:relative;overflow:visible;
    transition:transform 0.15s ease,box-shadow 0.15s ease;
    background:${background};
  ">
    ${innerContent}
    <div style="display:${initialsDisplay};align-items:center;justify-content:center;
      width:100%;height:100%;border-radius:50%;color:${initialsColor};
      font-size:${size > 40 ? 14 : size > 34 ? 12 : 10}px;font-weight:700;font-family:system-ui;">
      ${initials}
    </div>
    ${badge}
  </div>`;

  return L.divIcon({
    className: '',
    html,
    iconSize:    [size, size],
    iconAnchor:  [size / 2, size / 2],
    popupAnchor: [0, -size / 2 - 4],
  });
}

// ─── Spread layout ────────────────────────────────────────────────────────────
//
// When a cluster is tapped, its members are rendered as individual markers
// with a visible spread so each company is readable.
//
// Layout (no circles, no fans — only horizontal/vertical grid):
//   2  → side-by-side pair
//   3  → horizontal row
//   4+ → 2-row stagger grid, row 1 offset by half a step
//
// SPREAD_STEP_PX controls the gap between adjacent markers in the spread.

const SPREAD_STEP_PX = 52; // px between adjacent spread markers

function getSpreadOffset(index: number, total: number): [number, number] {
  if (total <= 1) return [0, 0];
  const s = SPREAD_STEP_PX;

  if (total === 2) {
    return index === 0 ? [-s / 2, 0] : [s / 2, 0];
  }
  if (total === 3) {
    return [(index - 1) * s, 0];
  }

  // 4+ → 2-row stagger
  const row       = index % 2;
  const col       = Math.floor(index / 2);
  const totalCols = Math.ceil(total / 2);
  const xCenter   = ((totalCols - 1) / 2) * s;
  const x         = col * s - xCenter + (row === 1 ? s / 2 : 0);
  const y         = (row - 0.5) * s;
  return [x, y];
}

// ─── Exact-same-coordinate detection ─────────────────────────────────────────
//
// Startups geocoded to the exact same point are detected before the
// pixel-distance clustering loop. They render as a single stacked-location
// marker: "N startups at this location". No company names shown.

const EXACT_COORD_EPSILON = 1e-9;

function exactSameCoord(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): boolean {
  return (
    Math.abs(a.latitude  - b.latitude)  < EXACT_COORD_EPSILON &&
    Math.abs(a.longitude - b.longitude) < EXACT_COORD_EPSILON
  );
}

function groupByExactCoord(startups: Startup[]): Startup[][] {
  const groups: Startup[][] = [];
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

function createStackedLocationIcon(count: number, isLight: boolean): L.DivIcon {
  const size = 40;
  const bg     = isLight ? 'linear-gradient(135deg, #7c3aed, #4f46e5)' : 'linear-gradient(135deg, #4c1d95, #312e81)';
  const border = isLight ? '#ffffff' : '#7c3aed';
  const shadow = isLight ? '0 4px 14px rgba(124,58,237,0.32)' : '0 2px 8px rgba(0,0,0,0.4)';

  return L.divIcon({
    className: '',
    html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${bg};border:2px solid ${border};box-shadow:${shadow};display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff;font-family:system-ui;position:relative;">
      <span style="font-size:13px;font-weight:700;line-height:1;">${count}</span>
      <span style="font-size:7px;font-weight:600;opacity:0.85;line-height:1;margin-top:1px;">here</span>
    </div>`,
    iconSize:   [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function StartupMap({
  startups, center, selectedStartup, onSelectStartup, viewMode = 'map', showFilters = false,
}: StartupMapProps) {
  const mapRef           = useRef<HTMLDivElement>(null);
  const mapInstanceRef   = useRef<L.Map | null>(null);
  const markersLayerRef  = useRef<L.LayerGroup | null>(null);
  const tileLayerRef     = useRef<L.TileLayer | null>(null);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const userInteractedRef = useRef(false);
  const flyToTimeoutRef  = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevSelectedIdRef = useRef<string | null>(null);

  // ── Expanded-cluster state ──────────────────────────────────────────────
  // When the user taps a cluster, we store the IDs of all members here.
  // On the next renderMarkers() call (fired by zoomend), those IDs are
  // extracted from whatever clusters they belong to and rendered as a
  // forced-spread group instead of as a new cluster bubble.
  // This is reset when the user taps anywhere else or pans/zooms manually
  // after the spread has been shown.
  const expandedGroupRef = useRef<Set<string>>(new Set());

  const { resolvedTheme, theme } = useTheme();
  const isLight = (resolvedTheme || theme) === 'light';

  // ── Map initialisation (runs once) ───────────────────────────────────────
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

    const tileLayer = L.tileLayer(isLight ? LIGHT_TILE_URL : DARK_TILE_URL, {
      attribution: CARTO_ATTRIBUTION,
      subdomains: 'abcd',
      maxZoom: 19,
    }).addTo(map);

    tileLayerRef.current  = tileLayer;
    L.control.zoom({ position: 'topright' }).addTo(map);

    const markersLayer = L.layerGroup().addTo(map);
    markersLayerRef.current = markersLayer;

    map.on('mousedown', () => { userInteractedRef.current = true; });
    map.on('zoomstart', () => { userInteractedRef.current = true; });
    map.on('movestart', () => { userInteractedRef.current = true; });

    resizeObserverRef.current = new ResizeObserver(() => {
      mapInstanceRef.current?.invalidateSize({ animate: false });
    });
    resizeObserverRef.current.observe(mapRef.current);

    mapInstanceRef.current = map;

    requestAnimationFrame(() => { mapInstanceRef.current?.invalidateSize({ animate: false }); });
    const t1 = setTimeout(() => { mapInstanceRef.current?.invalidateSize({ animate: false }); }, 100);
    const t2 = setTimeout(() => { mapInstanceRef.current?.invalidateSize({ animate: false }); }, 350);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      if (flyToTimeoutRef.current) clearTimeout(flyToTimeoutRef.current);
      resizeObserverRef.current?.disconnect();
      map.remove();
      mapInstanceRef.current  = null;
      markersLayerRef.current = null;
      tileLayerRef.current    = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Tile theme switch ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!tileLayerRef.current) return;
    tileLayerRef.current.setUrl(isLight ? LIGHT_TILE_URL : DARK_TILE_URL);
    tileLayerRef.current.options.attribution = CARTO_ATTRIBUTION;
    const attrEl = mapInstanceRef.current?.getContainer().querySelector('.leaflet-control-attribution');
    if (attrEl) attrEl.innerHTML = CARTO_ATTRIBUTION;
  }, [isLight]);

  // ── Visibility / focus handlers ───────────────────────────────────────────
  useEffect(() => {
    if (!mapRef.current) return;
    const obs = new IntersectionObserver(entries => {
      for (const e of entries) {
        if (e.isIntersecting && mapInstanceRef.current) {
          mapInstanceRef.current.invalidateSize({ animate: false });
          tileLayerRef.current?.redraw();
        }
      }
    }, { threshold: 0.05 });
    obs.observe(mapRef.current);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    const fn = () => {
      if (document.visibilityState === 'visible' && mapInstanceRef.current) {
        mapInstanceRef.current.invalidateSize({ animate: false });
        tileLayerRef.current?.redraw();
      }
    };
    document.addEventListener('visibilitychange', fn);
    window.addEventListener('focus', fn);
    window.addEventListener('pageshow', fn);
    return () => {
      document.removeEventListener('visibilitychange', fn);
      window.removeEventListener('focus', fn);
      window.removeEventListener('pageshow', fn);
    };
  }, []);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || viewMode !== 'map') return;
    const t1 = setTimeout(() => { map.invalidateSize({ animate: false }); tileLayerRef.current?.redraw(); }, 50);
    const t2 = setTimeout(() => { map.invalidateSize({ animate: false }); }, 300);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [viewMode]);

  // ── Marker rendering ──────────────────────────────────────────────────────
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const renderMarkers = () => {
      const markersLayer = markersLayerRef.current;
      if (!markersLayer) return;
      markersLayer.clearLayers();

      const zoom = map.getZoom();

      // ── 1. Exact-same-coordinate groups ──────────────────────────────
      const validStartups = startups.filter(s => s.latitude != null && s.longitude != null);
      const exactGroups   = groupByExactCoord(validStartups);

      const stackedGroups: Startup[][] = [];
      const geoStartups: Startup[]    = [];

      for (const g of exactGroups) {
        if (g.length > 1) stackedGroups.push(g);
        else if (g[0])    geoStartups.push(g[0]);
      }

      // Render stacked-location markers (truly identical coordinates)
      for (const group of stackedGroups) {
        const rep = group[0];
        if (!rep?.latitude || !rep?.longitude) continue;

        if (group.some(s => s.id === selectedStartup?.id)) {
          // Show individual markers when one is selected
          group.forEach(startup => {
            const isSel = startup.id === selectedStartup?.id;
            const icon  = createMarkerIcon(startup, isSel, isLight);
            const m     = L.marker([startup.latitude!, startup.longitude!], { icon });
            const jc    = isLight ? '#047857' : '#10b981';
            m.bindTooltip(
              `<div style="font-family:system-ui;font-size:11px;font-weight:600;white-space:nowrap;">${startup.name}${startup.hiring ? ` <span style="color:${jc};font-size:9px;margin-left:3px;font-weight:700;">${startup.activeJobCount} jobs</span>` : ''}</div>`,
              { className: 'startup-tooltip', direction: 'top', offset: [0, -8] },
            );
            m.on('click', () => { userInteractedRef.current = true; onSelectStartup(startup); });
            markersLayer.addLayer(m);
          });
          continue;
        }

        const icon = createStackedLocationIcon(group.length, isLight);
        const m    = L.marker([rep.latitude, rep.longitude], { icon });
        const totalJobs = group.reduce((s, x) => s + (x.activeJobCount || 0), 0);
        const jobLine   = totalJobs > 0 ? ` · <span style="color:${isLight ? '#047857' : '#10b981'};font-weight:700;">${totalJobs} jobs</span>` : '';
        m.bindTooltip(
          `<div style="font-family:system-ui;font-size:11px;font-weight:600;white-space:nowrap;">${group.length} startups at this location${jobLine}</div>`,
          { className: 'startup-tooltip', direction: 'top', offset: [0, -8] },
        );
        m.on('click', () => { userInteractedRef.current = true; onSelectStartup(group[0]); });
        markersLayer.addLayer(m);
      }

      // ── 2. Geographic clustering ──────────────────────────────────────
      // IMPORTANT: startups in expandedGroupRef are pulled out BEFORE the
      // clustering loop. This prevents them from being re-clustered after a
      // cluster tap — they get rendered as a forced spread group instead.
      const expandedIds = expandedGroupRef.current;

      const forcedSpreadStartups: Startup[] = [];
      const clusterableStartups: Startup[]  = [];

      for (const s of geoStartups) {
        if (expandedIds.has(s.id)) forcedSpreadStartups.push(s);
        else                        clusterableStartups.push(s);
      }

      // Normal clustering on the remaining startups
      const distanceThreshold = zoom < 10 ? 40 : zoom < 13 ? 20 : 12;
      const geoClusters: Startup[][] = [];
      const usedGeo = new Set<string>();

      for (const startup of clusterableStartups) {
        if (usedGeo.has(startup.id)) continue;
        const p1 = map.latLngToContainerPoint([startup.latitude!, startup.longitude!]);
        const group: Startup[] = [startup];
        usedGeo.add(startup.id);

        for (const other of clusterableStartups) {
          if (usedGeo.has(other.id)) continue;
          const p2 = map.latLngToContainerPoint([other.latitude!, other.longitude!]);
          const dx = p1.x - p2.x, dy = p1.y - p2.y;
          if (Math.sqrt(dx * dx + dy * dy) < distanceThreshold) {
            group.push(other);
            usedGeo.add(other.id);
          }
        }
        geoClusters.push(group);
      }

      // ── 3. Render forced-spread group (from cluster tap) ──────────────
      // These are always rendered as individual markers with SPREAD_STEP_PX
      // spacing. If they've zoomed far enough apart naturally (≥ SPREAD_STEP_PX
      // on screen) we clear the expansion state and let them cluster normally.
      if (forcedSpreadStartups.length > 0) {
        if (forcedSpreadStartups.length === 1) {
          // Only one member left visible — clear expansion
          expandedGroupRef.current = new Set();
        } else {
          // Check if they're already naturally separated enough
          const pts = forcedSpreadStartups.map(s =>
            map.latLngToContainerPoint([s.latitude!, s.longitude!]),
          );
          let minNaturalDist = Infinity;
          for (let i = 0; i < pts.length; i++) {
            for (let j = i + 1; j < pts.length; j++) {
              const d = Math.sqrt(Math.pow(pts[i].x - pts[j].x, 2) + Math.pow(pts[i].y - pts[j].y, 2));
              if (d < minNaturalDist) minNaturalDist = d;
            }
          }

          if (minNaturalDist >= SPREAD_STEP_PX) {
            // Naturally separated — clear expansion, let them resume normal clustering
            expandedGroupRef.current = new Set();
          }
        }

        // Render spread markers (or natural positions if already separated)
        const isNowClear = expandedGroupRef.current.size === 0;

        forcedSpreadStartups.forEach((startup, i) => {
          const isSel = selectedStartup?.id === startup.id;
          const icon  = createMarkerIcon(startup, isSel, isLight);
          const m     = L.marker([startup.latitude!, startup.longitude!], { icon });

          if (!isNowClear) {
            // Apply grid spread so each company is individually visible
            const [dx, dy] = getSpreadOffset(i, forcedSpreadStartups.length);
            if (dx !== 0 || dy !== 0) {
              const pt = map.latLngToContainerPoint([startup.latitude!, startup.longitude!]);
              m.setLatLng(map.containerPointToLatLng([pt.x + dx, pt.y + dy]));
            }
          }

          const jc = isLight ? '#047857' : '#10b981';
          m.bindTooltip(
            `<div style="font-family:system-ui;font-size:11px;font-weight:600;white-space:nowrap;">${startup.name}${startup.hiring ? ` <span style="color:${jc};font-size:9px;margin-left:3px;font-weight:700;">${startup.activeJobCount} jobs</span>` : ''}</div>`,
            { className: 'startup-tooltip', direction: 'top', offset: [0, -8] },
          );
          m.on('click', () => { userInteractedRef.current = true; onSelectStartup(startup); });
          markersLayer.addLayer(m);
        });
      }

      // ── 4. Render normal geo clusters and singletons ──────────────────
      geoClusters.forEach(group => {
        const primary    = group.find(s => s.id === selectedStartup?.id) || group[0];
        const isSelected = selectedStartup?.id === primary.id;

        if (group.length > 1 && zoom < 15 && !isSelected) {
          // Cluster bubble
          const size         = 36;
          const clusterBg    = isLight ? 'linear-gradient(135deg, #4f46e5, #2563eb)' : 'linear-gradient(135deg, #312e81, #1e40af)';
          const clusterBorder = isLight ? '#ffffff' : '#6366f1';
          const clusterShadow = isLight ? '0 4px 14px rgba(37,99,235,0.28)' : '0 2px 8px rgba(0,0,0,0.3)';

          const icon = L.divIcon({
            className: '',
            html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${clusterBg};border:2px solid ${clusterBorder};box-shadow:${clusterShadow};display:flex;align-items:center;justify-content:center;color:#fff;font-size:13px;font-weight:700;font-family:system-ui;">${group.length}</div>`,
            iconSize:   [size, size],
            iconAnchor: [size / 2, size / 2],
          });

          const m = L.marker([primary.latitude!, primary.longitude!], { icon });
          m.bindTooltip(
            `${group.length} startups — tap to expand`,
            { className: 'startup-tooltip', direction: 'top', offset: [0, -8] },
          );
          m.on('click', () => {
            userInteractedRef.current = true;

            // Store the IDs of this cluster's members.
            // On the next renderMarkers() (triggered by zoomend), these IDs
            // are extracted from the clustering loop and rendered as a spread
            // group instead of a new cluster bubble.
            expandedGroupRef.current = new Set(group.map(s => s.id));

            map.flyTo(
              [primary.latitude!, primary.longitude!],
              map.getZoom() + 2,
              { duration: 0.5 },
            );
          });
          markersLayer.addLayer(m);

        } else {
          // Individual markers (group of 1, or zoom ≥ 15, or selected)
          group.forEach(startup => {
            const isSel = selectedStartup?.id === startup.id;
            const icon  = createMarkerIcon(startup, isSel, isLight);
            const m     = L.marker([startup.latitude!, startup.longitude!], { icon });
            const jc    = isLight ? '#047857' : '#10b981';
            m.bindTooltip(
              `<div style="font-family:system-ui;font-size:11px;font-weight:600;white-space:nowrap;">${startup.name}${startup.hiring ? ` <span style="color:${jc};font-size:9px;margin-left:3px;font-weight:700;">${startup.activeJobCount} jobs</span>` : ''}</div>`,
              { className: 'startup-tooltip', direction: 'top', offset: [0, -8] },
            );
            m.on('click', () => { userInteractedRef.current = true; onSelectStartup(startup); });
            markersLayer.addLayer(m);
          });
        }
      });
    };

    renderMarkers();
    map.on('zoomend', renderMarkers);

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

    return () => { map.off('zoomend', renderMarkers); };
  }, [startups, selectedStartup, onSelectStartup, isLight]);

  // ── Fly to selected startup ───────────────────────────────────────────────
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const newId = selectedStartup?.id || null;
    if (newId !== prevSelectedIdRef.current) {
      prevSelectedIdRef.current = newId;
      if (selectedStartup?.latitude && selectedStartup?.longitude) {
        if (flyToTimeoutRef.current) clearTimeout(flyToTimeoutRef.current);
        flyToTimeoutRef.current = setTimeout(() => {
          const targetZoom  = 14;
          const targetPoint = map.project([selectedStartup.latitude!, selectedStartup.longitude!], targetZoom);
          targetPoint.y += 80;
          map.flyTo(map.unproject(targetPoint, targetZoom), targetZoom, { duration: 0.8 });
        }, 100);
      }
    }
    return () => { if (flyToTimeoutRef.current) clearTimeout(flyToTimeoutRef.current); };
  }, [selectedStartup]);

  // ── Focus on Delhi NCR ────────────────────────────────────────────────────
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

      <div className="absolute inset-0 z-[400] pointer-events-none shadow-[inset_0_0_24px_rgba(0,0,0,0.06)] dark:shadow-[inset_0_0_32px_rgba(0,0,0,0.4)]" />

      <div className={cn(
        'absolute left-3 z-[1000] flex items-center gap-2 transition-all duration-200',
        showFilters ? 'top-[145px] md:top-[115px]' : 'top-3',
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
        .leaflet-container, .leaflet-container .leaflet-grab, .leaflet-grab {
          cursor: grab !important; cursor: -webkit-grab !important; cursor: -moz-grab !important;
        }
        .leaflet-container:active, .leaflet-drag-target, .leaflet-dragging .leaflet-container, .leaflet-grabbing {
          cursor: grabbing !important; cursor: -webkit-grabbing !important; cursor: -moz-grabbing !important;
        }
        .leaflet-interactive, .leaflet-marker-icon, .leaflet-control a { cursor: pointer !important; }
        .leaflet-popup-pane, .leaflet-control { cursor: auto; }
        .leaflet-tile { filter: saturate(1.08) contrast(1.02); }
        .leaflet-container { background: #f1f5f9 !important; }

        .startup-tooltip {
          background: rgba(255,255,255,0.95) !important;
          backdrop-filter: blur(8px) !important;
          border: 1px solid rgba(226,232,240,0.9) !important;
          color: #0f172a !important;
          border-radius: 10px !important;
          padding: 5px 10px !important;
          box-shadow: 0 8px 20px rgba(0,0,0,0.08), 0 2px 6px rgba(0,0,0,0.04) !important;
          cursor: default !important;
        }
        .startup-tooltip::before { border-top-color: #ffffff !important; }

        .leaflet-control-zoom {
          border: none !important;
          box-shadow: 0 4px 16px rgba(0,0,0,0.08) !important;
          border-radius: 12px !important;
          overflow: hidden !important;
        }
        .leaflet-control-zoom a {
          background: rgba(255,255,255,0.92) !important;
          backdrop-filter: blur(8px) !important;
          color: #1e293b !important;
          border-color: #f1f5f9 !important;
          transition: background 0.15s ease !important;
        }
        .leaflet-control-zoom a:hover { background: #ffffff !important; color: #4f46e5 !important; }
        .leaflet-control-attribution {
          background: rgba(255,255,255,0.85) !important;
          backdrop-filter: blur(4px) !important;
          color: #64748b !important;
          font-size: 9px !important;
          border-top-left-radius: 6px !important;
        }
        .leaflet-control-attribution a { color: #2563eb !important; }

        .dark .leaflet-tile { filter: brightness(0.95) contrast(1.05); }
        .dark .leaflet-container { background: oklch(0.09 0.009 242) !important; }
        .dark .startup-tooltip {
          background: oklch(0.125 0.011 242 / 0.95) !important;
          backdrop-filter: blur(8px) !important;
          border: 1px solid oklch(1 0 0 / 9%) !important;
          color: oklch(0.94 0.006 245) !important;
          box-shadow: 0 4px 16px oklch(0 0 0 / 0.4) !important;
        }
        .dark .startup-tooltip::before { border-top-color: oklch(0.125 0.011 242) !important; }
        .dark .leaflet-control-zoom a {
          background: oklch(0.125 0.011 242 / 0.9) !important;
          backdrop-filter: blur(8px) !important;
          color: oklch(0.94 0.006 245) !important;
          border-color: oklch(1 0 0 / 9%) !important;
        }
        .dark .leaflet-control-zoom a:hover { background: oklch(0.175 0.012 242) !important; color: oklch(0.8 0.15 258) !important; }
        .dark .leaflet-control-attribution { background: oklch(0.125 0.011 242 / 0.8) !important; color: oklch(0.58 0.012 245) !important; }
        .dark .leaflet-control-attribution a { color: oklch(0.62 0.22 258) !important; }
      `}</style>
    </div>
  );
}
