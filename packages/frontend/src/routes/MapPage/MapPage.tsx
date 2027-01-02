import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { MapBackground } from "../../features/map/MapBackground/MapBackground";
import { MapControls } from "../../features/map/MapControls/MapControls";
import FilterBins, {
  type FilterBinsValues,
} from "../../features/bins/FilterBins/FilterBins";
import NewBinForm from "../../features/bins/NewBinForm/NewBinForm";
import RequiredAuthDialog from "../../features/auth/RequiredAuthDialog/RequiredAuthDialog";
import { BinsLayer } from "../../features/bins/BinsLayer/BinsLayer";
import { toaster } from "../../components/PopupToaster/PopupToaster";
import L from "leaflet";

// services
import {
  BinsError,
  DEFAULT_RADIUS,
  useBinsList,
} from "../../services/Bins/useBinsList";

//style & constants
import "./MapPage.css";
import {
  UI_TEXT,
  type NewBinItem,
  type Coordinates,
  type Bin,
} from "../../utils";
import { useBinDetails } from "../../services/Bins/useBinDetails";
import { BinDetailsDrawer } from "../../features/bins/BinDetails/BinDetailsDrawer";

function handleNewBinsErrors(err: BinsError) {
  //console.error(err.message);
  if (err.kind === "location") return UI_TEXT.errors.locationUnavailable;
  if (err.kind === "server") return UI_TEXT.errors.serverInsert;
  return UI_TEXT.errors.generic;
}

export function MapPage() {
  const navigate = useNavigate();

  // map states
  const [map, setMap] = useState<L.Map | null>(null);
  const [isFollowing, setIsFollowing] = useState(true);
  const [userPosition, setUserPosition] = useState<Coordinates | null>(null);

  // auth states
  const username: string = "TEST"; //TODO: remove const & implement authentication storage with user infos (username, rank)
  const isAuthenticated = useMemo(() => (username ? true : false), [username]);

  // new bin form states
  const [isAuthDialogOpen, setIsAuthDialogOpen] = useState(false);
  const [isAddBinOpen, setIsAddBinOpen] = useState(false);

  // bins states
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const bins = useBinsList(userPosition);

  // bin details
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const binDetails = useBinDetails(bins.selectedBinId, userPosition);

  const handleSearchHere = () => {
    if (!map) return;
    const c = map.getCenter();
    bins.search({ latitude: c.lat, longitude: c.lng });
  };

  /* Handler for submission of new bin.
   * Get the user position, handles Geolocation errors with Toast. */
  const handleNewBinSubmit = async (items: NewBinItem[]) => {
    try {
      await bins.insert(items, username);
      setIsAddBinOpen(false);
      toaster.create({
        type: "success",
        description: UI_TEXT.addBin.submitSuccess,
      });
    } catch (err) {
      if (err instanceof BinsError)
        toaster.create({
          type: "error",
          description: handleNewBinsErrors(err),
        });
    }
  };

  // click on the map deselects the bin
  useEffect(() => {
    if (!map) return;
    const handleMapClick = () => bins.setSelectedBinId(null);
    map.on("click", handleMapClick);
    return () => {
      map.off("click", handleMapClick);
    };
  }, [map, bins.setSelectedBinId]);

  function handleNewBinClick() {
    if (!isAuthenticated) setIsAuthDialogOpen(true);
    else setIsAddBinOpen(true);
  }

  function handleBinSelect(bin: Bin) {
    setIsDetailsOpen(true);
    bins.toggleBin(bin);
  }

  return (
    <div className="app-container">
      <MapBackground
        isFollowing={isFollowing}
        onMapReady={setMap}
        onMapDrag={() => setIsFollowing(false)}
        onLocationUpdate={([lat, lng]) =>
          setUserPosition({ latitude: lat, longitude: lng })
        }
      />
      {map && (
        <BinsLayer
          map={map}
          bins={bins.filteredBins}
          selectedBinId={bins.selectedBinId}
          onSelectBin={(bin) => handleBinSelect(bin)}
        />
      )}

      {/* UI Overlay controls*/}
      <MapControls
        isFollowing={isFollowing}
        selectedCategories={bins.selectedCategories}
        onSelectCategories={bins.setSelectedCategories}
        onRecenter={() => setIsFollowing(true)}
        onOpenFilters={() => setIsFiltersOpen(true)}
        onAddBin={handleNewBinClick}
        onSearchHere={handleSearchHere}
        isSearching={bins.isSearching}
      />

      {/* Filters Drawer opening from the top */}
      <FilterBins
        open={isFiltersOpen}
        onOpenChange={setIsFiltersOpen}
        selectedCategories={bins.selectedCategories}
        radius={bins.radius}
        onReset={() => {
          bins.setSelectedCategories([]);
          bins.setRadius(DEFAULT_RADIUS);
        }}
        onApply={(values: FilterBinsValues) => {
          bins.setSelectedCategories(values.selectedCategories);
          bins.setRadius(values.radius);
          setIsFiltersOpen(false);
        }}
      />

      {/* Dialog opens when user isn't authenticated */}
      <RequiredAuthDialog
        open={isAuthDialogOpen}
        onOpenChange={setIsAuthDialogOpen}
        onLoginClick={() => navigate("/login")}
      />

      {/* Drawer for bin insertion opens when user is authenticated */}
      <NewBinForm
        isOpen={isAddBinOpen}
        onOpenChange={setIsAddBinOpen}
        onSubmit={handleNewBinSubmit}
        isSubmitting={bins.isSubmitting}
      />

      <BinDetailsDrawer
        isOpen={isDetailsOpen}
        onOpenChange={(open) => {
          setIsDetailsOpen(open);
          if (!open) bins.setSelectedBinId(null);
        }}
        state={binDetails.state}
        distance={binDetails.distanceFromUser}
        onRetry={() => console.log("TODO: retry management")}
        upvote={() => console.log(`TODO: upvote handler`)}
        downvote={() => console.log(`TODO: downvote handler`)}
      />
    </div>
  );
}

export default MapPage;
