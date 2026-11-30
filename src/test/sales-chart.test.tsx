import { render } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import SalesRevenueChart from "@/components/admin/SalesRevenueChart";

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

describe("SalesRevenueChart (Recharts v3)", () => {
  it("renders revenue trajectory container without errors", () => {
    const { container } = render(
      <SalesRevenueChart
        metric="revenue"
        chartData={[
          { date: "2026-11-28", displayDate: "Nov 28", revenue: 1200, orders: 2 },
          { date: "2026-11-29", displayDate: "Nov 29", revenue: 2400, orders: 4 },
        ]}
      />,
    );

    expect(container.querySelector(".recharts-responsive-container")).not.toBeNull();
  });
});
