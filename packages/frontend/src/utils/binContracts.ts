export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface Bin {
  lat: number;
  lng: number;
  type: string;
  status?: "active" | "removed";
}

export interface NewBinItem {
  type: string;
  state: BinState;
}

// Bin details
export type BinState = "Empty" | "Full" | "Broken" | "Removed" | "Aflame";

export interface BinDetails {
  reportingUser: string;
  reviewingUser: string;
  state: BinState;
  lastReviewedAt: Date;
  reliable: boolean;
  type: string;
  position: Coordinates;
  distanceFromUser?: number;
}

export interface BinDetailsState {
  status: "idle" | "loading" | "ok" | "error";
  binId: string | null;
  data: Partial<BinDetails> | null;
  missingSections: Array<"reporting" | "review">;
  errorMessage: string | null;
}

// Identifies a bin with the same infos used by the backend (getBinID)
export const getBinId = (b: Pick<Bin, "type" | "lat" | "lng">): string =>
  `${b.type}:${b.lng}:${b.lat}`;