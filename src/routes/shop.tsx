import { createFileRoute, useRouter } from "@tanstack/react-router";
import { CollectionView } from "@/components/site/CollectionView";
import { setLiveProducts, type Product } from "@/lib/products";
import { breadcrumbJsonLd, buildSeoHead, collectionJsonLd } from "@/lib/seo";
import { RouteLoadingSkeleton } from "@/components/ui/skeletons";
import { getStoreCatalogServerFn } from "@/server/catalog";

const SHOP_DESCRIPTION =
  "Shop all CAVENHUSRT heavyweight oversized t-shirts, brushed fleece hoodies, graphic tees, and fan edition essentials in India.";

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
          title: "Shop All | CAVENHUSRT",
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
      tagline="Premium apparel for everyday movement."
      products={products}
      loadError={error}
      onRetry={() => void router.invalidate()}
    />
  );
}
