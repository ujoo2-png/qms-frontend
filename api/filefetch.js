/* [v2.261] Vercel Edge Function — 저장소 파일 중계(미리보기 전용)
   근본원인: 브라우저가 저장소(Supabase Storage) 파일을 직접 fetch 할 때 CORS/네트워크 제한으로 막히면
            앱이 엑셀·워드 내용을 읽을 수 없어 외부 뷰어로 넘어가 미리보기가 실패함(v2.260 실제 환경 확인).
   해결: 같은 도메인(/api/filefetch)이 대신 받아 전달 → CORS 무관.
   보안: 이 프로젝트의 공개 저장소(qms-files 버킷) 주소만 허용(그 외 주소는 400) → 임의 서버 요청(SSRF) 차단. GET 전용. */
export const config = { runtime: 'edge' };
const ALLOW_PREFIX = 'https://phxlsnghgvowrxdlcsph.supabase.co/storage/v1/object/public/qms-files/';
export default async function handler(req) {
  if (req.method !== 'GET') return new Response('GET only', { status: 405 });
  const u = new URL(req.url).searchParams.get('u') || '';
  let t; try { t = new URL(u); } catch (e) { return new Response('bad url', { status: 400 }); }
  if (!t.href.startsWith(ALLOW_PREFIX) || t.username || t.password) return new Response('not allowed', { status: 400 });
  let r; try { r = await fetch(t.href, { redirect: 'error' }); } catch (e) { return new Response('upstream error', { status: 502 }); }
  if (!r.ok) return new Response('upstream ' + r.status, { status: r.status });
  return new Response(r.body, { status: 200, headers: {
    'Content-Type': r.headers.get('content-type') || 'application/octet-stream',
    'Cache-Control': 'private, max-age=60', 'X-Content-Type-Options': 'nosniff' } });
}
