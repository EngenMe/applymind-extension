import { useState } from "react";
import type { SyncState } from "../../lib/queue/queue";

interface DotProps {
  active: boolean;
  sync: SyncState;
  onToggle: () => void;
  onOpen: () => void;
}

/**
 * The permanent presence on the page. Grey and still when standing by, a green
 * stamp with a slow pulse when tracking. Right-click opens the sidebar without
 * changing the tracking state.
 */
export default function Dot({ active, sync, onToggle, onOpen }: DotProps) {
  const [hovered, setHovered] = useState(false);

  const tooltip = active
    ? "ApplyMind is tracking. Click to pause."
    : "ApplyMind is standing by. Click to start tracking.";

  return (
    <div className="fixed right-5 bottom-5 z-[2147483000] flex items-center gap-2">
      {hovered && (
        <span className="rounded-sm border border-rule bg-paper-raised px-2 py-1 font-ledger text-[11px] whitespace-nowrap text-ink shadow-sm">
          {tooltip}
        </span>
      )}
      <button
        type="button"
        aria-label={tooltip}
        aria-pressed={active}
        onClick={onToggle}
        onContextMenu={(event) => {
          event.preventDefault();
          onOpen();
        }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        className={[
          "relative grid h-9 w-9 cursor-pointer place-items-center rounded-full border transition-colors",
          "focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:outline-none",
          active
            ? "am-pulse border-stamp bg-stamp"
            : "border-rule bg-[#9aa39c] hover:border-ink-soft",
        ].join(" ")}
      >
        {sync !== "synced" && (
          <span
            aria-hidden
            className={[
              "absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border border-paper-raised",
              sync === "failed" ? "bg-fault" : "bg-pending",
            ].join(" ")}
          />
        )}
      </button>
    </div>
  );
}
