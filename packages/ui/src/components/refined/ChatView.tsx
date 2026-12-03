import {
  forwardRef,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useCallback,
  useState,
  useImperativeHandle,
  type ReactNode,
} from "react";
import { MessageBubble } from "./MessageBubble";
import { TypingIndicator } from "../shared/StatusIndicator";
import { TurnRail } from "../shared/TurnRail";
import { ForkConversationButton } from "../shared/ForkConversationButton";
import type { ChatMessage, TodoData } from "../../types";
import type { ProviderType } from "../../utils/modes";
import type { NavAnchor } from "../../types/nav";

export interface ChatViewHandle {
  scrollToMessage(messageId: string): void;
  scrollToBottom(): void;
}

export interface Props {
  provider?: ProviderType;
  messages: ChatMessage[];
  isStreaming: boolean;
  onLinkClick?: (url: string) => void;
  onSendMessage?: (message: string) => void;
  onQuestionAnswer?: (
    requestId: string,
    answers: Record<string, string>,
  ) => void;
  onPlanReviewDecision?: (
    requestId: string,
    decision: { type: string; feedback?: string },
  ) => void;
  onViewPlan?: (content: string, title: string) => void;
  onUpdateTaskExpanded?: (messageId: string, expanded: boolean) => void;
  onViewFile?: (filePath: string) => void;
  /** Called (debounced 300ms) when the user's scroll position changes meaningfully */
  onAnchorChange?: (anchor: NavAnchor) => void;
  /** Custom inner content for the empty state. Defaults to the generic Stratos splash. */
  emptyState?: ReactNode;
  /** Completion status for manager-spawned sessions — shown as a status bar
   * at the bottom of the transcript after streaming finishes. */
  completionStatus?: "completed" | "error" | "interrupted";
  completionError?: string;
  onForkSession?: () => void;
  isForkingSession?: boolean;
}

/** Pixel threshold: user is considered "at the bottom" if within this distance */
const SCROLL_THRESHOLD = 80;

/** How many messages to render initially. Long transcripts (3k+ messages) made
 *  every streaming tick re-render the whole DOM tree, costing ~305 ms against a
 *  50 ms budget. Rendering a recent window keeps that cost constant. */
const INITIAL_WINDOW = 60;

/** How many additional messages to reveal when the user reaches the top. */
const WINDOW_STEP = 100;

/** Start loading just before the scrollbar reaches its absolute minimum. */
const LOAD_EARLIER_THRESHOLD = 24;

