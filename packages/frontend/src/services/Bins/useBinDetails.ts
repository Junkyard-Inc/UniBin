import { useCallback, useEffect, useState } from "react";
import { type Coordinates, type BinDetailsState, type BinDetails, distanceMeters, type Bin, parseBinId, getBinId} from "../../utils";
import { binsService } from "./bins";

const IDLE_STATE = {
  status: "idle",
  binId: null,
  data: null,
  missingSections: [],
  errorMessage: null,
} as BinDetailsState;

export interface UseBinDetailsResult {
  state: BinDetailsState;
  distanceFromUser: number | null;
  retry: () => void;
}

function normalizeBinDetails(raw: unknown): {
  data: BinDetails | null;
  missingSections: BinDetailsState["missingSections"];
} {
  //TODO
  return {
    data: null,
    missingSections: []
  };
}

function mapDetailsError(err: unknown): string {
  return "";
}

function computeDistanceFromUser(
  userPosition: Coordinates | null,
  binPosition: Coordinates | null,
): number | null {
  if (!userPosition || !binPosition) return null;
  return distanceMeters(userPosition, binPosition);
}

export function useBinDetails(selectedBinId: string | null, userPosition: Coordinates | null): UseBinDetailsResult {
  // Local state for request correlation; ignores stale responses whose binId no longer matches.
  const [state, setState] = useState<BinDetailsState>(IDLE_STATE);

  /* Get data from fetch, correlation check with getBinId. Status: loading */
  const fetchDetails = useCallback(async (binId: string, isStale: () => boolean) => {
    /* Get type, longitude and latitude from selectedBinId, set position and type in data (BinDetails). Parameters to be used into the fetch. Status: loading */
    const bin = parseBinId(binId);
    if (bin === null) {
      if (isStale()) return;
      setState({
        status: "error",
        binId: selectedBinId,
        data: null,
        errorMessage: mapDetailsError(new Error("binId is invalid")),
        missingSections: []
      });
      return null;
    }

    try {
      const res = await binsService.getBinDetails(bin.lng, bin.lat, bin.type);
      if(isStale()) return;
      if(getBinId({type: res.type, lat: res.position.latitude, lng: res.position.longitude}) !== binId) return null;

      const {data, missingSections} = normalizeBinDetails(res);
      if(isStale()) return;
      if (data === null) {
        setState({
          status: "error",
          binId,
          data: null,
          // Surface unrecoverable payload shapes as errors rather than ok with null data.
          errorMessage: mapDetailsError(new Error("Invalid bin details payload")),
          missingSections: [],
        });
        return;
      }

      setState({
        status: "ok",
        binId,
        data,
        errorMessage: null,
        missingSections,
      });
    } catch(err) {
      if (isStale()) return;
      setState({
        status: "error",
        binId,
        data: null,
        errorMessage: mapDetailsError(err),
        missingSections: [],
      });
    }
  }, []);

  useEffect(() => {
    if(selectedBinId === null) {
      setState((prev) => (prev.status === "idle" && prev.binId === null ? prev : IDLE_STATE));
    return;
    }

    let cancelled = false;
  const isStale = () => cancelled;

  setState({
    status: "loading",
    binId: selectedBinId,
    data: null,
    errorMessage: null,
    missingSections: [],
  });

  void fetchDetails(selectedBinId, isStale);

  return () => {
    cancelled = true;
  };

  }, [selectedBinId, fetchDetails]);


  /* Check missing params in BinDetails and add them to missingSections. Normalize data into BinDetails. Status: ok*/

  /* Handler for network/server errors. Status: error  */
  // mapDetailsError

  /* Distance from the user, computed on demand (null if no position yet) */
  const distanceFromUser = computeDistanceFromUser(
    userPosition,
    state.data?.position ?? null,
  );


  // Exposes `retry` to re-run the last fetch for `selectedBinId`.
  return {
    state,
    distanceFromUser,
    retry: () => {},
  };
}