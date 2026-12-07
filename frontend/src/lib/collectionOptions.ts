/** Collection filters use named variant options so a color cannot become a size. */
export function collectionVariantOptions(options: Record<string, string>) {
  const sizes: string[] = [];
  const colors: string[] = [];
  for (const [name, value] of Object.entries(options)) {
    const option = value.trim();
    if (!option || option === "Default Title") continue;
    const key = name.trim().toLowerCase();
    if (key === "size" || key === "sizes") sizes.push(option);
    if (["color", "colour", "colors", "colours"].includes(key)) colors.push(option);
  }
  return { sizes, colors };
}
