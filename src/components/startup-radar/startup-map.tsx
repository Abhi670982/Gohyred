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

delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  iconUrl:       'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  shadowUrl:     'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
});

const CARTO_KEY  = process.env.NEXT_PUBLIC_CARTO_API_KEY || '';
const DARK_URL   = `https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png${CARTO_KEY ? `?key=${CARTO_KEY}` : ''}`;
const LIGHT_URL  = `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png${CARTO_KEY ? `?key=${CARTO_KEY}` : ''}`;
const CARTO_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';

// ─── Marker icon ─────────────────────────────────────────────────────────────

function getInitials(name: string): string {
  const w = name.trim().split(/\s+/);
  return w.length === 1 ? w[0][0].toUpperCase() : (w[0][0] + w[1][0]).toUpperCase();
}

function createMarkerIcon(
  startup: { name: string; logoUrl?: string | null; hiring: boolean; activeJobCount: number },
  isSelected: boolean,
  isLight: boolean,
): L.DivIcon {
  const { name, logoUrl, hiring, activeJobCount } = startup;
  let size = activeJobCount >= 10 ? 48 : activeJobCount >= 4 ? 42 : activeJobCount >= 1 ? 36 : 30;
  if (isSelected) size += 8;

  const borderColor = isSelected
    ? (isLight ? '#4f46e5' : '#818cf8')
    : hiring ? (isLight ? '#4338ca' : '#6366f1') : (isLight ? '#94a3b8' : '#475569');

  const shadow = isSelected
    ? (isLight
        ? '0 0 0 3px rgba(79,70,229,0.3),0 8px 24px rgba(79,70,229,0.22),inset 0 1px 1px rgba(255,255,255,0.6)'
        : '0 0 0 3px rgba(129,140,248,0.3),0 4px 16px rgba(0,0,0,0.4)')
    : hiring
      ? (isLight ? '0 4px 12px rgba(67,56,202,0.22),0 1px 3px rgba(0,0,0,0.1)' : '0 2px 8px rgba(0,0,0,0.3)')
      : (isLight ? '0 2px 6px rgba(0,0,0,0.1)' : '0 1px 4px rgba(0,0,0,0.2)');

  const bg = logoUrl
    ? (isLight ? '#ffffff' : '#1e293b')
    : (isLight ? 'linear-gradient(135deg,#4f46e5,#3b82f6)' : 'linear-gradient(135deg,#312e81,#1e40af)');

  const initialsColor = hiring
    ? (isLight ? '#ffffff' : '#c7d2fe')
    : (isLight ? '#475569' : '#94a3b8');

  const inner = logoUrl
    ? `<img src="${logoUrl}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:50%;" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'" />`
    : '';
  const initialsDisplay = logoUrl ? 'none' : 'flex';
  const bb = isLight ? '#ffffff' : '#0f172a';
  const badge = hiring && activeJobCount > 0
    ? `<div style="position:absolute;bottom:-4px;right:-4px;min-width:18px;height:18px;border-radius:9px;background:#10b981;color:#fff;font-size:9px;font-weight:700;display:flex;align-items:center;justify-content:center;padding:0 4px;border:2px solid ${bb};font-family:system-ui;">${activeJobCount}</div>`
    : '';

  const html = `<div style="width:${size}px;height:${size}px;border-radius:50%;border:${isSelected ? 3 : 2}px solid ${borderColor};box-shadow:${shadow};position:relative;overflow:visible;background:${bg};">
    ${inner}
    <div style="display:${initialsDisplay};align-items:center;justify-content:center;width:100%;height:100%;border-radius:50%;color:${initialsColor};font-size:${size > 40 ? 14 : size > 34 ? 12 : 10}px;font-weight:700;font-family:system-ui;">${getInitials(name)}</div>
    ${badge}
  </div>`;

  return L.divIcon({ className: '', html, iconSize: [size, size], iconAnchor: [size / 2, size / 2], popupAnchor: [0, -size / 2 - 4] });
}

