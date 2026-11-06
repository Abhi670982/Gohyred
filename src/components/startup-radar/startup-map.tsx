'use client';

import { useEffect, useRef, useCallback } from 'react';
import { useTheme } from 'next-themes';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import Supercluster from 'supercluster';
import { Building2, ChevronDown, Briefcase } from 'lucide-react';
import type { Startup } from './startup-card';
import { cn } from '@/lib/utils';
import { REGIONS } from '@/lib/startup-radar/constants';

interface StartupMapProps {
  startups: Startup[];
  center: [number, number];
  selectedStartup: Startup | null;
  onSelectStartup: (startup: Startup) => void;
  selectedArea?: string;
  viewMode?: 'map' | 'grid';
  showFilters?: boolean;
  totalStartupsCount?: number;
  totalJobsCount?: number;
  onOpenList?: () => void;
  loading?: boolean;
}

delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
});

const CARTO_KEY = process.env.NEXT_PUBLIC_CARTO_API_KEY || '';
const DARK_URL = `https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png${CARTO_KEY ? `?key=${CARTO_KEY}` : ''}`;
const LIGHT_URL = `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png${CARTO_KEY ? `?key=${CARTO_KEY}` : ''}`;
const CARTO_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';

import {
  getStartupLogoCandidateUrls,
  getInitials,
  getInitialsScheme,
  markLogoUrlFailed
} from '@/lib/startup-radar/logo-resolver';

// ─── Global Logo Fallback Handler (delegated to avoid duplicated inline scripts) ───
if (typeof window !== 'undefined' && !(window as any).__srLogoFallback) {
  (window as any).__srLogoFallback = (img: HTMLImageElement) => {
    if (img.src) {
      markLogoUrlFailed(img.src);
    }
    const c = img.closest('.marker-logo-container') as HTMLElement | null;
    if (c) {
      c.style.display = 'none';
      const n = c.nextElementSibling as HTMLElement | null;
      if (n) n.style.display = 'flex';
    }
  };
}

// ─── Fast Icon Caches ────────────────────────────────────────────────────────
const markerIconCache = new Map<string, L.DivIcon>();
const clusterIconCache = new Map<string, L.DivIcon>();

// ─── Marker icon ─────────────────────────────────────────────────────────────

