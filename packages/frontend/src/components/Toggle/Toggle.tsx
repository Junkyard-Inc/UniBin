import type { ReactNode } from "react";
import { Toggle as ArkToggle } from "@ark-ui/react/toggle";
import { Heart } from "lucide-react";
import "./Toggle.css";

export interface ToggleProps {
  icon?: ReactNode;
  activeIcon?: ReactNode;
  pressed?: boolean;
  defaultPressed?: boolean;
  onPressedChange?: (pressed: boolean) => void;
  label?: string;
  "aria-label"?: string;
  disabled?: boolean;
  className?: string;
}

export function Toggle({
  icon = <Heart size={20} />,
  activeIcon,
  pressed,
  defaultPressed,
  onPressedChange,
  label,
  "aria-label": ariaLabel,
  disabled,
  className = "",
}: ToggleProps) {
  return (
    <ArkToggle.Root
      pressed={pressed}
      defaultPressed={defaultPressed}
      onPressedChange={onPressedChange}
      disabled={disabled}
      aria-label={ariaLabel ?? label}
      className={`toggle ${className}`.trim()}
    >
      <ArkToggle.Indicator
        className="toggle-indicator"
        fallback={<span className="toggle-icon">{icon}</span>}
      >
        <span className="toggle-icon toggle-icon--active">
          {activeIcon ?? icon}
        </span>
      </ArkToggle.Indicator>

      {label && <span className="toggle-label">{label}</span>}
    </ArkToggle.Root>
  );
}

export default Toggle;
