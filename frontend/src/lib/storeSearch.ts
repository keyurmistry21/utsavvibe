export type SearchGroup = {
  name: "Products" | "Categories / Collections" | "Pages" | "FAQs" | "Others";
  results: { title: string; href: string }[];
};

export function storeSearchPath(market: string, query: string, preview = false) {
  const params = new URLSearchParams({ q: query });
  if (preview) params.set("preview", "1");
  return "/markets/" + encodeURIComponent(market) + "/search?" + params;
}
