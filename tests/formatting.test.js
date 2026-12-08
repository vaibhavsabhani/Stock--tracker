import test from 'node:test';
import assert from 'node:assert';
import {
  formatINR,
  formatIndianNumber,
  formatCompactNumber,
  formatPriceChange,
  formatISTTime
} from '../src/utils/formatting.js';

test('Formatting - INR Currency formatting', () => {
  assert.strictEqual(formatINR(1420.5), '₹1,420.50');
  assert.strictEqual(formatINR(12.3), '₹12.30');
  assert.strictEqual(formatINR(0), '₹0.00');
  assert.strictEqual(formatINR(-500.75), '-₹500.75');
  assert.strictEqual(formatINR(1000000), '₹10,00,000.00');
  assert.strictEqual(formatINR(null), '—');
  assert.strictEqual(formatINR(undefined), '—');
  assert.strictEqual(formatINR('invalid'), '—');
});

test('Formatting - Indian Number formatting (Lakhs & Crores grouping)', () => {
  assert.strictEqual(formatIndianNumber(1234567), '12,34,567');
  assert.strictEqual(formatIndianNumber(100000), '1,00,000');
  assert.strictEqual(formatIndianNumber(10000000), '1,00,00,000');
  assert.strictEqual(formatIndianNumber(500), '500');
  assert.strictEqual(formatIndianNumber(null), '—');
});

test('Formatting - Compact Number formatting (Cr, L, K)', () => {
  assert.strictEqual(formatCompactNumber(14500000, 'indian'), '1.45 Cr');
  assert.strictEqual(formatCompactNumber(253000, 'indian'), '2.53 L');
  assert.strictEqual(formatCompactNumber(15000, 'indian'), '15.0 K');
  assert.strictEqual(formatCompactNumber(500, 'indian'), '500');
  assert.strictEqual(formatCompactNumber(0, 'indian'), '—');
  assert.strictEqual(formatCompactNumber(1500000, 'standard'), '1.50M');
  assert.strictEqual(formatCompactNumber(2500000000, 'standard'), '2.50B');
});

test('Formatting - Price Change formatting', () => {
  // Positive change
  const pos = formatPriceChange(12.30, 0.87);
  assert.strictEqual(pos.direction, 'up');
  assert.strictEqual(pos.sign, '+');
  assert.strictEqual(pos.changeText, '+₹12.30');
  assert.strictEqual(pos.percentText, '+0.87%');
  assert.strictEqual(pos.fullText, '+₹12.30 (+0.87%)');
  assert.strictEqual(pos.badgeClass, 'price-up');

  // Negative change
  const neg = formatPriceChange(-12.30, -0.87);
  assert.strictEqual(neg.direction, 'down');
  assert.strictEqual(neg.sign, '-');
  assert.strictEqual(neg.changeText, '-₹12.30');
  assert.strictEqual(neg.percentText, '-0.87%');
  assert.strictEqual(neg.fullText, '-₹12.30 (-0.87%)');
  assert.strictEqual(neg.badgeClass, 'price-down');

  // Zero change
  const zero = formatPriceChange(0, 0);
  assert.strictEqual(zero.direction, 'neutral');
  assert.strictEqual(zero.sign, '');
  assert.strictEqual(zero.changeText, '₹0.00');
  assert.strictEqual(zero.percentText, '0.00%');
  assert.strictEqual(zero.fullText, '₹0.00 (0.00%)');
  assert.strictEqual(zero.badgeClass, 'price-neutral');
});

test('Formatting - IST Time formatting', () => {
  // UTC: 2026-09-24T05:12:30.000Z -> IST: 10:42:30 AM IST (UTC + 5:30)
  const d = new Date('2026-09-24T05:12:30.000Z');
  const formatted = formatISTTime(d);
  assert.ok(formatted.includes('10:42:30 AM') || formatted.includes('10:42:30 am') || formatted.includes('IST'));
});
