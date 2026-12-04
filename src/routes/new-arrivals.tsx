import { createFileRoute, useRouter } from "@tanstack/react-router";
import { CollectionView } from "@/components/site/CollectionView";
import { RouteLoadingSkeleton } from "@/components/ui/skeletons";
import { setLiveProducts, type Product } from "@/lib/products";
import { breadcrumbJsonLd, buildSeoHead, collectionJsonLd } from "@/lib/seo";
import { getStoreCatalogServerFn } from "@/server/catalog";

const NEW_ARRIVALS_DESCRIPTION =
  "Shop the latest CAVENHURST men's T-shirt releases in India — 200, 210, and 240 GSM oversized tees, graphic prints, and essential fits.";

export const Route = createFileRoute("/new-arrivals")({
  loader: async (): Promise<{ products: Product[]; error: boolean }> => {
    try {
      const catalog = await getStoreCatalogServerFn();
      if (catalog && catalog.length > 0) setLiveProducts(catalog);
      return { products: (catalog || []).filter((p) => p.isNew), error: false };
    } catch {
      return { products: [], error: true };
    }
  },
  head: ({ loaderData }) =>
    buildSeoHead({
      title: "New Arrivals",
      description: NEW_ARRIVALS_DESCRIPTION,
      path: "/new-arrivals",
      jsonLd: [
        collectionJsonLd({
          title: "New Arrivals | CAVENHURST",
          description: NEW_ARRIVALS_DESCRIPTION,
          path: "/new-arrivals",
          products: loaderData?.products || [],
        }),
        breadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "New Arrivals", path: "/new-arrivals" },
        ]),
      ],
    }),
  pendingComponent: () => <RouteLoadingSkeleton variant="collection" />,
  component: NewArrivalsPage,
});

function NewArrivalsPage() {
  const router = useRouter();
  const { products, error } = Route.useLoaderData();
  return (
    <CollectionView
      title="New Arrivals"
      tagline="Fresh heavyweight silhouettes built for everyday movement."
      products={products}
      loadError={error}
      onRetry={() => void router.invalidate()}
    />
  );
}
