"use client";

import { forwardRef, type ComponentPropsWithoutRef } from "react";

type Props = ComponentPropsWithoutRef<"textarea">;

// Retain the existing shared export for all consumers. Textareas now keep
// their original rows/min-height and scroll natively instead of auto-growing.
export const AutoResizeTextarea = forwardRef<HTMLTextAreaElement, Props>(
  function AutoResizeTextarea(props, ref) {
    return <textarea {...props} ref={ref} />;
  }
);
