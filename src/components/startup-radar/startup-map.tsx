'use client';

import { useEffect, useRef, useMemo } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

interface Startup {
  id: string;
  name: string;
  slug: string;
  logoUrl?: string | null;
  website?: string | null;
  description?: string | null;
  sector?: string | null;
  fundingStage: string;
  area?: string | null;
  city?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  employeeCountRange?: string | null;
  verified: boolean;
  dataSource: string;
  activeJobCount: number;
  hiring: boolean;
  createdAt: string;
}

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

// Custom marker icons
function createMarkerIcon(hiring: boolean, jobCount: number): L.DivIcon {
  const size = hiring ? Math.min(14 + jobCount * 1.5, 28) : 12;
  const color = hiring ? '#6366f1' : '#64748b';
  const glow = hiring ? `0 0 ${8 + jobCount}px ${color}40` : 'none';

  return L.divIcon({
    className: '',
    html: `<div style="
      width: ${size}px;
      height: ${size}px;
      border-radius: 50%;
      background: ${color};
      border: 2px solid ${hiring ? '#818cf8' : '#94a3b8'};
      box-shadow: ${glow};
      transition: transform 0.2s;
    "></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

export default function StartupMap({ startups, center, selectedStartup, onSelectStartup }: StartupMapProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersRef = useRef<Map<string, L.Marker>>(new Map());

  // Initialize map
  useEffect(() => {
    if (!mapRef.current || mapInstanceRef.current) return;

    const map = L.map(mapRef.current, {
      center,
      zoom: 11,
      zoomControl: false,
      attributionControl: true,
    });

    // Dark-themed OpenStreetMap tiles
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/">CARTO</a>',
      subdomains: 'abcd',
      maxZoom: 19,
    }).addTo(map);

    // Zoom control on right side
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

      const icon = createMarkerIcon(startup.hiring, startup.activeJobCount);
      const marker = L.marker([startup.latitude, startup.longitude], { icon })
        .addTo(map);

      // Tooltip
      marker.bindTooltip(
        `<div style="font-family: system-ui; font-size: 12px; font-weight: 600;">
          ${startup.name}
          ${startup.hiring ? `<span style="color: #10b981; font-size: 10px; margin-left: 4px;">${startup.activeJobCount} jobs</span>` : ''}
        </div>`,
        {
          className: 'startup-tooltip',
          direction: 'top',
          offset: [0, -8],
        }
      );

      marker.on('click', () => {
        onSelectStartup(startup);
      });

      markersRef.current.set(startup.id, marker);
    });
  }, [startups, onSelectStartup]);

  // Fly to selected startup
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !selectedStartup) return;

    if (selectedStartup.latitude && selectedStartup.longitude) {
      map.flyTo([selectedStartup.latitude, selectedStartup.longitude], 14, {
        duration: 0.8,
      });

      // Open popup on selected marker
      const marker = markersRef.current.get(selectedStartup.id);
      if (marker) {
        marker.openPopup();
      }
    }
  }, [selectedStartup]);

  return (
    <div className="w-full h-full relative">
      <div ref={mapRef} className="w-full h-full" />

      {/* Startup count overlay */}
      <div className="absolute top-3 left-3 z-[1000]">
        <div className="card-premium px-3 py-1.5 text-xs font-medium">
          <span className="text-foreground">{startups.length}</span>
          <span className="text-muted-foreground ml-1">startups on map</span>
        </div>
      </div>

      {/* Leaflet tooltip styles */}
      <style jsx global>{`
        .startup-tooltip {
          background: oklch(0.125 0.011 242) !important;
          border: 1px solid oklch(1 0 0 / 9%) !important;
          color: oklch(0.94 0.006 245) !important;
          border-radius: 8px !important;
          padding: 4px 8px !important;
          box-shadow: 0 4px 12px oklch(0 0 0 / 0.3) !important;
        }
        .startup-tooltip::before {
          border-top-color: oklch(0.125 0.011 242) !important;
        }
        .leaflet-container {
          background: oklch(0.09 0.009 242) !important;
        }
        .leaflet-control-zoom a {
          background: oklch(0.125 0.011 242) !important;
          color: oklch(0.94 0.006 245) !important;
          border-color: oklch(1 0 0 / 9%) !important;
        }
        .leaflet-control-zoom a:hover {
          background: oklch(0.175 0.012 242) !important;
        }
        .leaflet-control-attribution {
          background: oklch(0.125 0.011 242 / 0.8) !important;
          color: oklch(0.58 0.012 245) !important;
          font-size: 9px !important;
        }
        .leaflet-control-attribution a {
          color: oklch(0.62 0.22 258) !important;
        }
      `}</style>
    </div>
  );
}
