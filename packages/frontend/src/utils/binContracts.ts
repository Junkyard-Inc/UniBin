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
  distanceFromUser?: number;
}

export interface BinDetailsState {
  status: "idle" | "loading" | "ok" | "error";
  binId: string | null;
  data: Partial<BinDetails> | null;
  missingSections: Array<"reporting" | "review">;
  errorMessage: string | null;
}