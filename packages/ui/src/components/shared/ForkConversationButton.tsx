interface Props {
  onFork: () => void;
  disabledReason?: string;
  isForking?: boolean;
  fromReply?: boolean;
}

export function ForkConversationButton({
  onFork,
  disabledReason,
  isForking,
  fromReply,
}: Props): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onFork}
      disabled={!!disabledReason || isForking}
      aria-label={
        fromReply ? "Fork conversation from latest reply" : "Fork conversation"
      }
      aria-busy={isForking || undefined}
      title={
        disabledReason ??
        "Continue in a new conversation with the current context. The original stays unchanged; files are shared."
      }
      className={`no-drag inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors ${
        fromReply && !isForking
          ? "opacity-0 group-hover/message:opacity-100 focus-visible:opacity-100"
          : ""
      }`}
    >
      <svg
        aria-hidden="true"
        className="h-3.5 w-3.5"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
      >
        <circle cx="5" cy="4" r="2" />
        <circle cx="15" cy="4" r="2" />
        <circle cx="5" cy="16" r="2" />
        <path strokeLinecap="round" d="M5 6v8m10-8v1a4 4 0 0 1-4 4H5" />
      </svg>
      {isForking ? "Forking..." : fromReply ? "Fork conversation" : "Fork"}
    </button>
  );
}
