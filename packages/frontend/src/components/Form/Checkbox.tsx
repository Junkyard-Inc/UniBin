import React from "react";
import { Checkbox as ArkCheckbox } from "@ark-ui/react/checkbox";
import { Check } from "lucide-react";
import "./Checkbox.css";

export interface CheckboxProps {
  label?: React.ReactNode;
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  required?: boolean;
  name?: string;
  value?: string;
  className?: string;
}

export function Checkbox({
  label,
  checked,
  defaultChecked,
  onCheckedChange,
  disabled,
  required,
  name,
  value,
  className = "",
}: CheckboxProps) {
  return (
    <ArkCheckbox.Root
      checked={checked}
      defaultChecked={defaultChecked}
      onCheckedChange={(details) => {
        onCheckedChange?.(details.checked === true);
      }}
      disabled={disabled}
      required={required}
      name={name}
      value={value}
      className={`checkbox ${className}`}
    >
      <ArkCheckbox.Control className="checkbox-control">
        <ArkCheckbox.Indicator className="checkbox-indicator">
          <Check size={12} strokeWidth={2.75} />
        </ArkCheckbox.Indicator>
      </ArkCheckbox.Control>

      {label && (
        <ArkCheckbox.Label className="checkbox-label">
          {label}
        </ArkCheckbox.Label>
      )}

      <ArkCheckbox.HiddenInput />
    </ArkCheckbox.Root>
  );
}

export default Checkbox;
