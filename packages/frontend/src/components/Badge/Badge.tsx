import React from "react";
import "./Badge.css";

export type BadgeVariant = "available" | "full" | "damaged" | "tag";

export interface BadgeProps {
  variant?: BadgeVariant;
  showDot?: boolean;
  children: React.ReactNode;
  className?: string;
}

export function Badge({
  variant = "tag",
  showDot = variant !== "tag",
  children,
  className = "",
}: BadgeProps) {
  return (
    <span className={`badge badge--${variant} ${className}`}>
      {showDot && <span className="badge-dot" aria-hidden="true" />}
      <span className="badge-text">{children}</span>
    </span>
  );
}

export default Badge;
