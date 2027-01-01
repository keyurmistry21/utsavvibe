import { z } from "zod";
import { prisma, parseJson } from "./db.js";
import { announcementFields, restockFields, defaultWhatsAppTemplates, invalidWhatsAppPlaceholder, type WhatsAppTemplate } from "../../shared/whatsappTemplates.js";

const prefix = "orderWhatsAppTemplate:";
export const whatsAppTemplateId = z.string().regex(/^[a-z0-9-]{1,80}$/);
export const whatsAppInput = (fields?: readonly string[]) => z.object({
  name: z.string().trim().min(1).max(100),
  body: z.string().trim().min(1).max(4096).refine((body) => invalidWhatsAppPlaceholder(body, fields) === null, {
    error: (issue) => `Unknown placeholder {{${invalidWhatsAppPlaceholder(String(issue.input), fields)}}}`,
  }),
});
export const whatsAppTemplateInput = whatsAppInput();
export const announcementInput = whatsAppInput(announcementFields);
export const restockWhatsAppInput = whatsAppInput(restockFields);
type TemplateInput = z.infer<typeof whatsAppTemplateInput>;

export const isBuiltInWhatsAppTemplate = (id: string) => defaultWhatsAppTemplates.some((template) => template.id === id);

export async function listOrderWhatsAppTemplates(): Promise<WhatsAppTemplate[]> {
  const rows = await prisma.setting.findMany({ where: { key: { startsWith: prefix } }, orderBy: { key: "asc" } });
  const saved = new Map<string, TemplateInput>();
  for (const { key, value } of rows) {
    const id = key.slice(prefix.length);
    const input = (id === "announcement" ? announcementInput : id === "restock" ? restockWhatsAppInput : whatsAppTemplateInput).safeParse(parseJson<unknown>(value, null));
    if (whatsAppTemplateId.safeParse(id).success && input.success) saved.set(id, input.data);
  }
  return [
    ...defaultWhatsAppTemplates.map((template) => ({ ...template, ...saved.get(template.id), modified: saved.has(template.id) })),
    ...[...saved].filter(([id]) => !isBuiltInWhatsAppTemplate(id))
      .sort(([, a], [, b]) => a.name.localeCompare(b.name))
      .map(([id, data]) => ({ ...data, id, builtIn: false, modified: true })),
  ];
}

export async function createOrderWhatsAppTemplate(id: string, data: TemplateInput) {
  await prisma.setting.create({ data: { key: prefix + id, value: JSON.stringify(data) } });
}

export async function updateOrderWhatsAppTemplate(id: string, data: TemplateInput) {
  const key = prefix + id;
  const value = JSON.stringify(data);
  if (!isBuiltInWhatsAppTemplate(id)) return !!(await prisma.setting.updateMany({ where: { key }, data: { value } })).count;
  await prisma.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
  return true;
}

export async function removeOrderWhatsAppTemplate(id: string) {
  return !!(await prisma.setting.deleteMany({ where: { key: prefix + id } })).count;
}
