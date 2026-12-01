"use client";

import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Check,
  CheckCheck,
  LayoutGrid,
  MoreHorizontal,
  Pin,
  Reply,
  SmilePlus,
} from "lucide-react";
import { ChatMessage, FriendNetworkItem } from "@/types/messenger";
import {
  formatMessageClock,
  getMessagePreviewText,
  isSwipeReplyTriggered,
  MESSAGE_REACTIONS,
  summarizeReactions,
} from "@/lib/messenger-utils";
import { cn } from "@/lib/utils";

interface MessageAlbumItemProps {
  messages: ChatMessage[];
  currentUserId: string;
  friend: FriendNetworkItem;
  isMine: boolean;
  isLastMine: boolean;
  replyTarget?: ChatMessage | null;
  highlightedMessageId?: string | null;
  onOpenMenu: (msg: ChatMessage) => void;
  onReply: (msg: ChatMessage) => void;
  onQuickReact: (messageId: string, emoji: string) => void;
  onOpenAlbumLightbox: (urls: string[], startIndex: number) => void;
  onJumpToMessage: (messageId: string) => void;
}

const MAX_VISIBLE_TILES = 6;
const SWIPE_THRESHOLD = 50;
const MAX_SWIPE_PX = 70;
const LONG_PRESS_MS = 420;

