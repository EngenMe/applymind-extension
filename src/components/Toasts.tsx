export interface Toast {
  id: string;
  tone: "stamp" | "pending" | "fault";
  message: string;
}

const TONE = {
  stamp: "border-stamp bg-stamp-soft text-ink",
  pending: "border-pending bg-[#fbf3e4] text-ink",
  fault: "border-fault bg-[#fbeceb] text-ink",
} as const;

export default function Toasts({ toasts }: { toasts: Toast[] }) {
  if (toasts.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed right-5 bottom-20 z-[2147483000] flex w-80 flex-col gap-2"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`am-slide-in rounded-sm border-l-2 px-3 py-2 text-[13px] leading-snug shadow-sm ${TONE[toast.tone]}`}
        >
          {toast.message}
        </div>
      ))}
    </div>
  );
}
