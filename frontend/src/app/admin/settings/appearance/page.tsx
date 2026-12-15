"use client";

import { Appearance } from "@/components/admin/Settings";
import { StorefrontAppearanceSettings } from "@/components/admin/StorefrontAppearance";

export default function Page() {
  return <><div className="pagehead"><h2>Appearance</h2></div><StorefrontAppearanceSettings extra={<Appearance />} /></>;
}
