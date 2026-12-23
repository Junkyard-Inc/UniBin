import { useEffect, useState } from "react";
import Button from "../../../components/Button/Button";
import Drawer from "../../../components/Drawer/Drawer";
import { Field, NumberInput } from "../../../components/Form";
import { UI_TEXT } from "../../../utils/uiText";
import { BinTypeChips } from "../BinTypeChips/BinTypeChips";
import "./FilterBins.css";
import { DEFAULT_RADIUS } from "../../../services/Bins/useBinsList";

const MIN_RADIUS = 1;
const MAX_RADIUS = 50000;
const RADIUS_STEP = 50;

export interface FilterBinsValues {
  selectedCategories: string[];
  radius: number;
}

interface FilterBinsProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedCategories: string[];
  radius: number;
  onReset: () => void;
  onApply: (values: FilterBinsValues) => void;
}

export function FilterBins(props: FilterBinsProps) {
  const [categories, setCategories] = useState<string[]>(
    props.selectedCategories,
  );
  const [radius, setRadius] = useState<string>(String(props.radius));
  const [radiusError, setRadiusError] = useState<string | null>(null);

  useEffect(() => {
    if (!props.open) return;
    setCategories(props.selectedCategories);
    setRadius(String(props.radius));
    setRadiusError(null);
  }, [props.open, props.selectedCategories, props.radius]);

  const handleReset = () => {
    setCategories([]);
    setRadius(String(DEFAULT_RADIUS));
    setRadiusError(null);
    props.onReset();
  };

  const handleApply = () => {
    const radiusNum = Number(radius);

    if (!(radius.trim() !== "" && Number.isFinite(radiusNum))) {
      setRadiusError(UI_TEXT.filterBin.error);
      return;
    }

    setRadiusError(null);
    props.onApply({
      selectedCategories: categories,
      radius: radiusNum,
    });
  };

  return (
    <Drawer
      placement="top"
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={UI_TEXT.filterBin.filtersDrawerTitle}
      description={UI_TEXT.filterBin.filtersDrawerSubtitle}
      footer={
        <>
          <Button
            className="reset"
            variant="ghost"
            type="reset"
            onClick={handleReset}
          >
            {UI_TEXT.common.reset}
          </Button>
          <Button variant="primary" onClick={handleApply}>
            {UI_TEXT.common.apply}
          </Button>
        </>
      }
    >
      <div className="filter-bins-fields">
        <Field label={UI_TEXT.filterBin.categLabel}>
          <BinTypeChips
            value={categories}
            onValueChange={setCategories}
            mode="multiple"
            layout="grid"
          />
        </Field>
        <Field label={UI_TEXT.filterBin.radiusLabel} error={radiusError}>
          <NumberInput
            value={radius}
            min={MIN_RADIUS}
            max={MAX_RADIUS}
            suffix="m"
            step={RADIUS_STEP}
            onValueChange={(value, numberValue) => {
              setRadius(value);
              if (radiusError && !(value === "" || Number.isNaN(numberValue))) {
                setRadiusError(null);
              }
            }}
          ></NumberInput>
        </Field>
      </div>
    </Drawer>
  );
}

export default FilterBins;
