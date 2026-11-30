import { test } from 'node:test'
import assert from 'node:assert/strict'

import type { Prefs } from '../types/index.d.ts'
import { detailText, rowSegs } from '../hooks/row.ts'

const H = 3600_000
const iso = (ms: number) => new Date(ms).toISOString()
const prefs: Prefs = { mode: 'full', style: 'bars', animation: true, sound: false, toasts: true, face: true, lang: 'en' }
const text = (segs: { text: string }[]) => segs.map(s => s.text).join('')
// local 10:00, so "today" in clockTime is the same day in every timezone
const NOW = new Date(2026, 0, 5, 10).getTime()

const row = (over: Partial<Parameters<typeof rowSegs>[0]> = {}) =>
  text(rowSegs({ limit: { kind: 'five_hour', percentUsed: 42, resetsAt: iso(NOW + 2 * H + 13 * 60_000) }, prefs, now: NOW, width: 12, compact: false, ...over }))

test('a full row: label, bar, percent, face, countdown', () => {
  const t = row()
  assert.ok(t.startsWith('5h '))
  assert.ok(t.includes('█'))
  assert.ok(t.includes(' 42%'))
  assert.ok(t.includes('😎')) // 42 % with 44 % of the window gone
  assert.ok(t.endsWith('↻ 2h13m'))
})

test('compact rows drop the bar', () => {
  const t = row({ compact: true })
  assert.equal(t.includes('█') || t.includes('░'), false)
  assert.ok(t.includes('42%'))
  assert.ok(t.includes('↻2h13m'))
})

test('the delta flashes bold, then fades, then leaves', () => {
  const at = (age: number) => rowSegs({ limit: { kind: 'five_hour', percentUsed: 45 }, prefs, now: NOW, width: 12, compact: false, delta: { value: 3, at: NOW - age } }).find(s => s.text === ' +3%')
  assert.equal(at(0)!.bold, true)
  assert.equal(at(2000)!.bold, undefined)
  assert.equal(at(3000)!.dim, true)
  assert.equal(at(5000), undefined)
})

test('the bar glides; with animation off it jumps', () => {
  const motion = { from: 10, to: 90, at: NOW }
  assert.ok(row({ motion, limit: { kind: 'five_hour', percentUsed: 90 } }).includes(' 10%'))
  assert.ok(row({ motion, limit: { kind: 'five_hour', percentUsed: 90 }, prefs: { ...prefs, animation: false } }).includes(' 90%'))
})

test('a party replaces the bar for a moment', () => {
  assert.ok(row({ partyAt: NOW - 500 }).includes('refuelled'))
  assert.equal(row({ partyAt: NOW - 5000 }).includes('refuelled'), false)
  assert.equal(row({ partyAt: NOW - 500, prefs: { ...prefs, animation: false } }).includes('refuelled'), false)
})

test('at 100 % a quip and the countdown replace the bar', () => {
  const t = row({ limit: { kind: 'five_hour', percentUsed: 100, resetsAt: iso(NOW + H) } })
  assert.ok(t.includes('back in 1h00m'))
  assert.equal(t.includes('░'), false)
})

test('the projection warns before the window runs dry', () => {
  const reset = iso(NOW + 3 * H)
  const t = row({ limit: { kind: 'five_hour', percentUsed: 50, resetsAt: reset }, history: { five_hour: [[NOW - H, 20]] } })
  assert.ok(t.includes('⚠ empty ~'))
})

test('compact rows keep the projection, as a short ⚠~time', () => {
  const reset = iso(NOW + 3 * H)
  const t = row({ compact: true, limit: { kind: 'five_hour', percentUsed: 50, resetsAt: reset }, history: { five_hour: [[NOW - H, 20]] } })
  assert.match(t, / ⚠~\d{1,2}:\d{2}/)
  assert.equal(t.includes('empty'), false)
})

test('compact rows give only the weekday when the window runs dry on a later day', () => {
  // 7d: 20 % → 50 % in a day, empty in about 1.7 days, reset in 5 days
  const D = 24 * H
  const t = row({ compact: true, limit: { kind: 'seven_day', percentUsed: 50, resetsAt: iso(NOW + 5 * D) }, history: { seven_day: [[NOW - D, 20]] } })
  assert.match(t, / ⚠~(Sun|Mon|Tue|Wed|Thu|Fri|Sat)$/)
})

test('compact rows say nothing of running out while the window will last', () => {
  // 20 % → 30 % in an hour: 10 %/h, empty in 7 h, after the reset in 3 h
  const t = row({ compact: true, limit: { kind: 'five_hour', percentUsed: 30, resetsAt: iso(NOW + 3 * H) }, history: { five_hour: [[NOW - H, 20]] } })
  assert.equal(t.includes('~'), false)
  assert.equal(t.includes('⚠'), false)
})

test('the face can be switched off', () => {
  assert.equal(/[😎🙂😬🥵💀]/u.test(row({ prefs: { ...prefs, face: false } })), false)
})

test('detailText names reset, rate and a sparkline', () => {
  const t = detailText(
    [{ kind: 'five_hour', percentUsed: 50, resetsAt: iso(NOW + 3 * H) }, { kind: 'seven_day', percentUsed: 10 }],
    { five_hour: [[NOW - H, 20]] },
    NOW,
  )
  assert.ok(t.includes('5h: resets '))
  assert.ok(t.includes('30.0 %/h'))
  assert.ok(t.includes('7d: no reset yet'))
  assert.ok(t.includes('24h '))
})

test('each window sparkline shows its own level, the 7d one too', () => {
  const t = detailText(
    [{ kind: 'five_hour', percentUsed: 20, resetsAt: iso(NOW + H) }, { kind: 'seven_day', percentUsed: 92, resetsAt: iso(NOW + 80 * H) }],
    { five_hour: [[NOW - 2 * H, 10]], seven_day: [[NOW - 2 * 86400_000, 60]] },
    NOW,
  )
  // 7d: 60 % two days ago, 92 % now; the 5h figures stay out of it
  assert.ok(t.includes('7d ····▅·▇'), t)
  // 5h: 10 % two hours back, nothing in between, 20 % now
  assert.ok(t.includes('24h ·····················▂·▂'), t)
})

test('the current reading fills the newest bucket without a sample this hour', () => {
  const t = detailText([{ kind: 'five_hour', percentUsed: 100, resetsAt: iso(NOW + H) }], {}, NOW)
  assert.ok(t.endsWith('·█'), t)
})

test('German: the line and the card switch language', () => {
  const de = { ...prefs, lang: 'de' as const }
  assert.ok(row({ prefs: de, limit: { kind: 'five_hour', percentUsed: 100, resetsAt: iso(NOW + H) } }).includes('weiter in 1h00m'))
  assert.ok(row({ prefs: de, partyAt: NOW - 100 }).includes('frisch aufgetankt'))
  const card = detailText([{ kind: 'seven_day', percentUsed: 1 }], {}, NOW, 'de')
  assert.ok(card.includes('Reset offen'))
})
