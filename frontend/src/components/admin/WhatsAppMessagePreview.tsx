"use client";

import type { ReactNode } from "react";
import { whatsAppWebUrl } from "../../../../shared/whatsappTemplates";

function format(text: string): ReactNode[] {
  const tokens = /https?:\/\/[^\s<>()]+|\*([^*\n]+)\*|_([^_\n]+)_/gi;
  const parts: ReactNode[] = [];
  let offset = 0;
  for (const match of text.matchAll(tokens)) {
    const [token, bold, italic] = match;
    const index = match.index;
    parts.push(text.slice(offset, index));
    if (bold) parts.push(<strong key={index}>{format(bold)}</strong>);
    else if (italic) parts.push(<em key={index}>{format(italic)}</em>);
    else {
      const address = token.replace(/[.,!?;:]+$/, "");
      const url = whatsAppWebUrl(address);
      parts.push(url ? <a className="lnk" key={index} href={url} target="_blank" rel="noopener noreferrer">{address}</a> : address);
      parts.push(token.slice(address.length));
    }
    offset = index + token.length;
  }
  parts.push(text.slice(offset));
  return parts;
}

export function WhatsAppMessagePreview({ text }: { text: string }) {
  return <div className="whatsapp-message-preview">{format(text)}</div>;
}
