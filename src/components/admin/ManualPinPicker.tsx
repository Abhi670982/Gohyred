'use client';

import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { REGIONS } from '@/lib/startup-radar/constants';

/**
 * Admin Manual Pin Picker — lightweight Leaflet map for placing a startup's
 * office marker by hand. Client-side interaction only; the selected
 * coordinates are validated SERVER-side before anything is persisted.
 *
 * No geocoding, no search API, no external calls — the admin pans/zooms and
 * clicks the exact office location. Tile images come from the same CARTO
 * basemaps the public Startup Radar map already uses.
 */

interface ManualPinPickerProps {
  /** NCR city to center the map on (falls back to the NCR envelope). */
  city: string | null;
  /** Current pin position, null when not yet placed. */
  pin: { latitude: number; longitude: number } | null;
  onPinChange: (pin: { latitude: number; longitude: number } | null) => void;
}

const CARTO_KEY = process.env.NEXT_PUBLIC_CARTO_API_KEY || '';
// light_all: neutral grey road palette (replaces voyager's yellow/orange roads).
// Same CARTO CDN, same API key, zero additional dependency.
const TILE_URL = `https://{s}.basemaps.cartocdn.com/rastertiles/light_all/{z}/{x}/{y}{r}.png${CARTO_KEY ? `?key=${CARTO_KEY}` : ''}`;
const TILE_ATTR =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';

function pinIcon(): L.DivIcon {
  return L.divIcon({
    className: '',
    html: `<div style="width:26px;height:26px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#6366f1;border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.45);"></div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 26],
  });
}

export default function ManualPinPicker({ city, pin, onPinChange }: ManualPinPickerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const [moved, setMoved] = useState(false);

  // Initial center: the queue row's city, else the NCR envelope center.
  const regionKey = city === 'Greater Noida' ? 'Noida' : city && REGIONS[city] ? city : 'Delhi NCR';
  const center = REGIONS[regionKey]?.center ?? REGIONS['Delhi NCR'].center;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: pin ? [pin.latitude, pin.longitude] : (center as [number, number]),
      zoom: pin ? 16 : 11,
      minZoom: 9,
      maxZoom: 19,
      maxBounds: [
        [27.3, 75.8],
        [30.0, 78.6],
      ],
      maxBoundsViscosity: 1.0,
      scrollWheelZoom: true,
    });
    L.tileLayer(TILE_URL, { attribution: TILE_ATTR, minZoom: 9, maxZoom: 19 }).addTo(map);

    const place = (lat: number, lng: number) => {
      if (markerRef.current) {
        markerRef.current.setLatLng([lat, lng]);
      } else {
        markerRef.current = L.marker([lat, lng], { icon: pinIcon(), draggable: true }).addTo(map);
        markerRef.current.on('dragend', () => {
          const p = markerRef.current!.getLatLng();
          setMoved(true);
          onPinChange({ latitude: p.lat, longitude: p.lng });
        });
      }
      setMoved(true);
      onPinChange({ latitude: lat, longitude: lng });
    };

    map.on('click', (e: L.LeafletMouseEvent) => place(e.latlng.lat, e.latlng.lng));

    mapRef.current = map;
    setTimeout(() => map.invalidateSize(), 50);

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync external pin updates (from typed inputs, Cancel / re-open)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const isValid =
      pin &&
      typeof pin.latitude === 'number' &&
      typeof pin.longitude === 'number' &&
      Number.isFinite(pin.latitude) &&
      Number.isFinite(pin.longitude) &&
      pin.latitude >= -90 &&
      pin.latitude <= 90 &&
      pin.longitude >= -180 &&
      pin.longitude <= 180 &&
      !(pin.latitude === 0 && pin.longitude === 0);

    if (!isValid) {
      if (markerRef.current) {
        map.removeLayer(markerRef.current);
        markerRef.current = null;
      }
      setMoved(false);
    } else {
      const lat = pin!.latitude;
      const lng = pin!.longitude;
      if (markerRef.current) {
        const cur = markerRef.current.getLatLng();
        if (Math.abs(cur.lat - lat) > 1e-6 || Math.abs(cur.lng - lng) > 1e-6) {
          markerRef.current.setLatLng([lat, lng]);
          map.panTo([lat, lng]);
        }
      } else {
        const m = L.marker([lat, lng], { icon: pinIcon(), draggable: true }).addTo(map);
        m.on('dragend', () => {
          const p = m.getLatLng();
          setMoved(true);
          onPinChange({ latitude: p.lat, longitude: p.lng });
        });
        markerRef.current = m;
        map.panTo([lat, lng]);
      }
    }
  }, [pin, onPinChange]);

  return (
    <div className="space-y-2">
      <div
        ref={containerRef}
        className="w-full rounded-xl border border-border overflow-hidden z-0"
        style={{ height: 'clamp(440px, 55vw, 720px)' }}
      />
      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
        <span>
          {pin
            ? `Pin: ${pin.latitude.toFixed(6)}, ${pin.longitude.toFixed(6)}${moved ? ' (drag to adjust)' : ''}`
            : 'Click the map to drop the pin at the exact office location.'}
        </span>
        {pin && (
          <button
            type="button"
            onClick={() => onPinChange(null)}
            className="text-red-400 hover:text-red-300 font-semibold"
          >
            Remove pin
          </button>
        )}
      </div>
    </div>
  );
}
