import { ChipGroup, type ChipGroupProps } from "../../../components/ChipGroup/ChipGroup";
import { BIN_TYPE_ITEMS } from "./binTypeItems";
import "./BinTypeChips.css";

type BinTypeChipsProps = Omit<ChipGroupProps, "items">;

export function BinTypeChips(props: BinTypeChipsProps) {
  return <ChipGroup items={BIN_TYPE_ITEMS} {...props} />;
}

export default BinTypeChips;
