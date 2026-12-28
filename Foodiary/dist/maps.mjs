const googleHosts = /^(?:(?:www|maps)\.)?google\.(?:com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/;

export function mapsLink(value) {
  if (!value) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Paste a Google Maps share link, or leave the field blank.');
  }
  const short = (url.hostname === 'maps.app.goo.gl' && /^\/[a-z0-9]+\/?$/i.test(url.pathname)) ||
    (url.hostname === 'goo.gl' && /^\/maps\/[a-z0-9]+\/?$/i.test(url.pathname));
  const full = googleHosts.test(url.hostname) &&
    (/^\/maps(?:\/|$)/.test(url.pathname) || (url.hostname.startsWith('maps.') && url.pathname === '/'));
  if (url.protocol !== 'https:' || url.port || url.username || url.password || (!short && !full)) {
    throw new Error('Paste a Google Maps share link, or leave the field blank.');
  }
  return {url, short};
}

function readSegment(encoded) {
  if (!encoded) return '';
  try {
    return decodeURIComponent(encoded.replace(/\+/g, ' ')).trim();
  } catch {
    return '';
  }
}

const state = '[A-Z]{2}';
const postal = '[0-9]{5}(?:-[0-9]{4})?';
const usCity = new RegExp('^(.+),?\\s+' + state + '(?:\\s+' + postal + ')?$');
const usRegion = new RegExp('^' + state + '(?:\\s+' + postal + ')?$');

export function mapsFields(url) {
  const placeSegment = /^\/maps\/(?:place|search)\/([^/]+)/.exec(url.pathname)?.[1];
  const query = url.searchParams.get('query') || url.searchParams.get('q') || '';
  const label = readSegment(placeSegment) || query.trim();
  const parts = label.split(',').map(part => part.trim()).filter(Boolean);
  const first = parts[0] || '';
  if (!/\p{L}/u.test(first) || /^(?:place_id:|cid:|loc:|[a-z0-9]{2,8}\+[a-z0-9]{2,3}(?:\s|$))/i.test(first)) return {};

  const details = {name:label};
  const address = parts.slice(1);
  if (address.at(-1)?.match(/^(?:United States|USA|US)$/i)) address.pop();
  const trailing = address.at(-1) || '';
  const previous = address.at(-2) || '';
  const match = usCity.exec(trailing);
  let city = match?.[1]?.trim();
  if (!city && usRegion.test(trailing)) city = previous;
  if (city && /\p{L}/u.test(city) && !/\d/.test(city) && !/\b(?:street|road|avenue|drive|lane|boulevard|suite)\b/i.test(city)) {
    details.name = first;
    details.city = city;
  }

  if (/\b(?:caf[eé]|coffee shop|coffeehouse)(?=\s|$|[^\p{L}])/iu.test(details.name)) details.type = 'Café';
  else if (/\b(?:restaurant|pizzeria|taquer[ií]a|steakhouse)\b/iu.test(details.name)) details.type = 'Food place';
  const cuisine = /\b(?:American|Brazilian|Caribbean|Chinese|Ethiopian|French|Greek|Indian|Italian|Japanese|Korean|Lebanese|Mediterranean|Mexican|Moroccan|Nepalese|Peruvian|Thai|Turkish|Vietnamese)\b/i.exec(details.name)?.[0];
  if (cuisine) details.cuisine = cuisine[0].toUpperCase() + cuisine.slice(1).toLowerCase();
  return details;
}

export function mapsPoint(url) {
  // Maps URLs can include a viewport (@lat,lon). Only use coordinates for the place itself.
  const data = readSegment(url.pathname);
  const match = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(data);
  if (!match) return null;
  const [lat, lon] = match.slice(1).map(Number);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? {lat,lon} : null;
}
