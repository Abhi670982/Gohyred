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
  iconUrl:       'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  shadowUrl:     'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
});

const CARTO_KEY  = process.env.NEXT_PUBLIC_CARTO_API_KEY || '';
const DARK_URL   = `https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png${CARTO_KEY ? `?key=${CARTO_KEY}` : ''}`;
const LIGHT_URL  = `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png${CARTO_KEY ? `?key=${CARTO_KEY}` : ''}`;
const CARTO_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';

import {
  getStartupLogoCandidateUrls,
  getInitials,
  getInitialsScheme
} from '@/lib/startup-radar/logo-resolver';

// ─── Marker icon ─────────────────────────────────────────────────────────────

function createMarkerIcon(
  startup: {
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
  const { name, hiring, activeJobCount } = startup;
  let size = activeJobCount >= 10 ? 46 : activeJobCount >= 4 ? 40 : activeJobCount >= 1 ? 36 : 32;
  if (isSelected) size += 8;

  const candidates = getStartupLogoCandidateUrls(startup);
  const primaryUrl = candidates[0] || null;
  const fallbackUrls = candidates.slice(1);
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
    ? `<div style="position:absolute;bottom:-3px;right:-3px;min-width:18px;height:18px;border-radius:9px;background:#10b981;color:#ffffff;font-size:9px;font-weight:700;display:flex;align-items:center;justify-content:center;padding:0 4px;border:2px solid ${bb};font-family:system-ui,-apple-system,sans-serif;box-shadow:0 1px 4px rgba(0,0,0,0.3);z-index:10;pointer-events:none;">${activeJobCount}</div>`
    : '';

  const innerSize = size >= 48 ? 30 : size >= 44 ? 26 : size >= 40 ? 24 : size >= 36 ? 22 : 20;
  const fontSize = size > 44 ? 14 : size > 36 ? 12 : 10;
  const safeName = (name || '').replace(/["'<>&]/g, '');
  const fallbacksStr = fallbackUrls.join('|').replace(/"/g, '&quot;');

  const logoHtml = primaryUrl
    ? `<div class="marker-logo-container" style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;box-sizing:border-box;border-radius:50%;overflow:hidden;background:#ffffff;">
        <div class="marker-logo-inner" style="width:${innerSize}px;height:${innerSize}px;max-width:${innerSize}px;max-height:${innerSize}px;display:flex;align-items:center;justify-content:center;box-sizing:border-box;flex-shrink:0;overflow:hidden;">
          <img class="marker-logo-img" src="${primaryUrl}" data-fallbacks="${fallbacksStr}" data-fallback-idx="0" alt="${safeName}" loading="lazy" style="width:100% !important;height:100% !important;max-width:100% !important;max-height:100% !important;object-fit:contain !important;display:block;margin:auto;flex-shrink:0;" onload="if((this.src.indexOf('google.com/s2/favicons')!==-1||this.src.indexOf('duckduckgo.com/ip3')!==-1)&&this.naturalWidth<=16&&this.naturalHeight<=16){const f=(this.getAttribute('data-fallbacks')||'').split('|').filter(Boolean);const i=parseInt(this.getAttribute('data-fallback-idx')||'0',10);if(i<f.length){this.setAttribute('data-fallback-idx',String(i+1));this.src=f[i];}else{const c=this.closest('.marker-logo-container');if(c){c.style.display='none';const n=c.nextElementSibling;if(n){n.style.display='flex';}}}}" onerror="const f=(this.getAttribute('data-fallbacks')||'').split('|').filter(Boolean);const i=parseInt(this.getAttribute('data-fallback-idx')||'0',10);if(i<f.length){this.setAttribute('data-fallback-idx',String(i+1));this.src=f[i];}else{const c=this.closest('.marker-logo-container');if(c){c.style.display='none';const n=c.nextElementSibling;if(n){n.style.display='flex';}}}" />
        </div>
      </div>`
    : '';

  const initialsDisplay = primaryUrl ? 'none' : 'flex';
  const initialsHtml = `<div class="marker-initials-container" style="display:${initialsDisplay};align-items:center;justify-content:center;width:100%;height:100%;border-radius:50%;background:${initialsScheme.bg};color:${initialsScheme.color};font-size:${fontSize}px;font-weight:700;font-family:system-ui,-apple-system,sans-serif;letter-spacing:0.5px;box-sizing:border-box;">${initials}</div>`;

  const html = `<div class="startup-marker-node" style="width:${size}px;height:${size}px;border-radius:50%;border:${isSelected ? 2.5 : 2}px solid ${borderColor};box-shadow:${shadow};position:relative;overflow:visible;background:#ffffff;box-sizing:border-box;cursor:pointer;">
    ${logoHtml}
    ${initialsHtml}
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

// ─── Supercluster — hierarchical geographic clustering ─────────────────────────
// One lightweight index per dataset array (cached by identity) is queried by
// viewport + zoom. Supercluster pre-computes the entire zoom hierarchy, so
// zooming in produces genuinely progressive splits and individual markers are
// returned at their exact stored coordinates. Clusters are spatial
// aggregations: they only ever show a count, anchored at the geographic
// centroid of their real members.
//
// Cluster *clicks* are hybrid (see planClusterInteraction): instead of flying
// to the zoom where the clicked cluster fully dissolves, the map zooms only
// +1..+2 levels and — when the cluster is small enough to stay together
// there — its members are temporarily drawn as individual markers inside a
// small bounded footprint around the geographic centroid. That display-only
// expansion never touches the startup records or their stored lat/lng; any
// map zoom, panning the cluster out of view, clicking elsewhere, or a dataset
// change returns to pure supercluster rendering.
const MIN_MAP_ZOOM = 9;
const MAX_MAP_ZOOM = 19; // must cover the tile layer's max zoom
const CLUSTER_RADIUS = 80; // supercluster tile px (≈40 px on the Leaflet map)

// Bounding box for Delhi NCR and surrounding cities region (Meerut, Panipat, Rohtak, Rewari, Palwal, Hapur)
const NCR_BOUNDS: L.LatLngBoundsLiteral = [
  [27.3, 75.8], // South-West perimeter
  [30.0, 78.6], // North-East perimeter
];

const indexCache = new WeakMap<Startup[], Supercluster | null>();

function getClusterIndex(startups: Startup[]): Supercluster | null {
  let index = indexCache.get(startups);
  if (index !== undefined) return index;

  const points = startups
    .filter(s => s.latitude != null && s.longitude != null)
    .map(s => ({
      type: 'Feature' as const,
      properties: { id: s.id },
      geometry: { type: 'Point' as const, coordinates: [s.longitude as number, s.latitude as number] },
    }));

  if (!points.length) {
    index = null;
  } else {
    const idx = new Supercluster({ radius: CLUSTER_RADIUS, maxZoom: MAX_MAP_ZOOM, minZoom: 0 });
    idx.load(points as any);
    index = idx;
  }
  indexCache.set(startups, index);
  return index;
}

// First integer zoom (>= fromZoom) at which a startup is returned as an
// individual point instead of living inside a cluster. Returns null when it can
// never be standalone, e.g. members that share identical coordinates.
function firstStandaloneZoom(index: Supercluster, id: string, fromZoom: number): number | null {
  for (let z = Math.max(0, Math.floor(fromZoom)); z <= MAX_MAP_ZOOM; z++) {
    const items = index.getClusters([-180, -85, 180, 85], z) as any[];
    if (items.some(f => !f.properties?.cluster && f.properties?.id === id)) return z;
  }
  return null;
}

// ─── Hybrid cluster click — limited zoom + bounded local expansion ───────────
// Clicking a cluster does NOT fly to the zoom where it fully dissolves.
// Instead the map zooms a limited +1..+2 levels (depending on size, capped at
// the zoom that keeps the cluster's geographic area comfortably inside the
// viewport). Normal pan/zoom keeps using plain supercluster rendering; the
// expansion below is only the temporary display state of the single clicked
// cluster while the map rests on that zoom.

// Largest cluster that is allowed to locally expand its members after a click.
// Anything bigger is never scattered — the user instead sees the smaller
// geographic sub-clusters supercluster reveals as they keep drilling in.
const EXPAND_MAX_COUNT = 24;

// Hard cap on the marker-to-centroid offset of the local layout (screen px).
const SPREAD_MAX_RADIUS = 56;

interface ExpandedCluster {
  memberIds: string[];        // leaf startup ids (supercluster leaf order)
  memberSet: Set<string>;
  count: number;              // === memberIds.length
  centroid: [number, number]; // geographic cluster centroid (lat, lng)
  zoom: number;               // integer map zoom this expansion is valid at
  clusterIdAtZoom: number;    // supercluster node id at `zoom` (the bubble replaced)
}

// Deterministic, bounded, compact layout: member markers are placed on a
// centred grid (short rows re-centred, small per-point jitter) so the group
// reads as a small natural blob — never a spiderfy ring, fan or wide scatter.
// The orthogonal half-extent grows with the member count (34px for a handful
// up to a hard cap of SPREAD_MAX_RADIUS for ~24) so the whole footprint stays
// visually tight at every cluster size. Pure display math — no data touched.
function spreadOffsets(n: number): Array<[number, number]> {
  const R = n <= 4 ? 34 : n <= 8 ? 44 : n <= 16 ? 52 : SPREAD_MAX_RADIUS;
  let cols = Math.max(1, Math.ceil(Math.sqrt(n)));
  let rows = Math.ceil(n / cols);
  while (rows > cols) { cols += 1; rows = Math.ceil(n / cols); } // keep it squarish
  const s = Math.max(cols, rows) > 1 ? (2 * R) / Math.max(cols - 1, rows - 1) : 0;

  const out: Array<[number, number]> = [];
  let i = 0;
  for (let r = 0; r < rows && i < n; r++) {
    const len = Math.min(cols, n - i);
    for (let c = 0; c < len; c++) {
      const seed = (i * 2654435761 + n * 40503) >>> 0;
      const jx = (((seed >>> 13) % 9) - 4) * R * 0.018;
      const jy = (((seed >>> 21) % 9) - 4) * R * 0.018;
      out.push([
        (c - (len - 1) / 2) * s + jx,
        (r - (rows - 1) / 2) * s + jy,
      ]);
      i++;
    }
  }
  return out.length ? out : [[0, 0]];
}

// Searches the whole cluster hierarchy at integer `zoom` for the cluster whose
// member leaves are exactly `memberSet`. Used to keep a temporary local
// expansion in sync with what supercluster would otherwise render.
function findClusterWithLeaves(index: Supercluster, memberSet: Set<string>, count: number, zoom: number): any | null {
  const items = index.getClusters([-180, -85, 180, 85], zoom) as any[];
  for (const it of items) {
    const p = it.properties as { cluster?: boolean; point_count?: number; cluster_id?: number } | null;
    if (!p?.cluster || p.point_count !== count) continue;
    const leaves = index.getLeaves(p.cluster_id as number, Infinity) as any[];
    if (leaves.length !== count) continue;
    let ok = true;
    for (const lf of leaves) {
      if (!memberSet.has(lf.properties?.id as string)) { ok = false; break; }
    }
    if (ok) return it;
  }
  return null;
}

interface ClusterPlan {
  center: [number, number];
  target: number;
  expand: ExpandedCluster | null;
}

// Decide what a cluster click should do — purely client-side, using the loaded
// index (0 API/DB calls). Returns the limited target zoom, the centre to fly
// to, and (when the cluster stays whole there and is small enough) the local
// expansion to apply once the map lands.
function planClusterInteraction(index: Supercluster, clusterId: number, map: L.Map): ClusterPlan | null {
  const leaves = index.getLeaves(clusterId, Infinity) as any[];
  const ids: string[] = [];
  const pts: [number, number][] = [];
  for (const leaf of leaves) {
    const pid = leaf.properties?.id as string | undefined;
    if (pid == null) continue;
    ids.push(pid);
    const [lng, lat] = leaf.geometry.coordinates as [number, number];
    if (Number.isFinite(lat) && Number.isFinite(lng)) pts.push([lat, lng]);
  }
  if (!ids.length) return null;

  const count = ids.length;
  const bounds = L.latLngBounds(pts);
  const fallbackCenter: [number, number] = pts[0];
  const cur = Math.floor(map.getZoom());
  const delta = count > EXPAND_MAX_COUNT ? 1 : 2; // larger clusters zoom less

  // Limited zoom: at most +1..+2 levels per click (never the full expansion
  // zoom), and never past the zoom that fits the members' actual bounds inside
  // the viewport with comfortable padding.
  let target = cur + delta;
  if (bounds.isValid()) {
    const fit = map.getBoundsZoom(bounds, false, L.point(64, 64));
    if (Number.isFinite(fit)) target = Math.floor(fit);
  }
  target = Math.min(Math.max(target, cur + 1), cur + delta, MAX_MAP_ZOOM);

  // Predict what the index returns after that limited zoom.
  const idSet = new Set(ids);
  const still = findClusterWithLeaves(index, idSet, count, target);
  let expand: ExpandedCluster | null = null;
  if (still) {
    const [clng, clat] = still.geometry.coordinates as [number, number];
    if (count <= EXPAND_MAX_COUNT) {
      // Small enough to show members directly: once the map lands on `target`,
      // scatter them in the small bounded footprint (display-only positions).
      expand = {
        memberIds: ids,
        memberSet: idSet,
        count,
        centroid: [clat, clng],
        zoom: target,
        clusterIdAtZoom: still.properties.cluster_id as number,
      };
    } else {
      // Large clusters are never scattered. If supercluster's guaranteed split
      // into smaller geographic sub-clusters is only slightly further away,
      // take one extra bounded step so the user sees the hierarchy instead of
      // clicking the same huge bubble repeatedly.
      const ez = index.getClusterExpansionZoom(clusterId);
      if (typeof ez === 'number' && Number.isFinite(ez) && ez > target && ez <= cur + 3) {
        target = Math.min(ez, MAX_MAP_ZOOM);
      }
    }
  }

  return {
    center: bounds.isValid() ? [bounds.getCenter().lat, bounds.getCenter().lng] : fallbackCenter,
    target,
    expand,
  };
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function StartupMap({
  startups, center, selectedStartup, onSelectStartup, viewMode = 'map', showFilters = false,
  totalStartupsCount, totalJobsCount, onOpenList, loading = false,
}: StartupMapProps) {
  const mapRef            = useRef<HTMLDivElement>(null);
  const mapInstanceRef    = useRef<L.Map | null>(null);
  const markersLayerRef   = useRef<L.LayerGroup | null>(null);
  const tileLayerRef      = useRef<L.TileLayer | null>(null);
  const resizeObsRef      = useRef<ResizeObserver | null>(null);
  const userInteractedRef = useRef(false);
  const flyToTimerRef     = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevSelIdRef      = useRef<string | null>(null);
  // Temporary local expansion of one clicked cluster (hybrid click UX).
  const expandedClusterRef = useRef<ExpandedCluster | null>(null);
  const prevDataRef        = useRef<Startup[] | null>(null);
  // True while the current selection change came from clicking an on-screen
  // marker (possibly a member of a locally expanded cluster) — such changes
  // must NOT re-fly the map; only list/sidebar selections navigate.
  const selectViaMapRef    = useRef(false);
  const isFirstFitRef      = useRef(true);

  // ── Live data refs — updated every render, read by the stable renderMarkers ──
  // This pattern avoids stale closures without re-registering Leaflet listeners.
  const startupsRef        = useRef<Startup[]>(startups);
  const selectedStartupRef = useRef<Startup | null>(selectedStartup);
  const onSelectRef        = useRef(onSelectStartup);
  const isLightRef         = useRef(false);

  const { resolvedTheme, theme } = useTheme();
  const isLight = (resolvedTheme || theme) === 'light';

  // Keep data refs current
  useEffect(() => {
    startupsRef.current        = startups;
    selectedStartupRef.current = selectedStartup;
    onSelectRef.current        = onSelectStartup;
    isLightRef.current         = isLight;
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
    });

    const tile = L.tileLayer(isLightRef.current ? LIGHT_URL : DARK_URL, {
      attribution: CARTO_ATTR,
      subdomains: 'abcd',
      minZoom: MIN_MAP_ZOOM,
      maxZoom: MAX_MAP_ZOOM,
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
      // ── 1. Query the hierarchical index for this viewport + zoom ──────
      const index = getClusterIndex(_startups);
      if (!index) return;

      const byId = new Map<string, Startup>();
      for (const s of _startups) byId.set(s.id, s);

      const z  = Math.floor(_map.getZoom());
      const vb = _map.getBounds();
      let items = index.getClusters(
        [vb.getWest(), vb.getSouth(), vb.getEast(), vb.getNorth()],
        z,
      ) as any[];

      // Helper for every individual-startup marker (tooltip + select click).
      const bindMarker = (m: L.Marker, s: Startup) => {
        const jc = _isLight ? '#047857' : '#10b981';
        m.bindTooltip(`<div style="font-family:system-ui;font-size:11px;font-weight:600;white-space:nowrap;">${s.name}${s.hiring ? ` <span style="color:${jc};font-size:9px;margin-left:3px;font-weight:700;">${s.activeJobCount} jobs</span>` : ''}</div>`,
          { className: 'startup-tooltip', direction: 'top', offset: [0, -8] });
        m.on('click', () => {
          userInteractedRef.current = true;
          selectViaMapRef.current = true;
          // Clicking a marker outside the expanded cluster collapses it (and
          // re-renders right away even if the selection did not change).
          const exp = expandedClusterRef.current;
          if (exp && !exp.memberSet.has(s.id)) {
            expandedClusterRef.current = null;
            (mapInstanceRef.current as any)?._renderMarkers?.();
          }
          _onSelect(s);
        });
      };

      // ── 2. Render clusters and individual markers ─────────────────────
      // Temporary local expansion of the clicked cluster: while active it
      // replaces that cluster's count bubble with its members (drawn in pass
      // 3 below). It is only valid at the exact integer zoom it was created
      // for and only while supercluster still reports those same members as
      // one cluster.
      let exp = expandedClusterRef.current;
      if (exp) {
        const fz = Math.floor(_map.getZoom());
        if (fz !== exp.zoom) {
          // Any zoom change (in or out) collapses the expansion.
          exp = null;
          expandedClusterRef.current = null;
        } else {
          const match = findClusterWithLeaves(index, exp.memberSet, exp.count, fz);
          if (!match) {
            exp = null;
            expandedClusterRef.current = null;
          } else {
            const [mlng, mlat] = match.geometry.coordinates as [number, number];
            if (!_map.getBounds().pad(0.25).contains([mlat, mlng])) {
              // Panned well away — back to normal supercluster rendering.
              exp = null;
              expandedClusterRef.current = null;
            } else {
              exp.clusterIdAtZoom = match.properties.cluster_id as number;
            }
          }
        }
      }
      if (exp) {
        const cid = exp.clusterIdAtZoom;
        items = items.filter(it => !(it.properties?.cluster && (it.properties.cluster_id as number) === cid));
      }

      for (const item of items) {
        if (item.properties?.cluster) {
          // A cluster is a spatial aggregation, not an exact location: show
          // only its member count, anchored at the geographic centroid that
          // supercluster computed from the members' real coordinates.
          const count = item.properties.point_count as number;
          const [lng, lat] = item.geometry.coordinates as [number, number];
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

          const m = L.marker([lat, lng], { icon: createClusterIcon(count, _isLight) });
          m.bindTooltip(`${count} startups in this area`,
            { className: 'startup-tooltip', direction: 'top', offset: [0, -8] });
          m.on('click', () => {
            userInteractedRef.current = true;
            // A new cluster interaction replaces any previous expansion.
            expandedClusterRef.current = null;
            const plan = planClusterInteraction(index, item.properties.cluster_id as number, _map);
            if (!plan) return;
            expandedClusterRef.current = plan.expand;
            _map.flyTo(plan.center, plan.target, { duration: 0.55 });
          });
          layer.addLayer(m);
        } else {
          // Individual startup marker at its EXACT stored coordinates.
          const s = byId.get(item.properties?.id as string);
          if (!s || s.latitude == null || s.longitude == null) continue;
          const isSel = s.id === _selected?.id;
          const m = L.marker([s.latitude, s.longitude], {
            icon: createMarkerIcon(s, isSel, _isLight),
            zIndexOffset: isSel ? 1000 : 0,
          });
          bindMarker(m, s);
          layer.addLayer(m);
        }
      }

      // ── 3. Expanded cluster members (temporary display positions) ──────
      // The members of a locally expanded cluster are drawn as normal startup
      // markers at display-only positions: the cluster's geographic centroid
      // offset by a deterministic, bounded screen-pixel layout. Startup
      // records and their stored lat/lng are never modified.
      if (exp) {
        const offs  = spreadOffsets(exp.count);
        const zoomF = _map.getZoom();
        const base  = _map.project(exp.centroid, zoomF);
        let zi      = 200;
        exp.memberIds.forEach((id, i) => {
          const s = byId.get(id);
          if (!s || s.latitude == null || s.longitude == null) return;
          const [dx, dy] = offs[i % offs.length];
          const p = _map.unproject([base.x + dx, base.y + dy], zoomF);
          const isSel = s.id === _selected?.id;
          const m = L.marker([p.lat, p.lng], {
            icon: createMarkerIcon(s, isSel, _isLight),
            zIndexOffset: zi++ + (isSel ? 1000 : 0),
          });
          bindMarker(m, s);
          layer.addLayer(m);
        });
      }
    };

    // Register once — never removed, never recreated
    map.on('zoomend', renderMarkers);
    map.on('moveend',  renderMarkers);

    // Also expose renderMarkers so the data-update effect can call it directly
    (map as any)._renderMarkers = renderMarkers;

    // Clicking empty map space dismisses a temporary cluster expansion.
    map.on('click', (e: L.LeafletMouseEvent) => {
      const t = e.originalEvent?.target as HTMLElement | null;
      if (t && typeof t.closest === 'function') {
        if (t.closest('.leaflet-marker-icon') || t.closest('.leaflet-interactive')) return;
      }
      if (expandedClusterRef.current) {
        expandedClusterRef.current = null;
        renderMarkers();
      }
    });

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
    // A different dataset (filters/search changed) invalidates any expansion.
    if (startups !== prevDataRef.current) {
      prevDataRef.current = startups;
      expandedClusterRef.current = null;
      
      const coords = startups
        .filter(s => s.latitude != null && s.longitude != null)
        .map(s => [s.latitude!, s.longitude!] as [number, number]);
        
      if (coords.length > 0) {
        const b = L.latLngBounds(coords);
        if (b.isValid()) {
          // Fit to filtered startups bounds
          map.invalidateSize({ animate: false });
          map.fitBounds(b, { padding: [40, 40], maxZoom: 13, animate: !isFirstFitRef.current });
          isFirstFitRef.current = false;
        }
      } else {
        // Fallback to Delhi NCR bounds if no valid coordinates
        const r = REGIONS['Delhi NCR'];
        if (r) {
          const [s, w, n, e] = r.bounds;
          map.invalidateSize({ animate: false });
          map.fitBounds([[s, w], [n, e]] as L.LatLngBoundsExpression, { padding: [40, 40], maxZoom: r.zoom, animate: !isFirstFitRef.current });
        }
      }
    }
    
    if (fn) fn();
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

  // ── Fly to selected startup (only once it is an individual marker) ─────────
  // A selected startup is NEVER rendered on top of its cluster — while it is
  // still inside one, the cluster bubble stays visually atomic. When a startup
  // is selected (e.g. from the sidebar), fly to the first zoom at which it
  // becomes a real individual marker, then render it there. Members that share
  // identical coordinates can never become standalone; the map just centers
  // their area and the cluster keeps representing them.
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const id = selectedStartup?.id ?? null;
    if (id === prevSelIdRef.current) return;
    prevSelIdRef.current = id;
    // Marker clicks never re-fly: the clicked marker is already on screen
    // (possibly a member of a locally expanded cluster). Only list/sidebar
    // selections navigate the map.
    if (selectViaMapRef.current) { selectViaMapRef.current = false; return; }
    const lat = selectedStartup?.latitude;
    const lng = selectedStartup?.longitude;
    if (id == null || lat == null || lng == null) return;
    if (flyToTimerRef.current) clearTimeout(flyToTimerRef.current);
    flyToTimerRef.current = setTimeout(() => {
      const index = getClusterIndex(startupsRef.current);
      if (!index) return;
      const standalone = firstStandaloneZoom(index, id, map.getZoom());
      const target = standalone ?? Math.min(Math.max(Math.floor(map.getZoom()) + 1, 14), MAX_MAP_ZOOM);
      const pt = map.project([lat, lng], target);
      pt.y += 80;
      map.flyTo(map.unproject(pt, target), target, { duration: 0.8 });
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
      map.flyToBounds([[s, w], [n, e]] as L.LatLngBoundsExpression, { padding: [40, 40], maxZoom: r.zoom, duration: 0.8 });
    }
  }, []);

  return (
    <div className="w-full h-full relative overflow-hidden">
      <div ref={mapRef} className="w-full h-full" />
      <div className="absolute inset-0 z-[400] pointer-events-none shadow-[inset_0_0_24px_rgba(0,0,0,0.06)] dark:shadow-[inset_0_0_32px_rgba(0,0,0,0.4)]" />

      <div className={cn('absolute left-2 sm:left-3 z-[1000] flex items-center gap-1.5 sm:gap-2 transition-all duration-200 pointer-events-auto', showFilters ? 'top-[145px] md:top-[115px]' : 'top-2.5 sm:top-3')}>
        <div className="backdrop-blur-md bg-background/90 px-2 sm:px-2.5 py-1 sm:py-1.5 text-[10px] sm:text-xs font-medium border border-border/80 rounded-lg sm:rounded-xl shadow-xs flex items-center shrink-0">
          <span className="text-foreground font-semibold">{startups.length}</span>
          <span className="hidden sm:inline text-muted-foreground ml-1">startups on map</span>
          <span className="sm:hidden text-muted-foreground ml-1">on map</span>
        </div>
        {totalJobsCount !== undefined && (
          <div className="backdrop-blur-md bg-background/90 px-2 sm:px-2.5 py-1 sm:py-1.5 text-[10px] sm:text-xs font-medium border border-border/80 rounded-lg sm:rounded-xl shadow-xs flex items-center shrink-0">
            <Briefcase className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-primary mr-1 shrink-0" />
            <span className="text-foreground font-semibold">{totalJobsCount.toLocaleString()}</span>
            <span className="text-muted-foreground ml-1">jobs</span>
          </div>
        )}
        <button
          onClick={handleFocusDelhi}
          className="backdrop-blur-md bg-background/90 px-2 sm:px-2.5 py-1 sm:py-1.5 text-[10px] sm:text-xs font-medium text-primary hover:bg-primary/10 transition-colors cursor-pointer border border-border/80 rounded-lg sm:rounded-xl shadow-xs whitespace-nowrap shrink-0"
          title="Reset to Delhi NCR view"
        >
          📍 Delhi NCR
        </button>
        {totalStartupsCount !== undefined && onOpenList && (
          <button
            onClick={onOpenList}
            className="lg:hidden backdrop-blur-md gradient-brand text-white px-2.5 sm:px-3 py-1 sm:py-1.5 text-[10px] sm:text-xs font-semibold hover:opacity-95 active:scale-95 transition-all cursor-pointer rounded-lg sm:rounded-xl shadow-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 border border-white/20"
            title="View all startups in directory"
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>{totalStartupsCount.toLocaleString()} Startups</span>
            <ChevronDown className="w-3 h-3 opacity-80" />
          </button>
        )}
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
        .leaflet-container .leaflet-marker-pane .marker-logo-container{display:flex !important;align-items:center !important;justify-content:center !important;border-radius:50% !important;overflow:hidden !important}
        .leaflet-container .leaflet-marker-pane .marker-logo-inner{display:flex !important;align-items:center !important;justify-content:center !important;flex-shrink:0 !important;overflow:hidden !important}
        .leaflet-container .leaflet-marker-pane .marker-logo-container img,
        .leaflet-container .leaflet-marker-pane .marker-logo-inner img,
        .leaflet-container .leaflet-marker-pane img.marker-logo-img,
        .leaflet-container img.marker-logo-img{max-width:100% !important;max-height:100% !important;width:100% !important;height:100% !important;object-fit:contain !important;display:block !important;margin:auto !important;padding:0 !important}
      `}</style>
    </div>
  );
}
