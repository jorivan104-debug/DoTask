'use strict';

/**
 * Lógica pura de las alertas de escritorio (probada en alerts.test.js).
 * El proceso principal consulta `GET /v1/notifications?after=…` cada minuto y
 * muestra como notificación de Windows las alertas nuevas.
 */

/** En el primer arranque solo se muestran las alertas sin leer de las últimas horas. */
const FIRST_RUN_WINDOW_MS = 12 * 60 * 60 * 1000;
/** Nunca más de esta cantidad de golpe (p. ej. tras días sin abrir la app). */
const MAX_AT_ONCE = 4;

function notificationsUrl(apiUrl, after) {
  const url = new URL('/v1/notifications', apiUrl);
  url.searchParams.set('limit', '20');
  if (after) url.searchParams.set('after', after);
  return url.toString();
}

/**
 * Elige qué alertas mostrar y hasta dónde quedó leído.
 * @param {{id:string, createdAt:string, readAt:string|null}[]} items  (más nuevas primero)
 * @param {string|null} lastSeen  ISO de la última alerta ya mostrada
 * @param {number} now
 */
function pickNewAlerts(items, lastSeen, now = Date.now()) {
  const since = lastSeen ? Date.parse(lastSeen) : now - FIRST_RUN_WINDOW_MS;
  const fresh = items
    .filter((n) => Date.parse(n.createdAt) > since)
    .filter((n) => lastSeen || !n.readAt)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const newest = items.reduce(
    (max, n) => (Date.parse(n.createdAt) > Date.parse(max) ? n.createdAt : max),
    lastSeen || new Date(since).toISOString(),
  );
  return { show: fresh.slice(-MAX_AT_ONCE), lastSeen: newest };
}

/** URL de la app para una alerta; solo rutas internas (nunca otro sitio). */
function alertTarget(appUrl, path) {
  try {
    const url = new URL(path || '/', appUrl);
    return url.origin === new URL(appUrl).origin ? url.toString() : appUrl;
  } catch {
    return appUrl;
  }
}

function parseState(raw) {
  try {
    const data = JSON.parse(raw);
    return {
      lastSeen: typeof data.lastSeen === 'string' ? data.lastSeen : null,
      openAtLogin: data.openAtLogin !== false,
    };
  } catch {
    return { lastSeen: null, openAtLogin: true };
  }
}

module.exports = { notificationsUrl, pickNewAlerts, alertTarget, parseState, MAX_AT_ONCE };
