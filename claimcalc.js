// 실손 청구 계산 — 아티팩트 "숨은 보험금 찾기"(FP 내부용)에서 그대로 옮김. 고객용 사이트에서 재사용
(function(root){
  const GENS = {
    g1: {label:'1세대 (~2009.09)', period:'2009년 9월 이전', ded:{의원:5000,병원:5000,종합병원:5000,약국:5000}, desc:'통원 5,000원 정액 공제 · 입원 전액', out:(paid,d)=>paid-d, inp:paid=>paid, dental:false, rate:'공제 후 100%'},
    g2: {label:'2세대 (2009.10~2013.03)', period:'2009.10~2013.03', ded:{의원:5000,병원:10000,종합병원:10000,약국:8000}, desc:'의원 5,000 · 병원 10,000 · 약국 8,000 공제 후 90%', out:(paid,d)=>(paid-d)*0.9, inp:paid=>paid*0.9, dental:true, rate:'급여 90%'},
    g3: {label:'2세대 후기 (2013.04~2017.03)', period:'2013.04~2017.03', ded:{의원:5000,병원:10000,종합병원:10000,약국:8000}, desc:'2세대와 같은 공제 기준으로 계산 · 공제 후 90% (자기부담 20% 선택형은 약관 확인)', out:(paid,d)=>(paid-d)*0.9, inp:paid=>paid*0.9, dental:true, rate:'급여 90%'},
    g35:{label:'3세대 (2017.04~2021.06)', period:'2017.04~2021.06', ded:{의원:10000,병원:15000,종합병원:20000,약국:8000}, desc:'Max(정액공제, 본인부담 10%) 차감 · 의원 1만 · 병원 1.5만 · 종합 2만 · 약국 8천', out:(paid,d)=>paid-Math.max(d,paid*0.1), inp:paid=>paid*0.9, dental:true, rate:'급여 90%'},
    g4: {label:'4세대 (2021.07~2026.05)', period:'2021.07~2026.05', ded:{의원:10000,병원:20000,종합병원:20000,약국:8000}, desc:'Max(정액공제, 본인부담 20%) 차감 · 의원 1만 · 병원 2만 · 약국 8천', out:(paid,d)=>paid-Math.max(d,paid*0.2), inp:paid=>paid*0.8, dental:true, rate:'급여 80%'},
    g5: {label:'5세대 (2026.05~)', period:'2026년 5월 6일 이후', ded:{의원:10000,병원:20000,종합병원:20000,약국:8000}, desc:'외래 급여 자기부담은 건강보험 본인부담률 연동(의원·약국 30% · 병원 40% · 종합 50%)으로, 최소 공제는 4세대 기준으로 추정 · 약관 확인 필요', out:(paid,d,kind)=>paid-Math.max(d,paid*(R5[kind]||0.3)), inp:paid=>paid*0.8, dental:true, rate:'급여 80%', est:true},
  };
  const R5 = {의원:0.3,병원:0.4,종합병원:0.5,약국:0.3};
  const DENTAL_DEPT = /치과|치주|구강|교정과|보존과|보철과/;
  const DENTAL_DX = /치주염|치수염|우식|치근|치은염|치아|매복치|치관|치주/;
  const HERB = /침구과|한방|사상체질|한의/;
  const COSMETIC = /뷰티|성형|에스테틱|피부美|미용/;

  function instKind(name){
    name = name||'';
    if (/약국/.test(name)) return '약국';
    if (/대학교병원|대학병원|종합병원|의료원|성모병원|아산병원|세브란스|삼성서울|서울대학교|상급/.test(name)) return '종합병원';
    if (/병원/.test(name)) return '병원';
    return '의원';
  }
  function ymd(d){ return d.toISOString().slice(0,10); }
  function cutoff(today){ const d = new Date(today); d.setFullYear(d.getFullYear()-3); return ymd(d); }

  // row: {no,date,inst,dept,io,code,dx,days,total,benefit,paid, kind?, include?, kindTag?('양방'|'한방')}
  function calcRow(row, genKey, opts){
    opts = opts||{};
    const G = GENS[genKey];
    const kind = row.kind || instKind(row.inst);
    const paid = Math.max(0, +row.paid||0);
    const inpatient = /입원/.test(row.io||'');
    const isDental = DENTAL_DEPT.test(row.dept||'') || DENTAL_DEPT.test(row.inst||'') || DENTAL_DX.test(row.dx||'');
    const isHerb = row.kindTag === '한방' || HERB.test(row.dept||'') || /한의원/.test(row.inst||'');
    let status = 'ok', note = '청구 가능', ded = inpatient ? 0 : G.ded[kind], refund = 0;
    const dentalAllowed = G.dental && opts.dental !== false;
    if (row.include === false) { status='excluded'; note='직접 제외'; }
    // 2세대(2009.10 표준화) 이후: 한방도 건강보험 급여 본인부담은 보상, 비급여(한약·약침 등)만 제외. 기본진료정보는 급여 내역이라 그대로 계산.
    // 1세대는 약관마다 달라 계산에서 뺀다
    else if (isHerb && genKey === 'g1') { status='excluded'; note='한방 제외'; }
    else if (isDental && !dentalAllowed) { status='excluded'; note= G.dental ? '치과 제외(설정)' : '치과 제외(1세대)'; }
    else {
      refund = inpatient ? G.inp(paid) : G.out(paid, ded, kind);
      refund = Math.max(0, Math.round(refund));
      if (!inpatient) ded = Math.round(genKey==='g35' ? Math.max(ded, paid*0.1) : genKey==='g4' ? Math.max(ded, paid*0.2) : genKey==='g5' ? Math.max(ded, paid*(R5[kind]||0.3)) : ded);
      if (refund <= 0) { status='under'; note = paid===0 ? '본인부담 0원' : '공제액 미만'; }
      else if (isDental) note = '청구 가능(치과 급여분)';
    }
    const flags = [];
    if (row.include !== false && COSMETIC.test(row.inst||'')) flags.push('미용 의심 병원명');
    if (row.total && row.benefit != null && row.paid != null && Math.abs(row.total - row.benefit - row.paid) > 10) flags.push('판독 확인(총액≠공단+본인)');
    return {...row, kind, inpatient, ded, refund, status, note, flags, dental:isDental};
  }

  function calcAll(rows, genKey, opts){
    const cut = cutoff(opts && opts.today || new Date());
    const out = rows.map(r => { const c = calcRow(r, genKey, opts); c.expired = (c.date||'') < cut; return c; });
    const ok = out.filter(r => r.status==='ok' && !r.expired), old = out.filter(r => r.status==='ok' && r.expired);
    const group = list => {
      const m = new Map();
      for (const r of list) {
        const g = m.get(r.inst) || {inst:r.inst, n:0, sum:0, from:r.date, to:r.date};
        g.n++; g.sum += r.refund; if (r.date<g.from) g.from=r.date; if (r.date>g.to) g.to=r.date;
        m.set(r.inst, g);
      }
      return [...m.values()].sort((a,b)=>b.sum-a.sum);
    };
    return {
      rows: out, cutoff: cut,
      sumOk: ok.reduce((s,r)=>s+r.refund,0), sumOld: old.reduce((s,r)=>s+r.refund,0),
      nOk: ok.length, nOld: old.length,
      nExcluded: out.filter(r=>r.status==='excluded').length, nUnder: out.filter(r=>r.status==='under').length,
      byInst: group(ok),
    };
  }
  const api = {GENS, calcRow, calcAll, instKind};
  if (typeof module !== 'undefined') module.exports = api; else root.ClaimCalc = api;
})(typeof window !== 'undefined' ? window : globalThis);
