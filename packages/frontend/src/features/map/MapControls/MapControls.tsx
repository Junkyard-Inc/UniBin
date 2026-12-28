import { LocateFixed, Locate, SlidersHorizontal, Plus } from "lucide-react";
import Button from "../../../components/Button/Button";
import { BinTypeChips } from "../../bins/BinTypeChips/BinTypeChips";
import Tooltip from "../../../components/Tooltip/Tooltip";
import { UI_TEXT } from "../../../utils/uiText";
import "./MapControls.css";

interface MapControlsProps {
  isFollowing: boolean;
  selectedCategories: string[];
  onSelectCategories: (categories: string[]) => void;
  onRecenter: () => void;
  onOpenFilters: () => void;
  onAddBin: () => void;
  onSearchHere: () => void;
  isSearching: boolean;
}

export function MapControls({
  isFollowing,
  selectedCategories,
  onSelectCategories,
  onRecenter,
  onOpenFilters,
  onAddBin,
  onSearchHere,
  isSearching,
}: MapControlsProps) {
  const hasActiveFilters = selectedCategories.length > 0;

  return (
    <div className="ui-overlay">
      {/* Top controls (Logo + Filters) */}
      <div className="controls-top-section">
        <div className="top-bar">
          <h1 className="bitcount-logo">{UI_TEXT.common.appName}</h1>
        </div>

        <BinTypeChips
          value={selectedCategories}
          onValueChange={onSelectCategories}
          mode="single"
          layout="scroll"
          ariaLabel={UI_TEXT.map.quickFiltersAria}
        />
        <div className="top-buttons">
          <div className="search-here">
            <Button
              className="search-btn"
              variant="primary"
              size="sm"
              onClick={onSearchHere}
              disabled={isSearching}
            >
              {isSearching ? UI_TEXT.map.searching : UI_TEXT.map.searchHere}
            </Button>
          </div>
          <div className="controls-top-right">
            <Tooltip
              content={UI_TEXT.filterBin.openFiltersTooltip}
              placement="left"
            >
              <Button
                variant="bubble"
                size="sm"
                onClick={onOpenFilters}
                isActive={hasActiveFilters}
                aria-label={UI_TEXT.filterBin.openFiltersAria}
              >
                <SlidersHorizontal size={20} />
              </Button>
            </Tooltip>
          </div>
        </div>
      </div>

      {/* Controls on the bottom (Recenter GPS) */}
      <div className="controls-bottom-right">
        <Tooltip content={UI_TEXT.map.addBinTooltip} placement="left">
          <Button
            variant="bubble"
            size="sm"
            onClick={onAddBin}
            aria-label={UI_TEXT.map.addBinAria}
          >
            <Plus size={22} />
          </Button>
        </Tooltip>

        <Tooltip
          content={
            isFollowing
              ? UI_TEXT.map.recenterActiveTooltip
              : UI_TEXT.map.recenterInactiveTooltip
          }
          placement="left"
        >
          <Button
            variant="bubble"
            size="sm"
            onClick={onRecenter}
            isActive={isFollowing}
            aria-label={
              isFollowing
                ? UI_TEXT.map.recenterActiveTooltip
                : UI_TEXT.map.recenterInactiveTooltip
            }
          >
            {isFollowing ? <LocateFixed size={20} /> : <Locate size={20} />}
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}
