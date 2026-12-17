import { useMemo } from "react";
import {
  Select as ArkSelect,
  createListCollection,
} from "@ark-ui/react/select";
import { Portal } from "@ark-ui/react/portal";
import { ChevronDown, Check } from "lucide-react";
import "./Select.css";

export interface SelectOption {
  label: string;
  value: string;
  disabled?: boolean;
}

export interface SelectProps {
  items: SelectOption[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  dropdownClassName?: string;
  invalid?: boolean;
}

export function Select({
  items,
  value,
  defaultValue,
  onValueChange,
  placeholder = "Seleziona un’opzione...",
  disabled,
  className = "",
  dropdownClassName = "",
  invalid,
}: SelectProps) {
  const collection = useMemo(
    () =>
      createListCollection({
        items,
        itemToString: (item) => item.label,
        itemToValue: (item) => item.value,
        isItemDisabled: (item) => Boolean(item.disabled),
      }),
    [items],
  );

  return (
    <ArkSelect.Root
      collection={collection}
      value={value !== undefined ? (value ? [value] : []) : undefined}
      defaultValue={defaultValue ? [defaultValue] : undefined}
      onValueChange={(details) => {
        onValueChange?.(details.value[0] ?? "");
      }}
      disabled={disabled}
      invalid={invalid}
      positioning={{ sameWidth: true }}
      className={`select ${className}`}
    >
      <ArkSelect.Control className="select-control">
        <ArkSelect.Trigger className="select-trigger">
          <ArkSelect.ValueText
            placeholder={placeholder}
            className="select-value"
          />
          <ArkSelect.Indicator className="select-indicator">
            <ChevronDown size={16} />
          </ArkSelect.Indicator>
        </ArkSelect.Trigger>
      </ArkSelect.Control>

      <Portal>
        <ArkSelect.Positioner className="select-positioner">
          <ArkSelect.Content className={`select-content ${dropdownClassName}`}>
            {collection.items.map((item) => (
              <ArkSelect.Item
                key={item.value}
                item={item}
                className="select-item"
              >
                <ArkSelect.ItemText className="select-item-text">
                  {item.label}
                </ArkSelect.ItemText>
                <ArkSelect.ItemIndicator className="select-item-check">
                  <Check size={15} />
                </ArkSelect.ItemIndicator>
              </ArkSelect.Item>
            ))}
          </ArkSelect.Content>
        </ArkSelect.Positioner>
      </Portal>

      <ArkSelect.HiddenSelect />
    </ArkSelect.Root>
  );
}

export default Select;
