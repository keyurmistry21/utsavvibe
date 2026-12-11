export type OrderTimelineEntry = {
  id: string;
  source: "order" | "audit" | "comment" | "email" | "refund";
  at: string;
  title: string;
  actor?: string;
  detail?: string;
  emailStatus?: string;
};
export type OrderTimelinePage = { rows: OrderTimelineEntry[]; next: string | null };
