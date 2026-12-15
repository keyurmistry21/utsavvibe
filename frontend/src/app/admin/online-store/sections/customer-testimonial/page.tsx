import { redirect } from "next/navigation";

export default function Page() {
  redirect("/admin/online-store/sections?tab=testimonials");
}
