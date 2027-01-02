export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface Bin {
  lat: number;
  lng: number;
  type: string;
}

export interface NewBinItem {
  type: string;
  state: BinState;
}

// Bin details
export type BinState = "Empty" | "Full" | "Broken" | "Removed" | "Aflame";

export interface BinDetails {
  // reporting section
  reportingUser: string;
  type: string;
  position: Coordinates;

  // reviewing section
  reviewingUser?: string;
  state?: BinState;
  lastReviewedAt?: Date;
  reliable?: boolean;
}

export type BinDetailsState = IdleState | LoadingState | OkState | ErrorState; 

type IdleState = {
  status: "idle";
  binId: null;
}

type LoadingState = {
  status: "loading";
  binId: string;
}

type SectionStatus = "ok" | "partial" | "missing";
export type OkState = {
  status: "ok";
  binId: string;
  data: BinDetails;
  sectionStatus: Record<"reporting" | "review", SectionStatus>
}

type ErrorState = {
  status: "error";
  binId: string;
  errorMessage: string;
}

// Identifies a bin with the same infos used by the backend (getBinID)
export const getBinId = (b: Pick<Bin, "type" | "lat" | "lng">): string =>
  `${b.type}:${b.lng}:${b.lat}`;

// parse bin infos from its id
export function parseBinId(binId: string): Bin | null {
  const parts = binId.split(":");
  if (parts.length !== 3) return null;

  // Reject empty or whitespace-only segments before converting to number and parsing
  if (!parts.every((part) => part.trim().length > 0)) return null;

  const [type, rawLng, rawLat] = parts;
  if (!type || rawLng === undefined || rawLat === undefined) return null;

  const lng = Number(rawLng);
  const lat = Number(rawLat);

  // Reject non-finite values and coordinates outside real world bounds
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  if (lng < -180 || lng > 180 || lat < -90 || lat > 90) return null;

  return { type, lng, lat };
}