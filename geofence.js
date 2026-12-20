"use strict";
const MAX_FIX_AGE = 60_000;
function distance(lat1, lng1, lat2, lng2) {
  const rad = x => x * Math.PI / 180;
  const h = Math.sin(rad(lat2-lat1)/2)**2 + Math.cos(rad(lat1))*Math.cos(rad(lat2))*Math.sin(rad(lng2-lng1)/2)**2;
  return 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0,h))));
}
function radiusOf(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 30 && n <= 300 ? n : null;
}
function fix(body, radius, now = Date.now()) {
  const {lat,lng,acc,fix_at} = body;
  if (![lat,lng,acc,fix_at].every(x => typeof x === "number" && Number.isFinite(x)) || Math.abs(lat)>90 || Math.abs(lng)>180 || (lat===0 && lng===0) || acc<=0)
    return {error:"A valid live GPS reading is required. Enable location access and try again."};
  if (fix_at < now-MAX_FIX_AGE || fix_at > now+15_000) return {error:"Your GPS reading is expired. Get a fresh location and try again."};
  const cap = Math.min(50, radius/2);
  if (acc > cap) return {error:"GPS accuracy is too low (±"+Math.round(acc)+" m). Move near a window and retry; required accuracy is ±"+cap+" m or better."};
  return {lat,lng,acc};
}
function verify(body, session, now = Date.now()) {
  const radius = radiusOf(session.geo_radius);
  if (session.geo_lat == null || session.geo_lng == null || !radius) return {error:"This older session has no locked location. Ask the CR to open a new session."};
  const f = fix(body,radius,now);
  if (f.error) return f;
  const metres = distance(f.lat,f.lng,session.geo_lat,session.geo_lng);
  // Accuracy never expands the allowed radius.
  if (metres > radius) return {error:"Outside the allowed attendance area. You are approximately "+Math.round(metres)+" m away; the allowed radius is "+radius+" m.",far:true};
  return {distance:metres,accuracy:f.acc};
}
module.exports = {distance,radiusOf,fix,verify};