export const ChatView = forwardRef<ChatViewHandle, Props>(function ChatView(
  {
    provider = "claude-code",
    messages,
    isStreaming,
    onLinkClick,
    onSendMessage,
    onQuestionAnswer,
    onPlanReviewDecision,
    onViewPlan,
    onUpdateTaskExpanded,
    onViewFile,
    onAnchorChange,
    emptyState,
    completionStatus,
    completionError,
    onForkSession,
    isForkingSession,
  }: Props,
  ref,
) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const [showScrollButton, setShowScrollButton] = useState(false);
  const anchorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Windowing ──────────────────────────────────────────────────────────
  // Only the most recent `windowSize` messages are mounted. Older ones are
  // revealed on demand, or automatically when something scrolls to them.
  const [windowSize, setWindowSize] = useState(INITIAL_WINDOW);
  const pendingScrollIdRef = useRef<string | null>(null);
  const pendingPrependRef = useRef<{
    scrollHeight: number;
    scrollTop: number;
  } | null>(null);

  // Reset the window when the transcript is replaced (thread switch or
  // history reload) so a new thread doesn't inherit an expanded window.
  const firstMessageId = messages.length > 0 ? messages[0].id : null;
  const prevFirstIdRef = useRef(firstMessageId);
  const prevLengthRef = useRef(messages.length);
  if (
    prevFirstIdRef.current !== firstMessageId ||
    messages.length < prevLengthRef.current
  ) {
    prevFirstIdRef.current = firstMessageId;
    prevLengthRef.current = messages.length;
    if (windowSize !== INITIAL_WINDOW) setWindowSize(INITIAL_WINDOW);
  } else {
    prevLengthRef.current = messages.length;
  }

  const hiddenCount = Math.max(0, messages.length - windowSize);
  const visibleMessages =
    hiddenCount > 0 ? messages.slice(hiddenCount) : messages;
  const lastMessageId =
    messages.length > 0 ? messages[messages.length - 1].id : null;

  const loadEarlier = useCallback(() => {
    const el = scrollRef.current;
    if (!el || hiddenCount === 0 || pendingPrependRef.current) return;

    pendingPrependRef.current = {
      scrollHeight: el.scrollHeight,
      scrollTop: el.scrollTop,
    };
    setWindowSize((n) => Math.min(messages.length, n + WINDOW_STEP));
  }, [hiddenCount, messages.length]);

  useLayoutEffect(() => {
    const pending = pendingPrependRef.current;
    const el = scrollRef.current;
    if (!pending || !el) return;

    el.scrollTop = pending.scrollTop + (el.scrollHeight - pending.scrollHeight);
    pendingPrependRef.current = null;
  }, [windowSize]);

  // ── Turn rail ──────────────────────────────────────────────────────────
  // Each of the user's prompts is a "turn". The first entry is relabelled
  // "Session start" to match the glance UI.
  const turns = useMemo(() => {
    const userTurns = messages
      .filter(
        (m) =>
          m.role === "user" &&
          m.content?.trim() &&
          !m.taskNotification &&
          !m.sessionCompleteNotification,
      )
      .map((m) => ({ id: m.id, label: m.content.trim() }));
    if (
      userTurns.length > 0 &&
      messages[0] &&
      userTurns[0].id === messages[0].id
    ) {
      userTurns[0] = { ...userTurns[0], label: "Session start" };
      return userTurns;
    }
    if (messages[0]) {
      return [{ id: messages[0].id, label: "Session start" }, ...userTurns];
    }
    return userTurns;
  }, [messages]);

  const [activeTurnId, setActiveTurnId] = useState<string | null>(null);
  const hasTurnRail = turns.length >= 2;

  // Keep latest callback in a ref to avoid stale closures in debounced handler
  const onAnchorChangeRef = useRef(onAnchorChange);
  useEffect(() => {
    onAnchorChangeRef.current = onAnchorChange;
  }, [onAnchorChange]);

  const checkIfNearBottom = useCallback((el: HTMLDivElement) => {
    return el.scrollHeight - el.scrollTop - el.clientHeight < SCROLL_THRESHOLD;
  }, []);

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    isNearBottomRef.current = true;
    setShowScrollButton(false);
  }, []);

  const scrollToMessage = useCallback(
    (messageId: string) => {
      const el = scrollRef.current;
      if (!el) return;
      const target = el.querySelector(`[data-message-id="${messageId}"]`);
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      // Target is outside the rendered window — expand far enough to include
      // it, then scroll once it has mounted (see the effect below).
      const idx = messages.findIndex((m) => m.id === messageId);
      if (idx === -1) return;
      pendingScrollIdRef.current = messageId;
      setWindowSize(messages.length - idx + 10);
    },
    [messages],
  );

  // Expose imperative API to parent (must be called unconditionally before early return)
  useImperativeHandle(
    ref,
    () => ({
      scrollToMessage,
      scrollToBottom,
    }),
    [scrollToMessage, scrollToBottom],
  );

  // Complete a scroll that had to wait for the window to expand.
  useEffect(() => {
    const id = pendingScrollIdRef.current;
    if (!id) return;
    const el = scrollRef.current;
    if (!el) return;
    const target = el.querySelector(`[data-message-id="${id}"]`);
    if (target) {
      pendingScrollIdRef.current = null;
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [windowSize]);

  /** Find and report the top-visible message after scrolling stops */
  const detectAnchor = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const nearBottom = checkIfNearBottom(el);
    if (nearBottom) {
      onAnchorChangeRef.current?.({ type: "latest" });
      setActiveTurnId(turns.length > 0 ? turns[turns.length - 1].id : null);
      return;
    }

    // Find the message element whose top edge is closest to (but not past) the
    // top of the scroll container — i.e. the last message that scrolled off the top.
    const containerTop = el.getBoundingClientRect().top;
    const msgEls = el.querySelectorAll("[data-message-id]");

    let bestId: string | null = null;
    let bestTop = -Infinity; // closest-to-zero negative top

    for (const msgEl of msgEls) {
      const msgTop = msgEl.getBoundingClientRect().top - containerTop;
      if (msgTop <= 4 && msgTop > bestTop) {
        // at or just above the container top
        bestTop = msgTop;
        bestId = (msgEl as HTMLElement).dataset.messageId ?? null;
      }
    }

    // Fall back to first fully visible message if all are below the fold
    if (!bestId) {
      for (const msgEl of msgEls) {
        const msgTop = msgEl.getBoundingClientRect().top - containerTop;
        if (msgTop >= 0) {
          bestId = (msgEl as HTMLElement).dataset.messageId ?? null;
          break;
        }
      }
    }

    if (bestId) {
      onAnchorChangeRef.current?.({ type: "message", messageId: bestId });
      // Emphasize the latest turn at or above the current anchor.
      const anchorIdx = messages.findIndex((m) => m.id === bestId);
      if (anchorIdx !== -1) {
        let current: string | null = null;
        for (const turn of turns) {
          const turnIdx = messages.findIndex((m) => m.id === turn.id);
          if (turnIdx !== -1 && turnIdx <= anchorIdx) current = turn.id;
          else break;
        }
        setActiveTurnId(current ?? turns[0]?.id ?? null);
      }
    }
  }, [checkIfNearBottom, messages, turns]);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollTop <= LOAD_EARLIER_THRESHOLD) {
      loadEarlier();
    }
    const nearBottom = checkIfNearBottom(el);
    isNearBottomRef.current = nearBottom;
    setShowScrollButton(!nearBottom);

    // Debounce anchor detection so we don't spam on every pixel
    if (anchorTimerRef.current) clearTimeout(anchorTimerRef.current);
    anchorTimerRef.current = setTimeout(detectAnchor, 300);
  }, [checkIfNearBottom, detectAnchor, loadEarlier]);

  // Auto-scroll only when user is near the bottom.
  // Re-runs on isStreaming so the typing indicator (rendered after isStreaming
  // flips, often a tick after the user message) gets pulled into view too.
  useEffect(() => {
    if (scrollRef.current && isNearBottomRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isStreaming]);

  // Cleanup debounce timer on unmount
  useEffect(() => {
    return () => {
      if (anchorTimerRef.current) clearTimeout(anchorTimerRef.current);
    };
  }, []);

  // Default the rail's emphasis to the newest turn until the user scrolls.
  useEffect(() => {
    setActiveTurnId((prev) =>
      prev && turns.some((t) => t.id === prev)
        ? prev
        : (turns[turns.length - 1]?.id ?? null),
    );
  }, [turns]);

  if (messages.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center">
        {emptyState ?? (
          <div className="text-center">
            <h1 className="text-2xl font-semibold text-gray-300 mb-2">
              Stratos
            </h1>
            <p className="text-xs text-gray-600 mt-4">
              Type a message to get started
            </p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="relative flex flex-1 min-h-0 flex-col">
      <TurnRail
        turns={turns}
        activeTurnId={activeTurnId}
        onSelect={scrollToMessage}
      />
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className={`flex-1 overflow-y-auto py-4 ${
          hasTurnRail ? "pl-4 pr-12" : "px-4"
        }`}
      >
        <div className="mx-auto w-full max-w-[900px] space-y-5">
          {visibleMessages.map((msg) => (
            <div key={msg.id} className="group/message">
              <MessageBubble
                provider={provider}
                message={msg}
                onLinkClick={onLinkClick}
                onSendMessage={onSendMessage}
                onQuestionAnswer={onQuestionAnswer}
                onPlanReviewDecision={onPlanReviewDecision}
                onViewPlan={onViewPlan}
                onUpdateTaskExpanded={onUpdateTaskExpanded}
                onViewFile={onViewFile}
                isStreaming={isStreaming && msg.id === lastMessageId}
              />
              {onForkSession &&
                !isStreaming &&
                msg.id === lastMessageId &&
                msg.role === "assistant" &&
                !!msg.content && (
                  <div className="mt-1">
                    <ForkConversationButton
                      onFork={onForkSession}
                      isForking={isForkingSession}
                      fromReply
                    />
                  </div>
                )}
            </div>
          ))}
          {isStreaming && (
            <div className="flex items-center py-2">
              <TypingIndicator />
            </div>
          )}
          {!isStreaming &&
            completionStatus &&
            completionStatus !== "completed" && (
              <div
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs mt-2 ${
                  completionStatus === "interrupted"
                    ? "bg-yellow-950/50 text-yellow-400 border border-yellow-900/50"
                    : "bg-red-950/50 text-red-400 border border-red-900/50"
                }`}
              >
                <span>
                  {completionStatus === "interrupted"
                    ? "Session interrupted."
                    : `Session ended with an error${completionError ? `: ${completionError}` : "."}`}
                </span>
              </div>
            )}
        </div>
        {showScrollButton && (
          <button
            onClick={scrollToBottom}
            className="sticky bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-gray-700 hover:bg-gray-600 text-gray-300 text-xs shadow-lg border border-gray-600 transition-colors"
            title="Scroll to bottom"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M8 3v10m0 0l-4-4m4 4l4-4"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            New messages
          </button>
        )}
      </div>
    </div>
  );
});
