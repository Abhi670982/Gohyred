import { NextResponse } from 'next/server';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const domain = searchParams.get('domain');

  if (!domain) {
    return new NextResponse('Domain required', { status: 400 });
  }

  try {
    // 1. Try Uplead (High quality logos)
    const upleadRes = await fetch(`https://logo.uplead.com/${domain}`);
    if (upleadRes.ok && upleadRes.headers.get('content-length') !== '0') {
      const buffer = await upleadRes.arrayBuffer();
      return new NextResponse(buffer, {
        headers: {
          'Content-Type': upleadRes.headers.get('content-type') || 'image/png',
          'Cache-Control': 'public, max-age=604800, immutable',
        },
      });
    }

    // 2. Try Icon Horse (Good fallbacks)
    const horseRes = await fetch(`https://icon.horse/icon/${domain}`);
    if (horseRes.ok) {
      const buffer = await horseRes.arrayBuffer();
      return new NextResponse(buffer, {
        headers: {
          'Content-Type': horseRes.headers.get('content-type') || 'image/png',
          'Cache-Control': 'public, max-age=604800, immutable',
        },
      });
    }

    // 3. Try Google Favicon as last resort
    const googleRes = await fetch(`https://www.google.com/s2/favicons?domain=${domain}&sz=128`);
    if (googleRes.ok) {
      const buffer = await googleRes.arrayBuffer();
      return new NextResponse(buffer, {
        headers: {
          'Content-Type': googleRes.headers.get('content-type') || 'image/png',
          'Cache-Control': 'public, max-age=604800, immutable',
        },
      });
    }

    return new NextResponse('Logo not found', { status: 404 });
  } catch (error) {
    console.error('Logo fetch error:', error);
    // Even if error, fallback to google favicon from server
    return NextResponse.redirect(`https://www.google.com/s2/favicons?domain=${domain}&sz=128`);
  }
}
