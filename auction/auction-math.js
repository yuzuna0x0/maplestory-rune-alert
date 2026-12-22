"use strict";
// 정수로 분자와 분모를 유지하고 마지막 표시 단계에서만 반올림한다.
// rate100은 1억당 메포에 100을 곱한 정수다.
const HUNDRED_MILLION = 100000000n;
const scale = HUNDRED_MILLION * 100n;

function calculate({price, qty, times, rate100, home, actual}) {
  const count = qty * times;
  const local = home === null ? null : home * count;
  const each = price * qty;
  const base = each * times;
  const feeDen = 10n * scale;
  const minimum = each * rate100 <= 10n * feeDen;
  const feeNum = actual !== null ? actual * feeDen :
    minimum ? 10n * feeDen : each * rate100;
  const den = 10n * rate100;
  const extra = feeNum * times;
  const total = base * den + extra;
  const diff = local === null ? null : local * den - total;
  let maxPrice = null;
  if (local !== null) {
    // 동률 제외. 최소 관세와 비례 관세 조건을 모두 만족하는 정수 상한.
    const afterMin = local * rate100 - 10n * scale * times;
    const a = afterMin > 0n ? (afterMin - 1n) / rate100 : 0n;
    const b = (local * 10n - 1n) / 11n;
    maxPrice = a < b ? a : b;
  }
  return {count, base, local, minimum, feeNum, feeDen, den, extra, total, diff, maxPrice};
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

function fraction(n,d,places=2) {
  const factor=10n**BigInt(places), scaled=rounded(n*factor,d);
  const frac=String(scaled%factor).padStart(places,'0').replace(/0+$/,'');
  return fmt(scaled/factor)+(frac ? '.'+frac : '');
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

function money(n,d=1n) {
  if(n>0n && n*100n<d) return '0.01메소 미만';
  if(n<d && n>0n) return '약 '+fraction(n,d)+'메소';
  return (n%d?'약 ':'')+korean(rounded(n,d))+'메소';
}
