"use client";

import Form from "next/form";
import { type ReactNode, useEffect, useRef } from "react";

/** How long typing must pause before a search is applied. */
const searchDelayMilliseconds = 400;

/**
 * A GET filter form that applies itself: a changed select applies at once,
 * and a search box applies after typing pauses (or on Enter). Navigation is
 * client-side, so the search box keeps its focus and caret while results load.
 */
export function AutoSubmitFilters({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const apply = () => {
    clearTimeout(timer.current);
    formRef.current?.requestSubmit();
  };

  return (
    <Form
      action=""
      className={className}
      onChange={(event) => {
        if (event.target instanceof HTMLSelectElement) {
          apply();
        } else {
          clearTimeout(timer.current);
          timer.current = setTimeout(apply, searchDelayMilliseconds);
        }
      }}
      ref={formRef}
      replace
    >
      {children}
    </Form>
  );
}
