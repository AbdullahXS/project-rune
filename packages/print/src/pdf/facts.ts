/** What a PDF says about itself: title, dates and numbers, in both of the ways readers look for. */
import { escapeXml } from "../xml.ts";
import { type PdfWriter, pdfText } from "./writer.ts";

const two = (v: number) => String(v).padStart(2, "0");
/** In universal time, so that a file does not tell where it was made. */
const pdfDate = (d: Date) =>
  `(D:${d.getUTCFullYear()}${two(d.getUTCMonth() + 1)}${two(d.getUTCDate())}${two(d.getUTCHours())}${two(d.getUTCMinutes())}${two(d.getUTCSeconds())}Z)`;
const xmpDate = (d: Date) => `${d.toISOString().slice(0, 19)}Z`;

const uuid = (hex: string) =>
  `uuid:${[hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-")}`;

export function writeFacts(
  pdf: PdfWriter,
  { title, lang, date, id }: { title: string; lang?: string | undefined; date: Date; id: string },
): { info: number; metadata: number } {
  const info = pdf.add(
    `<< /Title ${pdfText(title)} /Producer (Rune) /Creator (Rune) /CreationDate ${pdfDate(date)} /ModDate ${pdfDate(date)} /Trapped /False >>`,
  );
  const when = xmpDate(date);
  const xmp = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:xmpMM="http://ns.adobe.com/xap/1.0/mm/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">
<dc:format>application/pdf</dc:format>
<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${escapeXml(title)}</rdf:li></rdf:Alt></dc:title>
${lang ? `<dc:language><rdf:Bag><rdf:li>${escapeXml(lang)}</rdf:li></rdf:Bag></dc:language>\n` : ""}<xmp:CreatorTool>Rune</xmp:CreatorTool>
<xmp:CreateDate>${when}</xmp:CreateDate>
<xmp:ModifyDate>${when}</xmp:ModifyDate>
<xmp:MetadataDate>${when}</xmp:MetadataDate>
<xmpMM:DocumentID>${uuid(id)}</xmpMM:DocumentID>
<xmpMM:VersionID>1</xmpMM:VersionID>
<xmpMM:RenditionClass>default</xmpMM:RenditionClass>
<pdf:Producer>Rune</pdf:Producer>
<pdf:Trapped>False</pdf:Trapped>
</rdf:Description>
</rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
  return { info, metadata: pdf.plain("/Type /Metadata /Subtype /XML", xmp) };
}
