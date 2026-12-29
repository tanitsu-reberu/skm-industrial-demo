import { getPublicServices } from "@/lib/services-db";
import { twoGisCsv } from "@/lib/two-gis-feed";

export const dynamic = "force-dynamic";

export async function GET() {
  const headers = { "X-Robots-Tag": "noindex", "Cache-Control": "no-store" };
  try {
    const csv = twoGisCsv(await getPublicServices());
    return new Response(csv, {
      headers: {
        ...headers,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="skm-2gis.csv"',
      },
    });
  } catch {
    // A temporary database or data error must never replace a valid price list
    // with an empty file. Do not send internal errors to a public endpoint.
    return new Response(null, { status: 503, headers: { ...headers, "Retry-After": "300" } });
  }
}
