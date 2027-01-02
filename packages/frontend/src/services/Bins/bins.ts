import type { Bin, BinState, BinDetails, Coordinates } from "../../utils";

// route to backend
const BASE = "/api/bins";

interface BinDto {
	type: string;
	longitude: number;
	latitude: number;
	distance: number;
}

export interface BinInterface extends Bin {
	searchDistance: number;
}

const toBin = (d: BinDto): BinInterface => ({
  type: d.type,
  lat: d.latitude,
  lng: d.longitude,
  searchDistance: d.distance,
});

const toBinList = (data: BinDto[] | null): BinInterface[] =>
  (data ?? []).map(toBin).filter((b) => typeof b.type === "string" && b.type.trim() !== "");

interface BinDetailsDto {
	reportingUser: string;
  reviewingUser?: string;
  state?: BinState;
  lastReviewedAt?: Date;
  reliable?: boolean;
	type: string;
}

const toBinDetails = (d: BinDetailsDto, pos: Coordinates): BinDetails => ({
	reportingUser: d.reportingUser,
	type: d.type,
	position: pos,
	reviewingUser: d.reviewingUser,
	state: d.state,
	lastReviewedAt: d.lastReviewedAt,
	reliable: d.reliable,
});

export const binsService = {
	// Fetch all the bins inside a radius centered on (longitude, latitude)
	getBins: async (longitude: number, latitude: number, radius: number): Promise<BinInterface[]> => {
		const params = new URLSearchParams({
			lon: `${longitude}`, 
			lat: `${latitude}`, 
			rad: `${radius}`
		});
		return await fetch(`${BASE}/near?${params}`).then(async (res) => {
			if(!res.ok) throw new Error("Error in bins loading.");
			const data: BinDto[] | null = await res.json();
			return toBinList(data);
		})
	},
	
	// Fetch all the bins inside a radius centered on (longitude, latitude) and with given types
	getBinsByType: async (longitude: number, latitude: number, radius: number, types: string[]): Promise<BinInterface[]> => {
		const params = new URLSearchParams({
			lon: `${longitude}`, 
			lat: `${latitude}`, 
			rad: `${radius}`
		});
		params.append("types", types.join(","));
		//console.log(`${BASE}/search?${params}`); //for debug reasons
		return await fetch(`${BASE}/search?${params}`).then(async (res) => {
			if(!res.ok) throw new Error(`${res.status}`, { cause: res.statusText});
			const data: BinDto[] | null = await res.json();
			return toBinList(data);
		});
	},
	
	createBins: async (longitude: number, latitude: number, states: string[], types: string[], username: string) => {
		return await fetch(`${BASE}`, {
			method: "POST",
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({longitude, latitude, states, types, reporting_user: username}),
		}).then((res) => {
			if(!res.ok) {
				throw new Error(`${res.status}`, {cause: res.statusText});
			}
			return;
		});
	},

	// fetch a single bin details from its position and type
	getBinDetails: async (longitude: number, latitude: number, type: string) => {
		const params = new URLSearchParams({
			lon: `${longitude}`, 
			lat: `${latitude}`, 
			type: `${type}`
		});
		return await fetch(`${BASE}/details?${params}`).then(async (res) => {
			if(!res.ok) {
				throw new Error(`${res.status}`, {cause: res.statusText});
			}

			const data: BinDetailsDto | null = await res.json();
			if(data !== null) return toBinDetails(data, {longitude, latitude});
			return null;
		});
	},

};