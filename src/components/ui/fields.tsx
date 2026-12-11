"use client";

import {
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  useId,
} from "react";

import { cn } from "~/lib/cn";

// Shared props for labelled controls. `label` is always linked to the control; `hint` and `error`
// are linked through `aria-describedby`.
export interface FieldProps {
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  /** Visually hide the label (it stays available to screen readers). */
  hideLabel?: boolean;
}

const controlClasses = (error?: string) =>
  cn(
    "block w-full rounded-lg border bg-white px-3.5 py-2.5 text-base text-text shadow-sm placeholder:text-neutral-500 transition-[border-color,box-shadow]",
    "hover:border-accent-700 focus:border-accent focus:ring-4 focus:ring-accent-100 focus:outline-none",
    "disabled:bg-neutral-100 disabled:text-neutral-500",
    error ? "border-danger" : "border-neutral-500",
  );

function useFieldIds(id: string | undefined, hint: ReactNode, error: string | undefined) {
  const generated = useId();
  const controlId = id ?? generated;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  return { controlId, hintId, errorId, describedBy };
}

function FieldText({ hintId, hint, errorId, error }: {
  hintId?: string;
  hint?: ReactNode;
  errorId?: string;
  error?: string;
}) {
  return (
    <>
      {hint && (
        <p id={hintId} className="mt-1 text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="mt-1 text-sm font-medium text-danger">
          {error}
        </p>
      )}
    </>
  );
}

function Label({ htmlFor, hidden, children }: { htmlFor: string; hidden?: boolean; children: ReactNode }) {
  return (
    <label htmlFor={htmlFor} className={cn("mb-1.5 block text-sm font-semibold text-text", hidden && "sr-only")}>
      {children}
    </label>
  );
}

export type InputProps = FieldProps & Omit<InputHTMLAttributes<HTMLInputElement>, "children">;

export function Input({ label, hint, error, hideLabel, id, className, ...rest }: InputProps) {
  const ids = useFieldIds(id, hint, error);
  return (
    <div className={className}>
      <Label htmlFor={ids.controlId} hidden={hideLabel}>
        {label}
      </Label>
      <input
        id={ids.controlId}
        aria-invalid={error ? true : undefined}
        aria-describedby={ids.describedBy}
        className={controlClasses(error)}
        {...rest}
      />
      <FieldText {...ids} hint={hint} error={error} />
    </div>
  );
}

export type TextareaProps = FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>;

export function Textarea({ label, hint, error, hideLabel, id, className, rows = 4, ...rest }: TextareaProps) {
  const ids = useFieldIds(id, hint, error);
  return (
    <div className={className}>
      <Label htmlFor={ids.controlId} hidden={hideLabel}>
        {label}
      </Label>
      <textarea
        id={ids.controlId}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={ids.describedBy}
        className={controlClasses(error)}
        {...rest}
      />
      <FieldText {...ids} hint={hint} error={error} />
    </div>
  );
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export type SelectProps = FieldProps &
  Omit<SelectHTMLAttributes<HTMLSelectElement>, "children"> & {
    options: SelectOption[];
    placeholder?: string;
  };

export function Select({ label, hint, error, hideLabel, id, className, options, placeholder, ...rest }: SelectProps) {
  const ids = useFieldIds(id, hint, error);
  return (
    <div className={className}>
      <Label htmlFor={ids.controlId} hidden={hideLabel}>
        {label}
      </Label>
      <select
        id={ids.controlId}
        aria-invalid={error ? true : undefined}
        aria-describedby={ids.describedBy}
        className={controlClasses(error)}
        {...rest}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
      <FieldText {...ids} hint={hint} error={error} />
    </div>
  );
}

export type CheckboxProps = FieldProps & Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "children">;

export function Checkbox({ label, hint, error, id, className, ...rest }: CheckboxProps) {
  const ids = useFieldIds(id, hint, error);
  return (
    <div className={className}>
      <div className="flex min-h-tap items-start gap-3 py-2">
        <input
          id={ids.controlId}
          type="checkbox"
          aria-invalid={error ? true : undefined}
          aria-describedby={ids.describedBy}
          className="mt-0.5 size-5 shrink-0 accent-accent"
          {...rest}
        />
        <label htmlFor={ids.controlId} className="text-base text-text">
          {label}
        </label>
      </div>
      <FieldText {...ids} hint={hint} error={error} />
    </div>
  );
}

export interface RadioGroupProps extends Omit<FieldProps, "hideLabel"> {
  name: string;
  options: SelectOption[];
  value?: string;
  onChange?: (value: string) => void;
  onBlur?: () => void;
  disabled?: boolean;
  className?: string;
}

/** A `<fieldset>` of radios; arrow keys move between options natively. */
export function RadioGroup({ label, hint, error, name, options, value, onChange, onBlur, disabled, className }: RadioGroupProps) {
  const ids = useFieldIds(undefined, hint, error);
  return (
    <fieldset
      className={className}
      aria-describedby={ids.describedBy}
      aria-invalid={error ? true : undefined}
      disabled={disabled}
    >
      <legend className="mb-1 text-sm font-medium text-text">{label}</legend>
      {options.map((o) => {
        const optionId = `${ids.controlId}-${o.value}`;
        return (
          <div key={o.value} className="flex min-h-tap items-center gap-3">
            <input
              id={optionId}
              type="radio"
              name={name}
              value={o.value}
              checked={value === undefined ? undefined : value === o.value}
              disabled={o.disabled}
              onChange={() => onChange?.(o.value)}
              onBlur={onBlur}
              className="size-5 shrink-0 accent-accent"
            />
            <label htmlFor={optionId} className="text-base text-text">
              {o.label}
            </label>
          </div>
        );
      })}
      <FieldText {...ids} hint={hint} error={error} />
    </fieldset>
  );
}

export interface SwitchProps extends Omit<FieldProps, "hideLabel"> {
  checked: boolean;
  onChange: (checked: boolean) => void;
  onBlur?: () => void;
  disabled?: boolean;
  id?: string;
  name?: string;
  className?: string;
}

export function Switch({ label, hint, error, checked, onChange, onBlur, disabled, id, name, className }: SwitchProps) {
  const ids = useFieldIds(id, hint, error);
  return (
    <div className={className}>
      <div className="flex min-h-tap items-center justify-between gap-4">
        <label htmlFor={ids.controlId} className="text-base text-text">
          {label}
        </label>
        <button
          id={ids.controlId}
          type="button"
          role="switch"
          name={name}
          aria-checked={checked}
          aria-describedby={ids.describedBy}
          disabled={disabled}
          onClick={() => onChange(!checked)}
          onBlur={onBlur}
          className="group inline-flex min-w-tap shrink-0 items-center justify-center disabled:opacity-60"
        >
          <span
            aria-hidden="true"
            className={cn(
              "relative inline-block h-6 w-11 rounded-full border-2 transition-colors",
              checked ? "border-accent bg-accent" : "border-neutral-500 bg-neutral-200",
            )}
          >
            <span
              className={cn(
                "absolute top-0.5 size-4 rounded-full bg-white shadow transition-transform",
                checked ? "translate-x-5.5" : "translate-x-0.5",
              )}
            />
          </span>
        </button>
      </div>
      <FieldText {...ids} hint={hint} error={error} />
    </div>
  );
}
