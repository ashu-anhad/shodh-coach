"use client";

import type { ReactElement } from "react";
import {
  type Control,
  Controller,
  type ControllerRenderProps,
  type FieldPath,
  type FieldValues,
} from "react-hook-form";

export interface FormFieldRenderProps<TValues extends FieldValues, TName extends FieldPath<TValues>>
  extends ControllerRenderProps<TValues, TName> {
  label: string;
  hint?: string;
  /** The zod (or other resolver) message for this field, if invalid. */
  error?: string;
}

/**
 * Connects a react-hook-form field to one of the UI controls, passing `label` and the validation
 * message as `error`:
 *
 *   <FormField control={form.control} name="email" label="Email">
 *     {(field) => <Input type="email" autoComplete="email" {...field} />}
 *   </FormField>
 */
export function FormField<TValues extends FieldValues, TName extends FieldPath<TValues>>({
  control,
  name,
  label,
  hint,
  children,
}: {
  control: Control<TValues>;
  name: TName;
  label: string;
  hint?: string;
  children: (props: FormFieldRenderProps<TValues, TName>) => ReactElement;
}) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) =>
        children({ ...field, label, hint, error: fieldState.error?.message })
      }
    />
  );
}
