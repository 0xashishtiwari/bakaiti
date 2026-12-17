"use client";

import { useId, type ReactNode } from "react";
import { motion } from "framer-motion";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Labelled slider row: range + live value, commits on release (history). */
export function SliderField({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  format,
  disabled,
  onChange,
  onCommit,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  disabled?: boolean;
  onChange: (v: number) => void;
  onCommit?: () => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between">
        <Label htmlFor={id}>{label}</Label>
        <span className="text-xs text-muted-foreground tabular-nums">
          {format ? format(value) : Math.round(value)}
        </span>
      </div>
      <Input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={onCommit}
        onKeyUp={onCommit}
        className="h-auto px-0 accent-primary"
        aria-label={label}
      />
    </div>
  );
}

/** Numeric input paired with a slider-style label. */
export function NumberField({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  suffix,
  disabled,
  onChange,
  onCommit,
}: {
  id: string;
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  disabled?: boolean;
  onChange: (v: number) => void;
  onCommit?: () => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          id={id}
          type="number"
          min={min}
          max={max}
          step={step}
          value={Number.isFinite(value) ? Math.round(value * 100) / 100 : 0}
          disabled={disabled}
          onChange={(e) => onChange(Number(e.target.value))}
          onBlur={onCommit}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
          className="pr-8 tabular-nums"
        />
        {suffix ? (
          <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-muted-foreground">
            {suffix}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** Colour swatch input with hex readout. Empty value (transparent) supported. */
export function ColorField({
  id,
  label,
  value,
  disabled,
  allowTransparent,
  onChange,
  onCommit,
}: {
  id: string;
  label: string;
  value: string;
  disabled?: boolean;
  allowTransparent?: boolean;
  onChange: (v: string) => void;
  onCommit?: () => void;
}) {
  const isTransparent = value === "";
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          type="color"
          value={isTransparent ? "#000000" : value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onCommit}
          className="h-8 w-12 shrink-0 px-1"
          aria-label={label}
        />
        <span className="text-xs text-muted-foreground uppercase tabular-nums">
          {isTransparent ? "None" : value}
        </span>
        {allowTransparent && !isTransparent ? (
          <button
            type="button"
            className="text-xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            onClick={() => {
              onChange("");
              onCommit?.();
            }}
          >
            Clear
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h3 className="text-[11px] leading-caption font-semibold tracking-[0.12em] text-muted-foreground uppercase">
      {children}
    </h3>
  );
}

/** Segmented pill group used for alignment / tab switches. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: ReactNode; ariaLabel?: string }>;
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  const pillId = useId();
  return (
    <div className="space-y-1.5">
      {label ? <span className="text-caption font-medium text-muted-foreground">{label}</span> : null}
      <div className="inline-flex w-full items-center gap-0.5 rounded-lg bg-muted p-0.5" role="group" aria-label={label}>
        {options.map((opt) => (
          <button
            key={opt.value}
            type="button"
            aria-label={opt.ariaLabel ?? String(opt.value)}
            aria-pressed={value === opt.value}
            disabled={disabled}
            onClick={() => onChange(opt.value)}
            className={cn(
              "relative inline-flex h-7 flex-1 items-center justify-center overflow-hidden rounded-md text-sm font-medium transition-[color,transform] duration-150 ease-out focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-[0.97] disabled:opacity-50",
              value === opt.value
                ? "text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {value === opt.value ? (
              <motion.span
                layoutId={pillId}
                className="absolute inset-0 rounded-md bg-background shadow-sm"
                transition={{ type: "spring", stiffness: 500, damping: 42, mass: 0.6 }}
              />
            ) : null}
            <span className="relative z-10">{opt.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