// ─── Cluster icon ─────────────────────────────────────────────────────────────

function createClusterIcon(count: number, isLight: boolean): L.DivIcon {
  const size = 36;
  const bg   = isLight ? 'linear-gradient(135deg,#4f46e5,#2563eb)' : 'linear-gradient(135deg,#312e81,#1e40af)';
  const bo   = isLight ? '#ffffff' : '#6366f1';
  const sh   = isLight ? '0 4px 14px rgba(37,99,235,0.28)' : '0 2px 8px rgba(0,0,0,0.3)';
  return L.divIcon({
    className: '',
    html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${bg};border:2px solid ${bo};box-shadow:${sh};display:flex;align-items:center;justify-content:center;color:#fff;font-size:13px;font-weight:700;font-family:system-ui;">${count}</div>`,
    iconSize: [size, size], iconAnchor: [size / 2, size / 2],
  });
}

// ─── Stacked-location icon (exact-same-coord group) ───────────────────────────

function createStackedIcon(count: number, isLight: boolean): L.DivIcon {
  const size = 40;
  const bg   = isLight ? 'linear-gradient(135deg,#7c3aed,#4f46e5)' : 'linear-gradient(135deg,#4c1d95,#312e81)';
  const bo   = isLight ? '#ffffff' : '#7c3aed';
  return L.divIcon({
    className: '',
    html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${bg};border:2px solid ${bo};box-shadow:0 4px 14px rgba(124,58,237,0.32);display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff;font-family:system-ui;">
      <span style="font-size:13px;font-weight:700;line-height:1;">${count}</span>
      <span style="font-size:7px;font-weight:600;opacity:0.85;line-height:1;margin-top:1px;">here</span>
    </div>`,
    iconSize: [size, size], iconAnchor: [size / 2, size / 2],
  });
}

// ─── Spread offset (grid — no circles) ───────────────────────────────────────

const SPREAD_PX = 56;

function getSpreadOffset(i: number, total: number): [number, number] {
  if (total <= 1) return [0, 0];
  const s = SPREAD_PX;
  if (total === 2) return i === 0 ? [-s / 2, 0] : [s / 2, 0];
  if (total === 3) return [(i - 1) * s, 0];
  const row = i % 2, col = Math.floor(i / 2), cols = Math.ceil(total / 2);
  const x = col * s - ((cols - 1) / 2) * s + (row === 1 ? s / 2 : 0);
  const y = (row - 0.5) * s;
  return [x, y];
}

// ─── Exact-coord grouping ─────────────────────────────────────────────────────

const EPS = 1e-9;
function sameCoord(a: Startup, b: Startup) {
  return Math.abs((a.latitude ?? 0) - (b.latitude ?? 0)) < EPS &&
         Math.abs((a.longitude ?? 0) - (b.longitude ?? 0)) < EPS;
}
function groupExact(list: Startup[]): Startup[][] {
  const out: Startup[][] = [], used = new Set<string>();
  for (const s of list) {
    if (used.has(s.id)) continue;
    const g: Startup[] = [s]; used.add(s.id);
    for (const o of list) {
      if (used.has(o.id)) continue;
      if (sameCoord(s, o)) { g.push(o); used.add(o.id); }
    }
    out.push(g);
  }
  return out;
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function StartupMap({
  startups, center, selectedStartup, onSelectStartup, viewMode = 'map', showFilters = false,
}: StartupMapProps) {
  const mapRef            = useRef<HTMLDivElement>(null);
  const mapInstanceRef    = useRef<L.Map | null>(null);
  const markersLayerRef   = useRef<L.LayerGroup | null>(null);
  const tileLayerRef      = useRef<L.TileLayer | null>(null);
  const resizeObsRef      = useRef<ResizeObserver | null>(null);
  const userInteractedRef = useRef(false);
  const flyToTimerRef     = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevSelIdRef      = useRef<string | null>(null);

  // ── Live data refs — updated every render, read by the stable renderMarkers ──
  // This pattern avoids stale closures without re-registering Leaflet listeners.
  const startupsRef        = useRef<Startup[]>(startups);
  const selectedStartupRef = useRef<Startup | null>(selectedStartup);
  const onSelectRef        = useRef(onSelectStartup);
  const isLightRef         = useRef(false);

  // Expanded-cluster ref: set on cluster click, read by next renderMarkers call
  const expandedRef = useRef<Set<string>>(new Set());

  const { resolvedTheme, theme } = useTheme();
  const isLight = (resolvedTheme || theme) === 'light';

  // Keep data refs current every render — no effect needed
  startupsRef.current        = startups;
  selectedStartupRef.current = selectedStartup;
  onSelectRef.current        = onSelectStartup;
  isLightRef.current         = isLight;

  // ── Map init (once) ───────────────────────────────────────────────────────
  useEffect(() => {
    if (!mapRef.current || mapInstanceRef.current) return;

    const map = L.map(mapRef.current, {
      center, zoom: 11, zoomControl: false, attributionControl: true,
      zoomAnimation: true, fadeAnimation: true,
    });

    const tile = L.tileLayer(isLightRef.current ? LIGHT_URL : DARK_URL, {
      attribution: CARTO_ATTR, subdomains: 'abcd', maxZoom: 19,
    }).addTo(map);

    tileLayerRef.current    = tile;
    markersLayerRef.current = L.layerGroup().addTo(map);
    L.control.zoom({ position: 'topright' }).addTo(map);

    map.on('mousedown', () => { userInteractedRef.current = true; });
    map.on('zoomstart', () => { userInteractedRef.current = true; });
    map.on('movestart',  () => { userInteractedRef.current = true; });

    // ── Single stable renderMarkers — registered once, never removed ───────
    // Reads ALL data from refs so it always sees the latest values even though
    // it was created at mount time and is never recreated.
    const renderMarkers = () => {
      const layer    = markersLayerRef.current;
      const _map     = mapInstanceRef.current;
      if (!layer || !_map) return;
      layer.clearLayers();

      const _startups  = startupsRef.current;
      const _selected  = selectedStartupRef.current;
      const _onSelect  = onSelectRef.current;
      const _isLight   = isLightRef.current;
      const _expanded  = expandedRef.current;
      const zoom       = _map.getZoom();

      // ── 1. Exact-same-coord groups ──────────────────────────────────
      const valid   = _startups.filter(s => s.latitude != null && s.longitude != null);
      const exact   = groupExact(valid);
      const stacked: Startup[][] = [];
      const geo:     Startup[]   = [];

      for (const g of exact) {
        if (g.length > 1) stacked.push(g);
        else if (g[0])    geo.push(g[0]);
      }

      for (const group of stacked) {
        const rep = group[0];
        if (!rep?.latitude || !rep?.longitude) continue;

        if (group.some(s => s.id === _selected?.id)) {
          group.forEach(s => {
            const m = L.marker([s.latitude!, s.longitude!], { icon: createMarkerIcon(s, s.id === _selected?.id, _isLight) });
            const jc = _isLight ? '#047857' : '#10b981';
            m.bindTooltip(`<div style="font-family:system-ui;font-size:11px;font-weight:600;white-space:nowrap;">${s.name}${s.hiring ? ` <span style="color:${jc};font-size:9px;margin-left:3px;font-weight:700;">${s.activeJobCount} jobs</span>` : ''}</div>`,
              { className: 'startup-tooltip', direction: 'top', offset: [0, -8] });
            m.on('click', () => { userInteractedRef.current = true; _onSelect(s); });
            layer.addLayer(m);
          });
          continue;
        }

        const m  = L.marker([rep.latitude, rep.longitude], { icon: createStackedIcon(group.length, _isLight) });
        const tj = group.reduce((a, s) => a + (s.activeJobCount || 0), 0);
        const jl = tj > 0 ? ` · <span style="color:${_isLight ? '#047857' : '#10b981'};font-weight:700;">${tj} jobs</span>` : '';
        m.bindTooltip(`<div style="font-family:system-ui;font-size:11px;font-weight:600;white-space:nowrap;">${group.length} startups at this location${jl}</div>`,
          { className: 'startup-tooltip', direction: 'top', offset: [0, -8] });
        m.on('click', () => { userInteractedRef.current = true; _onSelect(group[0]); });
        layer.addLayer(m);
      }

      // ── 2. Pull expanded IDs out BEFORE clustering ───────────────────
      const spreadList: Startup[] = [];
      const clusterList: Startup[] = [];
      for (const s of geo) {
        if (_expanded.size > 0 && _expanded.has(s.id)) spreadList.push(s);
        else clusterList.push(s);
      }

      // ── 3. Cluster the rest ──────────────────────────────────────────
      const threshold = zoom < 10 ? 40 : zoom < 13 ? 20 : 12;
      const clusters: Startup[][] = [];
      const used = new Set<string>();

      for (const s of clusterList) {
        if (used.has(s.id)) continue;
        const p1 = _map.latLngToContainerPoint([s.latitude!, s.longitude!]);
        const g: Startup[] = [s]; used.add(s.id);
        for (const o of clusterList) {
          if (used.has(o.id)) continue;
          const p2 = _map.latLngToContainerPoint([o.latitude!, o.longitude!]);
          if (Math.hypot(p1.x - p2.x, p1.y - p2.y) < threshold) { g.push(o); used.add(o.id); }
        }
        clusters.push(g);
      }

      // ── 4. Render forced-spread group ────────────────────────────────
      if (spreadList.length > 0) {
        // If they're now naturally separated, clear and let them cluster again
        let autoSeparated = spreadList.length === 1;
        if (!autoSeparated && spreadList.length > 1) {
          const pts = spreadList.map(s => _map.latLngToContainerPoint([s.latitude!, s.longitude!]));
          let min = Infinity;
          for (let i = 0; i < pts.length; i++)
            for (let j = i + 1; j < pts.length; j++)
              min = Math.min(min, Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y));
          if (min >= SPREAD_PX) autoSeparated = true;
        }
        if (autoSeparated) expandedRef.current = new Set();

        spreadList.forEach((s, i) => {
          const m = L.marker([s.latitude!, s.longitude!], { icon: createMarkerIcon(s, s.id === _selected?.id, _isLight) });
          if (!autoSeparated) {
            const [dx, dy] = getSpreadOffset(i, spreadList.length);
            if (dx || dy) {
              const pt = _map.latLngToContainerPoint([s.latitude!, s.longitude!]);
              m.setLatLng(_map.containerPointToLatLng([pt.x + dx, pt.y + dy]));
            }
          }
          const jc = _isLight ? '#047857' : '#10b981';
          m.bindTooltip(`<div style="font-family:system-ui;font-size:11px;font-weight:600;white-space:nowrap;">${s.name}${s.hiring ? ` <span style="color:${jc};font-size:9px;margin-left:3px;font-weight:700;">${s.activeJobCount} jobs</span>` : ''}</div>`,
            { className: 'startup-tooltip', direction: 'top', offset: [0, -8] });
          m.on('click', () => { userInteractedRef.current = true; _onSelect(s); });
          layer.addLayer(m);
        });
      }

      // ── 5. Render normal clusters / singletons ───────────────────────
      clusters.forEach(group => {
        const primary    = group.find(s => s.id === _selected?.id) ?? group[0];
        const isSelected = _selected?.id === primary.id;

        if (group.length > 1 && zoom < 15 && !isSelected) {
          const m = L.marker([primary.latitude!, primary.longitude!], { icon: createClusterIcon(group.length, _isLight) });
          m.bindTooltip(`${group.length} startups — tap to expand`,
            { className: 'startup-tooltip', direction: 'top', offset: [0, -8] });
          m.on('click', () => {
            userInteractedRef.current = true;
            expandedRef.current = new Set(group.map(s => s.id));
            _map.flyTo([primary.latitude!, primary.longitude!], _map.getZoom() + 2, { duration: 0.5 });
          });
          layer.addLayer(m);
        } else {
          group.forEach(s => {
            const m = L.marker([s.latitude!, s.longitude!], { icon: createMarkerIcon(s, s.id === _selected?.id, _isLight) });
            const jc = _isLight ? '#047857' : '#10b981';
            m.bindTooltip(`<div style="font-family:system-ui;font-size:11px;font-weight:600;white-space:nowrap;">${s.name}${s.hiring ? ` <span style="color:${jc};font-size:9px;margin-left:3px;font-weight:700;">${s.activeJobCount} jobs</span>` : ''}</div>`,
              { className: 'startup-tooltip', direction: 'top', offset: [0, -8] });
            m.on('click', () => { userInteractedRef.current = true; _onSelect(s); });
            layer.addLayer(m);
          });
        }
      });
    };

    // Register once — never removed, never recreated
    map.on('zoomend', renderMarkers);
    map.on('moveend',  renderMarkers);

    // Also expose renderMarkers so the data-update effect can call it directly
    (map as any)._renderMarkers = renderMarkers;

    mapInstanceRef.current = map;

    requestAnimationFrame(() => { mapInstanceRef.current?.invalidateSize({ animate: false }); });
    const t1 = setTimeout(() => { mapInstanceRef.current?.invalidateSize({ animate: false }); }, 100);
    const t2 = setTimeout(() => { mapInstanceRef.current?.invalidateSize({ animate: false }); }, 350);

    return () => {
      clearTimeout(t1); clearTimeout(t2);
      if (flyToTimerRef.current) clearTimeout(flyToTimerRef.current);
      resizeObsRef.current?.disconnect();
      map.remove();
      mapInstanceRef.current  = null;
      markersLayerRef.current = null;
      tileLayerRef.current    = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Re-render markers whenever data changes ───────────────────────────────
  // Refs are already updated before this runs (assignments at top of render).
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const fn = (map as any)._renderMarkers as (() => void) | undefined;
    if (fn) fn();

    if (startups.length > 0 && !userInteractedRef.current) {
      const coords = startups
        .filter(s => s.latitude != null && s.longitude != null)
        .map(s => [s.latitude!, s.longitude!] as [number, number]);
      if (coords.length) {
        const b = L.latLngBounds(coords);
        if (b.isValid()) map.fitBounds(b, { padding: [40, 40], maxZoom: 13 });
      }
    }
  }, [startups, selectedStartup, isLight]);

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
    if (!selectedStartup?.latitude || !selectedStartup?.longitude) return;
    if (flyToTimerRef.current) clearTimeout(flyToTimerRef.current);
    flyToTimerRef.current = setTimeout(() => {
      const z  = 14;
      const pt = map.project([selectedStartup.latitude!, selectedStartup.longitude!], z);
      pt.y += 80;
      map.flyTo(map.unproject(pt, z), z, { duration: 0.8 });
    }, 100);
    return () => { if (flyToTimerRef.current) clearTimeout(flyToTimerRef.current); };
  }, [selectedStartup]);

  // ── Delhi NCR reset ───────────────────────────────────────────────────────
  const handleFocusDelhi = useCallback(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const r = REGIONS['Delhi NCR'];
    if (r) {
      const [s, w, n, e] = r.bounds;
      map.flyToBounds([[s, w], [n, e]] as L.LatLngBoundsExpression, { padding: [40, 40], maxZoom: r.zoom, duration: 0.8 });
    }
  }, []);

  return (
    <div className="w-full h-full relative overflow-hidden">
      <div ref={mapRef} className="w-full h-full" />
      <div className="absolute inset-0 z-[400] pointer-events-none shadow-[inset_0_0_24px_rgba(0,0,0,0.06)] dark:shadow-[inset_0_0_32px_rgba(0,0,0,0.4)]" />

      <div className={cn('absolute left-3 z-[1000] flex items-center gap-2 transition-all duration-200', showFilters ? 'top-[145px] md:top-[115px]' : 'top-3')}>
        <div className="backdrop-blur-md bg-background/90 px-3 py-1.5 text-xs font-medium border border-border/80 rounded-xl shadow-xs">
          <span className="text-foreground font-semibold">{startups.length}</span>
          <span className="text-muted-foreground ml-1">startups on map</span>
        </div>
        <button onClick={handleFocusDelhi} className="backdrop-blur-md bg-background/90 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/10 transition-colors cursor-pointer border border-border/80 rounded-xl shadow-xs" title="Reset to Delhi NCR view">
          📍 Delhi NCR
        </button>
      </div>

      <style jsx global>{`
        .leaflet-container,.leaflet-container .leaflet-grab,.leaflet-grab{cursor:grab !important}
        .leaflet-container:active,.leaflet-drag-target,.leaflet-dragging .leaflet-container,.leaflet-grabbing{cursor:grabbing !important}
        .leaflet-interactive,.leaflet-marker-icon,.leaflet-control a{cursor:pointer !important}
        .leaflet-popup-pane,.leaflet-control{cursor:auto}
        .leaflet-tile{filter:saturate(1.08) contrast(1.02)}
        .leaflet-container{background:#f1f5f9 !important}
        .startup-tooltip{background:rgba(255,255,255,0.95) !important;backdrop-filter:blur(8px) !important;border:1px solid rgba(226,232,240,0.9) !important;color:#0f172a !important;border-radius:10px !important;padding:5px 10px !important;box-shadow:0 8px 20px rgba(0,0,0,0.08) !important;cursor:default !important}
        .startup-tooltip::before{border-top-color:#ffffff !important}
        .leaflet-control-zoom{border:none !important;box-shadow:0 4px 16px rgba(0,0,0,0.08) !important;border-radius:12px !important;overflow:hidden !important}
        .leaflet-control-zoom a{background:rgba(255,255,255,0.92) !important;backdrop-filter:blur(8px) !important;color:#1e293b !important;border-color:#f1f5f9 !important;transition:background 0.15s ease !important}
        .leaflet-control-zoom a:hover{background:#ffffff !important;color:#4f46e5 !important}
        .leaflet-control-attribution{background:rgba(255,255,255,0.85) !important;backdrop-filter:blur(4px) !important;color:#64748b !important;font-size:9px !important;border-top-left-radius:6px !important}
        .leaflet-control-attribution a{color:#2563eb !important}
        .dark .leaflet-tile{filter:brightness(0.95) contrast(1.05)}
        .dark .leaflet-container{background:oklch(0.09 0.009 242) !important}
        .dark .startup-tooltip{background:oklch(0.125 0.011 242/0.95) !important;backdrop-filter:blur(8px) !important;border:1px solid oklch(1 0 0/9%) !important;color:oklch(0.94 0.006 245) !important;box-shadow:0 4px 16px oklch(0 0 0/0.4) !important}
        .dark .startup-tooltip::before{border-top-color:oklch(0.125 0.011 242) !important}
        .dark .leaflet-control-zoom a{background:oklch(0.125 0.011 242/0.9) !important;backdrop-filter:blur(8px) !important;color:oklch(0.94 0.006 245) !important;border-color:oklch(1 0 0/9%) !important}
        .dark .leaflet-control-zoom a:hover{background:oklch(0.175 0.012 242) !important;color:oklch(0.8 0.15 258) !important}
        .dark .leaflet-control-attribution{background:oklch(0.125 0.011 242/0.8) !important;color:oklch(0.58 0.012 245) !important}
        .dark .leaflet-control-attribution a{color:oklch(0.62 0.22 258) !important}
      `}</style>
    </div>
  );
}
