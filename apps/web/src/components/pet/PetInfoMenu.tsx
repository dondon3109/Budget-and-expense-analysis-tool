import { CircleAlert } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import "./PetInfoMenu.css";

/**
 * The "!" button in the pet card's top right corner. It opens a small panel with the pet's details
 * (`children`: its species and stage, and the color picker), so the card itself shows only the pet.
 * A press outside or Escape closes it; Escape returns focus to the button.
 */
export function PetInfoMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function closeOnOutsidePress(event: PointerEvent) {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeOnOutsidePress);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePress);
  }, [open]);

  return (
    <div
      className="pet-info"
      ref={wrapperRef}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="pet-info-trigger"
        aria-label="Pet details"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
      >
        <CircleAlert size={18} aria-hidden="true" />
      </button>
      {open ? (
        <div id={panelId} className="pet-info-panel" role="group" aria-label="Pet details">
          {children}
        </div>
      ) : null}
    </div>
  );
}
