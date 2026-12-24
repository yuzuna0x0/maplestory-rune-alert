"use strict";
// 정수로 분자와 분모를 유지하고 마지막 표시 단계에서만 반올림한다.
// rate100은 1억당 메포에 100을 곱한 정수다.
const HUNDRED_MILLION = 100000000n;
const scale = HUNDRED_MILLION * 100n;

// 게임에서 확인한 방식대로 결제 건마다 메포 소수점을 버린 뒤 최소 1메포를 적용한다.
function estimatedFee(each, rate100) {
  const points = each * rate100 / (10n * scale);
  return points > 1n ? points : 1n;
}
function minFeeThreshold(rate100) { return (20n * scale - 1n) / rate100; }

// 같은 결제를 반복하면 양쪽 비용이 함께 늘어나므로 한 번의 결제만 비교한다.
function maxAwayUnit(home, qty, rate100, actual) {
  let low = 0n, high = home;
  const budget = home * qty * rate100;
  while (low < high) {
    const mid = (low + high + 1n) / 2n;
    const each = mid * qty;
    const fee = actual ?? estimatedFee(each, rate100);
    if (each * rate100 + fee * scale < budget) low = mid;
    else high = mid - 1n;
  }
  return low;
}

function calculate({price, qty, times, rate100, home, actual}) {
  const cap = home === null ? null : maxAwayUnit(home, qty, rate100, actual);
  // 타 월드 단가를 비운 경우에만 상한가로 매물 총액과 관세를 계산한다.
  const unitPrice = price ?? cap;
  if (!unitPrice) return null;
  const count = qty * times;
  const local = home === null ? null : home * count;
  const each = unitPrice * qty;
  const base = each * times;
  const feeDen = 10n * scale;
  const points = actual ?? estimatedFee(each, rate100);
  const minimum = points === 1n;
  const feeNum = points * feeDen;
  const den = 10n * rate100;
  const extra = feeNum * times;
  const total = base * den + extra;
  const diff = local === null ? null : local * den - total;
  const maxPrice = cap === null ? null : cap * count;
  return {count, base, local, minimum, feeNum, feeDen, den, extra, total, diff, cap, maxPrice};
}

function digits(s) {
  return /^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)$/.test(s) ? BigInt(s.replaceAll(',','')) : null;
}

function decimal(s, unit) {
  const parts = s.split('.');
  const n = digits(parts[0]);
  if(n === null || parts.length > 2) return null;
  if(parts.length === 1) return n * unit;
  if(!/^\d{1,12}$/.test(parts[1])) return null;
  const denom = 10n ** BigInt(parts[1].length);
  const frac = BigInt(parts[1]) * unit;
  return frac % denom ? null : n * unit + frac / denom;
}

function priceOf(s) {
  s = s.trim().replace(/메소$/, '').trim().replace(/\s*([조억만천백십])\s*/g,'$1');
  if(!s) return null;
  const units = {'조':1000000000000n,'억':100000000n,'만':10000n,'':1n};
  const small = {'천':1000n,'백':100n,'십':10n,'':1n};
  let sum = 0n, prev = null;
  while(s) {
    const match = /^([^조억만]*)([조억만]|$)/.exec(s);
    if(!match || !match[0]) return null;
    const [,part,key] = match, unit = units[key];
    s = s.slice(match[0].length);
    // 소수 단위로 끝내거나 더 작은 단위를 이어 쓴다. 둘을 겹쳐 더하지 않는다.
    if(s && part.includes('.')) return null;
    if(prev !== null && unit >= prev) return null;
    let val = decimal(part,unit);
    if(val === null) {
      if(!part || !/[천백십]/.test(part)) return null;
      let tail = part, before = 10000n;
      val = 0n;
      while(tail) {
        const m = /^(\d*)([천백십]|$)/.exec(tail);
        if(!m || !m[0]) return null;
        if(m[2] && !/^[1-9]?$/.test(m[1])) return null;
        const amount = BigInt(m[1] || 1) * small[m[2]];
        // 1천234는 허용하되, 1천9999처럼 앞 단위의 자릿수를 넘으면 거부한다.
        if(amount >= before) return null;
        before = small[m[2]];
        val += amount * unit;
        tail = tail.slice(m[0].length);
      }
    }
    if(prev !== null && val >= prev) return null;
    sum += val;
    prev = unit;
  }
  return sum > 0n ? sum : null;
}
const fmt = n => n.toLocaleString('ko-KR');
const rounded = (n,d) => (n + d/2n)/d;

function roundedText(n,d,format=fmt) {
  return (n%d?'약 ':'')+format(rounded(n,d));
}

function korean(n) {
  if (n >= 10n ** 52n) return fmt(n);
  if(n===0n) return '0';
  const groups=[];
  for(const unit of ['','만','억','조','경','해','자','양','구','간','정','재','극']) {
    if(n%10000n) groups.unshift(fmt(n%10000n)+unit);
    n/=10000n;
    if(!n) break;
  }
  return groups.join(' ');
}

function money(n,d=1n,format=korean) {
  if(n>0n && n<d) return '1메소 미만';
  return roundedText(n,d,format)+'메소';
}
