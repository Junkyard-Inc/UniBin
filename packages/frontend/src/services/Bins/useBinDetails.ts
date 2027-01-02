import { useCallback, useEffect, useState } from "react";
import { type Coordinates, type BinDetailsState, type BinDetails, distanceMeters, parseBinId, type OkState} from "../../utils";
import { binsService } from "./bins";

export interface UseBinDetailsResult {
  state: BinDetailsState;
  distanceFromUser: number | null;
  retry: () => void;
}

const IDLE_STATE: BinDetailsState = {
  status: "idle",
  binId: null
};

function normalizeBinDetails(raw: BinDetails): {
  data: BinDetails;
  sectionStatus: OkState["sectionStatus"];
} {
  //Check all the bin details, if something missing set sectionStatus of corresponding section
  let reportCnt = 0;
  let reviewCnt = 0;
  
  if(raw.reportingUser.length === 0) reportCnt++;
  if(raw.position === undefined) reportCnt++;
  if(raw.type.length === 0) reportCnt++;
  
  if(raw.reviewingUser === undefined || raw.reviewingUser.length === 0) reviewCnt++;
  if(raw.state === undefined || raw.state.length === 0) reviewCnt++;
  if(raw.lastReviewedAt === undefined) reviewCnt++;
  if(raw.reliable === undefined) reviewCnt++;
  
  console.log(`raw: ${raw}. status: ${reportCnt === 0 ? "ok" : reportCnt > 2 ? "missing" : "partial"} | ${reviewCnt === 0 ? "ok" : reviewCnt > 3 ? "missing" : "partial"}`);
  return {
    data: raw,
    sectionStatus: {reporting: reportCnt === 0 ? "ok" : reportCnt > 2 ? "missing" : "partial", review: reviewCnt === 0 ? "ok" : reviewCnt > 3 ? "missing" : "partial"}
  };
}

function mapDetailsError(err: unknown): string {
  if(err instanceof Error) return `${err.message}. ${err.cause}`;
  if(typeof err === "string") return err;
  return "generic error";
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
        binId: binId,
        errorMessage: mapDetailsError(new Error("binId is invalid"))
      });
      return;
    }

    try {
      const res = await binsService.getBinDetails(bin.lng, bin.lat, bin.type);
      if(isStale()) return;

      // null payload after fetching is an error
      if (res === null) {
        setState({
          status: "error",
          binId,
          errorMessage: mapDetailsError(new Error("Invalid bin details payload"))
        });
        return;
      }

      const {data, sectionStatus} = normalizeBinDetails(res);
      if(isStale()) return;

      setState({
        status: "ok",
        binId,
        data,
        sectionStatus
      });
    } catch(err) {
      if (isStale()) return;
      setState({
        status: "error",
        binId,
        errorMessage: mapDetailsError(err)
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
    binId: selectedBinId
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
    state.status === "ok" ? state.data?.position : null,
  );


  // Exposes `retry` to re-run the last fetch for `selectedBinId`.
  return {
    state,
    distanceFromUser,
    retry: () => {},
  };
}