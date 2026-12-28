const photonUrl = 'https://photon.komoot.io/api/';
const foodTypes = new Set(['restaurant','cafe','fast_food','food_court','ice_cream','bar','pub','bakery']);

function lookupText(value, limit = 120) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,limit) : '';
}

function placeKey(value) {
  return lookupText(value).normalize('NFKD').replace(/\p{M}/gu,'')
    .toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
}

function validPoint(value) {
  return Number.isFinite(value?.lat) && Number.isFinite(value?.lon) &&
    Math.abs(value.lat) <= 90 && Math.abs(value.lon) <= 180
    ? {lat:Number(value.lat.toFixed(6)),lon:Number(value.lon.toFixed(6))} : null;
}

function branchless(name) {
  return name.replace(/\s*[-–—]\s*[^-–—]+$/,'').replace(/\s+restaurant$/i,'').trim();
}

function distance(a,b) {
  const longitude = Math.min(Math.abs(a.lon-b.lon),360-Math.abs(a.lon-b.lon));
  return 111195 * Math.hypot(a.lat-b.lat,longitude*Math.cos(a.lat*Math.PI/180));
}

async function searchPlace(place,signal) {
  const url = new URL(photonUrl);
  url.searchParams.set('q',[place.city || place.point ? branchless(place.name) : place.name,place.city].filter(Boolean).join(' '));
  url.searchParams.set('limit','6');
  url.searchParams.set('lang','en');
  if (place.point) {
    url.searchParams.set('lat',place.point.lat);
    url.searchParams.set('lon',place.point.lon);
    url.searchParams.set('zoom','16');
  }
  const response = await fetch(url,{signal,headers:{'User-Agent':'Foodiary/1.0 (private restaurant diary)'}});
  if (!response.ok) throw new Error('Place lookup is temporarily unavailable.');
  const {features} = await response.json();
  if (!Array.isArray(features)) throw new Error('Unexpected place lookup response.');
  const locality = placeKey(place.city);
  const name = placeKey(place.name);
  const short = locality || place.point ? placeKey(branchless(place.name)) : name;
  const matches = features.filter(({properties:tags,geometry}) => {
    if (!tags || !foodTypes.has(tags.osm_value) || ![name,short].includes(placeKey(tags.name))) return false;
    if (place.point) {
      const [lon,lat] = geometry?.coordinates || [];
      return !!validPoint({lat,lon}) && distance(place.point,{lat,lon}) < 250;
    }
    return !locality || [tags.city,tags.county?.replace(/\s+district$/i,''),tags.district].some(value => placeKey(value) === locality);
  });
  if (matches.length !== 1) return {};
  const {properties:tags} = matches[0];
  const cuisine = lookupText(tags.cuisine || tags.extra?.cuisine,90).replace(/_/g,' ').replace(/;/g,', ')
    .replace(/^\p{L}/u,letter => letter.toUpperCase());
  return {
    city:lookupText(tags.city || tags.county?.replace(/\s+district$/i,''),90),
    cuisine,type:tags.osm_value === 'cafe' ? 'Café' : 'Food place'
  };
}

export async function lookupPlaces(request,headers) {
  if (request.method !== 'POST') return Response.json({error:'Use POST.'},{status:405,headers:{...headers,Allow:'POST'}});
  if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json') {
    return Response.json({error:'Expected JSON.'},{status:415,headers});
  }
  let places;
  try {
    const input = await request.json();
    if (!Array.isArray(input.places) || !input.places.length || input.places.length > 6) throw new Error();
    places = input.places.map(place => ({
      name:lookupText(place.name),city:lookupText(place.city,90),point:validPoint(place.point)
    }));
    if (places.some(place => !placeKey(place.name))) throw new Error();
  } catch {
    return Response.json({error:'Send up to six restaurant names.'},{status:400,headers});
  }
  const results = places.map(() => ({}));
  const signal = AbortSignal.timeout(20000);
  for (const [index,place] of places.entries()) {
    try {
      results[index] = await searchPlace(place,signal);
    } catch {
      return Response.json({results,unavailable:true},{headers});
    }
  }
  return Response.json({results},{headers});
}
