"use strict";
(() => {
  const root = document.getElementById("auctionPanel");
  const mascots = root.querySelectorAll(".auction-mascot");
  const el = byId;
  const put = (id, text) => { el(id).textContent = text; };
  const value = id => el(id).value.trim();
  const rateKey = 'mapleAuctionRate.v1';
  let rateSaved = false;
  let rateEdited = false;
  let storageFailed = false;

  function loadRate() {
    try {
      const saved = localStorage.getItem(rateKey);
      if (saved && saved.length <= 14 && decimal(saved, 100n)) {
        el('rate').value = saved;
        rateSaved = true;
      }
    } catch { storageFailed = true; }
  }

  function saveRate() {
    if (!decimal(value('rate'), 100n)) return;
    try {
      localStorage.setItem(rateKey, value('rate'));
      rateSaved = true;
      storageFailed = false;
    } catch { storageFailed = true; }
  }

  function note(id,text,error=false) {
    put(id,text);
    el(id).classList.toggle('error',error);
  }

  function flag(id,invalid) {
    el(id).setAttribute('aria-invalid',String(!!invalid));
  }

  function marketStatus(rate) {
    const quote = rate ? '10메포 ≈ '+fmt(rounded(10n*scale,rate))+'메소' : '시세는 0보다 크게 소수 둘째 자리까지 입력하세요.';
    note('quote',quote,!rate);
    flag('rate',!rate);
    el('typeHint').hidden = !rate;
    put('typeHint',storageFailed?'이번 창에만 적용':rateSaved?'저장한 시세':value('rate')===el('rate').defaultValue?'기본값 · 직접 수정 가능':'직접 입력');
  }

  function showCost(id,n,d=1n,precise=false) {
    const out=el(id);
    out.classList.remove('best');
    if (n===null) { out.textContent='—';out.title='';return; }
    const unit=document.createElement('small');
    unit.textContent='메소';
    const priceText = precise ? fraction(n, d, 4) : n % d ? "약 " + fmt(rounded(n, d)) : fmt(n / d);
    out.replaceChildren(priceText + " ", unit);
    out.title=money(n,d);
  }

  function verdict(state,amount,limit) {
    el('verdict').dataset.state=state;
    const pose = state==='gain' || state==='loss' ? state : 'rest';
    for (const image of mascots) image.hidden = image.dataset.pose !== pose;
    put('basis',state==='equivalent'?'내 월드 환산 단가':state==='same'?'두 월드 모두':'타 월드 구매 시');
    put('difference',amount);
    put('limit',limit);
  }

  function display() {
    const price=priceOf(value('away')), home=priceOf(value('home'));
    const qty=digits(value('qty')), times=digits(value('times'));
    const rate100=decimal(value('rate'),100n);
    const actual=digits(value('actual'));
    const invalidFee=!!value('actual') && (actual===null || actual<10n);
    const count=qty && times ? qty*times : null;

    for (const [id,n] of [['home',home],['away',price]]) {
      const invalid=!!value(id) && !n;
      flag(id,invalid);
      const hint=n && count ? (count>1n?'총 ':'') + korean(n*count)+'메소' : '';
      note(id+'Hint', invalid?'단가 형식과 단위를 확인하세요.':hint,invalid);
    }
    flag('qty',!qty); flag('times',!times);
    note('count',count?'총 '+fmt(count)+'개 · '+fmt(qty)+'개씩 '+fmt(times)+'회 결제':'수량과 횟수에 1 이상의 정수를 입력하세요.',!count);
    marketStatus(rate100);
    flag('actual',invalidFee);
    note('actualHint',invalidFee?'관세는 10메포 이상의 정수로 입력하세요.':
      actual?'입력한 메포를 결제 횟수만큼 적용합니다.':'타 월드 단가나 수량을 바꾸면 예상 관세로 돌아갑니다.',invalidFee);
    note('threshold',rate100?'1회 결제액이 '+fmt(100n*scale/rate100)+'메소 이하면 최소 관세 10메포가 적용됩니다.':'메포 시세를 확인하세요.');
    const equivalent = !value('home') && !!price && !!count && !!rate100 && !invalidFee;
    el('localLabel').parentElement.querySelector('use').setAttribute('href',equivalent?'#i-world':'#i-home');
    el('totalLabel').parentElement.querySelector('use').setAttribute('href',equivalent?'#i-coin':'#i-world');
    put('localLabel',equivalent?'타 월드 매물 총액':'내 월드 최종 구매가');
    put('totalLabel',equivalent?'관세 포함 실구매가':'타 월드 최종 구매가');
    showCost('local',equivalent ? price*count : home && count ? home*count : null);
    put('base',price && count ? fmt(price*count)+'메소' : '—');
    put('feeLabel',actual!==null && !invalidFee?'입력 관세 합계':'예상 관세');
    put('feeFormula','');
    if (!price || !count || !rate100 || invalidFee) {
      showCost('total',null);
      for (const id of ['feeAmount','extra','unit']) put(id,'—');
      const msg=invalidFee?'결제창 관세를 확인하세요.':
        !rate100?'메포 시세를 입력하세요.':!count?'수량과 결제 횟수를 확인하세요.':
        value('away')?'타 월드 단가를 확인하세요.':
        '타 월드 단가를 입력해 보세요.';
      verdict('idle',msg,'단가에 1억 5천만 또는 1.5억처럼 입력할 수 있어요.');
      return;
    }
    const r=calculate({price,qty,times,rate100,home,actual});
    const feeStr=fraction(r.feeNum*times,r.feeDen,4)+'메포';
    const roundedTie = r.diff !== null && r.diff !== 0n && rounded(r.total,r.den) === r.local;
    showCost('total',r.total,r.den,roundedTie);
    put('feeAmount',feeStr);
    if (r.minimum && actual===null) {
      put('feeLabel','최소 관세');
      if (times>1n) put('feeFormula','10메포 × '+fmt(times)+'회 = ');
    }
    put('extra',money(r.extra,r.den));
    el('total').title=fraction(r.total,r.den)+'메소';
    const unitDen=r.den*r.count;
    const unitText=fraction(r.total,unitDen)+'메소';
    put('unit',unitText);
    if (equivalent) {
      verdict('equivalent',(r.total%unitDen?'약 ':'')+unitText,
        '관세 '+feeStr+'를 메소로 환산해 포함했어요.');
      return;
    }
    if (!home) {
      verdict('idle','내 월드 단가를 확인하세요.','타 월드 실질 단가 '+unitText);
      return;
    }
    const cap=r.maxPrice/r.count;
    const limit=actual?'결제창 관세 '+fmt(actual)+'메포 × '+fmt(times)+'회 적용':
      cap>0n?'타 월드 단가가 '+fmt(cap)+'메소 이하면 이득이에요.':'타 월드가 더 저렴해지는 단가가 없어요.';
    if (r.diff===0n) {
      verdict('same','같은 가격',limit);
      return;
    }
    const gain=r.diff>0n, gap=gain?r.diff:-r.diff;
    const diffStr=gap<r.den?money(gap,r.den):(gap%r.den?'약 ':'')+fmt(rounded(gap,r.den))+'메소';
    el(gain?'total':'local').classList.add('best');
    verdict(gain?'gain':'loss',diffStr+(gain?' 이득':' 손해'),limit);
  }

  function reset(example) {
    const fields={home:example?'5,000':'',away:example?'1,000':'',qty:example?'100':'1',times:'1',actual:''};
    for (const [id,text] of Object.entries(fields)) el(id).value=text;
    el('exampleMark').hidden=!example;
    display();
    if (!example) el('home').focus();
  }

  // 유효한 자릿수 구분자만 편집 중에 뺀다. 잘못 붙여 넣은 1,2 등을 12로 바꾸지 않는다.
  function ungroupForEdit(input) {
    if (!input.value.includes(',')) return;
    const text = input.value.trim();
    const parsed = input.id==='rate' ? decimal(text,100n) :
      input.id==='home'||input.id==='away' ? priceOf(text) : digits(text);
    if (parsed===null) return;
    const caret = input.value.slice(0,input.selectionStart).replaceAll(',','').length;
    input.value = input.value.replaceAll(',','');
    input.setSelectionRange(caret,caret);
  }

  for (const box of root.querySelectorAll('.amount')) box.onclick=()=>box.querySelector('input').focus();
  for (const input of root.querySelectorAll('input')) {
    input.autocomplete='off';
    input.spellcheck=false;
    input.addEventListener('focus',()=>{
      ungroupForEdit(input);
      // 클릭한 위치에서는 바로 수정하고, Tab이나 Enter로 이동하면 전체를 선택한다.
      if (!input.matches(':active')) input.select();
    });
    input.addEventListener('input',event=>{
      if (!event.isComposing && (event.inputType==='insertFromPaste' || event.data?.length>1)) {
        ungroupForEdit(input);
      }
      if (input.id==='rate') {
        rateSaved=false;
        rateEdited=true;
      } else {
        el('exampleMark').hidden=true;
        if (input.id==='qty'||input.id==='away') el('actual').value='';
      }
      display();
    });
    input.addEventListener('blur',()=>{
      const n=digits(input.value.trim());
      if (n!==null && fmt(n).length<=input.maxLength) input.value=fmt(n);
      if (input.id==='rate' && rateEdited) {
        saveRate();
        rateEdited=false;
        marketStatus(decimal(value('rate'),100n));
      }
    });
    input.addEventListener('keydown',event=>{
      if (event.key!=='Enter'||event.isComposing) return;
      event.preventDefault();

      const next={rate:'home',home:'away',away:'qty',qty:'times'}[input.id];
      if (next) el(next).focus(); else input.blur();
    });
  }
  el('swap').onclick=()=>{
    [el('qty').value,el('times').value]=[el('times').value,el('qty').value];
    el('actual').value='';
    display();
  };
  el('sample').onclick=()=>reset(true);
  el('clear').onclick=()=>reset(false);
  window.addEventListener('pagehide',()=>{ if(rateEdited) saveRate(); });
  loadRate();
  display();
})();
