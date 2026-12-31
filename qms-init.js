/* qms-init.js — hotkeys + 초기화 [v2.396] */
"use strict";


function setupHotkeys(){
  document.addEventListener('keydown',ev=>{
    if(ev.key==='F2'){
      ev.preventDefault();
      const mOpen=!document.getElementById('gmo').classList.contains('hidden');
      (mOpen?document.querySelector('#gmo .btn-f2'):document.querySelector('.btn-f2'))?.click();
    }
    else if(ev.key==='F3'){
      ev.preventDefault();
      /* [v2.65] SearchPop 팝업 열림 여부 확인 → 열려있으면 Search 실행 */
      const spOverlay=document.getElementById('spOverlay');
      if(spOverlay&&!spOverlay.classList.contains('hidden')){
        SearchPop.search(); return;
      }
      /* [v2.65] 현재 활성 페이지 판별 — 3단계 fallback */
      const page = document.querySelector('.ni.active')?.dataset?.p  // 1순위: 사이드바 active
                || sessionStorage.getItem('qms_page')                // 2순위: sessionStorage
                || document.querySelector('.ni[data-p]')?.dataset?.p  // 3순위: 첫 번째 메뉴
                || '';
      /* EMS 설비 페이지 → ems_eq로 통합 검색 */
      const EMS_PAGES=['eq_mgmt','eq_pm','eq_as','eq_cost','eq_manual',
                       'eq_machine_card','eq_dashboard','eq_dept'];
      /* [v2.121] SQM_SEARCH_IDS 매핑 제거 — SQM 4메뉴(sqm_plan/audit/eval/delivery)는
         SearchPop._cfg에 이미 검색 설정이 등록되어 있으므로, 다른 모듈과 동일하게
         SearchPop 팝업 방식 사용. (v2.116에서 단순 focus 방식으로 바꿨던 것을 되돌림 —
         F3 버튼 클릭은 SearchPop.open()을 호출하는데 키보드 F3은 focus()만 하여
         동작이 불일치하던 문제 해결) */
      /* [v2.161] spc_items: 인라인 검색 패널 토글(F3 정책 준수 — SearchPop 미사용) */
      if(page==='spc_items'){
        if(typeof _spcItemToggleSearch==='function') _spcItemToggleSearch();
        return;
      }
      const spPage = EMS_PAGES.includes(page) ? 'ems_eq' : page;
      if(spPage && window.SearchPop && window.SearchPop._cfg[spPage]){
        window.SearchPop.open(spPage);
      } else if(spPage){
        /* cfg에 없는 페이지 → 사용 불가 안내 */
        Toast.show('이 화면에서는 Search를 사용할 수 없습니다.','warn');
      } else {
        Toast.show('홈 화면에서는 Search를 사용할 수 없습니다.','warn');
      }
    }
    else if(ev.key==='F5'){
      /* [v2.394] F5 브라우저 새로고침 방지 — 앱 내부에서 현재 페이지 재렌더 */
      ev.preventDefault();
      /* [v2.260] 공통 Nav.refresh 사용 — 작성 팝업 보호·전체화면 작성 폼 확인·최신 데이터 재조회 */
      if(Auth._u) Nav.refresh();
    }
    else if(ev.key==='F8'){
      ev.preventDefault();
      if(!document.getElementById('gmo').classList.contains('hidden'))
        document.querySelector('#gmo .btn-f8')?.click();
    }
    else if(ev.key==='Escape'){
      if(ev.isComposing) return;   /* [v2.259] 한글 입력(조합) 중 ESC 무시 */
      if(!document.getElementById('spOverlay').classList.contains('hidden'))SearchPop.close();
      else Modal.tryDismiss();   /* [v2.259] 작성 중인 창은 ESC로 닫히지 않음 */
    }
  });
  // Search 팝업 Enter → search
  document.getElementById('spCond')?.addEventListener('keydown',ev=>{if(ev.key==='Enter')SearchPop.search()});
}

