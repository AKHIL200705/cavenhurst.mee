import { ChevronLeft, ChevronRight, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { resolveProductSrcSet } from "@/lib/products";
import { cn } from "@/lib/utils";

export interface ProductImageGalleryProps {
  images: string[];
  productName: string;
  color: string;
  outOfStock?: boolean;
}

const SWIPE_CLICK_SLOP_PX = 6;

export function ProductImageGallery({
  images,
  productName,
  color,
  outOfStock = false,
}: ProductImageGalleryProps) {
  const safeImages = images.length > 0 ? images : [];
  const [activeIndex, setActiveIndex] = useState(0);
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [zoomActive, setZoomActive] = useState(false);
  const [zoomPos, setZoomPos] = useState({ x: 50, y: 50 });
  const [loadedUrls, setLoadedUrls] = useState<Record<string, true>>({});
  const [failedUrls, setFailedUrls] = useState<Record<string, true>>({});
  const [retryVersions, setRetryVersions] = useState<Record<string, number>>({});

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const thumbRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pointerStateRef = useRef<{
    pointerId: number | null;
    pointerType: string;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    mode: "idle" | "pending" | "swipe" | "pan";
    moved: boolean;
  }>({
    pointerId: null,
    pointerType: "mouse",
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    mode: "idle",
    moved: false,
  });

  const clampedIndex =
    safeImages.length > 0 ? Math.max(0, Math.min(activeIndex, safeImages.length - 1)) : 0;

  useEffect(() => {
    const el = thumbRefs.current[clampedIndex];
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
    }
  }, [clampedIndex]);

  useEffect(() => {
    if (!zoomActive) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setZoomActive(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [zoomActive]);

  const selectSlide = (nextIdx: number) => {
    if (safeImages.length === 0) return;
    const target = Math.max(0, Math.min(nextIdx, safeImages.length - 1));
    setActiveIndex(target);
    setZoomActive(false);
    setDragOffsetPx(0);
  };

  const computeRelativePercent = (clientX: number, clientY: number) => {
    const el = viewportRef.current;
    if (!el) return { x: 50, y: 50 };
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 50, y: 50 };
    return {
      x: Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100)),
      y: Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if ((e.target as HTMLElement | null)?.closest("button")) return;

    pointerStateRef.current = {
      pointerId: e.pointerId,
      pointerType: e.pointerType || "mouse",
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      mode: zoomActive ? "pan" : safeImages.length > 1 ? "pending" : "idle",
      moved: false,
    };

    if (zoomActive || safeImages.length > 1) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ignore browsers where capture isn't supported */
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = pointerStateRef.current;

    if (st.mode === "idle") {
      if (zoomActive && e.pointerType === "mouse") {
        setZoomPos(computeRelativePercent(e.clientX, e.clientY));
      }
      return;
    }

    if (st.pointerId !== null && st.pointerId !== e.pointerId) return;

    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    const stepX = e.clientX - st.lastX;
    const stepY = e.clientY - st.lastY;
    st.lastX = e.clientX;
    st.lastY = e.clientY;

    if (Math.hypot(dx, dy) > SWIPE_CLICK_SLOP_PX) {
      st.moved = true;
    }

    if (st.mode === "pan") {
      if (e.pointerType === "mouse") {
        setZoomPos(computeRelativePercent(e.clientX, e.clientY));
      } else {
        const rect = viewportRef.current?.getBoundingClientRect();
        const width = rect?.width || 320;
        const height = rect?.height || 400;
        setZoomPos((prev) => ({
          x: Math.max(0, Math.min(100, prev.x - (stepX / width) * 100)),
          y: Math.max(0, Math.min(100, prev.y - (stepY / height) * 100)),
        }));
      }
      return;
    }

    if (st.mode === "pending") {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 8 && e.pointerType !== "mouse") {
        st.mode = "idle";
        st.pointerId = null;
        st.moved = true;
        setIsDragging(false);
        setDragOffsetPx(0);
        return;
      }
      if (Math.abs(dx) >= SWIPE_CLICK_SLOP_PX) {
        st.mode = "swipe";
        setIsDragging(true);
      } else {
        return;
      }
    }

    if (st.mode === "swipe") {
      const atStart = clampedIndex === 0 && dx > 0;
      const atEnd = clampedIndex === safeImages.length - 1 && dx < 0;
      setDragOffsetPx(atStart || atEnd ? dx * 0.3 : dx);
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const st = pointerStateRef.current;
    if (st.pointerId === null || st.pointerId !== e.pointerId) return;
    if ((e.target as HTMLElement | null)?.closest("button")) {
      st.pointerId = null;
      st.mode = "idle";
      return;
    }

    try {
      if (st.pointerId !== null && e.currentTarget.hasPointerCapture?.(st.pointerId)) {
        e.currentTarget.releasePointerCapture(st.pointerId);
      }
    } catch {
      /* ignore */
    }

    const dx = e.clientX - st.startX;
    const width = viewportRef.current?.getBoundingClientRect().width || 320;
    const threshold = Math.min(56, Math.max(32, width * 0.14));

    if (!cancelled && st.mode === "swipe") {
      if (dx <= -threshold && clampedIndex < safeImages.length - 1) {
        setActiveIndex(clampedIndex + 1);
      } else if (dx >= threshold && clampedIndex > 0) {
        setActiveIndex(clampedIndex - 1);
      }
    } else if (
      !cancelled &&
      !st.moved &&
      (st.mode === "idle" || st.mode === "pending" || st.mode === "pan")
    ) {
      if (zoomActive) {
        setZoomActive(false);
      } else {
        setZoomPos(computeRelativePercent(e.clientX, e.clientY));
        setZoomActive(true);
      }
    }

    pointerStateRef.current = {
      pointerId: null,
      pointerType: "mouse",
      startX: 0,
      startY: 0,
      lastX: 0,
      lastY: 0,
      mode: "idle",
      moved: false,
    };
    setIsDragging(false);
    setDragOffsetPx(0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight" && clampedIndex < safeImages.length - 1) {
      e.preventDefault();
      selectSlide(clampedIndex + 1);
    } else if (e.key === "ArrowLeft" && clampedIndex > 0) {
      e.preventDefault();
      selectSlide(clampedIndex - 1);
    } else if (e.key === "Escape" && zoomActive) {
      e.preventDefault();
      setZoomActive(false);
    }
  };

  return (
    <div className="min-w-0" data-testid="product-image-gallery">
      {/* Main Product Image Stage */}
      <div
        ref={viewportRef}
        tabIndex={0}
        role="region"
        aria-roledescription="carousel"
        aria-label={`${productName} gallery`}
        onKeyDown={handleKeyDown}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishPointer(e, false)}
        onPointerCancel={(e) => finishPointer(e, true)}
        onPointerLeave={(e) => {
          if (pointerStateRef.current.mode === "swipe") {
            finishPointer(e, false);
          }
        }}
        data-testid="gallery-main-viewport"
        className={cn(
          "relative aspect-[4/5] w-full overflow-hidden rounded-xl border border-border/60 bg-paper select-none outline-none focus-visible:ring-2 focus-visible:ring-foreground/50",
          zoomActive ? "touch-none cursor-zoom-out" : "touch-pan-y pinch-zoom",
          !zoomActive &&
            (isDragging
              ? "cursor-grabbing"
              : safeImages.length > 1
                ? "cursor-grab"
                : "cursor-zoom-in"),
        )}
      >
        {outOfStock && (
          <div className="pointer-events-none absolute top-3 right-3 z-20 rounded border border-red-500/80 bg-red-600/95 px-2.5 py-1 font-ui text-[10px] font-bold uppercase tracking-wider text-white">
            Out of Stock
          </div>
        )}

        {/* 2x Zoom Toggle Control */}
        <button
          type="button"
          data-testid="gallery-zoom-toggle"
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            if (!zoomActive) {
              setZoomPos({ x: 50, y: 50 });
            }
            setZoomActive((v) => !v);
          }}
          aria-pressed={zoomActive}
          aria-label={zoomActive ? "Reset 2x zoom" : "Zoom image 2x"}
          className="store-motion absolute right-3 bottom-3 z-20 inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-background/85 px-3 py-1.5 font-ui text-[11px] font-medium text-foreground backdrop-blur-sm hover:border-foreground/70"
        >
          {zoomActive ? (
            <ZoomOut className="h-3.5 w-3.5 text-silver" aria-hidden="true" />
          ) : (
            <ZoomIn className="h-3.5 w-3.5 text-silver" aria-hidden="true" />
          )}
          <span>{zoomActive ? "Reset Zoom" : "2× Zoom"}</span>
        </button>

        {/* Previous / Next Image View Controls */}
        {safeImages.length > 1 && !zoomActive && (
          <>
            <button
              type="button"
              data-testid="gallery-prev-button"
              aria-label="Previous product image"
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                selectSlide(clampedIndex === 0 ? safeImages.length - 1 : clampedIndex - 1);
              }}
              className="store-motion absolute left-3 top-1/2 z-20 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-full border border-border/70 bg-background/85 text-foreground backdrop-blur-sm hover:border-foreground/70 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="gallery-next-button"
              aria-label="Next product image"
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                selectSlide(clampedIndex === safeImages.length - 1 ? 0 : clampedIndex + 1);
              }}
              className="store-motion absolute right-3 top-1/2 z-20 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-full border border-border/70 bg-background/85 text-foreground backdrop-blur-sm hover:border-foreground/70 cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </>
        )}

        {/* Horizontally Swipeable Slide Track */}
        <div
          data-testid="gallery-slide-track"
          className={cn("flex h-full w-full", !isDragging && "product-gallery-track")}
          style={{
            transform: `translate3d(calc(-${clampedIndex * 100}% + ${dragOffsetPx}px), 0, 0)`,
          }}
        >
          {safeImages.map((src, idx) => {
            const retryNonce = retryVersions[src] || 0;
            const cacheKey = `${src}#${retryNonce}`;
            const isActive = idx === clampedIndex;
            const isLoaded = Boolean(loadedUrls[cacheKey]);
            const isFailed = Boolean(failedUrls[cacheKey]);
            const resolvedSrc =
              retryNonce > 0 ? `${src}${src.includes("?") ? "&" : "?"}retry=${retryNonce}` : src;

            return (
              <div
                key={`${src}-${idx}`}
                data-testid={`gallery-slide-${idx}`}
                aria-hidden={!isActive}
                className="relative flex h-full w-full shrink-0 items-center justify-center overflow-hidden bg-paper"
              >
                {!isLoaded && !isFailed && (
                  <div
                    aria-hidden="true"
                    className="luxury-skeleton pointer-events-none absolute inset-0 z-0"
                  />
                )}

                {isFailed ? (
                  <div className="relative z-10 flex flex-col items-center justify-center gap-3 px-6 text-center text-paper-foreground">
                    <p className="font-ui text-xs font-medium text-paper-foreground/75">
                      Unable to display this image right now.
                    </p>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setFailedUrls((prev) => {
                          const next = { ...prev };
                          delete next[cacheKey];
                          return next;
                        });
                        setRetryVersions((prev) => ({
                          ...prev,
                          [src]: (prev[src] || 0) + 1,
                        }));
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md border border-paper-foreground/30 px-3 py-1.5 font-ui text-xs font-semibold text-paper-foreground hover:border-paper-foreground"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Retry image
                    </button>
                  </div>
                ) : (
                  <img
                    src={resolvedSrc}
                    srcSet={retryNonce === 0 ? resolveProductSrcSet(src) : undefined}
                    sizes="(min-width: 1024px) 50vw, 100vw"
                    alt={`CAVENHUSRT ${productName} in ${color} — view ${idx + 1}`}
                    width={800}
                    height={1008}
                    loading={idx === 0 || isActive ? "eager" : "lazy"}
                    fetchPriority={idx === 0 ? "high" : "auto"}
                    decoding="async"
                    draggable={false}
                    onLoad={() =>
                      setLoadedUrls((prev) =>
                        prev[cacheKey] ? prev : { ...prev, [cacheKey]: true },
                      )
                    }
                    onError={() =>
                      setFailedUrls((prev) => ({
                        ...prev,
                        [cacheKey]: true,
                      }))
                    }
                    className={cn(
                      "relative z-10 h-full w-full object-contain",
                      isActive && "product-gallery-zoom",
                    )}
                    style={
                      isActive && zoomActive
                        ? {
                            transform: "scale(2)",
                            transformOrigin: `${zoomPos.x}% ${zoomPos.y}%`,
                          }
                        : isActive
                          ? {
                              transform: "scale(1)",
                              transformOrigin: `${zoomPos.x}% ${zoomPos.y}%`,
                            }
                          : undefined
                    }
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Scrollable Rectangular Thumbnails Below Main Image (No Dots / Slide Numbers) */}
      {safeImages.length > 0 && (
        <div
          role="tablist"
          aria-label="Product image thumbnails"
          data-testid="gallery-thumbnail-strip"
          className="mt-3 flex items-center gap-2.5 overflow-x-auto pb-1"
        >
          {safeImages.map((src, idx) => {
            const isSelected = idx === clampedIndex;
            return (
              <button
                key={`thumb-${src}-${idx}`}
                ref={(el) => {
                  thumbRefs.current[idx] = el;
                }}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-label={`View image ${idx + 1}`}
                data-testid={`gallery-thumb-${idx}`}
                onClick={() => selectSlide(idx)}
                className={cn(
                  "product-gallery-thumb relative aspect-[4/5] w-16 sm:w-[72px] shrink-0 overflow-hidden rounded-lg border bg-paper",
                  isSelected
                    ? "border-foreground ring-1 ring-foreground/25 opacity-100"
                    : "border-border/50 opacity-65 hover:border-silver/70 hover:opacity-100",
                )}
              >
                <img
                  src={src}
                  srcSet={resolveProductSrcSet(src)}
                  sizes="(min-width: 640px) 72px, 64px"
                  alt={`${productName} in ${color} thumbnail ${idx + 1}`}
                  width={160}
                  height={200}
                  loading="lazy"
                  decoding="async"
                  draggable={false}
                  className="h-full w-full object-contain"
                />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
