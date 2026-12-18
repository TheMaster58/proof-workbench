import type { Status } from "../types";
import { STATUS_LABEL } from "../model";

/**
 * Status as a referee's pencil mark: a tick for what Lean has checked, a blue ring for what
 * a person must read, an amber squiggle for an unfinished Lean proof, a bracket for a Mathlib
 * citation and a red cross for a broken link.
 */
export function StatusMark({ status, size = 18, title = true }: { status: Status; size?: number; title?: boolean }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 20 20",
    className: `mark mark-${status}`,
    role: title ? "img" : undefined,
    "aria-label": title ? STATUS_LABEL[status] : undefined,
    "aria-hidden": title ? undefined : true,
  };
  switch (status) {
    case "lean-checked":
      return (
        <svg {...common}>
          <path d="M3.5 10.8 C5.2 12.1 6.6 13.6 7.9 15.6 C10.2 10.4 13 6.6 16.8 3.6" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "not-formalized":
      return (
        <svg {...common}>
          <path d="M10.4 3.1 C14.9 3.2 17.3 6.4 16.9 10.4 C16.5 14.6 13.1 17 9.6 16.9 C5.6 16.7 3 13.8 3.2 9.9 C3.4 6.3 6 3.6 10.9 3.9" fill="none" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case "uses-sorry":
      return (
        <svg {...common}>
          <path d="M2.8 11 C4.6 7.4 6.2 7.4 7.6 10.4 C9 13.4 10.8 13.4 12.3 10.2 C13.7 7.2 15.4 7.3 17.2 10.6" fill="none" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case "mathlib":
      return (
        <svg {...common}>
          <path d="M8 3.5 C5.6 4.4 5.2 6.6 5.6 9.9 C6 13.3 5.7 15.4 8 16.5 M12 3.5 C14.4 4.4 14.8 6.6 14.4 9.9 C14 13.3 14.3 15.4 12 16.5" fill="none" strokeWidth="1.9" strokeLinecap="round" />
        </svg>
      );
    case "broken-link":
      return (
        <svg {...common}>
          <path d="M4.5 4.2 C8 7.6 11.6 11.6 15.6 15.8 M15.4 4.4 C11.6 8 8.3 11.4 4.6 15.6" fill="none" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
  }
}
