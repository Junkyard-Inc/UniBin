import type { ChipItem } from "../../../components/ChipGroup/ChipGroup";
import {
  Apple,
  Battery,
  Box,
  Cigarette,
  Droplet,
  FlaskConical,
  Leaf,
  Shirt,
  Trash2,
  Wine,
} from "lucide-react";
import { BIN_TYPES } from "../../../utils/uiText";

export const BIN_TYPE_ITEMS: ChipItem[] = [
  {
    value: "paper",
    label: BIN_TYPES.paper,
    icon: <Box size={18} />,
    className: "bin-chip--paper",
  },
  {
    value: "plastic",
    label: BIN_TYPES.plastic,
    icon: <Droplet size={18} />,
    className: "bin-chip--plastic",
  },
  {
    value: "glass",
    label: BIN_TYPES.glass,
    icon: <Wine size={18} />,
    className: "bin-chip--glass",
  },
  {
    value: "organic",
    label: BIN_TYPES.organic,
    icon: <Apple size={18} />,
    className: "bin-chip--organic",
  },
  {
    value: "general",
    label: BIN_TYPES.general,
    icon: <Trash2 size={18} />,
    className: "bin-chip--general",
  },
  {
    value: "clothes",
    label: BIN_TYPES.clothes,
    icon: <Shirt size={18} />,
    className: "bin-chip--clothes",
  },
  {
    value: "cigs",
    label: BIN_TYPES.cigs,
    icon: <Cigarette size={18} />,
    className: "bin-chip--cigs",
  },
  {
    value: "batteries",
    label: BIN_TYPES.batteries,
    icon: <Battery size={18} />,
    className: "bin-chip--batteries",
  },
  {
    value: "oils",
    label: BIN_TYPES.oils,
    icon: <FlaskConical size={18} />,
    className: "bin-chip--oils",
  },
  {
    value: "greenwaste",
    label: BIN_TYPES.greenwaste,
    icon: <Leaf size={18} />,
    className: "bin-chip--greenwaste",
  },
];
