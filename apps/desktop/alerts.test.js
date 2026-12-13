'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { notificationsUrl, pickNewAlerts, alertTarget, parseState, MAX_AT_ONCE } = require('./alerts');

const NOW = Date.parse('2026-12-13T12:00:00Z');
const n = (id, iso, readAt = null) => ({ id, createdAt: iso, readAt });

test('pide solo las alertas posteriores a la última vista', () => {
  assert.equal(
    notificationsUrl('https://api.app-sprint.com', '2026-12-13T11:00:00.000Z'),
    'https://api.app-sprint.com/v1/notifications?limit=20&after=2026-12-13T11%3A00%3A00.000Z',
  );
});

test('muestra las nuevas en orden y avanza la marca', () => {
  const items = [n('c', '2026-12-13T11:59:00Z'), n('b', '2026-12-13T11:30:00Z'), n('a', '2026-12-13T10:00:00Z')];
  const { show, lastSeen } = pickNewAlerts(items, '2026-12-13T11:00:00Z', NOW);
  assert.deepEqual(show.map((x) => x.id), ['b', 'c']);
  assert.equal(lastSeen, '2026-12-13T11:59:00Z');
});

test('primer arranque: solo las sin leer de las últimas 12 h', () => {
  const items = [n('leida', '2026-12-13T11:00:00Z', '2026-12-13T11:05:00Z'), n('nueva', '2026-12-13T09:00:00Z'), n('vieja', '2026-12-12T20:00:00Z')];
  const { show } = pickNewAlerts(items, null, NOW);
  assert.deepEqual(show.map((x) => x.id), ['nueva']);
});

test('no inunda la pantalla: máximo unas pocas de golpe', () => {
  const items = Array.from({ length: 10 }, (_, i) => n(`x${i}`, new Date(NOW - i * 60000).toISOString()));
  const { show } = pickNewAlerts(items, '2026-12-13T00:00:00Z', NOW);
  assert.equal(show.length, MAX_AT_ONCE);
  assert.equal(show.at(-1).id, 'x0');
});

test('sin alertas nuevas la marca no retrocede', () => {
  const { show, lastSeen } = pickNewAlerts([], '2026-12-13T11:00:00Z', NOW);
  assert.equal(show.length, 0);
  assert.equal(lastSeen, '2026-12-13T11:00:00Z');
});

test('al tocar una alerta solo abre rutas de DoTask', () => {
  const app = 'https://dotaskweb.app-sprint.com';
  assert.equal(alertTarget(app, '/workspaces/w/mi-dia'), `${app}/workspaces/w/mi-dia`);
  assert.equal(alertTarget(app, 'https://evil.example/x'), app);
});

test('estado guardado tolerante a archivos dañados', () => {
  assert.deepEqual(parseState('{"lastSeen":"2026-12-13T00:00:00Z"}'), { lastSeen: '2026-12-13T00:00:00Z', openAtLogin: true });
  assert.deepEqual(parseState('no-json'), { lastSeen: null, openAtLogin: true });
});
