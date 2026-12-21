import { NumberInput as ArkNumberInput } from "@ark-ui/react/number-input";
import { ChevronDown, ChevronUp, Minus, Plus } from "lucide-react";
import "./NumberInput.css";

export interface NumberInputProps {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string, valueAsNumber: number) => void;
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
  suffix?: string;
  disabled?: boolean;
  className?: string;
}

export function NumberInput({
  value,
  defaultValue,
  onValueChange,
  min,
  max,
  step = 1,
  placeholder,
  suffix,
  disabled,
  className = "",
}: NumberInputProps) {
  return (
    <ArkNumberInput.Root
      value={value}
      defaultValue={defaultValue}
      onValueChange={(details) => {
        onValueChange?.(details.value, details.valueAsNumber);
      }}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      className={`number ${className}`}
    >
      <ArkNumberInput.Control className="number-control">
        <div className="number-field">
          {suffix && <span className="number-suffix">{suffix}</span>}
          <ArkNumberInput.Input
            placeholder={placeholder}
            className="number-input"
          />
          <div className="number-trigger-group">
            <ArkNumberInput.IncrementTrigger
              className="number-up-btn"
              aria-label="Aumenta valore"
            >
              <ChevronUp size={12} />
            </ArkNumberInput.IncrementTrigger>
            <ArkNumberInput.DecrementTrigger
              className="number-down-btn"
              aria-label="Diminuisci valore"
            >
              <ChevronDown size={12} />
            </ArkNumberInput.DecrementTrigger>
          </div>
        </div>
      </ArkNumberInput.Control>
    </ArkNumberInput.Root>
  );
}

export default NumberInput;
