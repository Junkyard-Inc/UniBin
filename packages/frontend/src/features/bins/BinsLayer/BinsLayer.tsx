import { useEffect, useRef } from "react";
import L, { type Map as LeafletMap, type DivIcon } from "leaflet";
import { MarkerClusterGroup } from "leaflet.markercluster";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import "./BinsLayer.css";

export interface Bin {
  id: string | number;
  lat: number;
  lng: number;
  type: string;
}

interface BinsLayerProps {
  map: LeafletMap | null;
  bins: Bin[];
  onSelectBin?: (bin: Bin) => void;
}

const getBinIcon = (type: string): DivIcon => {
  return L.divIcon({
    className: `bin-pin bin-pin--${type}`,
    html: `<div class="pin-dot"></div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
};

export function BinsLayer({ map, bins, onSelectBin }: BinsLayerProps) {
  const clusterGroupRef = useRef<MarkerClusterGroup | null>(null);

  const onSelectBinRef = useRef(onSelectBin);
  onSelectBinRef.current = onSelectBin;

  useEffect(() => {
    if (!map) return;

    const clusterGroup = new MarkerClusterGroup({
      disableClusteringAtZoom: 17,
      maxClusterRadius: 50,
    });

    map.addLayer(clusterGroup as unknown as L.Layer);
    clusterGroupRef.current = clusterGroup;

    return () => {
      clusterGroup.clearLayers();
      map.removeLayer(clusterGroup as unknown as L.Layer);
      clusterGroupRef.current = null;
    };
  }, [map]);

  useEffect(() => {
    const clusterGroup = clusterGroupRef.current;
    if (!clusterGroup) return;

    clusterGroup.clearLayers();

    if (bins.length === 0) return;

    const markers = bins.map((bin) => {
      const marker = L.marker([bin.lat, bin.lng], {
        icon: getBinIcon(bin.type),
      });

      marker.on("click", () => {
        onSelectBinRef.current?.(bin);
      });

      return marker;
    });

    clusterGroup.addLayers(markers);
  }, [bins]);

  return null;
}
