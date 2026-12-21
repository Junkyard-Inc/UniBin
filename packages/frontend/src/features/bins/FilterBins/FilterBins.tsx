import Button from "../../../components/Button/Button";
import Drawer from "../../../components/Drawer/Drawer";
import { UI_TEXT } from "../../../utils/uiText";
import { BinTypeChips } from "../BinTypeChips/BinTypeChips";
import "./FilterBins.css";

interface FilterBinsProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedCategories: string[];
  onSelectedCategoriesChange: (values: string[]) => void;
  onReset: () => void;
  onApply: () => void;
}

export function FilterBins(props: FilterBinsProps) {
  return (
    <Drawer
      placement="top"
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={UI_TEXT.map.filtersDrawerTitle}
      description={UI_TEXT.map.filtersDrawerSubtitle}
      footer={
        <>
          <Button
            className="reset"
            variant="ghost"
            type="reset"
            onClick={props.onReset}
          >
            {UI_TEXT.common.reset}
          </Button>
          <Button variant="primary" onClick={props.onApply}>
            {UI_TEXT.common.apply}
          </Button>
        </>
      }
    >
      <BinTypeChips
        value={props.selectedCategories}
        onValueChange={props.onSelectedCategoriesChange}
        mode="multiple"
        layout="grid"
      />
    </Drawer>
  );
}

export default FilterBins;
