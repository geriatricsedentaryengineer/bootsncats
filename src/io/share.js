/**
 * @fileoverview Shareable links: the whole beat (sequencer grid, hum line, typed beat, kit,
 * performer, custom sounds) is encoded into the URL hash — no server needed.
 */

function toBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function encodeState(state) {
  return toBase64Url(new TextEncoder().encode(JSON.stringify(state)));
}

export function decodeState(str) {
  return JSON.parse(new TextDecoder().decode(fromBase64Url(str)));
}

export function buildShareUrl(state) {
  const url = new URL(window.location.href);
  url.hash = `s=${encodeState(state)}`;
  return url.toString();
}

export function readHashState() {
  try {
    const h = window.location.hash || '';
    if (!h.startsWith('#s=')) return null;
    return decodeState(h.slice(3));
  } catch (_) {
    return null;
  }
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (_) {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (_) {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}
