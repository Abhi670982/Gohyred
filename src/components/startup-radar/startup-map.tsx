'use client';

import { useEffect, useRef, useCallback } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Startup } from './startup-card';

interface StartupMapProps {
  startups: Startup[];
  center: [number, number];
  selectedStartup: Startup | null;
  onSelectStartup: (startup: Startup) => void;
  viewMode?: 'map' | 'grid';
}

// Fix Leaflet default icon issue in Next.js
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
});

// ─── Marker Icon ────────────────────────────────────────────────────────────

function createMarkerIcon(hiring: boolean, jobCount: number, isSelected: boolean): L.DivIcon {
  const baseSize = hiring ? 14 : 10;
  const size = isSelected ? baseSize + 6 : hiring ? baseSize + Math.min(jobCount, 8) : baseSize;
  const color = isSelected ? '#818cf8' : hiring ? '#6366f1' : '#475569';
  const border = isSelected ? '#c7d2fe' : hiring ? '#818cf8' : '#64748b';
  const glow = isSelected
    ? `0 0 ${16 + jobCount * 2}px ${color}60`
    : hiring
      ? `0 0 ${6 + jobCount}px ${color}30`
      : 'none';

  return L.divIcon({
    className: '',
    html: `<div style="
      width: ${size}px;
      height: ${size}px;
      border-radius: 50%;
      background: ${color};
      border: 2px solid ${border};
      box-shadow: ${glow};
      transition: all 0.2s ease;
    "></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

// ─── Spiderfy Offset for Overlapping Markers ────────────────────────────────

function getSpiderfyOffset(index: number, total: number): [number, number] {
  if (total <= 1) return [0, 0];
  const angle = (2 * Math.PI * index) / total;
  const radius = 20; // pixels offset
  return [radius * Math.cos(angle), radius * Math.sin(angle)];
}

// Group startups by similar coordinates (within ~0.0005 degrees ≈ 55m)
function groupByLocation(startups: Startup[]): Map<string, Startup[]> {
  const groups = new Map<string, Startup[]>();
  for (const s of startups) {
    if (s.latitude == null || s.longitude == null) continue;
    // Round to ~55m precision for grouping
    const key = `${Math.round(s.latitude * 2000) / 2000},${Math.round(s.longitude * 2000) / 2000}`;
    const existing = groups.get(key);
    if (existing) {
      existing.push(s);
    } else {
      groups.set(key, [s]);
    }
  }
  return groups;
}

// ─── Component ──────────────────────────────────────────────────────────────

export default function StartupMap({ startups, center, selectedStartup, onSelectStartup, viewMode = 'map' }: StartupMapProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const userInteractedRef = useRef(false);
  const flyToTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevSelectedIdRef = useRef<string | null>(null);
  const initialFitDoneRef = useRef(false);

  // Initialize map (runs once)
  useEffect(() => {
    if (!mapRef.current || mapInstanceRef.current) return;

    const map = L.map(mapRef.current, {
      center,
      zoom: 11,
      zoomControl: false,
      attributionControl: true,
      // Prevent zoom from resetting on state changes
      zoomAnimation: true,
      fadeAnimation: true,
    });

    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/">CARTO</a>',
      subdomains: 'abcd',
      maxZoom: 19,
    }).addTo(map);

    L.control.zoom({ position: 'topright' }).addTo(map);

    // Create a single layer group for all markers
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

    return () => {
      if (flyToTimeoutRef.current) clearTimeout(flyToTimeoutRef.current);
      resizeObserverRef.current?.disconnect();
      map.remove();
      mapInstanceRef.current = null;
      markersLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Invalidate map size when switching back from grid to map
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || viewMode !== 'map') return;
    // Small delay to ensure the container has its final dimensions
    const timer = setTimeout(() => {
      map.invalidateSize({ animate: false });
    }, 50);
    return () => clearTimeout(timer);
  }, [viewMode]);

  // Update markers when startups or selection changes
  useEffect(() => {
    const map = mapInstanceRef.current;
    const markersLayer = markersLayerRef.current;
    if (!map || !markersLayer) return;

    // Clear existing markers
    markersLayer.clearLayers();

    // Group startups by location for spiderfy
    const locationGroups = groupByLocation(startups);

    // Track group index for each startup
    const startupGroupIndices = new Map<string, number>();
    const startupGroupTotals = new Map<string, number>();
    for (const [, group] of locationGroups) {
      group.forEach((s, i) => {
        startupGroupIndices.set(s.id, i);
        startupGroupTotals.set(s.id, group.length);
      });
    }

    // Add new markers
    startups.forEach(startup => {
      if (startup.latitude == null || startup.longitude == null) return;

      const isSelected = selectedStartup?.id === startup.id;
      const icon = createMarkerIcon(startup.hiring, startup.activeJobCount, isSelected);
      const marker = L.marker([startup.latitude, startup.longitude], { icon });

      // Apply spiderfy offset for overlapping markers
      const groupIndex = startupGroupIndices.get(startup.id) || 0;
      const groupTotal = startupGroupTotals.get(startup.id) || 1;
      if (groupTotal > 1) {
        const [dx, dy] = getSpiderfyOffset(groupIndex, groupTotal);
        const point = map.latLngToContainerPoint([startup.latitude, startup.longitude]);
        const offsetLatLng = map.containerPointToLatLng([point.x + dx, point.y + dy]);
        marker.setLatLng(offsetLatLng);
      }

      marker.bindTooltip(
        `<div style="font-family: system-ui; font-size: 11px; font-weight: 600; white-space: nowrap;">
          ${startup.name}${startup.hiring ? ` <span style="color: #10b981; font-size: 9px; margin-left: 3px;">${startup.activeJobCount} jobs</span>` : ''}
        </div>`,
        { className: 'startup-tooltip', direction: 'top', offset: [0, -8] }
      );

      marker.on('click', () => {
        userInteractedRef.current = true;
        onSelectStartup(startup);
      });

      markersLayer.addLayer(marker);
    });

    // Fit bounds on initial load only
    if (!initialFitDoneRef.current && startups.length > 0) {
      const bounds = L.latLngBounds(
        startups
          .filter(s => s.latitude != null && s.longitude != null)
          .map(s => [s.latitude!, s.longitude!] as [number, number])
      );
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [40, 40], maxZoom: 13 });
        initialFitDoneRef.current = true;
      }
    }
  }, [startups, selectedStartup, onSelectStartup]);

  // Fly to selected startup (only when selection actually changes)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const newId = selectedStartup?.id || null;

    // Only fly if the selected startup actually changed
    if (newId !== prevSelectedIdRef.current) {
      prevSelectedIdRef.current = newId;

      if (selectedStartup?.latitude && selectedStartup?.longitude) {
        // Clear any pending fly-to
        if (flyToTimeoutRef.current) clearTimeout(flyToTimeoutRef.current);

        // Debounce to avoid rapid successive fly-tos
        flyToTimeoutRef.current = setTimeout(() => {
          map.flyTo([selectedStartup.latitude!, selectedStartup.longitude!], 14, { duration: 0.8 });
        }, 100);
      }
    }

    return () => {
      if (flyToTimeoutRef.current) clearTimeout(flyToTimeoutRef.current);
    };
  }, [selectedStartup]);

  return (
    <div className="w-full h-full relative">
      <div ref={mapRef} className="w-full h-full" />

      {/* Count overlay */}
      <div className="absolute top-3 left-3 z-[1000]">
        <div className="card-premium px-3 py-1.5 text-xs font-medium">
          <span className="text-foreground">{startups.length}</span>
          <span className="text-muted-foreground ml-1">startups on map</span>
        </div>
      </div>

      <style jsx global>{`
        .startup-tooltip {
          background: oklch(0.125 0.011 242) !important;
          border: 1px solid oklch(1 0 0 / 9%) !important;
          color: oklch(0.94 0.006 245) !important;
          border-radius: 8px !important;
          padding: 4px 8px !important;
          box-shadow: 0 4px 12px oklch(0 0 0 / 0.3) !important;
        }
        .startup-tooltip::before { border-top-color: oklch(0.125 0.011 242) !important; }
        .leaflet-container { background: oklch(0.09 0.009 242) !important; }
        .leaflet-control-zoom a {
          background: oklch(0.125 0.011 242) !important;
          color: oklch(0.94 0.006 245) !important;
          border-color: oklch(1 0 0 / 9%) !important;
        }
        .leaflet-control-zoom a:hover { background: oklch(0.175 0.012 242) !important; }
        .leaflet-control-attribution {
          background: oklch(0.125 0.011 242 / 0.8) !important;
          color: oklch(0.58 0.012 245) !important;
          font-size: 9px !important;
        }
        .leaflet-control-attribution a { color: oklch(0.62 0.22 258) !important; }
      `}</style>
    </div>
  );
}
