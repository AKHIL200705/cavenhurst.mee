import { createFileRoute, useRouter } from "@tanstack/react-router";
import { CollectionView } from "@/components/site/CollectionView";
import { RouteLoadingSkeleton } from "@/components/ui/skeletons";
import { setLiveProducts, type Product } from "@/lib/products";
import { breadcrumbJsonLd, buildSeoHead, collectionJsonLd } from "@/lib/seo";
import { getStoreCatalogServerFn } from "@/server/catalog";

const MENS_DESCRIPTION =
  "Shop CAVENHUSRT men's & unisex streetwear collection — heavyweight boxy tees, brushed fleece hoodies, and everyday essentials across India.";

export const Route = createFileRoute("/mens")({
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
      title: "Men's Collection",
      description: MENS_DESCRIPTION,
      path: "/mens",
      jsonLd: [
        collectionJsonLd({
          title: "Men's Collection | CAVENHUSRT",
          description: MENS_DESCRIPTION,
          path: "/mens",
          products: loaderData?.products || [],
        }),
        breadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Men's Collection", path: "/mens" },
        ]),
      ],
    }),
  pendingComponent: () => <RouteLoadingSkeleton variant="collection" />,
  component: MensCollectionPage,
});

function MensCollectionPage() {
  const router = useRouter();
  const { products, error } = Route.useLoaderData();
  return (
    <CollectionView
      title="Men's Collection"
      tagline="Unisex boxy cuts and heavyweight cotton staples tailored for everyday wear."
      products={products}
      loadError={error}
      onRetry={() => void router.invalidate()}
    />
  );
}
