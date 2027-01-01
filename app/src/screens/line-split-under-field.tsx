import { useState, type ReactNode } from "react";

/** FLOW-1453: a part's field box has a fixed height, so what the amount field says is drawn in a line under it. */
export function UnderField({ children }: { children: (slot: HTMLElement | null) => ReactNode }) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  return (
    <>
      {children(slot)}
      <div ref={setSlot} className="ui-lsplit-field-message" />
    </>
  );
}
