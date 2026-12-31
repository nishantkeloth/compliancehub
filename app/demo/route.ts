import { publicDemoHtml } from "@/lib/demo/page-html";

// Public product demo: open to anyone with the link, no sign-in and no
// database access. It shows recordings of the app with fictional data only.
// noindex keeps it out of search results; it does not restrict access.
export function GET(request: Request) {
  const site = (process.env.NEXT_PUBLIC_SITE_URL ?? new URL(request.url).origin).replace(/\/$/, "");
  return new Response(publicDemoHtml(site), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "X-Robots-Tag": "noindex",
    },
  });
}
