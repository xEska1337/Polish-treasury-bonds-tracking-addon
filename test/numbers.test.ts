import { isValidDecimalDraft, parseDecimal } from '../src/lib/numbers';

let pass = 0;
const failures: string[] = [];
function eq(name: string, actual: number, expected: number) {
  if (actual === expected) pass++;
  else failures.push(`${name}: expected ${expected}, got ${actual}`);
}
function assert(name: string, condition: boolean) {
  if (condition) pass++;
  else failures.push(name);
}

eq('comma decimal', parseDecimal('87,58'), 87.58);
eq('dot decimal', parseDecimal('87.58'), 87.58);
eq('comma integer', parseDecimal('100,00'), 100);
eq('dot integer', parseDecimal('100.00'), 100);
eq('space thousands + comma', parseDecimal('1 234,56'), 1234.56);
eq('dot thousands + comma', parseDecimal('1.234,56'), 1234.56);
eq('comma thousands + dot', parseDecimal('1,234.56'), 1234.56);
eq('number input', parseDecimal(12.5), 12.5);
eq('empty field', parseDecimal(''), 0);
eq('invalid text', parseDecimal('abc'), 0);
eq('trailing comma', parseDecimal('87,'), 87);
assert('valid draft comma', isValidDecimalDraft('87,'));
assert('valid draft dot', isValidDecimalDraft('87.5'));
assert('rejects two separators', !isValidDecimalDraft('8,7,5'));
assert('rejects letters', !isValidDecimalDraft('8a'));

console.log(`\n${pass} number checks, ${failures.length} failed`);
for (const failure of failures) console.log(`  ✗ ${failure}`);
if (failures.length) process.exitCode = 1;
