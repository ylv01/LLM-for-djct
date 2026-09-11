import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  supplementSymbols,
  supplementFutures,
} from '../lib/futures-supplement.mjs';
import { analyze } from '../lib/market-engine.mjs';

const asset = () => ({
  id: 'CUZL.SHF',
  market: '商品期货',
  source: 'company',
  bars: [
    {
      date: '2026-07-22',
      open: 100,
      high: 110,
      low: 90,
      close: 105,
      volume: 1000,
      openInterest: null,
      symbol: '',
    },
    {
      date: '2026-07-23',
      open: 105,
      high: 115,
      low: 95,
      close: 110,
      volume: null,
      openInterest: null,
      symbol: '',
    },
  ],
});
const incoming = () => ({
  CU0: asset().bars.map((b, i) => ({
    ...b,
    volume: 1000 + i * 100,
    hold: 2000 + i * 100,
  })),
});
test('fill only missing futures fields after same-date OHLC and existing-field agreement', () => {
  const original = asset();
  const result = supplementFutures(original, incoming());
  assert.equal(original.bars[1].volume, null);
  assert.equal(result.bars[0].volume, 1000);
  assert.equal(result.bars[1].volume, 1100);
  assert.equal(result.bars[1].openInterest, 2100);
  assert.equal(result.bars[1].close, 110);
  assert.match(result.bars[1].fieldSources.openInterest, /symbol=CU0/);
  assert.equal(result.supplementation.volume, 1);
  assert.equal(result.supplementation.openInterest, 2);
  assert.ok(Math.abs(analyze(result.bars).oiChange - 5) < 1e-9);
});
test('mismatch, different date, missing OHLC or request failure cannot silently fill fields', () => {
  for (const field of ['close', 'volume']) {
    const data = incoming();
    data.CU0[0][field] += 1;
    const result = supplementFutures(asset(), data);
    assert.equal(result.bars[0].openInterest, null);
    assert.ok(result.supplementation.conflicts > 0);
    assert.ok(!result.notes.some((note) => /量价核对不一致|补充数据/.test(note)));
  }
  const data = incoming();
  data.CU0[0].date = '2026-07-21';
  assert.equal(supplementFutures(asset(), data).bars[0].openInterest, null);
  assert.equal(
    supplementFutures(asset(), incoming(), { CU0: 'Timeout' }).bars[1].volume,
    null,
  );
  const noHigh = asset();
  noHigh.bars[0].high = null;
  assert.equal(
    supplementFutures(noHigh, incoming()).bars[0].openInterest,
    null,
  );
});
test('stocks stay on company data and existing futures fields including zero stay unchanged', () => {
  const stock = { ...asset(), id: '000001', market: 'A股' };
  assert.equal(supplementFutures(stock, incoming()), stock);
  assert.deepEqual(supplementSymbols([stock]), []);
  const full = asset();
  full.bars.forEach((b) => {
    b.openInterest = 0;
    b.volume = 0;
  });
  assert.deepEqual(supplementFutures(full, incoming()).bars, full.bars);
  assert.deepEqual(supplementSymbols([full]), []);
});
test('concrete contracts take priority and interest growth excludes roll or provider changes', () => {
  const concrete = asset();
  concrete.id = 'IF00.CFE';
  concrete.market = '股指期货';
  concrete.bars[0].symbol = 'IF2607';
  concrete.bars[1].symbol = 'IF2608';
  assert.deepEqual(supplementSymbols([concrete]), ['IF2607', 'IF2608']);
  const data = incoming().CU0;
  const merged = supplementFutures(concrete, { IF2607: data, IF2608: data });
  assert.equal(analyze(merged.bars).oiChange, null);
  const changed = supplementFutures(asset(), incoming());
  delete changed.bars[0].openInterestBasis;
  assert.equal(analyze(changed.bars).oiChange, null);
});