/* ══ 초기화 ══ */
(function init(){
  /* [v2.394] 날짜형식: 2026년 5월 25일(월) */
  const DAYS=['일','월','화','수','목','금','토'];
  const dateFmt=()=>{
    const d=new Date();
    const base=d.toLocaleDateString('ko-KR',{year:'numeric',month:'long',day:'numeric'});
    return base+'('+DAYS[d.getDay()]+')';
  };
  const tbdEl=document.getElementById('tbd');if(tbdEl)tbdEl.textContent=dateFmt();
  setInterval(()=>{const e=document.getElementById('tbd');if(e)e.textContent=dateFmt()},60000);
  document.getElementById('lpw')?.addEventListener('keydown',e=>{if(e.key==='Enter')Auth.login()});
  const bdot=document.getElementById('bdot');if(bdot)bdot.style.display='block';
  setupHotkeys();

  /* C안: F5 새로고침 후 로그인 상태 + 마지막 페이지 복원
     1. sessionStorage에 저장된 로그인 정보 확인
     2. 있으면 → 앱 진입 + 마지막 페이지로 이동
     3. 파일 캐시는 FM.get() 호출 시 자동 복원 (lazy loading)
     4. 없으면 → 로그인 화면 표시 */
  /* [v2.256] 가상 admin 제거에 따른 잔여 세션 정리 — 이전 버전의 admin(id 0) 세션/비밀번호 저장값 폐기 */
  sessionStorage.removeItem('qms_admin');
  if(window.Auth&&Auth._loadAdminContact) Auth._loadAdminContact();
  const savedAuth = sessionStorage.getItem('qms_auth');
  if(savedAuth){
    try{
      const {cur, u, tok} = JSON.parse(savedAuth);   /* [v2.257] tok: 서버 세션 토큰 */
      if(!u||!u.id||u.username==='admin'&&u.id===0){ throw new Error('유효하지 않은 세션(레거시 admin)'); }
      /* [v2.394 수정] 복원 시 저장된 사용자 정보로 표시 (admin 하드코딩 제거) */
      Auth._cur = cur;
      Auth._u   = u;
      Auth._tok = tok || null;   /* [v2.257] 서버 세션 토큰 복원(없으면 구형 세션 → 서버 배포 시 재로그인 유도) */
      const roleLabel={'admin':'관','manager':'장','user':'사'};
      ['uav','uname','urole','tbuser'].forEach((id,i)=>{
        const el=document.getElementById(id);
        if(el)el.textContent=[(u.name||u.username||'?')[0],u.name||u.username,roleLabel[u.role]||'사용자',u.name||u.username][i];
      });
    try{ if(typeof Pages!=='undefined'&&Pages._avApplyAll) Pages._avApplyAll(); }catch(e){}   /* [v2.262] 아바타 반영 */
      /* [v2.102] pw 먼저 설정 → app 표시 시 홈 초기화면 노출 방지 */
      const pw=document.getElementById('pw');
      if(pw) pw.innerHTML='<div style="padding:60px;text-align:center;color:var(--tm);font-size:15px">⏳ 데이터 불러오는 중...</div>';
      document.getElementById('loginOv').style.display='none';
      document.getElementById('app').classList.remove('hidden');
      /* 설정 메뉴 */
      const sm=document.getElementById('ni_settings');
      if(sm) sm.style.display=(u.role==='admin')?'':'none';
      const savedPage = sessionStorage.getItem('qms_page') || 'home';
      (async()=>{
        try{
          if(_sb){
            const [eq,ca,it,nc,us,me,docs,cars,vd] = await Promise.all([
              SB.getEquip(), SB.getCals(), SB.getItems(), SB.getNc(),
              SB.getUsers(), SB.getMentions(), SB.getDocs?.() || SB.getDocMaster(),SB.getDocs?.() || SB.getDocMaster(), SB.getCars(),
              SB.getVendors()
            ]);
            if(eq)   DB.equip   = eq;
            if(ca)   DB.cals    = ca;
            if(it)   DB.items   = it;
            if(nc)   DB.nc      = nc;
            if(us)   DB.users   = us;
            if(me)   DB.mentions= me;
            if(docs) DB.docs    = docs;
            if(cars) DB.cars    = cars;
            if(vd)   DB.vendors = vd;
          }
        }catch(e){ console.warn('[세션복원] DB 로드 오류:', e); }
        Nav.go(savedPage);
        /* [v2.236] Auto Workflow 스케줄러 시작 */
        setTimeout(()=>{ if(window.QmsWorkflow) QmsWorkflow.startScheduler(); }, 3000);
        /* [v2.244] 세션 복원 시에도 keepalive 재시작 (로그인 버튼 없이 재방문 시 누락됐던 문제) */
        setTimeout(()=>{ if(window.Auth) Auth._startKeepalive(); if(window.QmsAI) QmsAI.start(); if(window.Auth&&Auth._startSessionGuard) Auth._startSessionGuard(); }, 2500); /* [v2.252] 챗봇 상태 점검 */
        /* [v2.65] 세션 복원 후 Magic Indicator 초기화 */
        setTimeout(()=>{ if(typeof TopNav!=='undefined') TopNav._initIndicator(); }, 200);
        if(savedPage !== 'home'){
          Toast.show('마지막 화면으로 돌아왔습니다.','info',2000);
        }
        /* [v2.139] 세션 복원 후에도 멘션 폴링 시작 */
        if(window._mentionPollTimer) clearInterval(window._mentionPollTimer);
        /* [v2.255] 세션 복원 시에도 읽지 않은 멘션 팝업 + 새 멘션 팝업 */
        window._mentionSeen=null;
        setTimeout(async()=>{try{const f=await SB.getMentions();if(Array.isArray(f)){DB.mentions=f;UI.mentionNotify(f,true);TopNav.updateMentionBadge();}}catch(e){}},3500);
        window._mentionPollTimer=setInterval(async()=>{
          if(!Auth._cur) return;
          try{
            const fresh=await SB.getMentions();
            if(Array.isArray(fresh)){
              UI.mentionNotify(fresh);
              DB.mentions=fresh;
              Pages._updateMentionBadge&&Pages._updateMentionBadge();
              TopNav.updateMentionBadge&&TopNav.updateMentionBadge();
            }
          }catch(e){}
        },30000);
      })();
    } catch(e){
      sessionStorage.removeItem('qms_auth');
      sessionStorage.removeItem('qms_page');
    }
  }
})();
/* [v2.65] indicator 초기화: core.js Auth.login + 세션복원 경로로 이전 */

