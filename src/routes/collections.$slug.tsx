import { createFileRoute, notFound, useRouter } from "@tanstack/react-router";
import { CollectionView } from "@/components/site/CollectionView";
import { COLLECTIONS, setLiveProducts, type CollectionSlug, type Product } from "@/lib/products";
import { breadcrumbJsonLd, buildSeoHead, collectionJsonLd } from "@/lib/seo";
import { RouteLoadingSkeleton } from "@/components/ui/skeletons";
import { getStoreCatalogServerFn } from "@/server/catalog";

export const Route = createFileRoute("/collections/$slug")({
  loader: async ({
    params,
  }): Promise<{
    slug: string;
    title: string;
    tagline: string;
    products: Product[];
    error: boolean;
  }> => {
    const c = COLLECTIONS[params.slug as CollectionSlug];
    if (!c) throw notFound();

    let allProducts: Product[] = [];
    let loadError = false;
    try {
      const catalog = await getStoreCatalogServerFn();
      if (catalog) {
        if (catalog.length > 0) setLiveProducts(catalog);
        allProducts = catalog;
      }
    } catch (err) {
      loadError = true;
      console.error("[Collections] Error loading catalog:", err);
    }

    const filtered = allProducts.filter(c.filter);
    return {
      slug: params.slug,
      title: c.title,
      tagline: c.tagline,
      products: filtered,
      error: loadError,
    };
  },
  head: ({ loaderData }) =>
    loaderData
      ? buildSeoHead({
          title: loaderData.title,
          description: `${loaderData.tagline} Shop CAVENHURST ${loaderData.title} in 200, 210, and 240 GSM combed cotton across India.`,
          path: `/collections/${loaderData.slug}`,
          image: loaderData.products[0]?.images[0],
          imageAlt: `CAVENHURST men's ${loaderData.title} collection`,
          jsonLd: [
            collectionJsonLd({
              title: `${loaderData.title} | CAVENHURST`,
              description: loaderData.tagline,
              path: `/collections/${loaderData.slug}`,
              products: loaderData.products,
            }),
            breadcrumbJsonLd([
              { name: "Home", path: "/" },
              { name: "Shop All", path: "/shop" },
              { name: loaderData.title, path: `/collections/${loaderData.slug}` },
            ]),
          ],
        })
      : buildSeoHead({
          title: "Collection Not Found",
          description: "The requested CAVENHURST men's T-shirt collection could not be found.",
          path: "/shop",
          noIndex: true,
        }),
  pendingComponent: () => <RouteLoadingSkeleton variant="collection" />,
  component: Collection,
});

function Collection() {
  const router = useRouter();
  const { slug, title, tagline, products, error } = Route.useLoaderData();
  return (
    <CollectionView
      key={slug}
      title={title}
      tagline={tagline}
      products={products}
      current={slug}
      loadError={error}
      onRetry={() => void router.invalidate()}
    />
  );
}
