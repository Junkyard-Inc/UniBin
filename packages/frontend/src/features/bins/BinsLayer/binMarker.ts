import L, { type DivIcon, type Marker } from "leaflet";
import type { Bin } from "../../../utils";

const SIZE: L.PointTuple = [30, 42];
const ANCHOR: L.PointTuple = [15, 42];

export type BinStatus = "active" | "removed";

function getBinStatus(bin: Bin): BinStatus {
  return bin.status ?? "active";
}

export function getBinIcon(bin: Bin, selected: boolean): DivIcon {
  const status = getBinStatus(bin);
  const className = [
    "bin-pin",
    `bin-pin--${bin.type}`,
    `bin-pin--${status}`,
    selected ? "is-selected" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const html = `
    <div class="bin-pin--shape" aria-hidden="true">
      <svg viewBox="0 0 24 34" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
        <path 
          d="M 12 1.2 
          C 5.8 1.2 1.2 5.8 1.2 11.8 
          C 1.2 18.0 7.6 26.2 9.5 31.2 
          C 10.9 32.8 13.1 32.8 14.5 31.2 
          C 16.4 26.2 22.8 18.0 22.8 11.8 
          C 22.8 5.8 18.2 1.2 12 1.2 
          Z"
          fill="currentcolor"
        />
        <circle 
          cx="12" 
          cy="12" 
          r="5.3" 
          fill="currentcolor" 
        />
      </svg>
    </div>
  `;

  return L.divIcon({
    className,
    html,
    iconSize: SIZE,
    iconAnchor: ANCHOR,
    popupAnchor: [0, -36],
  });
}

export function createBinMarker(
  bin: Bin,
  selected: boolean,
  onSelect: (bin: Bin) => void,
): Marker {
  const marker = L.marker([bin.lat, bin.lng], {
    icon: getBinIcon(bin, selected),
    keyboard: true,
    riseOnHover: true,
    zIndexOffset: selected ? 1000 : 0,
  });

  marker.on("click", (e) => {
    onSelect(bin);
  });

  return marker;
}
