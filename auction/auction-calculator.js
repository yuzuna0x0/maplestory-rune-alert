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
    const quote = rate ? '1메포 ≈ '+fmt(rounded(scale,rate))+'메소' : '시세는 0보다 크게 소수 둘째 자리까지 입력하세요.';
    note('quote',quote,!rate);
    flag('rate',!rate);
    el('typeHint').hidden = !rate;
    put('typeHint','직접 입력');
  }

  function showCost(id,n,d=1n) {
    const out=el(id);
    out.classList.remove('best');
    if (n===null) { out.textContent='—';out.title='';return; }
    const unit=document.createElement('small');
    unit.textContent='메소';
    out.replaceChildren(roundedText(n,d) + " ", unit);
    out.title=money(n,d);
  }

  function verdict(state,amount,limit) {
    el('verdict').dataset.state=state;
    const pose = state==='gain' || state==='loss' ? state : 'rest';
    for (const image of mascots) image.hidden = image.dataset.pose !== pose;
    put('basis',state==='cap'?'필요 할인율':state==='equivalent'?'내 월드 환산 단가':state==='same'?'두 월드 모두':'타 월드 구매 시');
    put('difference',amount);
    put('limit',limit);
  }

  function requiredDiscount(home, cap) {
    if (cap === 0n) return '—';
    // 올림으로 100%가 되면 1메소 매물도 구별할 수 있도록 자릿수를 늘린다.
    let unit = 10n;
    while (cap * 100n * unit < home) unit *= 10n;
    const percent = ((home - cap) * 100n * unit + home - 1n) / home;
    const fraction = String(percent % unit).padStart(String(unit).length - 1, '0');
    return (percent / unit) + '.' + fraction + '%';
  }

  function renderMinTable(rate) {
    const body=el('minimumRows');
    body.replaceChildren();
    if(!rate) {put('minimumInfo','유효한 메포 시세를 입력하세요.');return;}
    const threshold=minFeeThreshold(rate);
    const end=(threshold*rate+scale)/rate;
    put('minimumInfo','낱개 1회 기준 · 1메포 ≈ '+fmt(rounded(scale,rate))+'메소 · 타섭 '+fmt(threshold)+'메소까지 추정');
    const zeroHome=scale/rate+1n;
    const candidates=[zeroHome+1n,50000n,75000n,100000n,150000n,200000n,300000n,400000n,500000n,600000n,700000n,800000n,900000n,1000000n,end];
    const rows=[zeroHome,...new Set(candidates.filter(x=>x>zeroHome&&x<=end))].sort((a,b)=>a<b?-1:1);
    for(const home of rows){
      const row=document.createElement('tr');
      const max=(home*rate-scale-1n)>0n?(home*rate-scale-1n)/rate:0n;
      const cap=max<threshold?max:threshold;
      const discountText = requiredDiscount(home, cap);
      for(const [i,text] of [home===zeroHome?'0~'+fmt(home):fmt(home),cap===1n?'1 메소':cap>1n?fmt(cap)+' 이하':'사지 마삼;;;',discountText].entries()){
        const cell=document.createElement(i===0?'th':'td');
        if(i===0)cell.scope='row';
        if(i===1)cell.className=cap>0n?'min-cap':'min-no-gain';
        if(i===2)cell.className='min-discount';
        cell.textContent=text;row.append(cell);
      }
      body.append(row);
    }
  }

  function display() {
    const price=priceOf(value('away')), home=priceOf(value('home'));
    const qty=digits(value('qty')), times=digits(value('times'));
    const rate100=decimal(value('rate'),100n);
    const actual=digits(value('actual'));
    const invalidFee=!!value('actual') && (actual===null || actual<1n);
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
    note('actualHint',invalidFee?'관세는 1메포 이상의 정수로 입력하세요.':
      actual?'입력한 메포를 결제 횟수만큼 적용합니다.':'타 월드 단가나 수량을 바꾸면 예상 관세로 돌아갑니다.',invalidFee);
    note('threshold',rate100?'1회 결제액 '+fmt(minFeeThreshold(rate100))+'메소까지 1메포 예상 · 메포 소수점 버림':'메포 시세를 확인하세요.');
    renderMinTable(rate100);
    const ready = !!count && !!rate100 && !invalidFee;
    const equivalent = ready && !value('home') && !!price;
    const capOnly = ready && !!home && !value('away');
    el('localLabel').parentElement.querySelector('use').setAttribute('href',equivalent?'#i-world':'#i-home');
    el('totalLabel').parentElement.querySelector('use').setAttribute('href',equivalent?'#i-coin':'#i-world');
    put('localLabel',capOnly?'내 월드 단가':equivalent?'타 월드 매물 총액':'내 월드 최종 구매가');
    put('totalLabel',capOnly?'타 월드 구매 상한가':equivalent?'관세 포함 실구매가':'타 월드 최종 구매가');
    put('auctionDetailTitle',capOnly?'상한가 기준 계산':'타 월드 계산 상세');
    showCost('local',capOnly ? home : equivalent ? price*count : home && count ? home*count : null);
    put('base',price && count ? fmt(price*count)+'메소' : '—');
    put('feeLabel',actual!==null && !invalidFee?'입력 관세 합계':'예상 관세');
    put('feeFormula','');
    const r = ready && (price || capOnly) ? calculate({price,qty,times,rate100,home,actual}) : null;
    if (!r) {
      showCost('total',null);
      for (const id of ['feeAmount','extra','unit']) put(id,'—');
      if (capOnly) {
        verdict('unavailable','사지 마삼;;;','개당 1메소에 사도 관세를 더하면 이득이 없어요.');
        return;
      }
      const msg=invalidFee?'결제창 관세를 확인하세요.':
        !rate100?'메포 시세를 입력하세요.':!count?'수량과 결제 횟수를 확인하세요.':
        value('away')?'타 월드 단가를 확인하세요.':
        value('home')?'내 월드 단가를 확인하세요.':
        '내 월드 또는 타 월드 단가를 입력해 보세요.';
      verdict('idle',msg,'단가에 1억 5천만 또는 1.5억처럼 입력할 수 있어요.');
      return;
    }
    if (capOnly) put('base',fmt(r.base)+'메소');
    const feeStr=roundedText(r.feeNum*times,r.feeDen)+'메포';
    if (capOnly) {
      showCost('total',r.cap);
      el('total').classList.add('best');
    } else {
      showCost('total',r.total,r.den);
    }
    put('feeAmount',feeStr);
    if (r.minimum && actual===null) {
      put('feeLabel','최소 관세');
      if (times>1n) put('feeFormula','1메포 × '+fmt(times)+'회 = ');
    }
    put('extra',money(r.extra,r.den));
    const unitText=money(r.total,r.den*r.count,fmt);
    put('unit',unitText);
    if (capOnly) {
      const basis = actual ? '입력 관세 기준 · ' : '';
      verdict('cap',requiredDiscount(home,r.cap),basis+'개당 '+fmt(r.cap)+'메소 이하면 이득이에요.');
      return;
    }
    if (equivalent) {
      verdict('equivalent',unitText,
        '관세 '+feeStr+'를 메소로 환산해 포함했어요.');
      return;
    }
    if (!home) {
      verdict('idle','내 월드 단가를 확인하세요.','타 월드 실질 단가 '+unitText);
      return;
    }
    const cap=r.cap;
    const limit=actual?'결제창 관세 '+fmt(actual)+'메포 × '+fmt(times)+'회 적용':
      cap>0n?'타 월드 단가가 '+fmt(cap)+'메소 이하면 이득이에요.':'타 월드가 더 저렴해지는 단가가 없어요.';
    if (r.diff===0n) {
      verdict('same','같은 가격',limit);
      return;
    }
    const gain=r.diff>0n, gap=gain?r.diff:-r.diff;
    const diffStr=money(gap,r.den,fmt);
    el(gain?'total':'local').classList.add('best');
    verdict(gain?'gain':'loss',diffStr+(gain?' 이득':' 손해'),limit);
  }

  function reset(example) {
    const fields={home:example?'5,000':'',away:example?'1,000':'',qty:example?'100':'1',times:'1',actual:''};
    for (const [id,text] of Object.entries(fields)) el(id).value=text;
    if (!example) {
      el('rate').value=el('rate').defaultValue;
      rateEdited=false;
      saveRate();
    }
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
