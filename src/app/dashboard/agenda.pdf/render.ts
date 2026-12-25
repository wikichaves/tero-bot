import { PDFDocument, StandardFonts, rgb, PageSizes, type PDFFont, type PDFPage } from "pdf-lib";
import sharp from "sharp";

type Row = {
  date: string; time: string; arrival: boolean; kind: string; property: string;
  guest: string; detail: string; notes?: string | null; photo?: string | null; thumbnail: string | null;
};

async function photo(source: string) {
  try {
    const url = new URL(source);
    if (url.protocol !== "https:" || url.port || url.username || url.password) return;
    const storage = url.origin === process.env.NEXT_PUBLIC_SUPABASE_URL &&
      /^\/storage\/v1\/object\/(public\/property-thumbnails|sign\/internal-stay-photos)\//.test(url.pathname);
    if (!storage && !/^a[0-9]+\.muscache\.com$/.test(url.hostname)) return;
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(4500), cache: "no-store" });
    if (!response.ok || !response.body || !/^image\/(jpeg|png|webp|avif)/i.test(response.headers.get("content-type") ?? "")) return;
    const chunks: Uint8Array[] = [];
    const reader = response.body.getReader();
    let length = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > 5_000_000) { await reader.cancel(); return; }
      chunks.push(value);
    }
    return await sharp(Buffer.concat(chunks), { limitInputPixels: 24000000 }).rotate().resize(144, 144).jpeg().toBuffer();
  } catch { return; }
}

export async function renderAgenda(rows: Row[], options: {
  locale: string; start: string; end: string; title: string; empty: string;
}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const chars = new Set(font.getCharacterSet());
  const clean = (s: string) => Array.from(s.normalize("NFC"), c =>
    chars.has(c.codePointAt(0)!) ? c : /\s/.test(c) ? " " : "?").join("");
  const ink = rgb(.08,.14,.17), muted = rgb(.29,.36,.4), green = rgb(.02,.39,.32);
  const images = new Map<string, Awaited<ReturnType<typeof doc.embedJpg>>>();
  const sources = [...new Set(rows.flatMap(r => [r.photo,r.thumbnail]).filter((s): s is string => !!s))];
  await Promise.all(Array.from({ length: Math.min(6, sources.length) }, async () => {
    for (let url = sources.pop(); url; url = sources.pop()) {
      const bytes = await photo(url);
      if (bytes) images.set(url, await doc.embedJpg(bytes));
    }
  }));
  let page: PDFPage, y = 0;
  const text = (s: string, x: number, top: number, size: number, f = font, color = ink) =>
    page.drawText(clean(s), { x, y: page.getHeight()-top, size, font:f, color });
  const line = (top: number) => page.drawLine({start:{x:36,y:page.getHeight()-top},
    end:{x:559,y:page.getHeight()-top}, thickness:.6,color:rgb(.79,.83,.84)});
  const date = (s: string, weekday = false) => new Intl.DateTimeFormat(options.locale, {
    timeZone:"UTC", day:"numeric", month:"short", ...(weekday ? {weekday:"long"} : {year:"numeric"}),
  }).format(new Date(s));
  function newPage() {
    page = doc.addPage(PageSizes.A4);
    text("tero.bot",36,43,14,bold,green);
    text(date(options.start)+"  —  "+date(options.end),355,43,11,bold);
    text(options.title,36,81,24,bold);
    line(101); line(795);
    text("tero.bot   /   "+options.start,36,814,9,font,muted);
    y = 111;
  }
  function wrap(s: string, width: number, size: number, f: PDFFont) {
    const lines: string[] = [];
    for (const paragraph of s.split(/\r?\n/)) {
      let current = "";
      for (const char of clean(paragraph)) {
        if (f.widthOfTextAtSize(current + char,size) > width) {
          const space = current.lastIndexOf(" ");
          const cut = space > 0 ? space + 1 : current.length;
          lines.push(current.slice(0,cut).trim());
          current = current.slice(cut);
        }
        current += char;
      }
      lines.push(current.trim());
    }
    return lines;
  }
  newPage();
  if (!rows.length) text(options.empty,36,148,12);
  let day = "";
  for (const r of rows) {
    const names = wrap(r.guest,218,12,bold);
    const houses = wrap(r.property,132,11,bold);
    const details = r.detail ? wrap(r.detail,218,10,font) : [];
    const notes = r.notes ? wrap(r.notes,431,11,font) : [];
    // Bound the repeated header so even malformed metadata leaves space for notes.
    const overflow = [...houses.splice(6), ...names.splice(6), ...details.splice(6)];
    notes.unshift(...overflow);
    const head = Math.max(42, houses.length*14, names.length*15 + details.length*13);
    do {
      const height = head + 31 + notes.length*15;
      if (y + (day === r.date ? 0 : 35) + Math.min(height,640) > 783) {
        newPage(); day = "";
      }
      if (day !== r.date) {
        day = r.date;
        text(date(day,true).toUpperCase(),36,y+20,11,bold,green);
        y += 35;
      }
      text(r.time,36,y+17,16,bold);
      text(r.kind,36,y+34,10,bold,r.arrival ? green : rgb(.57,.31,.04));
      for (const [src,x,label] of [[r.thumbnail,120,r.property],[r.photo,296,r.guest]] as const) {
        const img = src && images.get(src);
        const pos = { x,y:page!.getHeight()-y-38,width:36,height:36 };
        if (img) page!.drawImage(img,pos);
        else {
          page!.drawRectangle({...pos,color:rgb(.92,.95,.95)});
          text(label.slice(0,1),x+13,y+25,13,bold,muted);
        }
      }
      houses.forEach((s,i)=>text(s,163,y+19+i*14,11,bold));
      names.forEach((s,i)=>text(s,341,y+15+i*15,12,bold));
      details.forEach((s,i)=>text(s,341,y+15+names.length*15+i*13,10,font,muted));
      y += head+6;
      while (notes.length && y+15 <= 774) {
        text(notes.shift()!,120,y+12,11);
        y += 15;
      }
      line(y+8); y += 21;
    } while (notes.length);
  }
  doc.getPages().forEach((p,i) => { page=p; text(`${i+1} / ${doc.getPageCount()}`,511,814,9,bold,muted); });
  return doc.save();
}