export function MessageAlbumItem({
  messages,
  currentUserId,
  friend,
  isMine,
  isLastMine,
  replyTarget,
  highlightedMessageId,
  onOpenMenu,
  onReply,
  onQuickReact,
  onOpenAlbumLightbox,
  onJumpToMessage,
}: MessageAlbumItemProps) {
  const [swipeOffset, setSwipeOffset] = useState(0);
  const [isSwiping, setIsSwiping] = useState(false);
  const [showDesktopQuickReact, setShowDesktopQuickReact] = useState(false);
  const [showHeartBurst, setShowHeartBurst] = useState(false);

  const itemRef = useRef<HTMLDivElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const swipeLockedRef = useRef<"horizontal" | "vertical" | null>(null);
  const swipeOffsetRef = useRef(0);
  const isSwipingRef = useRef(false);
  const swipeVibratedRef = useRef(false);
  const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const longPressTriggeredRef = useRef(false);
  const heartBurstTimerRef = useRef<NodeJS.Timeout | null>(null);

  const leadMsg = messages[0];
  const lastMsg = messages[messages.length - 1];
  const allUrls = messages.map((m) => m.image_url).filter((u): u is string => Boolean(u));
  const visibleMessages = messages.slice(0, MAX_VISIBLE_TILES);
  const extraCount = Math.max(0, messages.length - MAX_VISIBLE_TILES);
  const isHighlighted = messages.some((m) => m.id === highlightedMessageId);
  const isAnyPinned = messages.some((m) => m.is_pinned);
  const isOptimistic = messages.some((m) => m.optimistic);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
      if (heartBurstTimerRef.current) clearTimeout(heartBurstTimerRef.current);
    };
  }, []);

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  // Gắn native touchmove { passive: false } để khóa cứng trục ngang khi vuốt trả lời Album (giống Messenger)
  useEffect(() => {
    const el = itemRef.current;
    if (!el) return;

    const handleNativeTouchMove = (e: TouchEvent) => {
      if (!touchStartRef.current || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - touchStartRef.current.x;
      const dy = t.clientY - touchStartRef.current.y;

      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
        cancelLongPress();
      }

      if (isOptimistic) return;

      if (!swipeLockedRef.current && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) {
        const isHorizontalIntent = Math.abs(dx) > Math.abs(dy) * 1.1;
        const isValidDirection = isMine ? dx < 0 : dx > 0;
        swipeLockedRef.current = isHorizontalIntent && isValidDirection ? "horizontal" : "vertical";
      }

      if (swipeLockedRef.current !== "horizontal") return;

      if (e.cancelable) {
        e.preventDefault();
      }

      const validDirection = isMine ? dx < 0 : dx > 0;
      if (!validDirection) {
        swipeOffsetRef.current = 0;
        isSwipingRef.current = false;
        setSwipeOffset(0);
        setIsSwiping(false);
        return;
      }

      const rawDist = Math.abs(dx) * 0.85;
      const dampedDist =
        rawDist <= SWIPE_THRESHOLD
          ? rawDist
          : SWIPE_THRESHOLD + (rawDist - SWIPE_THRESHOLD) * 0.35;
      const clamped = isMine
        ? -Math.min(MAX_SWIPE_PX, dampedDist)
        : Math.min(MAX_SWIPE_PX, dampedDist);

      swipeOffsetRef.current = clamped;
      isSwipingRef.current = true;
      setIsSwiping(true);
      setSwipeOffset(clamped);

      if (isSwipeReplyTriggered(isMine, clamped, SWIPE_THRESHOLD) && !swipeVibratedRef.current) {
        swipeVibratedRef.current = true;
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
          navigator.vibrate(12);
        }
      }
    };

    el.addEventListener("touchmove", handleNativeTouchMove, { passive: false });
    return () => {
      el.removeEventListener("touchmove", handleNativeTouchMove);
    };
  }, [isMine, isOptimistic]);

  // Gom toàn bộ cảm xúc trên album (lưu trên tin dẫn đầu của album)
  const reactionSummary = summarizeReactions(leadMsg.reactions);
  const myReaction = leadMsg.reactions?.[currentUserId] || null;
  const swipeProgress = Math.min(1, Math.abs(swipeOffset) / SWIPE_THRESHOLD);

  const gridColsClass =
    messages.length === 2 || messages.length === 4 ? "grid-cols-2" : "grid-cols-3";

  const triggerHeart = () => {
    if (isOptimistic) return;
    setShowHeartBurst(true);
    if (heartBurstTimerRef.current) clearTimeout(heartBurstTimerRef.current);
    heartBurstTimerRef.current = setTimeout(() => setShowHeartBurst(false), 620);
    onQuickReact(leadMsg.id, "❤️");
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (isOptimistic || e.touches.length !== 1) return;
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY };
    swipeLockedRef.current = null;
    swipeOffsetRef.current = 0;
    isSwipingRef.current = false;
    swipeVibratedRef.current = false;
    longPressTriggeredRef.current = false;
    cancelLongPress();
    longPressTimerRef.current = setTimeout(() => {
      longPressTriggeredRef.current = true;
      try {
        window.getSelection?.()?.removeAllRanges();
      } catch {}
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(18);
      }
      onOpenMenu(leadMsg);
    }, LONG_PRESS_MS);
  };

  const handleTouchEnd = () => {
    cancelLongPress();
    const finalOffset = swipeOffsetRef.current;
    const wasSwiping = isSwipingRef.current;
    if (wasSwiping && !isOptimistic && isSwipeReplyTriggered(isMine, finalOffset, SWIPE_THRESHOLD)) {
      onReply(leadMsg);
    }
    swipeOffsetRef.current = 0;
    isSwipingRef.current = false;
    setSwipeOffset(0);
    setIsSwiping(false);
    touchStartRef.current = null;
    swipeLockedRef.current = null;
  };

  const replyAuthorName = replyTarget
    ? replyTarget.sender_id === currentUserId
      ? "chính bạn"
      : friend.display_name
    : "";

  return (
    <div
      ref={itemRef}
      data-message-id={leadMsg.id}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      onContextMenu={(e) => {
        if (isOptimistic) return;
        e.preventDefault();
        onOpenMenu(leadMsg);
      }}
      onMouseLeave={() => setShowDesktopQuickReact(false)}
      className={cn(
        "relative flex items-end gap-2 group select-none [-webkit-touch-callout:none] touch-pan-y transition-colors duration-500 rounded-2xl px-1 py-0.5",
        isMine ? "justify-end" : "justify-start",
        isHighlighted && "bg-primary/15 ring-2 ring-primary/40"
      )}
    >
      {/* Chỉ báo mũi tên Vuốt để Trả lời bên trái (album của đối phương vuốt sang phải) */}
      {!isMine && Math.abs(swipeOffset) > 6 && (
        <div
          style={{
            opacity: swipeProgress,
            transform: `scale(${0.7 + swipeProgress * 0.3})`,
          }}
          className="absolute left-1 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-primary/15 text-primary flex items-center justify-center pointer-events-none"
        >
          <Reply className="w-4 h-4" />
        </div>
      )}

      {/* Chỉ báo mũi tên Vuốt để Trả lời bên phải (album của mình vuốt sang trái) */}
      {isMine && Math.abs(swipeOffset) > 6 && (
        <div
          style={{
            opacity: swipeProgress,
            transform: `scale(${0.7 + swipeProgress * 0.3})`,
          }}
          className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-primary/15 text-primary flex items-center justify-center pointer-events-none"
        >
          <Reply className="w-4 h-4" />
        </div>
      )}

      {/* Nội dung Album trượt thẳng trục ngang X theo tay khi vuốt */}
      <div
        style={{
          transform: swipeOffset ? `translate3d(${swipeOffset}px, 0, 0)` : undefined,
          transition: isSwiping ? "none" : "transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)",
          willChange: isSwiping ? "transform" : undefined,
        }}
        className={cn(
          "flex items-end gap-2 max-w-full w-full",
          isMine ? "justify-end" : "justify-start"
        )}
      >
      {/* Avatar đối phương bên trái */}
      {!isMine && (
        <div className="w-7 h-7 rounded-xl overflow-hidden bg-secondary shrink-0 mb-0.5 border border-border/60">
          {friend.avatar_url ? (
            <img
              src={friend.avatar_url}
              alt={friend.display_name}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full gradient-brand text-white font-bold text-[10px] flex items-center justify-center">
              {(friend.display_name || "U").charAt(0).toUpperCase()}
            </div>
          )}
        </div>
      )}

      {/* Nút thao tác nhanh khi hover trên PC (bên trái album của mình) */}
      {isMine && !isOptimistic && (
        <div className="hidden sm:flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0 mb-5 relative">
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowDesktopQuickReact((prev) => !prev)}
              className="p-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
              title="Thả cảm xúc"
              aria-label="Thả cảm xúc"
            >
              <SmilePlus className="w-3.5 h-3.5" />
            </button>
            {showDesktopQuickReact && (
              <div className="absolute bottom-full right-0 mb-1.5 flex items-center gap-0.5 px-2 py-1 rounded-full bg-card border border-border shadow-xl z-30">
                {MESSAGE_REACTIONS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => {
                      setShowDesktopQuickReact(false);
                      onQuickReact(leadMsg.id, em);
                    }}
                    className={cn(
                      "w-7 h-7 rounded-full flex items-center justify-center text-base hover:scale-125 transition-transform cursor-pointer",
                      myReaction === em && "bg-primary/15 ring-1 ring-primary/40"
                    )}
                  >
                    {em}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => onReply(leadMsg)}
            className="p-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
            title="Trả lời album"
          >
            <Reply className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onOpenMenu(leadMsg)}
            className="p-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
            title="Tùy chọn"
          >
            <MoreHorizontal className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Khối Album chính */}
      <div
        className={cn(
          "max-w-[82%] sm:max-w-[340px] flex flex-col",
          isMine ? "items-end" : "items-start"
        )}
      >
        {/* Nhãn đã ghim */}
        {isAnyPinned && (
          <div className="flex items-center gap-1 text-[10px] font-bold text-amber-500 mb-1 px-1">
            <Pin className="w-3 h-3 fill-amber-500/30" />
            <span>Đã ghim</span>
          </div>
        )}

        {/* Trích dẫn trả lời nếu có */}
        {leadMsg.reply_to_id && (
          <button
            type="button"
            onClick={() => {
              if (leadMsg.reply_to_id) onJumpToMessage(leadMsg.reply_to_id);
            }}
            className="mb-1 px-3 py-1.5 rounded-xl border bg-secondary/70 border-border/70 hover:bg-secondary text-muted-foreground text-left max-w-full transition-colors cursor-pointer"
          >
            <p className="text-[10px] font-bold text-primary flex items-center gap-1 truncate">
              <Reply className="w-2.5 h-2.5 shrink-0" />
              <span>Trả lời {replyAuthorName || "tin nhắn"}</span>
            </p>
            <p className="text-[11px] truncate opacity-85 mt-0.5">
              {getMessagePreviewText(replyTarget)}
            </p>
          </button>
        )}

        {/* Nhãn số ảnh giống Messenger ("Bạn đã gửi 6 ảnh") */}
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground mb-1 px-1">
          <LayoutGrid className="w-3 h-3 text-primary/80" />
          <span>
            {isMine
              ? `Bạn đã gửi ${messages.length} ảnh`
              : `${friend.display_name} đã gửi ${messages.length} ảnh`}
          </span>
        </div>

        {/* Lưới Album bo góc tinh gọn */}
        <div
          onDoubleClick={(e) => {
            e.stopPropagation();
            triggerHeart();
          }}
          className={cn(
            "relative w-full rounded-2xl overflow-hidden shadow-sm border transition-opacity",
            isOptimistic && "opacity-75",
            isMine
              ? "border-purple-500/35 bg-card/80"
              : "border-border/80 bg-card/80"
          )}
        >
          {/* Hiệu ứng tim bay khi double-click */}
          <AnimatePresence>
            {showHeartBurst && (
              <motion.span
                key="album-heart-burst"
                initial={{ opacity: 0, scale: 0.4, y: 6 }}
                animate={{ opacity: 1, scale: 1.45, y: -6 }}
                exit={{ opacity: 0, scale: 1.8, y: -22 }}
                transition={{ duration: 0.45, ease: "easeOut" }}
                className="pointer-events-none absolute inset-0 flex items-center justify-center text-4xl drop-shadow-lg z-20"
              >
                ❤️
              </motion.span>
            )}
          </AnimatePresence>

          <div className={cn("grid gap-1 p-1", gridColsClass)}>
            {visibleMessages.map((imgMsg, idx) => {
              const isLastTileWithOverflow = idx === MAX_VISIBLE_TILES - 1 && extraCount > 0;
              return (
                <button
                  key={imgMsg.id}
                  type="button"
                  onContextMenu={(e) => e.preventDefault()}
                  onClick={() => {
                    if (longPressTriggeredRef.current) return;
                    onOpenAlbumLightbox(allUrls, idx);
                  }}
                  className="relative aspect-square rounded-xl overflow-hidden bg-secondary cursor-pointer group/tile focus:outline-none select-none [-webkit-touch-callout:none]"
                >
                  <img
                    src={imgMsg.image_url || ""}
                    alt={`Ảnh ${idx + 1}/${messages.length}`}
                    loading="lazy"
                    draggable={false}
                    className="w-full h-full object-cover group-hover/tile:scale-105 transition-transform duration-200 pointer-events-none select-none [-webkit-touch-callout:none] [-webkit-user-drag:none]"
                  />
                  {isLastTileWithOverflow && (
                    <div className="absolute inset-0 bg-black/60 backdrop-blur-[1px] flex items-center justify-center">
                      <span className="text-white font-extrabold text-lg sm:text-xl tracking-tight drop-shadow">
                        +{extraCount}
                      </span>
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Caption văn bản kèm theo nếu ảnh đầu tiên có lời nhắn */}
          {leadMsg.content && (
            <div
              className={cn(
                "px-3.5 py-2 text-[13.5px] sm:text-sm whitespace-pre-wrap break-words leading-relaxed",
                isMine ? "gradient-brand text-white" : "bg-card text-foreground"
              )}
            >
              {leadMsg.content}
            </div>
          )}

          {/* Huy hiệu cảm xúc dính ở góc dưới album */}
          {reactionSummary.total > 0 && (
            <button
              type="button"
              onClick={() => onOpenMenu(leadMsg)}
              className={cn(
                "absolute -bottom-3 flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-card border shadow-md text-[11px] cursor-pointer hover:scale-105 active:scale-95 transition-transform z-10",
                myReaction ? "border-primary/60" : "border-border/80",
                isMine ? "right-2" : "left-2"
              )}
              title="Bấm để đổi hoặc gỡ cảm xúc"
            >
              {reactionSummary.items.slice(0, 3).map((item) => (
                <span key={item.emoji} className="leading-none">
                  {item.emoji}
                </span>
              ))}
              {reactionSummary.total > 1 && (
                <span className="text-[10px] font-bold text-muted-foreground ml-0.5 leading-none">
                  {reactionSummary.total}
                </span>
              )}
            </button>
          )}
        </div>

        {/* Thời gian & Trạng thái Đã gửi / Đã xem gọn 1 dòng */}
        <div
          className={cn(
            "flex items-center gap-1 px-1 text-[10px] text-muted-foreground",
            reactionSummary.total > 0 ? "mt-3.5" : "mt-1"
          )}
        >
          <span>{formatMessageClock(lastMsg.created_at)}</span>
          {isMine && isLastMine && (
            <span className="inline-flex items-center gap-0.5 ml-1">
              {isOptimistic ? (
                <span>• Đang gửi</span>
              ) : lastMsg.is_read ? (
                <span className="text-primary font-semibold inline-flex items-center gap-0.5">
                  <CheckCheck className="w-3 h-3" /> Đã xem
                </span>
              ) : (
                <span className="inline-flex items-center gap-0.5">
                  <Check className="w-3 h-3" /> Đã gửi
                </span>
              )}
            </span>
          )}
        </div>
      </div>

      {/* Nút thao tác nhanh khi hover trên PC (bên phải album của đối phương) */}
      {!isMine && !isOptimistic && (
        <div className="hidden sm:flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0 mb-5 relative">
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowDesktopQuickReact((prev) => !prev)}
              className="p-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
              title="Thả cảm xúc"
            >
              <SmilePlus className="w-3.5 h-3.5" />
            </button>
            {showDesktopQuickReact && (
              <div className="absolute bottom-full left-0 mb-1.5 flex items-center gap-0.5 px-2 py-1 rounded-full bg-card border border-border shadow-xl z-30">
                {MESSAGE_REACTIONS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => {
                      setShowDesktopQuickReact(false);
                      onQuickReact(leadMsg.id, em);
                    }}
                    className={cn(
                      "w-7 h-7 rounded-full flex items-center justify-center text-base hover:scale-125 transition-transform cursor-pointer",
                      myReaction === em && "bg-primary/15 ring-1 ring-primary/40"
                    )}
                  >
                    {em}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => onReply(leadMsg)}
            className="p-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
            title="Trả lời album"
          >
            <Reply className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onOpenMenu(leadMsg)}
            className="p-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
            title="Tùy chọn"
          >
            <MoreHorizontal className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      </div>
    </div>
  );
}
