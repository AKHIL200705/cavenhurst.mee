import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductImageGallery } from "@/components/site/ProductImageGallery";
import { PRODUCTS, getProductGalleryImages, type Product } from "@/lib/products";

afterEach(() => {
  cleanup();
});

const SAMPLE_MULTI_IMAGES = [
  "/assets/sample-front.jpg",
  "/assets/sample-back.jpg",
  "/assets/sample-detail.jpg",
];

function createGalleryProduct(
  overrides: Partial<Pick<Product, "images" | "colorImages" | "colors">> = {},
): Product {
  const base = PRODUCTS[0];
  if (!base) {
    throw new Error("Expected at least one product in PRODUCTS");
  }
  return {
    ...base,
    slug: "test-tee",
    name: "Cavenhusrt Test Tee",
    images: overrides.images ?? ["/assets/tee-navy.jpg", "/assets/tee-back.jpg"],
    colors: overrides.colors ?? [
      { name: "Midnight Navy", hex: "#0a101d" },
      { name: "Silver Grey", hex: "#d1d5db" },
    ],
    colorImages: overrides.colorImages ?? {
      "Midnight Navy": "/assets/tee-navy.jpg",
      "Silver Grey": "/assets/tee-silver.jpg",
    },
  };
}

function mockElementRect(el: HTMLElement, width = 500, height = 625) {
  vi.spyOn(el, "getBoundingClientRect").mockReturnValue({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    bottom: height,
    right: width,
    width,
    height,
    toJSON: () => ({}),
  });
}

describe("getProductGalleryImages", () => {
  it("places selected variant color photo first and deduplicates repeated URLs", () => {
    const product = createGalleryProduct();

    const navyGallery = getProductGalleryImages(product, "Midnight Navy");
    expect(navyGallery).toEqual(["/assets/tee-navy.jpg", "/assets/tee-back.jpg"]);

    const silverGallery = getProductGalleryImages(product, "Silver Grey");
    expect(silverGallery).toEqual([
      "/assets/tee-silver.jpg",
      "/assets/tee-navy.jpg",
      "/assets/tee-back.jpg",
    ]);
  });

  it("never pads or duplicates a single-image product into multiple slides", () => {
    const singleImageProduct = createGalleryProduct({
      images: ["/assets/only-one.jpg"],
      colorImages: { "Midnight Navy": "/assets/only-one.jpg" },
    });

    const gallery = getProductGalleryImages(singleImageProduct, "Midnight Navy");
    expect(gallery).toEqual(["/assets/only-one.jpg"]);
    expect(new Set(gallery).size).toBe(gallery.length);
  });

  it("returns deduplicated images for every product in the catalog", () => {
    for (const product of PRODUCTS) {
      const colorName = product.colors[0]?.name;
      const gallery = getProductGalleryImages(product, colorName);
      expect(gallery.length).toBeGreaterThanOrEqual(1);
      expect(new Set(gallery).size).toBe(gallery.length);
    }
  });
});

