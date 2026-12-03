"use client";

import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type ComponentPropsWithoutRef,
} from "react";

type Props = ComponentPropsWithoutRef<"textarea">;

function fitHeight(field: HTMLTextAreaElement) {
  if (!field.isConnected || field.offsetWidth === 0) return;

  const scrollTop = field.scrollTop;
  // Reset to the native rows / existing CSS minimum before measuring.
  // The global CSS maximum clamps this height without truncating the value.
  field.style.height = "auto";
  const borderHeight = field.offsetHeight - field.clientHeight;
  const targetHeight = Math.max(field.offsetHeight, field.scrollHeight + borderHeight);
  field.style.height = `${targetHeight}px`;
  field.scrollTop = scrollTop;
}

export const AutoResizeTextarea = forwardRef<HTMLTextAreaElement, Props>(
  function AutoResizeTextarea({ onInput, value, defaultValue, rows, className, style, ...props }, forwardedRef) {
    const fieldRef = useRef<HTMLTextAreaElement>(null);
    useImperativeHandle(forwardedRef, () => fieldRef.current!, []);

    useLayoutEffect(() => {
      if (fieldRef.current) fitHeight(fieldRef.current);
    }, [value, defaultValue, rows, className, style]);

    useLayoutEffect(() => {
      const field = fieldRef.current;
      if (!field) return;
      let width = field.offsetWidth;
      let disposed = false;
      const resize = () => fitHeight(field);
      const observer = typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            const nextWidth = field.offsetWidth;
            if (nextWidth !== width) {
              width = nextWidth;
              resize();
            }
          })
        : null;
      observer?.observe(field);
      window.addEventListener("resize", resize);
      void document.fonts?.ready.then(() => {
        if (!disposed) resize();
      });
      let resetFrame = 0;
      const onReset = () => {
        window.cancelAnimationFrame(resetFrame);
        resetFrame = window.requestAnimationFrame(resize);
      };
      const form = field.form;
      form?.addEventListener("reset", onReset);
      return () => {
        disposed = true;
        observer?.disconnect();
        window.removeEventListener("resize", resize);
        form?.removeEventListener("reset", onReset);
        window.cancelAnimationFrame(resetFrame);
      };
    }, []);

    return (
      <textarea
        {...props}
        ref={fieldRef}
        value={value}
        defaultValue={defaultValue}
        rows={rows}
        className={className}
        style={style}
        onInput={(event) => {
          onInput?.(event);
          if (value === undefined) fitHeight(event.currentTarget);
        }}
      />
    );
  }
);
