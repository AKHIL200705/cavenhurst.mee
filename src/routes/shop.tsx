import { createFileRoute, useRouter } from "@tanstack/react-router";
import { CollectionView } from "@/components/site/CollectionView";
import { setLiveProducts, type Product } from "@/lib/products";
import { breadcrumbJsonLd, buildSeoHead, collectionJsonLd } from "@/lib/seo";
import { RouteLoadingSkeleton } from "@/components/ui/skeletons";
import { getStoreCatalogServerFn } from "@/server/catalog";

const SHOP_DESCRIPTION =
  "Shop all CAVENHURST men's T-shirts in 200, 210, and 240 GSM combed cotton — oversized tees, regular-fit staples, graphic prints, and fan edition essentials across India.";

export const Route = createFileRoute("/shop")({
  loader: async (): Promise<{ products: Product[]; error: boolean }> => {
    try {
      const catalog = await getStoreCatalogServerFn();
      if (catalog && catalog.length > 0) setLiveProducts(catalog);
      return { products: catalog || [], error: false };
    } catch {
      return { products: [], error: true };
    }
  },
  head: ({ loaderData }) =>
    buildSeoHead({
      title: "Shop All",
      description: SHOP_DESCRIPTION,
      path: "/shop",
      jsonLd: [
        collectionJsonLd({
          title: "Shop All | CAVENHURST",
          description: SHOP_DESCRIPTION,
          path: "/shop",
          products: loaderData?.products || [],
        }),
        breadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Shop All", path: "/shop" },
        ]),
      ],
    }),
  pendingComponent: () => <RouteLoadingSkeleton variant="collection" />,
  component: ShopPage,
});

function ShopPage() {
  const router = useRouter();
  const { products, error } = Route.useLoaderData();
  return (
    <CollectionView
      title="Shop All"
      tagline="Exclusively men's T-shirts engineered in 200, 210, and 240 GSM combed cotton."
      products={products}
      loadError={error}
      onRetry={() => void router.invalidate()}
    />
  );
}