/* ════════════════════════════════════════════════════════════════
   [v2.65] data-sp 이벤트 위임 — F3 버튼 안전한 클릭 처리
   ▶ onclick="SearchPop.open(...)" 대신 data-sp 속성으로 팝업 연결
   ▶ window.SearchPop 등록 여부와 무관하게 안전하게 처리
   ════════════════════════════════════════════════════════════════ */
document.addEventListener('click', function(ev){
  const btn = ev.target.closest('[data-sp]');
  if(!btn) return;
  const spPage = btn.dataset.sp;
  if(!spPage) return;
  /* EMS 통합 처리 */
  const EMS=['eq_mgmt','eq_pm','eq_as','eq_cost','eq_manual','eq_machine_card','eq_dashboard','eq_dept'];
  const target = EMS.includes(spPage) ? 'ems_eq' : spPage;
  if(window.SearchPop && window.SearchPop._cfg && window.SearchPop._cfg[target]){
    window.SearchPop.open(target);
  } else {
    Toast.show('이 화면에서는 Search를 사용할 수 없습니다.','warn');
  }
});

/* [v2.71] 계측기 파일 선택 표시 */
document.addEventListener('change', function(ev){
  if(ev.target.id==='ecFile'){
    var fn=document.getElementById('ecFileName');
    if(fn) fn.textContent=ev.target.files[0]?.name||'';
  }
});

/* [v2.78] 부적합 파일 선택 표시 */
document.addEventListener('change',function(ev){
  if(ev.target.id==='ncFile'){
    var nm=ev.target.closest('.fgroup')?.querySelector('.nc-file-name');
    if(nm) nm.textContent=ev.target.files[0]?.name||'';
  }
});

/* [v2.78] 문서 등록 파일 선택 표시 */
document.addEventListener('change',function(ev){
  if(ev.target.id==='fnFile'){
    var prev=document.getElementById('fnFilePreview');
    if(prev) prev.textContent='선택됨: '+(ev.target.files[0]?.name||'');
  }
});

/* [v2.85] Cfg 전역 등록 보장 */
if(typeof window.Cfg==='undefined'&&typeof Cfg!=='undefined') window.Cfg=Cfg;
