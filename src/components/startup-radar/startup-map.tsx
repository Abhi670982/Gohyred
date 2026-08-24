'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Startup } from './startup-card';

interface StartupMapProps {
  startups: Startup[];
  center: [number, number];
  selectedStartup: Startup | null;
  onSelectStartup: (startup: Startup) => void;
}

// Fix Leaflet default icon issue in Next.js
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
});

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

export default function StartupMap({ startups, center, selectedStartup, onSelectStartup }: StartupMapProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersRef = useRef<Map<string, L.Marker>>(new Map());
  const selectedIdRef = useRef<string | null>(null);

  // Initialize map
  useEffect(() => {
    if (!mapRef.current || mapInstanceRef.current) return;

    const map = L.map(mapRef.current, {
      center,
      zoom: 11,
      zoomControl: false,
      attributionControl: true,
    });

    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/">CARTO</a>',
      subdomains: 'abcd',
      maxZoom: 19,
    }).addTo(map);

    L.control.zoom({ position: 'topright' }).addTo(map);
    mapInstanceRef.current = map;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
    };
  }, [center]);

  // Update markers when startups change
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    // Clear existing markers
    markersRef.current.forEach(marker => map.removeLayer(marker));
    markersRef.current.clear();

    // Add new markers
    startups.forEach(startup => {
      if (startup.latitude == null || startup.longitude == null) return;

      const isSelected = selectedStartup?.id === startup.id;
      const icon = createMarkerIcon(startup.hiring, startup.activeJobCount, isSelected);
      const marker = L.marker([startup.latitude, startup.longitude], { icon }).addTo(map);

      marker.bindTooltip(
        `<div style="font-family: system-ui; font-size: 11px; font-weight: 600; white-space: nowrap;">
          ${startup.name}${startup.hiring ? ` <span style="color: #10b981; font-size: 9px; margin-left: 3px;">${startup.activeJobCount} jobs</span>` : ''}
        </div>`,
        { className: 'startup-tooltip', direction: 'top', offset: [0, -8] }
      );

      marker.on('click', () => onSelectStartup(startup));
      markersRef.current.set(startup.id, marker);
    });
  }, [startups, selectedStartup, onSelectStartup]);

  // Fly to selected startup
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (selectedStartup?.latitude && selectedStartup?.longitude) {
      // Only fly if the selected startup changed
      if (selectedIdRef.current !== selectedStartup.id) {
        selectedIdRef.current = selectedStartup.id;
        map.flyTo([selectedStartup.latitude, selectedStartup.longitude], 14, { duration: 0.8 });
      }

      // Update marker appearance
      const marker = markersRef.current.get(selectedStartup.id);
      if (marker) {
        const icon = createMarkerIcon(selectedStartup.hiring, selectedStartup.activeJobCount, true);
        marker.setIcon(icon);
      }
    }

    // Reset previously selected marker
    if (selectedStartup) {
      markersRef.current.forEach((marker, id) => {
        if (id !== selectedStartup.id) {
          const startup = startups.find(s => s.id === id);
          if (startup) {
            marker.setIcon(createMarkerIcon(startup.hiring, startup.activeJobCount, false));
          }
        }
      });
    }
  }, [selectedStartup, startups]);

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
