import assert from 'node:assert/strict'
import { bookingPeriod } from '../src/lib/calendar.js'

for (const zone of ['Europe/Berlin', 'America/New_York', 'Asia/Tokyo']) {
  process.env.TZ = zone
  const early = new Date(2024, 2, 1, 0, 15)
  assert.deepEqual(bookingPeriod('previous', early), { from: '2024-02-01', to: '2024-02-29' })
  assert.deepEqual(bookingPeriod('month', early), { from: '2024-03-01', to: '2024-03-01' })
  assert.deepEqual(bookingPeriod('previous', new Date(2026, 0, 1)), {
    from: '2025-12-01',
    to: '2025-12-31',
  })
  const sunday = new Date(2026, 2, 29, 23, 45)
  assert.deepEqual(bookingPeriod('today', sunday), { from: '2026-03-29', to: '2026-03-29' })
  assert.deepEqual(bookingPeriod('week', sunday), { from: '2026-03-23', to: '2026-03-29' })
}