describe("ProductImageGallery", () => {
  it("renders main image, clickable thumbnails below, and zero pagination dots or slide numbers", () => {
    render(
      <ProductImageGallery
        images={SAMPLE_MULTI_IMAGES}
        productName="Signature Oversized Tee"
        color="Midnight Navy"
      />,
    );

    const gallery = screen.getByTestId("product-image-gallery");
    expect(gallery).toBeInTheDocument();

    const thumbStrip = screen.getByTestId("gallery-thumbnail-strip");
    expect(thumbStrip).toHaveAttribute("role", "tablist");

    const thumb0 = screen.getByTestId("gallery-thumb-0");
    const thumb1 = screen.getByTestId("gallery-thumb-1");
    const thumb2 = screen.getByTestId("gallery-thumb-2");
    expect(thumb0).toHaveAttribute("aria-selected", "true");
    expect(thumb1).toHaveAttribute("aria-selected", "false");
    expect(thumb2).toHaveAttribute("aria-selected", "false");

    // No pagination dots or "Angle 1/4" numbered indicators
    expect(gallery.textContent).not.toMatch(/\bAngle\s*\d/i);
    expect(gallery.textContent).not.toMatch(/\b\d+\s*\/\s*\d+\b/);
    expect(gallery.querySelectorAll("[data-testid*='dot']")).toHaveLength(0);

    // Performance attributes: active/first slide eager + high priority, non-active lazy, aspect-preserving object-contain
    const slide0Img = screen.getByTestId("gallery-slide-0").querySelector("img");
    const slide1Img = screen.getByTestId("gallery-slide-1").querySelector("img");
    expect(slide0Img).toHaveAttribute("loading", "eager");
    expect(slide1Img).toHaveAttribute("loading", "lazy");
    expect(slide0Img?.className).toContain("object-contain");
    expect(slide0Img?.className).not.toContain("object-cover");
  });

  it("switches main slide smoothly when a thumbnail is clicked", () => {
    render(
      <ProductImageGallery
        images={SAMPLE_MULTI_IMAGES}
        productName="Signature Oversized Tee"
        color="Midnight Navy"
      />,
    );

    const track = screen.getByTestId("gallery-slide-track");
    expect(track.style.transform).toContain("-0%");

    fireEvent.click(screen.getByTestId("gallery-thumb-2"));
    expect(screen.getByTestId("gallery-thumb-2")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("gallery-thumb-0")).toHaveAttribute("aria-selected", "false");
    expect(track.style.transform).toContain("-200%");
  });

  it("supports horizontal drag/swipe gestures and updates the selected thumbnail automatically", () => {
    render(
      <ProductImageGallery
        images={SAMPLE_MULTI_IMAGES}
        productName="Signature Oversized Tee"
        color="Midnight Navy"
      />,
    );

    const viewport = screen.getByTestId("gallery-main-viewport");
    const track = screen.getByTestId("gallery-slide-track");
    mockElementRect(viewport, 480, 600);

    // Swipe left -> next image (index 1)
    fireEvent.pointerDown(viewport, {
      pointerId: 1,
      pointerType: "mouse",
      button: 0,
      clientX: 320,
      clientY: 200,
    });
    fireEvent.pointerMove(viewport, {
      pointerId: 1,
      pointerType: "mouse",
      clientX: 160,
      clientY: 205,
    });
    fireEvent.pointerUp(viewport, {
      pointerId: 1,
      pointerType: "mouse",
      clientX: 160,
      clientY: 205,
    });

    expect(screen.getByTestId("gallery-thumb-1")).toHaveAttribute("aria-selected", "true");
    expect(track.style.transform).toContain("-100%");

    // Swipe right -> previous image (index 0)
    fireEvent.pointerDown(viewport, {
      pointerId: 2,
      pointerType: "touch",
      clientX: 140,
      clientY: 200,
    });
    fireEvent.pointerMove(viewport, {
      pointerId: 2,
      pointerType: "touch",
      clientX: 310,
      clientY: 204,
    });
    fireEvent.pointerUp(viewport, {
      pointerId: 2,
      pointerType: "touch",
      clientX: 310,
      clientY: 204,
    });

    expect(screen.getByTestId("gallery-thumb-0")).toHaveAttribute("aria-selected", "true");
    expect(track.style.transform).toContain("-0%");
  });

  it("supports keyboard arrow navigation between slides", () => {
    render(
      <ProductImageGallery
        images={SAMPLE_MULTI_IMAGES}
        productName="Signature Oversized Tee"
        color="Midnight Navy"
      />,
    );

    const viewport = screen.getByTestId("gallery-main-viewport");
    fireEvent.keyDown(viewport, { key: "ArrowRight" });
    expect(screen.getByTestId("gallery-thumb-1")).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(viewport, { key: "ArrowLeft" });
    expect(screen.getByTestId("gallery-thumb-0")).toHaveAttribute("aria-selected", "true");
  });

  it("toggles 2x zoom cleanly and resets on Escape", () => {
    render(
      <ProductImageGallery
        images={SAMPLE_MULTI_IMAGES}
        productName="Signature Oversized Tee"
        color="Midnight Navy"
      />,
    );

    const zoomToggle = screen.getByTestId("gallery-zoom-toggle");
    const slide0Img = screen
      .getByTestId("gallery-slide-0")
      .querySelector("img") as HTMLImageElement;

    expect(zoomToggle).toHaveAttribute("aria-pressed", "false");
    expect(slide0Img.style.transform).not.toContain("scale(2)");

    fireEvent.pointerDown(zoomToggle, { pointerId: 10, pointerType: "mouse", button: 0 });
    fireEvent.pointerUp(zoomToggle, { pointerId: 10, pointerType: "mouse", button: 0 });
    fireEvent.click(zoomToggle);
    expect(zoomToggle).toHaveAttribute("aria-pressed", "true");
    expect(slide0Img.style.transform).toContain("scale(2)");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(zoomToggle).toHaveAttribute("aria-pressed", "false");
    expect(slide0Img.style.transform).not.toContain("scale(2)");
  });

  it("yields vertical touch scrolling without switching slides or activating zoom", () => {
    render(
      <ProductImageGallery
        images={SAMPLE_MULTI_IMAGES}
        productName="Signature Oversized Tee"
        color="Midnight Navy"
      />,
    );

    const viewport = screen.getByTestId("gallery-main-viewport");
    const zoomToggle = screen.getByTestId("gallery-zoom-toggle");
    mockElementRect(viewport, 390, 487);

    fireEvent.pointerDown(viewport, {
      pointerId: 7,
      pointerType: "touch",
      clientX: 195,
      clientY: 200,
    });
    fireEvent.pointerMove(viewport, {
      pointerId: 7,
      pointerType: "touch",
      clientX: 197,
      clientY: 260,
    });
    fireEvent.pointerUp(viewport, {
      pointerId: 7,
      pointerType: "touch",
      clientX: 197,
      clientY: 260,
    });

    expect(screen.getByTestId("gallery-thumb-0")).toHaveAttribute("aria-selected", "true");
    expect(zoomToggle).toHaveAttribute("aria-pressed", "false");
  });

  it("keeps swipe disabled while 2x zoom is active so users can pan textures smoothly", () => {
    render(
      <ProductImageGallery
        images={SAMPLE_MULTI_IMAGES}
        productName="Signature Oversized Tee"
        color="Midnight Navy"
      />,
    );

    const viewport = screen.getByTestId("gallery-main-viewport");
    mockElementRect(viewport, 480, 600);

    fireEvent.click(screen.getByTestId("gallery-zoom-toggle"));

    fireEvent.pointerDown(viewport, {
      pointerId: 3,
      pointerType: "mouse",
      button: 0,
      clientX: 320,
      clientY: 200,
    });
    fireEvent.pointerMove(viewport, {
      pointerId: 3,
      pointerType: "mouse",
      clientX: 120,
      clientY: 200,
    });
    fireEvent.pointerUp(viewport, {
      pointerId: 3,
      pointerType: "mouse",
      clientX: 120,
      clientY: 200,
    });

    expect(screen.getByTestId("gallery-thumb-0")).toHaveAttribute("aria-selected", "true");
  });

  it("renders strictly one thumbnail preview for single-image products without creating duplicates", () => {
    render(
      <ProductImageGallery
        images={["/assets/only-one.jpg"]}
        productName="Relaxed Essential Tee"
        color="Warm Cream"
      />,
    );

    expect(screen.getByTestId("gallery-slide-0")).toBeInTheDocument();
    expect(screen.queryByTestId("gallery-slide-1")).toBeNull();
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(1);
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
  });

  it("renders a graceful retry UI when an image fails to load", () => {
    render(
      <ProductImageGallery
        images={["/assets/broken-image.jpg", "/assets/back.jpg"]}
        productName="Signature Oversized Tee"
        color="Midnight Navy"
      />,
    );

    const slide0Img = screen
      .getByTestId("gallery-slide-0")
      .querySelector("img") as HTMLImageElement;
    fireEvent.error(slide0Img);

    const retryBtn = screen.getByRole("button", { name: /retry/i });
    expect(retryBtn).toBeInTheDocument();

    fireEvent.click(retryBtn);
    expect(screen.queryByRole("button", { name: /retry/i })).toBeNull();
  });
});
