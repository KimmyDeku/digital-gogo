import "server-only";
/** Extract readable text from an uploaded file. Unsupported types return null (stored, not read). */
export async function extractText(buf: ArrayBuffer, mime: string, name: string): Promise<string | null> {
  const lower = name.toLowerCase();
  if (mime.startsWith("text/") || /\.(md|txt|csv|tsv|json)$/.test(lower)) return new TextDecoder().decode(buf).slice(0, 60_000);
  if (mime === "application/pdf" || lower.endsWith(".pdf")) {
    try {
      const { extractText: pdf, getDocumentProxy } = await import("unpdf");
      const doc = await getDocumentProxy(new Uint8Array(buf));
      const { text } = await pdf(doc, { mergePages: true });
      return String(text).slice(0, 60_000) || null;
    } catch (e) { console.error("pdf extract failed", e); return null; }
  }
  return null;
}
