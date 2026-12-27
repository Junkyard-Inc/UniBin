import { useCallback, useMemo, useState } from "react";
import { binsService, type BinInterface } from "./bins";
import { getBinId } from "../../features/bins/BinsLayer/BinsLayer";
import type { Bin, NewBinItem, Coordinates } from "../../utils";

export const DEFAULT_RADIUS = 150;

export interface SearchArea extends Coordinates {
  radius: number;
}

export class BinsError extends Error {
  public readonly kind: "location" | "server" | "unknown";
  
  constructor(kind: "location" | "server" | "unknown", message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "BinOperationError";
    this.kind = kind;
  }
}

export function useBinsList(userPosition: Coordinates | null) {
  // filters
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [radius, setRadius] = useState<number>(DEFAULT_RADIUS);
  const [selectedBinId, setSelectedBinId] = useState<string | null>(null);

  // search result (raw) + the area it refers to
  const [allBins, setAllBins] = useState<BinInterface[]>([]);
  const [searchArea, setSearchArea] = useState<SearchArea | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  /* Search around the given center (map center). Triggered by the button. */
  const search = useCallback(
    async (center: Coordinates) => {
      setIsSearching(true);
      setSearchError(null);
      try {
        const result = await binsService.getBins(
          center.longitude,
          center.latitude,
          radius,
        );
        setAllBins(result);
        setSearchArea({ ...center, radius });
        setSelectedBinId(null);
      } catch (e) {
        setSearchError(e instanceof Error ? e.message : "Unknown error");
      } finally {
        setIsSearching(false);
      }
    },
    [radius],
  );

  /* Category filter on the client: synchronous, so useMemo is correct here */
  const filteredBins = useMemo(
    () =>
      selectedCategories.length === 0
        ? allBins
        : allBins.filter((b) => selectedCategories.includes(b.type)),
    [allBins, selectedCategories],
  );

  /* Insertion always uses the user's current position */
  const insert = async (items: NewBinItem[], username: string) => {
    if (!userPosition) throw new BinsError("location", "position not available", {cause: "location"});
    setIsSubmitting(true);
    try {
      await binsService.createBins(
        userPosition.longitude,
        userPosition.latitude,
        items.map((i) => i.state),
        items.map((i) => i.type),
        username,
      );
    } catch(err) {
      //management of errors
      if(err instanceof Error) {
        //next line is for debugging
        //console.error(`Error message: ${err.message}. Cause: ${err.cause}`);
        throw new BinsError("server", err.message, {cause: err.cause, });
      }
      throw new BinsError("unknown",typeof err === "string" ? err : "Unknown error", {})
    }
    finally {
      setIsSubmitting(false);
    }
  };

	const selectedBin = useMemo(() => {
		allBins.find((b) => getBinId(b) === selectedBinId) ?? null
	}, [allBins, selectedBinId]);

	const toggleBin = useCallback((bin: Bin) =>
		setSelectedBinId((prev) => (prev === getBinId(bin) ? null : getBinId(bin)))
	, []);

  return {
    selectedCategories, setSelectedCategories,
    radius, setRadius,
    selectedBinId, setSelectedBinId,
    filteredBins,
    searchArea, isSearching, searchError, search,
    insert, isSubmitting,
		selectedBin, toggleBin,
  };
}