function createMarkerIcon(
  startup: {
    id: string;
    name: string;
    logoUrl?: string | null;
    domain?: string | null;
    website?: string | null;
    hiring: boolean;
    activeJobCount: number;
  },
  isSelected: boolean,
  isLight: boolean,
): L.DivIcon {
  const cacheKey = `${startup.id}_${isSelected ? 1 : 0}_${isLight ? 1 : 0}_${startup.activeJobCount}`;
  const cached = markerIconCache.get(cacheKey);
  if (cached) return cached;

  const { name, hiring, activeJobCount } = startup;
  let size = activeJobCount >= 10 ? 46 : activeJobCount >= 4 ? 40 : activeJobCount >= 1 ? 36 : 32;
  if (isSelected) size += 8;

  const candidates = getStartupLogoCandidateUrls(startup);
  const primaryUrl = candidates[0] || null;
  const initials = getInitials(name);
  const initialsScheme = getInitialsScheme(name);

  const borderColor = isSelected
    ? (isLight ? '#4f46e5' : '#818cf8')
    : hiring
      ? (isLight ? '#4338ca' : '#6366f1')
      : (isLight ? '#94a3b8' : '#475569');

  const shadow = isSelected
    ? (isLight
      ? '0 0 0 3px rgba(79,70,229,0.35),0 8px 24px rgba(79,70,229,0.25)'
      : '0 0 0 3px rgba(129,140,248,0.4),0 6px 20px rgba(0,0,0,0.6)')
    : hiring
      ? (isLight
        ? '0 3px 10px rgba(67,56,202,0.2),0 1px 2px rgba(0,0,0,0.1)'
        : '0 2px 10px rgba(0,0,0,0.4),0 0 0 1px rgba(255,255,255,0.08)')
      : (isLight
        ? '0 2px 6px rgba(0,0,0,0.1)'
        : '0 1px 6px rgba(0,0,0,0.3)');

  const bb = isLight ? '#ffffff' : '#0f172a';
  const badge = hiring && activeJobCount > 0
    ? `<div class="marker-badge" style="border-color:${bb};">${activeJobCount}</div>`
    : '';

  const innerSize = size >= 48 ? 30 : size >= 44 ? 26 : size >= 40 ? 24 : size >= 36 ? 22 : 20;
  const fontSize = size > 44 ? 14 : size > 36 ? 12 : 10;
  const safeName = (name || '').replace(/["'<>&]/g, '');

  const logoHtml = primaryUrl
    ? `<div class="marker-logo-container">
        <div class="marker-logo-inner" style="width:${innerSize}px;height:${innerSize}px;">
          <img class="marker-logo-img" src="${primaryUrl}" alt="${safeName}" loading="lazy" onerror="window.__srLogoFallback&&window.__srLogoFallback(this)" />
        </div>
      </div>`
    : '';

  const initialsDisplay = primaryUrl ? 'none' : 'flex';
  const initialsHtml = `<div class="marker-initials-container" style="display:${initialsDisplay};background:${initialsScheme.bg};color:${initialsScheme.color};font-size:${fontSize}px;">${initials}</div>`;

  const html = `<div class="startup-marker-node" style="width:${size}px;height:${size}px;border:${isSelected ? 2.5 : 2}px solid ${borderColor};box-shadow:${shadow};">
    ${logoHtml}
    ${initialsHtml}
    ${badge}
  </div>`;

  const icon = L.divIcon({ className: '', html, iconSize: [size, size], iconAnchor: [size / 2, size / 2], popupAnchor: [0, -size / 2 - 4] });
  markerIconCache.set(cacheKey, icon);
  return icon;
}


// ─── Cluster icon ─────────────────────────────────────────────────────────────

function createClusterIcon(count: number, isLight: boolean): L.DivIcon {
  const cacheKey = `${count}_${isLight ? 1 : 0}`;
  const cached = clusterIconCache.get(cacheKey);
  if (cached) return cached;

  const size = 36;
  const bg = isLight ? 'linear-gradient(135deg,#4f46e5,#2563eb)' : 'linear-gradient(135deg,#312e81,#1e40af)';
  const bo = isLight ? '#ffffff' : '#6366f1';
  const sh = isLight ? '0 4px 14px rgba(37,99,235,0.28)' : '0 2px 8px rgba(0,0,0,0.3)';
  const icon = L.divIcon({
    className: '',
    html: `<div class="startup-cluster-node" style="width:${size}px;height:${size}px;background:${bg};border:2px solid ${bo};box-shadow:${sh};">${count}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
  clusterIconCache.set(cacheKey, icon);
  return icon;
}

// ─── Supercluster — hierarchical geographic clustering ─────────────────────────
const MIN_MAP_ZOOM = 9;
const MAX_MAP_ZOOM = 19;
const CLUSTER_RADIUS = 80;

// Bounding box for Delhi NCR and surrounding cities region (Meerut, Panipat, Rohtak, Rewari, Palwal, Hapur)
const NCR_BOUNDS: L.LatLngBoundsLiteral = [
  [27.3, 75.8], // South-West perimeter
  [30.0, 78.6], // North-East perimeter
];

const indexCache = new WeakMap<Startup[], Supercluster | null>();

function getClusterIndex(startups: Startup[]): Supercluster | null {
  let index = indexCache.get(startups);
  if (index !== undefined) return index;

  const validStartups = startups.filter(s => s.latitude != null && s.longitude != null);
  const coordCounts = new globalThis.Map<string, number>();

  const points = validStartups.map(s => {
    const lat = s.latitude as number;
    const lng = s.longitude as number;
    const key = `${lat.toFixed(5)}_${lng.toFixed(5)}`;
    
    const count = coordCounts.get(key) || 0;
    coordCounts.set(key, count + 1);
    
    // Apply concentric circle spiderfying for exact duplicates so they don't overlap
    // 1st item: center
    // 2nd-9th items: inner circle (radius ~15m)
    // 10th+ items: outer circle (radius ~30m)
    let jLat = lat;
    let jLng = lng;
    if (count > 0) {
      let ring = 1;
      let itemsInRing = 8;
      let indexInRing = count - 1;
      
      if (count > 8) {
        ring = 2;
        itemsInRing = 16;
        indexInRing = count - 9;
      }
      
      const angle = indexInRing * ((Math.PI * 2) / itemsInRing);
      const radius = ring * 0.0002; // ~20 meters per ring, wide enough for 40px markers
      
      // We offset the start angle slightly for inner vs outer rings to interleave them
      const angleOffset = ring === 2 ? (Math.PI / itemsInRing) : 0;
      
      jLat += Math.sin(angle + angleOffset) * radius;
      jLng += Math.cos(angle + angleOffset) * radius;
    }

    return {
      type: 'Feature' as const,
      properties: { id: s.id },
      geometry: { type: 'Point' as const, coordinates: [jLng, jLat] },
    };
  });

  if (!points.length) {
    index = null;
  } else {
    // maxZoom must be one less than the map's maxZoom so clusters break into individual markers at max zoom
    const idx = new Supercluster({ radius: CLUSTER_RADIUS, maxZoom: MAX_MAP_ZOOM - 1, minZoom: 0 });
    idx.load(points as any);
    index = idx;
  }
  indexCache.set(startups, index);
  return index;
}

// Fast localized search for first integer zoom (>= fromZoom) at which a startup
// is returned as an individual point instead of living inside a cluster.
function firstStandaloneZoom(index: Supercluster, id: string, fromZoom: number, lat?: number | null, lng?: number | null): number | null {
  const zStart = Math.max(0, Math.floor(fromZoom));
  const bbox: [number, number, number, number] = (lat != null && lng != null)
    ? [lng - 0.05, lat - 0.05, lng + 0.05, lat + 0.05]
    : [-180, -85, 180, 85];

  for (let z = zStart; z <= MAX_MAP_ZOOM; z++) {
    const items = index.getClusters(bbox, z) as any[];
    if (items.some(f => !f.properties?.cluster && f.properties?.id === id)) return z;
  }
  return null;
}

// ─── Component ───────────────────────────────────────────────────────────────

interface MarkerRecord {
  marker: L.Marker;
  isCluster: boolean;
  count?: number;
  isSel?: boolean;
  isLight?: boolean;
}

export default function StartupMap({
  startups, center, selectedStartup, onSelectStartup, selectedArea, viewMode = 'map', showFilters = false,
  totalStartupsCount, totalJobsCount, onOpenList, loading = false,
}: StartupMapProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const renderedMarkersRef = useRef<Map<string, MarkerRecord>>(new Map());
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const resizeObsRef = useRef<ResizeObserver | null>(null);
  const userInteractedRef = useRef(false);
  const flyToTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevSelIdRef = useRef<string | null>(null);
  const prevDataRef = useRef<Startup[] | null>(null);
  const prevAreaRef = useRef<string | undefined>(selectedArea);
  const selectViaMapRef = useRef(false);
  const isFirstFitRef = useRef(true);

  // ── Live data refs — updated every render, read by the stable renderMarkers ──
  const startupsRef = useRef<Startup[]>(startups);
  const selectedStartupRef = useRef<Startup | null>(selectedStartup);
  const onSelectRef = useRef(onSelectStartup);
  const isLightRef = useRef(false);

  const { resolvedTheme, theme } = useTheme();
  const isLight = (resolvedTheme || theme) === 'light';

  // Keep data refs current
  useEffect(() => {
    startupsRef.current = startups;
    selectedStartupRef.current = selectedStartup;
    onSelectRef.current = onSelectStartup;
    isLightRef.current = isLight;
  }, [startups, selectedStartup, onSelectStartup, isLight]);

  // ── Map init (once) ───────────────────────────────────────────────────────
  useEffect(() => {
    if (!mapRef.current || mapInstanceRef.current) return;

    const map = L.map(mapRef.current, {
      center,
      zoom: 11,
      minZoom: MIN_MAP_ZOOM,
      maxZoom: MAX_MAP_ZOOM,
      maxBounds: NCR_BOUNDS,
      maxBoundsViscosity: 1.0,
      zoomControl: false,
      attributionControl: true,
      zoomAnimation: true,
      fadeAnimation: true,
      markerZoomAnimation: true,
    });

    const tile = L.tileLayer(isLightRef.current ? LIGHT_URL : DARK_URL, {
      attribution: CARTO_ATTR,
      subdomains: 'abcd',
      minZoom: MIN_MAP_ZOOM,
      maxZoom: MAX_MAP_ZOOM,
    }).addTo(map);

    tileLayerRef.current = tile;
    markersLayerRef.current = L.layerGroup().addTo(map);
    L.control.zoom({ position: 'topright' }).addTo(map);

    map.on('mousedown', () => { userInteractedRef.current = true; });
    map.on('zoomstart', () => { userInteractedRef.current = true; });
    map.on('movestart', () => { userInteractedRef.current = true; });

    // ── Key-based marker reconciliation with viewport padding ──
    const renderMarkers = () => {
      const layer = markersLayerRef.current;
      const _map = mapInstanceRef.current;
      if (!layer || !_map) return;

      const _startups = startupsRef.current;
      const _selected = selectedStartupRef.current;
      const _onSelect = onSelectRef.current;
      const _isLight = isLightRef.current;

      const index = getClusterIndex(_startups);
      if (!index) {
        layer.clearLayers();
        renderedMarkersRef.current.clear();
        return;
      }

      const byId = new Map<string, Startup>();
      for (const s of _startups) byId.set(s.id, s);

      const z = Math.floor(_map.getZoom());
      const vb = _map.getBounds();
      const west = vb.getWest();
      const south = vb.getSouth();
      const east = vb.getEast();
      const north = vb.getNorth();
      // Apply 15% viewport buffer so slight panning does not constantly thrash boundary markers
      const padLng = (east - west) * 0.15;
      const padLat = (north - south) * 0.15;

      const items = index.getClusters(
        [west - padLng, south - padLat, east + padLng, north + padLat],
        z,
      ) as any[];

      const nextKeys = new Set<string>();

      // Helper for every individual-startup marker
      const bindMarker = (m: L.Marker, startupId: string, initialName: string, initialHiring: boolean, initialJobCount: number) => {
        const jc = _isLight ? '#047857' : '#10b981';
        m.bindTooltip(
          `<div style="font-family:system-ui;font-size:11px;font-weight:600;white-space:nowrap;">${initialName}${initialHiring ? ` <span style="color:${jc};font-size:9px;margin-left:3px;font-weight:700;">${initialJobCount} jobs</span>` : ''}</div>`,
          { className: 'startup-tooltip', direction: 'top', offset: [0, -8] }
        );
        m.on('click', () => {
          userInteractedRef.current = true;
          selectViaMapRef.current = true;
          // ISSUE 2 FIX: Always resolve the latest startup object from the live startups ref
          const latestStartup = startupsRef.current.find(item => item.id === startupId);
          if (latestStartup) {
            onSelectRef.current(latestStartup);
          }
        });
      };

      for (const item of items) {
        if (item.properties?.cluster) {
          const clusterId = item.properties.cluster_id as number;
          const count = item.properties.point_count as number;
          const [lng, lat] = item.geometry.coordinates as [number, number];
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

          const key = `cluster-${clusterId}`;
          nextKeys.add(key);

          const existing = renderedMarkersRef.current.get(key);
          if (existing) {
            // ISSUE 1 FIX: Always update position to the CURRENT cluster coordinates
            existing.marker.setLatLng([lat, lng]);
            if (existing.count !== count || existing.isLight !== _isLight) {
              existing.marker.setIcon(createClusterIcon(count, _isLight));
              existing.marker.setTooltipContent(`${count} startups in this area`);
              existing.count = count;
              existing.isLight = _isLight;
            }
            // ISSUE 1 FIX: Rebind click handler to the current Supercluster index and zoom/lat/lng context
            existing.marker.off('click');
            existing.marker.on('click', () => {
              userInteractedRef.current = true;
              const ez = index.getClusterExpansionZoom(clusterId);
              const targetZoom = Math.min(Math.max(ez, z + 1), MAX_MAP_ZOOM);
              _map.flyTo([lat, lng], targetZoom, { duration: 0.5, easeLinearity: 0.25 });
            });
          } else {
            const m = L.marker([lat, lng], { icon: createClusterIcon(count, _isLight) });
            m.bindTooltip(`${count} startups in this area`, {
              className: 'startup-tooltip',
              direction: 'top',
              offset: [0, -8],
            });
            m.on('click', () => {
              userInteractedRef.current = true;
              const ez = index.getClusterExpansionZoom(clusterId);
              const targetZoom = Math.min(Math.max(ez, z + 1), MAX_MAP_ZOOM);
              _map.flyTo([lat, lng], targetZoom, { duration: 0.5, easeLinearity: 0.25 });
            });
            layer.addLayer(m);
            renderedMarkersRef.current.set(key, { marker: m, isCluster: true, count, isLight: _isLight });
          }
        } else {
          const s = byId.get(item.properties?.id as string);
          if (!s || s.latitude == null || s.longitude == null) continue;
          
          // Use the jittered coordinates from Supercluster, NOT s.latitude/s.longitude directly
          const [lng, lat] = item.geometry.coordinates as [number, number];

          const key = `startup-${s.id}`;
          nextKeys.add(key);

          const isSel = s.id === _selected?.id;
          const existing = renderedMarkersRef.current.get(key);

          if (existing) {
            if (existing.isSel !== isSel || existing.isLight !== _isLight) {
              existing.marker.setIcon(createMarkerIcon(s, isSel, _isLight));
              existing.marker.setZIndexOffset(isSel ? 1000 : 0);
              existing.isSel = isSel;
              existing.isLight = _isLight;
            }
            const jc = _isLight ? '#047857' : '#10b981';
            existing.marker.setTooltipContent(
              `<div style="font-family:system-ui;font-size:11px;font-weight:600;white-space:nowrap;">${s.name}${s.hiring ? ` <span style="color:${jc};font-size:9px;margin-left:3px;font-weight:700;">${s.activeJobCount} jobs</span>` : ''}</div>`
            );
            // Ensure the marker is at the jittered position
            existing.marker.setLatLng([lat, lng]);
          } else {
            const m = L.marker([lat, lng], {
              icon: createMarkerIcon(s, isSel, _isLight),
              zIndexOffset: isSel ? 1000 : 0,
            });
            bindMarker(m, s.id, s.name, s.hiring, s.activeJobCount);
            layer.addLayer(m);
            renderedMarkersRef.current.set(key, { marker: m, isCluster: false, isSel, isLight: _isLight });
          }
        }
      }

      // Remove markers that are no longer visible in the padded viewport/zoom
      for (const [key, record] of renderedMarkersRef.current.entries()) {
        if (!nextKeys.has(key)) {
          layer.removeLayer(record.marker);
          renderedMarkersRef.current.delete(key);
        }
      }
    };

    // Register once — never removed, never recreated
    map.on('zoomend', renderMarkers);
    map.on('moveend', renderMarkers);

    // Also expose renderMarkers so the data-update effect can call it directly
    (map as any)._renderMarkers = renderMarkers;

    mapInstanceRef.current = map;

    requestAnimationFrame(() => { mapInstanceRef.current?.invalidateSize({ animate: false }); });
    const t1 = setTimeout(() => { mapInstanceRef.current?.invalidateSize({ animate: false }); }, 100);
    const t2 = setTimeout(() => { mapInstanceRef.current?.invalidateSize({ animate: false }); }, 350);
    const renderedMarkers = renderedMarkersRef.current;

    return () => {
      clearTimeout(t1); clearTimeout(t2);
      if (flyToTimerRef.current) clearTimeout(flyToTimerRef.current);
      resizeObsRef.current?.disconnect();
      map.remove();
      if (mapInstanceRef.current === map) {
        mapInstanceRef.current = null;
        markersLayerRef.current = null;
        renderedMarkers.clear();
        tileLayerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Re-render markers whenever data changes ───────────────────────────────
  // Refs are already updated before this runs (assignments at top of render).
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const fn = (map as any)._renderMarkers as (() => void) | undefined;

    const areaChanged = selectedArea !== prevAreaRef.current;
    if (areaChanged) {
      prevAreaRef.current = selectedArea;
    }

    if (startups !== prevDataRef.current) {
      const prevData = prevDataRef.current;
      prevDataRef.current = startups;

      // Invalidate cluster markers across Supercluster index updates to prevent stale cluster ID reuse
      const layer = markersLayerRef.current;
      if (layer) {
        for (const [key, record] of renderedMarkersRef.current.entries()) {
          if (record.isCluster) {
            layer.removeLayer(record.marker);
            renderedMarkersRef.current.delete(key);
          }
        }
      }

      // Fit bounds on first load, Area filter change, or when search/filtering yields a focused subset
      const isFilteredSubset = startups.length > 0 && startups.length < 50 && prevData !== null && startups.length !== prevData.length;

      if (isFirstFitRef.current || areaChanged || isFilteredSubset) {
        const coords = startups
          .filter(s => s.latitude != null && s.longitude != null)
          .map(s => [s.latitude!, s.longitude!] as [number, number]);

        if (coords.length > 0) {
          if (coords.length === 1 && !isFirstFitRef.current) {
            map.invalidateSize({ animate: false });
            map.flyTo(coords[0], Math.max(map.getZoom(), 14), { duration: 0.5 });
          } else {
            const b = L.latLngBounds(coords);
            if (b.isValid()) {
              map.invalidateSize({ animate: false });
              map.fitBounds(b, { padding: [50, 50], maxZoom: 14, animate: !isFirstFitRef.current });
              isFirstFitRef.current = false;
            }
          }
        } else if (isFirstFitRef.current) {
          // Fallback to Delhi NCR bounds if no valid coordinates on first load
          const r = REGIONS['Delhi NCR'];
          if (r) {
            const [s, w, n, e] = r.bounds;
            map.invalidateSize({ animate: false });
            map.fitBounds([[s, w], [n, e]] as L.LatLngBoundsExpression, { padding: [40, 40], maxZoom: r.zoom, animate: false });
            isFirstFitRef.current = false;
          }
        }
      }
    }

    if (fn) fn();
  }, [startups, selectedStartup, isLight, selectedArea]);


  // ── Tile theme switch ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!tileLayerRef.current) return;
    tileLayerRef.current.setUrl(isLight ? LIGHT_URL : DARK_URL);
    const el = mapInstanceRef.current?.getContainer().querySelector('.leaflet-control-attribution');
    if (el) el.innerHTML = CARTO_ATTR;
  }, [isLight]);

  // ── Resize / visibility handlers ──────────────────────────────────────────
  useEffect(() => {
    if (!mapRef.current) return;
    resizeObsRef.current = new ResizeObserver(() => { mapInstanceRef.current?.invalidateSize({ animate: false }); });
    resizeObsRef.current.observe(mapRef.current);
    return () => resizeObsRef.current?.disconnect();
  }, []);

  useEffect(() => {
    if (!mapRef.current) return;
    const obs = new IntersectionObserver(entries => {
      for (const e of entries)
        if (e.isIntersecting) { mapInstanceRef.current?.invalidateSize({ animate: false }); tileLayerRef.current?.redraw(); }
    }, { threshold: 0.05 });
    obs.observe(mapRef.current);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    const fn = () => {
      if (document.visibilityState === 'visible') { mapInstanceRef.current?.invalidateSize({ animate: false }); tileLayerRef.current?.redraw(); }
    };
    document.addEventListener('visibilitychange', fn);
    window.addEventListener('focus', fn);
    window.addEventListener('pageshow', fn);
    return () => { document.removeEventListener('visibilitychange', fn); window.removeEventListener('focus', fn); window.removeEventListener('pageshow', fn); };
  }, []);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || viewMode !== 'map') return;
    const t1 = setTimeout(() => { map.invalidateSize({ animate: false }); tileLayerRef.current?.redraw(); }, 50);
    const t2 = setTimeout(() => { map.invalidateSize({ animate: false }); }, 300);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [viewMode]);

  // ── Fly to selected startup ───────────────────────────────────────────────
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const id = selectedStartup?.id ?? null;
    if (id === prevSelIdRef.current) return;
    prevSelIdRef.current = id;
    if (selectViaMapRef.current) { selectViaMapRef.current = false; return; }
    const lat = selectedStartup?.latitude;
    const lng = selectedStartup?.longitude;
    if (id == null || lat == null || lng == null) return;
    if (flyToTimerRef.current) clearTimeout(flyToTimerRef.current);
    flyToTimerRef.current = setTimeout(() => {
      const index = getClusterIndex(startupsRef.current);
      if (!index) return;
      const standalone = firstStandaloneZoom(index, id, map.getZoom(), lat, lng);
      const target = standalone ?? Math.min(Math.max(Math.floor(map.getZoom()) + 1, 14), MAX_MAP_ZOOM);
      const pt = map.project([lat, lng], target);
      pt.y += 80;
      map.flyTo(map.unproject(pt, target), target, { duration: 0.65 });
    }, 120);
    return () => { if (flyToTimerRef.current) clearTimeout(flyToTimerRef.current); };
  }, [selectedStartup]);

  // ── Delhi NCR reset ───────────────────────────────────────────────────────
  const handleFocusDelhi = useCallback(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const r = REGIONS['Delhi NCR'];
    if (r) {
      const [s, w, n, e] = r.bounds;
      map.flyToBounds([[s, w], [n, e]] as L.LatLngBoundsExpression, { padding: [40, 40], maxZoom: r.zoom, duration: 0.65 });
    }
  }, []);

  return (
    <div className="w-full h-full relative overflow-hidden">
      <div ref={mapRef} className="w-full h-full" />
      <div className="absolute inset-0 z-[400] pointer-events-none shadow-[inset_0_0_24px_rgba(0,0,0,0.06)] dark:shadow-[inset_0_0_32px_rgba(0,0,0,0.4)]" />

      {/* ─── Consolidated Map Status Overlay ─────────────────────────────── */}
      <div className={cn(
        'absolute left-2.5 sm:left-3.5 z-[1000] flex flex-wrap items-center gap-1.5 sm:gap-2 transition-all duration-200 pointer-events-auto max-w-[calc(100%-52px)] sm:max-w-none',
        showFilters ? 'top-[145px] md:top-[115px]' : 'top-2.5 sm:top-3.5'
      )}>
        <div className="backdrop-blur-md bg-background/90 dark:bg-[#0B0F17]/90 px-3 py-1 text-xs border border-border/70 dark:border-white/10 rounded-xl shadow-xs flex items-center gap-2 shrink-0 whitespace-nowrap h-7 sm:h-8">
          <div className="flex items-center gap-1 text-foreground dark:text-[#F5F7FA]">
            <span className="font-semibold tabular-nums">{startups.length}</span>
            <span className="text-muted-foreground dark:text-[#D7DCE5] font-normal hidden sm:inline">
              {startups.length === 1 ? 'startup in view' : 'startups in view'}
            </span>
            <span className="text-muted-foreground dark:text-[#D7DCE5] font-normal sm:hidden">in view</span>
          </div>

          {totalJobsCount !== undefined && (
            <>
              <span className="w-1 h-1 rounded-full bg-border dark:bg-white/20" />
              <div className="flex items-center gap-1 text-foreground dark:text-[#F5F7FA]">
                <Briefcase className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-primary" />
                <span className="font-semibold tabular-nums">{totalJobsCount.toLocaleString()}</span>
                <span className="text-muted-foreground dark:text-[#D7DCE5] font-normal hidden sm:inline">
                  {totalJobsCount === 1 ? 'active job' : 'active jobs'}
                </span>
                <span className="text-muted-foreground dark:text-[#D7DCE5] font-normal sm:hidden">
                  {totalJobsCount === 1 ? 'job' : 'jobs'}
                </span>
              </div>
            </>
          )}

          <span className="w-1 h-1 rounded-full bg-border dark:bg-white/20" />

          <button
            onClick={handleFocusDelhi}
            className="text-[11px] font-medium text-primary dark:text-[#38bdf8] hover:underline transition-all cursor-pointer flex items-center gap-1"
            title="Reset map view to Delhi NCR"
          >
            Reset View
          </button>
        </div>

        {/* Mobile Directory Sheet Trigger */}
        {totalStartupsCount !== undefined && onOpenList && (
          <button
            onClick={onOpenList}
            className="lg:hidden backdrop-blur-md bg-background/90 dark:bg-[#0B0F17]/90 text-foreground dark:text-[#F5F7FA] px-2.5 py-1 text-xs font-semibold hover:bg-muted/70 transition-all cursor-pointer rounded-xl shadow-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 border border-border/70 dark:border-white/10 h-7 sm:h-8"
            title="View full startup directory list"
          >
            <Building2 className="w-3.5 h-3.5 text-primary" />
            <span className="tabular-nums">Directory ({totalStartupsCount.toLocaleString()})</span>
            <ChevronDown className="w-3 h-3 text-muted-foreground" />
          </button>
        )}
      </div>

      <style dangerouslySetInnerHTML={{ __html: `
        .leaflet-container,.leaflet-container .leaflet-grab,.leaflet-grab{cursor:grab !important}
        .leaflet-container:active,.leaflet-drag-target,.leaflet-dragging .leaflet-container,.leaflet-grabbing{cursor:grabbing !important}
        .leaflet-interactive,.leaflet-marker-icon,.leaflet-control a{cursor:pointer !important}
        .leaflet-popup-pane,.leaflet-control{cursor:auto}
        .leaflet-tile{filter:saturate(1.08) contrast(1.02)}
        .leaflet-container{background:#f1f5f9 !important}
        .startup-tooltip{background:rgba(255,255,255,0.95) !important;backdrop-filter:blur(8px) !important;border:1px solid rgba(226,232,240,0.9) !important;color:#0f172a !important;border-radius:10px !important;padding:5px 10px !important;box-shadow:0 8px 20px rgba(0,0,0,0.08) !important;cursor:default !important}
        .startup-tooltip::before{border-top-color:#ffffff !important}
        
        @media (max-width: 1023px) {
          .leaflet-top.leaflet-right .leaflet-control-zoom {
            margin-top: 78px !important;
            margin-right: 8px !important;
          }
        }
        @media (min-width: 1024px) {
          .leaflet-top.leaflet-right .leaflet-control-zoom {
            margin-top: 10px !important;
            margin-right: 12px !important;
          }
        }

        .leaflet-control-zoom{border:none !important;box-shadow:0 4px 16px rgba(0,0,0,0.15) !important;border-radius:12px !important;overflow:hidden !important}
        .leaflet-control-zoom a{background:rgba(255,255,255,0.92) !important;backdrop-filter:blur(8px) !important;color:#1e293b !important;border-color:#f1f5f9 !important;transition:background 0.15s ease !important}
        .leaflet-control-zoom a:hover{background:#ffffff !important;color:#4f46e5 !important}
        .leaflet-control-attribution{background:rgba(255,255,255,0.85) !important;backdrop-filter:blur(4px) !important;color:#64748b !important;font-size:9px !important;border-top-left-radius:6px !important}
        .leaflet-control-attribution a{color:#2563eb !important}
        .dark .leaflet-tile{filter:brightness(0.95) contrast(1.05)}
        .dark .leaflet-container{background:oklch(0.09 0.009 242) !important}
        .dark .startup-tooltip{background:oklch(0.125 0.011 242/0.95) !important;backdrop-filter:blur(8px) !important;border:1px solid oklch(1 0 0/9%) !important;color:#F5F7FA !important;box-shadow:0 4px 16px oklch(0 0 0/0.4) !important}
        .dark .startup-tooltip::before{border-top-color:oklch(0.125 0.011 242) !important}
        .dark .leaflet-control-zoom a{background:rgba(11, 15, 23, 0.95) !important;backdrop-filter:blur(8px) !important;color:#F5F7FA !important;border-color:rgba(255, 255, 255, 0.08) !important}
        .dark .leaflet-control-zoom a:hover{background:rgba(30, 41, 59, 0.95) !important;color:#38bdf8 !important}
        .dark .leaflet-control-attribution{background:oklch(0.125 0.011 242/0.8) !important;color:#D7DCE5 !important}
        .dark .leaflet-control-attribution a{color:#38bdf8 !important}

        /* Marker Styles */
        .marker-badge {
          position: absolute;
          bottom: -3px;
          right: -3px;
          min-width: 18px;
          height: 18px;
          border-radius: 9px;
          background: #10b981;
          color: #ffffff;
          font-size: 9px;
          font-weight: 700;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 0 4px;
          border-width: 2px;
          border-style: solid;
          font-family: system-ui, -apple-system, sans-serif;
          box-shadow: 0 1px 4px rgba(0,0,0,0.3);
          z-index: 10;
          pointer-events: none;
        }
        .marker-logo-container {
          width: 100%;
          height: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          box-sizing: border-box;
          border-radius: 50%;
          overflow: hidden;
          background: #ffffff;
        }
        .marker-logo-inner {
          display: flex;
          align-items: center;
          justify-content: center;
          box-sizing: border-box;
          flex-shrink: 0;
          overflow: hidden;
        }
        .marker-logo-img {
          width: 100% !important;
          height: 100% !important;
          max-width: 100% !important;
          max-height: 100% !important;
          object-fit: contain !important;
          display: block;
          margin: auto;
          flex-shrink: 0;
        }
        .marker-initials-container {
          align-items: center;
          justify-content: center;
          width: 100%;
          height: 100%;
          border-radius: 50%;
          font-weight: 700;
          font-family: system-ui, -apple-system, sans-serif;
          letter-spacing: 0.5px;
          box-sizing: border-box;
        }
        .startup-marker-node {
          position: relative;
          border-radius: 50%;
          overflow: visible;
          background: #ffffff;
          box-sizing: border-box;
          cursor: pointer;
          will-change: transform;
          transform: translateZ(0);
          transition: transform 0.15s cubic-bezier(0.4, 0, 0.2, 1), box-shadow 0.15s ease;
        }
        .startup-cluster-node {
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          color: #fff;
          font-size: 13px;
          font-weight: 700;
          font-family: system-ui, -apple-system, sans-serif;
          cursor: pointer;
          box-sizing: border-box;
          will-change: transform;
          transform: translateZ(0);
          transition: transform 0.15s cubic-bezier(0.4, 0, 0.2, 1), box-shadow 0.15s ease;
        }
        .startup-marker-node:hover {
          transform: scale(1.12) translateZ(0);
        }
        .startup-cluster-node:hover {
          transform: scale(1.08) translateZ(0);
        }

        @media (prefers-reduced-motion: reduce) {
          .startup-marker-node,
          .startup-cluster-node {
            transition: none !important;
          }
          .startup-marker-node:hover,
          .startup-cluster-node:hover {
            transform: none !important;
          }
        }
      ` }} />
    </div>
  );
}

