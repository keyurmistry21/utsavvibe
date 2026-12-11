"use client";

import { EmailSettings } from "@/components/admin/Settings";
import { NotificationTemplates } from "@/components/admin/NotificationTemplates";

export default function Page() {
  return <><div className="pagehead"><h2>Notifications</h2></div><EmailSettings /><NotificationTemplates /></>;
}
