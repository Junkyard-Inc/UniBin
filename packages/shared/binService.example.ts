import { unwrap } from "@unibin/shared";
import type { NearBin } from "@unibin/shared/bins";
import type { Bin, BinState, BinDetails, Coordinates } from "../../utils";

const BASE = "/api/bins";

// ---- Domain mapping -------------------------------------------------------

export interface BinInterface extends Bin {
  searchDistance: number;
}

const toBin = (d: NearBin): BinInterface => ({
  type: d.type,
  lat: d.latitude,
  lng: d.longitude,
  searchDistance: d.distance,
});

// Wire shape returned by GET /api/bins?lon&lat&type (details mode).
// `lastReviewedAt` arrives as a string (JSON has no Date) — converted in toBinDetails.
// NOTE: no `position` field — the caller already has lon/lat as args and adds it.
interface BinDetailsDto {
  reportingUser: string;
  reviewingUser: string;
  state: BinState;
  lastReviewedAt: string;
  reliable: boolean;
  type: string;
}

const toBinDetails = (d: BinDetailsDto, position: Coordinates): BinDetails => ({
  reportingUser: d.reportingUser,
  reviewingUser: d.reviewingUser,
  state: d.state,
  lastReviewedAt: new Date(d.lastReviewedAt),
  reliable: d.reliable,
  type: d.type,
  position,
});

// ---- Service --------------------------------------------------------------

export const binsService = {
  getBins: async (
    longitude: number,
    latitude: number,
    radius: number,
  ): Promise<BinInterface[]> => {
    const params = new URLSearchParams({
      lon: `${longitude}`,
      lat: `${latitude}`,
      rad: `${radius}`,
    });
    const res = await fetch(`${BASE}?${params}`);
    const data = await unwrap<NearBin[] | null>(res);
    return (data ?? []).map(toBin);
  },

  getBinsByType: async (
    longitude: number,
    latitude: number,
    radius: number,
    types: string[],
  ): Promise<BinInterface[]> => {
    const params = new URLSearchParams({
      lon: `${longitude}`,
      lat: `${latitude}`,
      rad: `${radius}`,
    });
    for (const type of types) params.append("type", type);

    const res = await fetch(`${BASE}?${params}`);
    const data = await unwrap<NearBin[] | null>(res);
    return (data ?? []).map(toBin);
  },

  createBins: async (
    longitude: number,
    latitude: number,
    states: string[],
    types: string[],
    username: string,
  ): Promise<string> => {
    const res = await fetch(`${BASE}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        longitude,
        latitude,
        states,
        types,
        reporting_user: username,
      }),
    });
    const data = await unwrap<{ message: string }>(res);
    return data.message;
  },

  getBinDetails: async (
    longitude: number,
    latitude: number,
    type: string,
  ): Promise<BinDetails> => {
    const params = new URLSearchParams({
      lon: `${longitude}`,
      lat: `${latitude}`,
      type: `${type}`,
    });
    const res = await fetch(`${BASE}?${params}`);
    const data = await unwrap<BinDetailsDto>(res);
    return toBinDetails(data, { latitude, longitude });
  },
};
