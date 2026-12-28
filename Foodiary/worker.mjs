import { mapsLink } from './dist/maps.mjs';
import { lookupPlaces } from './place-lookup.mjs';
import { assets } from './assets.mjs';

const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

async function resolveLink(request) {
  if (request.method !== 'POST') {
    return Response.json({error:'Use POST.'}, {status:405, headers:{...headers, Allow:'POST'}});
  }
  const contentType = request.headers.get('Content-Type')?.split(';')[0].trim();
  if (contentType !== 'application/json') {
    return Response.json({error:'Expected JSON.'}, {status:415, headers});
  }

  let link;
  try {
    const {link: value} = await request.json();
    if (typeof value !== 'string' || value.length > 2048) throw new Error();
    link = mapsLink(value);
    if (!link?.short) throw new Error();
  } catch {
    return Response.json({error:'Expected a Google Maps short link.'}, {status:400, headers});
  }

  try {
    const signal = AbortSignal.timeout(5000);
    const visited = new Set();
    for (let hop = 0; hop < 4; hop++) {
      if (visited.has(link.url.href)) break;
      visited.add(link.url.href);
      const response = await fetch(link.url.href, {redirect:'manual', signal});
      const next = response.headers.get('Location');
      await response.body?.cancel();
      if (![301,302,303,307,308].includes(response.status) || !next) break;
      link = mapsLink(new URL(next,link.url).href);
      if (!link.short) return Response.json({url:link.url.href}, {headers});
    }
  } catch {
    return Response.json({error:'Could not expand the Google Maps link.'}, {status:502, headers});
  }
  return Response.json({error:'Could not expand the Google Maps link.'}, {status:422, headers});
}

export default {
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === '/maps/resolve') return resolveLink(request);
    if (path === '/maps/details') return lookupPlaces(request,headers);
    const asset = Object.hasOwn(assets,path) ? assets[path] : null;
    if (!asset) return new Response('Not found', {status:404, headers});
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, {status:405, headers:{...headers, Allow:'GET, HEAD'}});
    }
    const body = asset.base64 ? Uint8Array.from(atob(asset.base64), character => character.charCodeAt(0)) : asset.body;
    return new Response(request.method === 'HEAD' ? null : body, {
      headers:{...headers, 'Content-Type':asset.type}
    });
  }
};
