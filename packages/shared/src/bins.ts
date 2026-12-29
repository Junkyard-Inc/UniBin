// Then backend/db/types.ts re-exports from @unibin/shared,
// and frontend/src/services/binsService.ts imports the same type (one declaration, both sides agree)
export type NearBin = {
  type: string;
  longitude: number;
  latitude: number;
  distance: number;
};
