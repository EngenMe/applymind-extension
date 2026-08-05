import { useEffect, useState } from "react";
import type { SyncState } from "@/lib/queue/queue";

export interface DotAction {
    label: string;
    onSelect: () => void;
}

interface DotProps {
    active: boolean;
    sync: SyncState;
    onToggle: () => void;
    onOpen: () => void;
    /** Overrides the hover text, for pages where "tracking" means something else. */
    labels?: { active: string; idle: string };
    /**
     * Right-click actions. With none, right-click opens the sidebar — the
     * LinkedIn behaviour. With some, right-click opens this menu instead, which
     * is where "Mark as complete" lives on an external site.
     */
    actions?: DotAction[];
    /**
     * True while the sidebar panel is open. The panel is a full-height iframe
     * anchored to the same bottom-right corner as the dot, with a higher
     * z-index — without this, opening the panel visually buries the dot behind
     * it, leaving no way to close or reopen anything except through the sidebar
     * itself. Shifting the dot left of the panel's width keeps it reachable.
     */
    panelOpen?: boolean;
}

/** The sidebar's width plus a small gap, so the dot clears it exactly. */
const PANEL_CLEARANCE = 404;

/**
 * The permanent presence on the page. Grey and still when standing by, a green
 * stamp with a slow pulse when tracking.
 */
export default function Dot({ active, sync, onToggle, onOpen, labels, actions, panelOpen }: DotProps) {
    const [hovered, setHovered] = useState(false);
    const [menuOpen, setMenuOpen] = useState(false);

    const hasMenu = (actions?.length ?? 0) > 0;

    useEffect(() => {
        if (!menuOpen) return;
        const close = () => setMenuOpen(false);
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") setMenuOpen(false);
        };
        // Anywhere else on the page dismisses it, the way a context menu should.
        document.addEventListener("click", close);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("click", close);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [menuOpen]);

    const tooltip = active
        ? (labels?.active ?? "ApplyMind is tracking. Click to pause.")
        : (labels?.idle ?? "ApplyMind is standing by. Click to start tracking.");

    return (
        <div
            className="fixed bottom-5 z-[2147483000] flex items-end gap-2"
            style={{ right: panelOpen ? PANEL_CLEARANCE : 20 }}
        >
            {menuOpen && hasMenu && (
                <div
                    role="menu"
                    className="mb-0.5 min-w-[170px] overflow-hidden rounded-sm border border-rule bg-paper-raised shadow-sm"
                    onClick={(event) => event.stopPropagation()}
                >
                    {actions?.map((action) => (
                        <button
                            key={action.label}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                                setMenuOpen(false);
                                action.onSelect();
                            }}
                            className="block w-full cursor-pointer px-3 py-2 text-left font-ledger text-[12px] text-ink hover:bg-paper focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none"
                        >
                            {action.label}
                        </button>
                    ))}
                </div>
            )}

            {hovered && !menuOpen && (
                <span className="rounded-sm border border-rule bg-paper-raised px-2 py-1 font-ledger text-[11px] whitespace-nowrap text-ink shadow-sm">
          {tooltip}
        </span>
            )}

            <button
                type="button"
                aria-label={tooltip}
                aria-pressed={active}
                aria-haspopup={hasMenu ? "menu" : undefined}
                aria-expanded={hasMenu ? menuOpen : undefined}
                onClick={onToggle}
                onContextMenu={(event) => {
                    event.preventDefault();
                    if (hasMenu) {
                        setMenuOpen((open) => !open);
                        return;
                    }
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