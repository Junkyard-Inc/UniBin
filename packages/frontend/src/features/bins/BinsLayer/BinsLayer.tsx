import { useEffect, useRef } from "react";
import type { Layer, Map as LeafletMap } from "leaflet";
import { MarkerClusterGroup } from "leaflet.markercluster";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import "./BinsLayer.css";
import { createBinMarker } from "./binMarker";

export interface Bin {
  lat: number;
  lng: number;
  type: string;
  status?: "active" | "removed";
}

export type BinId = string;

// Identifies a bin with the same infos used by the backend (getBinID)
export const getBinId = (b: Pick<Bin, "type" | "lat" | "lng">): BinId =>
  `${b.type}:${b.lng}:${b.lat}`;

interface BinsLayerProps {
  map: LeafletMap | null;
  bins: Bin[];
  selectedBinId?: BinId | null;
  onSelectBin?: (bin: Bin) => void;
}

export function BinsLayer({
  map,
  bins,
  selectedBinId = null,
  onSelectBin,
}: BinsLayerProps) {
  const clusterGroupRef = useRef<MarkerClusterGroup | null>(null);

  const onSelectBinRef = useRef(onSelectBin);
  onSelectBinRef.current = onSelectBin;

  useEffect(() => {
    if (!map) return;

    const clusterGroup = new MarkerClusterGroup({
      disableClusteringAtZoom: 17,
      maxClusterRadius: 50,
    });

    map.addLayer(clusterGroup as unknown as Layer);
    clusterGroupRef.current = clusterGroup;

    return () => {
      clusterGroup.clearLayers();
      map.removeLayer(clusterGroup as unknown as Layer);
      clusterGroupRef.current = null;
    };
  }, [map]);

  useEffect(() => {
    const clusterGroup = clusterGroupRef.current;
    if (!clusterGroup) return;

    clusterGroup.clearLayers();

    if (bins.length === 0) return;

    const markers = bins.map((bin) =>
      createBinMarker(bin, getBinId(bin) === selectedBinId, (b) => {
        onSelectBinRef.current?.(b);
      }),
    );

    clusterGroup.addLayers(markers);
  }, [bins, selectedBinId]);

  return null;
}
