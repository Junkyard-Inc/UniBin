import type { Bin } from "../../utils";
import type { BinState, BinDetails } from "../../utils";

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

interface BinDetailsDto {
	reportingUser: string;
  reviewingUser: string;
  state: BinState;
  lastReviewedAt: Date;
  reliable: boolean;
	type: string;

}

export const binsService = {
	// Fetch all the bins inside a radius centered on (longitude, latitude)
	getBins: async (longitude: number, latitude: number, radius: number): Promise<BinInterface[]> => {
		const params = new URLSearchParams({
			lon: `${longitude}`, 
			lat: `${latitude}`, 
			rad: `${radius}`
		});
		return await fetch(`${BASE}?${params}`).then(async (res) => {
			if(!res.ok) throw new Error("Error in bins loading.");
			const data: BinDto[] | null = await res.json();
			return (data ?? []).map(toBin);
		})
	},
	
	// Fetch all the bins inside a radius centered on (longitude, latitude) and with given types
	getBinsByType: async (longitude: number, latitude: number, radius: number, types: string[]): Promise<BinInterface[]> => {
		const params = new URLSearchParams({
			lon: `${longitude}`, 
			lat: `${latitude}`, 
			rad: `${radius}`
		});
		for(const type of types) params.append("type", type);
		//console.log(`${BASE}?${params}`); //for debug reasons
		return await fetch(`${BASE}?${params}`).then(async (res) => {
			if(!res.ok) throw new Error(`${res.status}`, { cause: res.statusText});
			const data: BinDto[] | null = await res.json();
			return (data ?? []).map(toBin);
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
		return await fetch(`${BASE}?${params}`).then(async (res) => {
			if(!res.ok) {
				throw new Error(`${res.status}`, {cause: res.statusText});
			}

			// TODO: map BinDetailsDTO to BinDetails (insert distance using function)
			const data: BinDetailsDto | null = await res.json();
		});
	},

};