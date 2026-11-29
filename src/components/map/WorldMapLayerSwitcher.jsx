import React from 'react';
import { TileLayer } from 'react-leaflet';
import { Layers, Globe, Map as MapIcon, Satellite } from 'lucide-react';
import { TRACKING } from '../../config/tracking';

const MAPBOX_TOKEN = (typeof import.meta !== 'undefined' ? (import.meta.env?.VITE_MAPBOX_TOKEN || '') : '').trim();
const MAPTILER_KEY = (typeof import.meta !== 'undefined' ? (import.meta.env?.VITE_MAPTILER_KEY || '') : '').trim();

/**
 * Worldwide Leaflet Tile Layers + Floating Layer Switcher (Feature 7)
 * - Uses maxNativeZoom + maxZoom 22 so zooming beyond native satellite resolution
 *   cleanly stretches the highest-detail tile instead of showing "Map data not yet available".
 * - Optional high-detail satellite provider via VITE_MAPBOX_TOKEN or VITE_MAPTILER_KEY,
 *   automatically falling back to Esri World Imagery + Labels if unset.
 */
export const WorldTileLayers = ({ mapStyle = 'satellite-labels' }) => {
  if (mapStyle === 'street') {
    return (
      <TileLayer
        key="osm-street"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxNativeZoom={TRACKING.OSM_MAX_NATIVE_ZOOM}
        maxZoom={TRACKING.MAP_MAX_ZOOM}
      />
    );
  }

  if (MAPBOX_TOKEN) {
    const isHybrid = mapStyle === 'satellite-labels';
    const styleId = isHybrid ? 'satellite-streets-v12' : 'satellite-v9';
    return (
      <TileLayer
        key={`mapbox-${styleId}`}
        attribution='&copy; <a href="https://www.mapbox.com/">Mapbox</a> &copy; OpenStreetMap'
        url={`https://api.mapbox.com/styles/v1/mapbox/${styleId}/tiles/{z}/{x}/{y}?access_token=${encodeURIComponent(MAPBOX_TOKEN)}`}
        tileSize={512}
        zoomOffset={-1}
        maxNativeZoom={TRACKING.MAPBOX_MAX_NATIVE_ZOOM}
        maxZoom={TRACKING.MAP_MAX_ZOOM}
      />
    );
  }

  if (MAPTILER_KEY) {
    const isHybrid = mapStyle === 'satellite-labels';
    const layer = isHybrid ? 'hybrid' : 'satellite';
    return (
      <TileLayer
        key={`maptiler-${layer}`}
        attribution='&copy; <a href="https://www.maptiler.com/">MapTiler</a> &copy; OpenStreetMap'
        url={`https://api.maptiler.com/maps/${layer}/{z}/{x}/{y}.jpg?key=${encodeURIComponent(MAPTILER_KEY)}`}
        tileSize={512}
        zoomOffset={-1}
        maxNativeZoom={TRACKING.MAPTILER_MAX_NATIVE_ZOOM}
        maxZoom={TRACKING.MAP_MAX_ZOOM}
      />
    );
  }

  return (
    <>
      <TileLayer
        key="esri-imagery"
        attribution="Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community"
        url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
        maxNativeZoom={TRACKING.ESRI_MAX_NATIVE_ZOOM}
        maxZoom={TRACKING.MAP_MAX_ZOOM}
      />
      {mapStyle === 'satellite-labels' && (
        <>
          <TileLayer
            key="esri-labels"
            attribution="Labels &copy; Esri &mdash; Esri, Garmin, FAO, NOAA"
            url="https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
            maxNativeZoom={TRACKING.ESRI_MAX_NATIVE_ZOOM}
            maxZoom={TRACKING.MAP_MAX_ZOOM}
          />
          <TileLayer
            key="esri-roads"
            url="https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}"
            maxNativeZoom={TRACKING.ESRI_MAX_NATIVE_ZOOM}
            maxZoom={TRACKING.MAP_MAX_ZOOM}
          />
        </>
      )}
    </>
  );
};

export const MapStyleSwitcher = ({ mapStyle, setMapStyle }) => {
  const options = [
    { id: 'satellite-labels', label: 'Hybrid (Sat + Labels)', icon: Globe },
    { id: 'satellite', label: 'Satellite', icon: Satellite },
    { id: 'street', label: 'Street', icon: MapIcon }
  ];

  return (
    <div className="bg-white/95 dark:bg-navy-950/95 backdrop-blur-md p-1 rounded-xl border border-slate-200 dark:border-navy-700 shadow-lg flex items-center gap-1 text-[11px] font-bold">
      <Layers className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 mx-1.5 hidden sm:block" />
      {options.map((opt) => {
        const Icon = opt.icon;
        const active = mapStyle === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => setMapStyle(opt.id)}
            className={`px-2.5 py-1 rounded-lg flex items-center gap-1 transition-all whitespace-nowrap ${
              active
                ? 'bg-navy-950 dark:bg-cyan-500 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-navy-800'
            }`}
          >
            <Icon className="w-3 h-3" />
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
};
